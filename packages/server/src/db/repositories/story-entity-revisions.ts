import { sql, type Kysely, type Transaction } from 'kysely';
import { createId, nowIso } from '../ids';
import { decodeJson, jsonb } from '../json';
import {
  deleteStoryAttributeHistoryForSceneInExecutor,
  deleteStoryAttributeHistoryForSessionInExecutor,
} from './story-attribute-history';
import {
  deleteStoryRelationHistoryForSceneInExecutor,
  deleteStoryRelationHistoryForSessionInExecutor,
} from './story-relation-history';
import type {
  InfinityDatabase,
  JsonValue,
  StoryEntityRevisionRow,
  StoryEntityRow,
  StoryRelationRow,
  StorySubjectiveStateRow,
} from '../schema';

/**
 * Durable write-back provenance log (Ф5). A revision captures ONE durable mutation a scene applied
 * to a project-scoped target: the column `slice` before and after. The target row keeps the current
 * merged value; this log keeps per-scene history so `revertScene` can invert a scene's contribution.
 *
 * Revert is newest-first inversion with a conflict guard: a target is only rolled back when its
 * current slice still equals the recorded `after` (i.e. no later scene overwrote it). A diverged
 * target is left untouched and counted as skipped — branching timelines are out of scope, so we
 * never clobber a newer scene's value. The revision rows for the scene are always removed.
 */

export type StoryRevisionTargetKind = 'entity' | 'relation' | 'subjective';
export type StoryRevisionOp = 'create' | 'update';

export type StoryRevisionSlice = { readonly [key: string]: JsonValue };

export type StoryRevisionDelta = {
  readonly before: StoryRevisionSlice | null;
  readonly after: StoryRevisionSlice;
};

export type RecordStoryRevisionInput = {
  readonly projectId: string;
  readonly sourceSessionId: string;
  readonly sourceSceneKey: string;
  readonly targetKind: StoryRevisionTargetKind;
  readonly targetId: string;
  readonly op: StoryRevisionOp;
  readonly before: StoryRevisionSlice | null;
  readonly after: StoryRevisionSlice;
};

export type ListStorySceneRevisionsInput = {
  readonly projectId: string;
  readonly sourceSceneKey: string;
};

export type ListStoryTargetRevisionsInput = {
  readonly projectId: string;
  readonly targetKind: StoryRevisionTargetKind;
  readonly targetId: string;
};

export type ListStorySceneRevisionSummariesInput = {
  readonly projectId: string;
};

// Сводка ключуется source_session_id; title — текущий заголовок сессии, чисто display
// (заголовки неуникальны и переименовываются — по ним нельзя ни группировать, ни откатывать).
export type StorySceneRevisionSummary = {
  readonly sessionId: string;
  readonly title: string;
  readonly revisionCount: number;
  readonly lastAppliedAt: string;
};

export type RevertStorySceneInput = {
  readonly projectId: string;
  readonly sourceSessionId: string;
};

// Провенанс-фильтр отката: канал storyScenes:revertScene живёт на легаси-ключе scene key
// (= title сессии, неуникален и ломается переименованием), а транзакция resetGeneratedData —
// на source_session_id. Фильтр применяется КО ВСЕМУ: выборке ревизий, их удалению и снятию
// relation/attribute-history.
export type RevertStorySceneRevisionsFilter =
  | { readonly kind: 'sceneKey'; readonly sourceSceneKey: string }
  | { readonly kind: 'sessionId'; readonly sourceSessionId: string };

export type RevertStorySceneRevisionsInput = {
  readonly projectId: string;
  readonly filter: RevertStorySceneRevisionsFilter;
};

export type RevertStorySceneResult = {
  readonly removedRevisions: number;
  readonly archivedEntities: number;
  readonly archivedRelations: number;
  readonly deletedSubjectiveStates: number;
  readonly restoredTargets: number;
  readonly skippedDiverged: number;
};

export type StoryEntityRevisionsRepository = {
  recordRevision(input: RecordStoryRevisionInput): Promise<StoryEntityRevisionRow>;
  listSceneRevisions(input: ListStorySceneRevisionsInput): Promise<StoryEntityRevisionRow[]>;
  listTargetRevisions(input: ListStoryTargetRevisionsInput): Promise<StoryEntityRevisionRow[]>;
  listSceneRevisionSummaries(
    input: ListStorySceneRevisionSummariesInput,
  ): Promise<StorySceneRevisionSummary[]>;
  revertScene(input: RevertStorySceneInput): Promise<RevertStorySceneResult>;
};

const REVISION_COLUMNS = [
  'id',
  'project_id',
  'source_session_id',
  'source_scene_key',
  'target_kind',
  'target_id',
  'op',
  'delta_json',
  'applied_at',
] as const;

// Writable column slice per durable channel. Restore writes exactly these back; the conflict guard
// compares exactly these. Identity columns (ids) are intentionally excluded — they never change.
const ENTITY_SLICE_COLUMNS = [
  'label',
  'summary',
  'visibility',
  'status',
  'attributes_json',
  'attribute_visibility_json',
] as const;

const RELATION_SLICE_COLUMNS = [
  'relation_type',
  'reach_json',
  'status',
  'attributes_json',
] as const;

const SUBJECTIVE_SLICE_COLUMNS = [
  'value_json',
  'confidence',
  'evidence_json',
  'source',
  'source_message_id',
] as const;

export function buildStoryEntityRevisionSlice(row: {
  readonly label: string;
  readonly summary: string;
  readonly visibility: string;
  readonly status: string;
  readonly attributes_json: unknown;
  readonly attribute_visibility_json: unknown;
}): StoryRevisionSlice {
  return {
    label: row.label,
    summary: row.summary,
    visibility: row.visibility,
    status: row.status,
    attributes_json: decodeJson<JsonValue>(row.attributes_json),
    attribute_visibility_json: decodeJson<JsonValue>(row.attribute_visibility_json),
  };
}

export function buildStoryRelationRevisionSlice(row: {
  readonly relation_type: string;
  readonly reach_json: unknown;
  readonly status: string;
  readonly attributes_json: unknown;
}): StoryRevisionSlice {
  return {
    relation_type: row.relation_type,
    reach_json: decodeJson<JsonValue>(row.reach_json),
    status: row.status,
    attributes_json: decodeJson<JsonValue>(row.attributes_json),
  };
}

export function buildStorySubjectiveRevisionSlice(row: {
  readonly value_json: unknown;
  readonly confidence: number;
  readonly evidence_json: unknown;
  readonly source: string;
  readonly source_message_id: string | null;
}): StoryRevisionSlice {
  return {
    value_json: decodeJson<JsonValue>(row.value_json),
    confidence: row.confidence,
    evidence_json: decodeJson<JsonValue>(row.evidence_json),
    source: row.source,
    source_message_id: row.source_message_id,
  };
}

export function createStoryEntityRevisionsRepository(
  db: Kysely<InfinityDatabase>,
): StoryEntityRevisionsRepository {
  return {
    recordRevision(input) {
      return db
        .insertInto('story_entity_revisions')
        .values({
          id: createId(),
          project_id: input.projectId,
          source_session_id: input.sourceSessionId,
          source_scene_key: input.sourceSceneKey,
          target_kind: input.targetKind,
          target_id: input.targetId,
          op: input.op,
          delta_json: jsonb({ before: input.before, after: input.after }),
          applied_at: nowIso(),
        })
        .returning(REVISION_COLUMNS)
        .executeTakeFirstOrThrow()
        .then(toRevisionRow);
    },

    async listSceneRevisions(input) {
      const rows = await db
        .selectFrom('story_entity_revisions')
        .select(REVISION_COLUMNS)
        .where('project_id', '=', input.projectId)
        .where('source_scene_key', '=', input.sourceSceneKey)
        .orderBy('applied_at', 'desc')
        .orderBy('id', 'desc')
        .execute();

      return rows.map(toRevisionRow);
    },

    async listTargetRevisions(input) {
      const rows = await db
        .selectFrom('story_entity_revisions')
        .select(REVISION_COLUMNS)
        .where('project_id', '=', input.projectId)
        .where('target_kind', '=', input.targetKind)
        .where('target_id', '=', input.targetId)
        .orderBy('applied_at', 'desc')
        .orderBy('id', 'desc')
        .execute();

      return rows.map(toRevisionRow);
    },

    async listSceneRevisionSummaries(input) {
      // innerJoin безопасен: FK (source_session_id, project_id) → sessions с ON DELETE CASCADE —
      // ревизий без живой сессии не бывает. Заголовок берём ТЕКУЩИЙ (после переименования сводка
      // показывает актуальное имя, а не ключ времён записи).
      const rows = await db
        .selectFrom('story_entity_revisions')
        .innerJoin('sessions', 'sessions.id', 'story_entity_revisions.source_session_id')
        .select((eb) => [
          'story_entity_revisions.source_session_id as source_session_id',
          'sessions.title as title',
          eb.fn.countAll().as('revision_count'),
          eb.fn.max('story_entity_revisions.applied_at').as('last_applied_at'),
        ])
        .where('story_entity_revisions.project_id', '=', input.projectId)
        .groupBy(['story_entity_revisions.source_session_id', 'sessions.title'])
        .orderBy('last_applied_at', 'desc')
        .execute();

      return rows.map((row) => ({
        sessionId: row.source_session_id,
        title: row.title,
        revisionCount: Number(row.revision_count ?? 0),
        lastAppliedAt: toIsoTimestamp(row.last_applied_at),
      }));
    },

    revertScene(input) {
      return db.transaction().execute(async (trx) => {
        await lockStoryRevisionScene(trx, input.projectId, input.sourceSessionId);

        return revertStorySceneRevisionsInExecutor(trx, {
          projectId: input.projectId,
          filter: { kind: 'sessionId', sourceSessionId: input.sourceSessionId },
        });
      });
    },
  };
}

// Core-логика отката durable-вклада сцены (ревизии + relation/attribute-history), параметризованная
// провенанс-фильтром. Инверсия newest-first со slice-гвардом (см. shapka файла); ревизии и история
// удаляются безусловно. Лок (advisory по scene key либо forUpdate сессии в resetGeneratedData)
// берёт вызывающий код — executor рассчитывает работать внутри его транзакции.
export async function revertStorySceneRevisionsInExecutor(
  trx: Transaction<InfinityDatabase>,
  input: RevertStorySceneRevisionsInput,
): Promise<RevertStorySceneResult> {
  const revisionsQuery = trx
    .selectFrom('story_entity_revisions')
    .select(REVISION_COLUMNS)
    .where('project_id', '=', input.projectId)
    .orderBy('applied_at', 'desc')
    .orderBy('id', 'desc')
    .forUpdate();
  const revisions = (
    await (input.filter.kind === 'sceneKey'
      ? revisionsQuery.where('source_scene_key', '=', input.filter.sourceSceneKey)
      : revisionsQuery.where('source_session_id', '=', input.filter.sourceSessionId)
    ).execute()
  ).map(toRevisionRow);

  const result = {
    removedRevisions: 0,
    archivedEntities: 0,
    archivedRelations: 0,
    deletedSubjectiveStates: 0,
    restoredTargets: 0,
    skippedDiverged: 0,
  };

  for (const revision of revisions) {
    const outcome = await revertStoryRevision(trx, input.projectId, revision);

    result.archivedEntities += outcome.archivedEntities;
    result.archivedRelations += outcome.archivedRelations;
    result.deletedSubjectiveStates += outcome.deletedSubjectiveStates;
    result.restoredTargets += outcome.restoredTargets;
    result.skippedDiverged += outcome.skippedDiverged;
  }

  const deleteQuery = trx
    .deleteFrom('story_entity_revisions')
    .where('project_id', '=', input.projectId);
  const deleted = await (input.filter.kind === 'sceneKey'
    ? deleteQuery.where('source_scene_key', '=', input.filter.sourceSceneKey)
    : deleteQuery.where('source_session_id', '=', input.filter.sourceSessionId)
  ).executeTakeFirst();

  result.removedRevisions = Number(deleted.numDeletedRows ?? 0n);

  if (input.filter.kind === 'sceneKey') {
    // Снимаем историю правок связей этой сцены (Ф2b) — её durable-вклад только что инвертирован.
    await deleteStoryRelationHistoryForSceneInExecutor(trx, {
      projectId: input.projectId,
      sourceSceneKey: input.filter.sourceSceneKey,
    });

    // То же для истории атрибутов (Fix 10-real Шаг 2) — её durable-вклад тоже инвертирован.
    await deleteStoryAttributeHistoryForSceneInExecutor(trx, {
      projectId: input.projectId,
      sourceSceneKey: input.filter.sourceSceneKey,
    });
  } else {
    // Session-фильтр: history-таблицы тоже несут source_session_id — снимаем по нему, чтобы
    // одноимённая или переименованная сцена не оставила/не потеряла чужие строки.
    await deleteStoryRelationHistoryForSessionInExecutor(trx, {
      projectId: input.projectId,
      sourceSessionId: input.filter.sourceSessionId,
    });

    await deleteStoryAttributeHistoryForSessionInExecutor(trx, {
      projectId: input.projectId,
      sourceSessionId: input.filter.sourceSessionId,
    });
  }

  return result;
}

type RevertOutcome = {
  archivedEntities: number;
  archivedRelations: number;
  deletedSubjectiveStates: number;
  restoredTargets: number;
  skippedDiverged: number;
};

async function revertStoryRevision(
  trx: Transaction<InfinityDatabase>,
  projectId: string,
  revision: StoryEntityRevisionRow,
): Promise<RevertOutcome> {
  const delta = parseRevisionDelta(revision.delta_json);
  const outcome: RevertOutcome = {
    archivedEntities: 0,
    archivedRelations: 0,
    deletedSubjectiveStates: 0,
    restoredTargets: 0,
    skippedDiverged: 0,
  };

  if (revision.target_kind === 'entity') {
    await revertEntityRevision(trx, projectId, revision.target_id, delta, outcome);
  } else if (revision.target_kind === 'relation') {
    await revertRelationRevision(trx, projectId, revision.target_id, delta, outcome);
  } else {
    await revertSubjectiveRevision(trx, projectId, revision.target_id, delta, outcome);
  }

  return outcome;
}

async function revertEntityRevision(
  trx: Transaction<InfinityDatabase>,
  projectId: string,
  targetId: string,
  delta: StoryRevisionDelta,
  outcome: RevertOutcome,
): Promise<void> {
  const row = await trx
    .selectFrom('story_entities')
    .select([...ENTITY_SLICE_COLUMNS])
    .where('project_id', '=', projectId)
    .where('id', '=', targetId)
    .forUpdate()
    .executeTakeFirst();

  if (row === undefined) {
    if (delta.before !== null) {
      outcome.skippedDiverged += 1;
    }

    return;
  }

  if (!sliceMatches(buildStoryEntityRevisionSlice(row), delta.after)) {
    outcome.skippedDiverged += 1;

    return;
  }

  if (delta.before === null) {
    await trx
      .updateTable('story_entities')
      .set({ status: 'archived', updated_at: nowIso() })
      .where('project_id', '=', projectId)
      .where('id', '=', targetId)
      .execute();
    outcome.archivedEntities += 1;

    return;
  }

  await trx
    .updateTable('story_entities')
    .set({
      label: sliceText(delta.before, 'label'),
      summary: sliceText(delta.before, 'summary'),
      visibility: sliceText(delta.before, 'visibility') as StoryEntityRow['visibility'],
      status: sliceText(delta.before, 'status') as Exclude<StoryEntityRow['status'], 'deleted'>,
      attributes_json: jsonb(delta.before.attributes_json ?? {}),
      attribute_visibility_json: jsonb(delta.before.attribute_visibility_json ?? {}),
      updated_at: nowIso(),
    })
    .where('project_id', '=', projectId)
    .where('id', '=', targetId)
    .execute();
  outcome.restoredTargets += 1;
}

async function revertRelationRevision(
  trx: Transaction<InfinityDatabase>,
  projectId: string,
  targetId: string,
  delta: StoryRevisionDelta,
  outcome: RevertOutcome,
): Promise<void> {
  const row = await trx
    .selectFrom('story_relations')
    .select([...RELATION_SLICE_COLUMNS])
    .where('project_id', '=', projectId)
    .where('id', '=', targetId)
    .forUpdate()
    .executeTakeFirst();

  if (row === undefined) {
    if (delta.before !== null) {
      outcome.skippedDiverged += 1;
    }

    return;
  }

  if (!sliceMatches(buildStoryRelationRevisionSlice(row), delta.after)) {
    outcome.skippedDiverged += 1;

    return;
  }

  if (delta.before === null) {
    await trx
      .updateTable('story_relations')
      .set({ status: 'archived', updated_at: nowIso() })
      .where('project_id', '=', projectId)
      .where('id', '=', targetId)
      .execute();
    outcome.archivedRelations += 1;

    return;
  }

  await trx
    .updateTable('story_relations')
    .set({
      relation_type: sliceText(delta.before, 'relation_type'),
      reach_json: jsonb(delta.before.reach_json ?? { all: true, holders: [] }),
      status: sliceText(delta.before, 'status') as Exclude<StoryRelationRow['status'], 'deleted'>,
      attributes_json: jsonb(delta.before.attributes_json ?? {}),
      updated_at: nowIso(),
    })
    .where('project_id', '=', projectId)
    .where('id', '=', targetId)
    .execute();
  outcome.restoredTargets += 1;
}

async function revertSubjectiveRevision(
  trx: Transaction<InfinityDatabase>,
  projectId: string,
  targetId: string,
  delta: StoryRevisionDelta,
  outcome: RevertOutcome,
): Promise<void> {
  const row = await trx
    .selectFrom('story_subjective_states')
    .select([...SUBJECTIVE_SLICE_COLUMNS])
    .where('project_id', '=', projectId)
    .where('id', '=', targetId)
    .forUpdate()
    .executeTakeFirst();

  if (row === undefined) {
    if (delta.before !== null) {
      outcome.skippedDiverged += 1;
    }

    return;
  }

  if (!sliceMatches(buildStorySubjectiveRevisionSlice(row), delta.after)) {
    outcome.skippedDiverged += 1;

    return;
  }

  if (delta.before === null) {
    await trx
      .deleteFrom('story_subjective_states')
      .where('project_id', '=', projectId)
      .where('id', '=', targetId)
      .execute();
    outcome.deletedSubjectiveStates += 1;

    return;
  }

  const sourceMessageId = delta.before.source_message_id;

  await trx
    .updateTable('story_subjective_states')
    .set({
      value_json: jsonb(delta.before.value_json ?? null),
      confidence: sliceNumber(delta.before, 'confidence'),
      evidence_json: jsonb(delta.before.evidence_json ?? []),
      source: sliceText(delta.before, 'source') as StorySubjectiveStateRow['source'],
      source_message_id: typeof sourceMessageId === 'string' ? sourceMessageId : null,
      updated_at: nowIso(),
    })
    .where('project_id', '=', projectId)
    .where('id', '=', targetId)
    .execute();
  outcome.restoredTargets += 1;
}

function sliceText(slice: StoryRevisionSlice, key: string): string {
  const value = slice[key];

  return typeof value === 'string' ? value : '';
}

function sliceNumber(slice: StoryRevisionSlice, key: string): number {
  const value = slice[key];

  return typeof value === 'number' ? value : 0;
}

function sliceMatches(current: StoryRevisionSlice, recorded: StoryRevisionSlice): boolean {
  return stableStringify(current) === stableStringify(recorded);
}

function parseRevisionDelta(value: unknown): StoryRevisionDelta {
  const decoded = decodeJson<JsonValue>(value);

  if (
    typeof decoded !== 'object' ||
    decoded === null ||
    Array.isArray(decoded) ||
    !('after' in decoded)
  ) {
    throw new RangeError('Story revision delta_json is malformed.');
  }

  const before = (decoded as { readonly before?: JsonValue }).before;
  const after = (decoded as { readonly after?: JsonValue }).after;

  return {
    before: isSlice(before) ? before : null,
    after: isSlice(after) ? after : {},
  };
}

function isSlice(value: JsonValue | undefined): value is StoryRevisionSlice {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Deterministic, key-order-independent comparison (jsonb does not preserve insertion order).
function stableStringify(value: JsonValue): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }

  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }

  const keys = Object.keys(value).sort();

  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key] as JsonValue)}`).join(',')}}`;
}

// Сериализует конкурентные revertScene одной сцены; ключ — source_session_id (стабилен при
// переименовании, в отличие от прежнего scene key).
async function lockStoryRevisionScene(
  db: Transaction<InfinityDatabase>,
  projectId: string,
  sourceSessionId: string,
): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(1947337043, hashtext(${`${projectId}:${sourceSessionId}`}))`.execute(
    db,
  );
}

function toRevisionRow(row: StoryEntityRevisionRow): StoryEntityRevisionRow {
  return {
    ...row,
    delta_json: decodeJson<JsonValue>(row.delta_json),
  };
}

function toIsoTimestamp(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === 'string') {
    return value;
  }

  return '';
}

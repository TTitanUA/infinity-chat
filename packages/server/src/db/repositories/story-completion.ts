import { sql } from 'kysely';
import type { Kysely, Transaction } from 'kysely';
import { createId, nowIso } from '@main/db/ids';
import { decodeJson, jsonb } from '@main/db/json';
import type {
  InfinityDatabase,
  MemoryItemRow,
  SessionRow,
  StoryEventEntityRow,
  StoryEventRow,
} from '@main/db/schema';
import { storySceneSessionSettingsSchema } from '@shared/story-settings';
import type { StoryCompletionMemoryReflection } from '@shared/story-completion';
import type { StoryReach } from '@shared/story-knowledge-reach';
import { supersedeMemoryItemsInExecutor } from './memory';
import { appendStoryAttributeHistoryInExecutor } from './story-attribute-history';
import { appendStoryRelationHistoryInExecutor } from './story-relation-history';
import type { StoryCodexEventLinkInput, StoryCodexEventWithLinks } from './story-codex';

export type StoryCompletionMemoryPromotionInput = {
  readonly id?: string;
  readonly type: MemoryItemRow['type'];
  readonly content: string;
  readonly priority: number;
  readonly pinned: boolean;
  readonly confidence?: number | null;
  readonly metadata: unknown;
  // Модель знания памяти (Fix 8-reach): кто этот факт знает. undefined → дефолт БД (мирознаемо).
  readonly reach?: StoryReach;
};

export type StoryCompletionMemoryReflectionInput = {
  readonly id?: string;
  readonly reflectionId: string;
  readonly type: MemoryItemRow['type'];
  readonly content: string;
  readonly priority: number;
  readonly pinned: boolean;
  readonly confidence?: number | null;
  readonly subject: StoryCompletionMemoryReflection['subject'];
  readonly candidatePromotionIds: readonly string[];
  readonly relation: StoryCompletionMemoryReflection['relation'];
  readonly action: StoryCompletionMemoryReflection['action'];
  readonly supersededMemoryItemIds: readonly string[];
  // Модель знания памяти (Fix 8-reach): кто этот факт знает. undefined → дефолт БД (мирознаемо).
  readonly reach?: StoryReach;
};

export type StoryCompletionEventInput = {
  readonly id?: string;
  readonly summary: string;
  readonly sceneKey?: string | null;
  readonly storyTime?: string | null;
  readonly sourceMessageId?: string | null;
  readonly attributes: unknown;
  // Модель знания события (0049): кто знает, что это произошло. undefined → дефолт БД (мирознаемо).
  readonly reach?: StoryReach;
  readonly entityLinks?: readonly StoryCodexEventLinkInput[];
};

// Снимок правки связи, который сцена применила (Ф2b). Создаётся relation-apply (он знает sourceSceneKey
// и sourceSessionId); ординал хребта добавляет уже транзакция завершения, где он резолвлен.
export type StoryCompletionRelationHistoryInput = {
  readonly relationId: string;
  readonly sourceSessionId: string;
  readonly sourceSceneKey: string;
  readonly op: 'create' | 'update';
  readonly relationType: string;
  readonly reachJson: unknown;
  readonly summary: string | null;
};

// Снимок правки атрибута, который сцена применила (Fix 10-real Шаг 2). Создаётся attribute-apply (он
// знает sourceSceneKey и sourceSessionId); ординал хребта добавляет уже транзакция завершения, где он
// резолвлен. Зеркалит StoryCompletionRelationHistoryInput.
export type StoryCompletionAttributeHistoryInput = {
  readonly entityId: string;
  readonly attributeKey: string;
  readonly sourceSessionId: string;
  readonly sourceSceneKey: string;
  readonly op: 'create' | 'update';
  readonly value: string;
  readonly visibility: 'public' | 'private';
  readonly note: string | null;
};

export type ApplyStoryCompletionReviewPersistenceInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly reviewId: string;
  readonly expectedReviewUpdatedAt: string;
  readonly settings: unknown;
  readonly memoryPromotions: readonly StoryCompletionMemoryPromotionInput[];
  readonly memoryReflections?: readonly StoryCompletionMemoryReflectionInput[];
  readonly storyEvents: readonly StoryCompletionEventInput[];
  // In-world метка сцены (Ф0), напр. «День 3, вечер». Структурный ординал считается внутри транзакции.
  readonly storyTimeLabel?: string | null;
  // Снимки правок связей этой сцены (Ф2b) — пишутся в историю со штампом ординала хребта.
  readonly relationHistory?: readonly StoryCompletionRelationHistoryInput[];
  // Снимки правок durable-атрибутов этой сцены (Fix 10-real Шаг 2) — пишутся в историю со штампом
  // ординала хребта.
  readonly attributeHistory?: readonly StoryCompletionAttributeHistoryInput[];
};

export type ApplyStoryCompletionReviewPersistenceResult = {
  readonly session: SessionRow;
  readonly memoryItems: readonly MemoryItemRow[];
  readonly storyEvents: readonly StoryCodexEventWithLinks[];
};

export type StoryCompletionRepository = {
  applyCompletionReview(
    input: ApplyStoryCompletionReviewPersistenceInput,
  ): Promise<ApplyStoryCompletionReviewPersistenceResult>;
};

type StoryCompletionExecutor = Kysely<InfinityDatabase> | Transaction<InfinityDatabase>;

export function createStoryCompletionRepository(
  db: Kysely<InfinityDatabase>,
): StoryCompletionRepository {
  return {
    applyCompletionReview(input) {
      return db.transaction().execute(async (trx) => {
        await requirePendingCompletionReview(trx, input);

        const storyTimeOrdinal = await advanceStoryTimeForScene(trx, input);

        const memoryItems: MemoryItemRow[] = [];
        const storyEvents: StoryCodexEventWithLinks[] = [];

        for (const promotion of input.memoryPromotions) {
          const memoryItem = await insertMemoryPromotion(trx, input, promotion, storyTimeOrdinal);
          memoryItems.push(memoryItem);
          await insertMemoryEvent(trx, input, memoryItem);
        }

        for (const reflection of input.memoryReflections ?? []) {
          const memoryItem = await insertMemoryReflection(trx, input, reflection, storyTimeOrdinal);
          memoryItems.push(memoryItem);
          await insertMemoryReflectionEvent(trx, input, reflection, memoryItem);

          if (
            (reflection.action === 'merge' || reflection.action === 'replace') &&
            reflection.supersededMemoryItemIds.length > 0
          ) {
            const supersededRows = await supersedeMemoryItemsInExecutor(trx, {
              ids: reflection.supersededMemoryItemIds,
              supersededByMemoryItemId: memoryItem.id,
              reviewId: input.reviewId,
              sessionId: input.sessionId,
              reason: `story-scene-completion-reflection:${reflection.action}`,
              supersededInto: reflection.content,
            });

            assertSupersededRowsMatchRequested(reflection.supersededMemoryItemIds, supersededRows);
          }
        }

        for (const eventInput of input.storyEvents) {
          storyEvents.push(await insertStoryEvent(trx, input, eventInput, storyTimeOrdinal));
        }

        for (const historyInput of input.relationHistory ?? []) {
          await appendStoryRelationHistoryInExecutor(trx, {
            projectId: input.projectId,
            relationId: historyInput.relationId,
            storyTimeOrdinal,
            sourceSessionId: historyInput.sourceSessionId,
            sourceSceneKey: historyInput.sourceSceneKey,
            op: historyInput.op,
            relationType: historyInput.relationType,
            reachJson: historyInput.reachJson,
            summary: historyInput.summary,
          });
        }

        for (const historyInput of input.attributeHistory ?? []) {
          await appendStoryAttributeHistoryInExecutor(trx, {
            projectId: input.projectId,
            entityId: historyInput.entityId,
            attributeKey: historyInput.attributeKey,
            storyTimeOrdinal,
            sourceSessionId: historyInput.sourceSessionId,
            sourceSceneKey: historyInput.sourceSceneKey,
            op: historyInput.op,
            value: historyInput.value,
            visibility: historyInput.visibility,
            note: historyInput.note,
          });
        }

        const session = await trx
          .updateTable('sessions')
          .set({
            settings_json: jsonb(input.settings),
            story_time_ordinal: storyTimeOrdinal,
            ...(input.storyTimeLabel === undefined
              ? {}
              : { story_time_label: input.storyTimeLabel }),
            updated_at: nowIso(),
          })
          .where('id', '=', input.sessionId)
          .where('project_id', '=', input.projectId)
          .returningAll()
          .executeTakeFirstOrThrow();

        return {
          session,
          memoryItems,
          storyEvents,
        };
      });
    },
  };
}

// Хребет времени (Ф0): идемпотентно назначить сцене позицию в проектной хронологии. Если у сцены уже
// есть ординал — переиспользуем (повторное применение не двигает клок). Иначе атомарно инкрементим
// проектный счётчик и возвращаем новую позицию.
async function advanceStoryTimeForScene(
  db: StoryCompletionExecutor,
  input: ApplyStoryCompletionReviewPersistenceInput,
): Promise<number> {
  const session = await db
    .selectFrom('sessions')
    .select('story_time_ordinal')
    .where('id', '=', input.sessionId)
    .where('project_id', '=', input.projectId)
    .executeTakeFirst();

  if (session?.story_time_ordinal != null) {
    return session.story_time_ordinal;
  }

  const project = await db
    .updateTable('projects')
    .set({ story_time_clock: sql<number>`story_time_clock + 1`, updated_at: nowIso() })
    .where('id', '=', input.projectId)
    .returning('story_time_clock')
    .executeTakeFirstOrThrow();

  return project.story_time_clock;
}

async function requirePendingCompletionReview(
  db: StoryCompletionExecutor,
  input: Pick<
    ApplyStoryCompletionReviewPersistenceInput,
    'expectedReviewUpdatedAt' | 'projectId' | 'reviewId' | 'sessionId'
  >,
): Promise<void> {
  const session = await db
    .selectFrom('sessions')
    .select(['settings_json'])
    .where('id', '=', input.sessionId)
    .where('project_id', '=', input.projectId)
    .forUpdate()
    .executeTakeFirst();

  if (session === undefined) {
    throw new RangeError('Сессия недоступна.');
  }

  const settings = decodeJson<unknown>(session.settings_json);

  if (!isRecord(settings) || !isRecord(settings.story)) {
    throw new RangeError('Сессия не является сценой истории.');
  }

  const storySettings = storySceneSessionSettingsSchema.parse(settings.story);
  const review = storySettings.completionReview;

  if (review === undefined || review.id !== input.reviewId || review.status !== 'pending') {
    throw new RangeError('Пакет завершения сцены уже применен.');
  }

  if (review.updatedAt !== input.expectedReviewUpdatedAt) {
    throw new RangeError('Пакет завершения сцены изменился. Обновите ревью и повторите действие.');
  }
}

function assertSupersededRowsMatchRequested(
  requestedIds: readonly string[],
  supersededRows: readonly MemoryItemRow[],
): void {
  const requested = uniqueStrings(requestedIds);
  const superseded = new Set(supersededRows.map((row) => row.id));

  if (requested.length !== superseded.size || requested.some((id) => !superseded.has(id))) {
    throw new RangeError('Memory supersession did not update all requested items.');
  }
}

async function insertMemoryPromotion(
  db: StoryCompletionExecutor,
  scope: ApplyStoryCompletionReviewPersistenceInput,
  promotion: StoryCompletionMemoryPromotionInput,
  storyTimeOrdinal: number,
): Promise<MemoryItemRow> {
  const timestamp = nowIso();

  return db
    .insertInto('memory_items')
    .values({
      id: promotion.id ?? createId(),
      scope_type: 'project',
      project_id: scope.projectId,
      session_id: null,
      type: promotion.type,
      status: 'active',
      priority: promotion.priority,
      content: promotion.content,
      source_type: 'summary',
      source_message_id: null,
      source_file_id: null,
      pinned: promotion.pinned,
      confidence: promotion.confidence ?? null,
      metadata_json: jsonb(promotion.metadata),
      // undefined → колонка берёт дефолт БД (мирознаемо); reach задаёт write-side политика (Fix 8-reach).
      reach_json: promotion.reach === undefined ? undefined : jsonb(promotion.reach),
      story_time_ordinal: storyTimeOrdinal,
      created_at: timestamp,
      updated_at: timestamp,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
}

async function insertMemoryReflection(
  db: StoryCompletionExecutor,
  scope: ApplyStoryCompletionReviewPersistenceInput,
  reflection: StoryCompletionMemoryReflectionInput,
  storyTimeOrdinal: number,
): Promise<MemoryItemRow> {
  const timestamp = nowIso();

  return db
    .insertInto('memory_items')
    .values({
      id: reflection.id ?? createId(),
      scope_type: 'project',
      project_id: scope.projectId,
      session_id: null,
      type: reflection.type,
      status: 'active',
      priority: reflection.priority,
      content: reflection.content,
      source_type: 'summary',
      source_message_id: null,
      source_file_id: null,
      pinned: reflection.pinned,
      confidence: reflection.confidence ?? null,
      story_time_ordinal: storyTimeOrdinal,
      metadata_json: jsonb({
        source: 'story-scene-completion-reflection',
        reviewId: scope.reviewId,
        sourceSessionId: scope.sessionId,
        subject: reflection.subject,
        candidatePromotionIds: [...reflection.candidatePromotionIds],
        relation: reflection.relation,
        action: reflection.action,
      }),
      // undefined → колонка берёт дефолт БД (мирознаемо); reach задаёт write-side политика (Fix 8-reach).
      reach_json: reflection.reach === undefined ? undefined : jsonb(reflection.reach),
      created_at: timestamp,
      updated_at: timestamp,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
}

async function insertMemoryEvent(
  db: StoryCompletionExecutor,
  scope: ApplyStoryCompletionReviewPersistenceInput,
  memoryItem: MemoryItemRow,
): Promise<void> {
  await db
    .insertInto('memory_events')
    .values({
      id: createId(),
      memory_item_id: memoryItem.id,
      project_id: scope.projectId,
      session_id: null,
      event_type: 'memory.created',
      payload_json: jsonb({
        memoryItemId: memoryItem.id,
        source: 'story-scene-completion',
        sourceSessionId: scope.sessionId,
      }),
      created_at: nowIso(),
    })
    .execute();
}

async function insertMemoryReflectionEvent(
  db: StoryCompletionExecutor,
  scope: ApplyStoryCompletionReviewPersistenceInput,
  reflection: StoryCompletionMemoryReflectionInput,
  memoryItem: MemoryItemRow,
): Promise<void> {
  await db
    .insertInto('memory_events')
    .values({
      id: createId(),
      memory_item_id: memoryItem.id,
      project_id: scope.projectId,
      session_id: null,
      event_type: 'memory.created',
      payload_json: jsonb({
        memoryItemId: memoryItem.id,
        source: 'story-scene-completion-reflection',
        sourceSessionId: scope.sessionId,
        reviewId: scope.reviewId,
        reflectionId: reflection.reflectionId,
      }),
      created_at: nowIso(),
    })
    .execute();
}

async function insertStoryEvent(
  db: StoryCompletionExecutor,
  scope: ApplyStoryCompletionReviewPersistenceInput,
  input: StoryCompletionEventInput,
  storyTimeOrdinal: number,
): Promise<StoryCodexEventWithLinks> {
  const event = await db
    .insertInto('story_events')
    .values({
      id: input.id ?? createId(),
      project_id: scope.projectId,
      session_id: null,
      scene_key: input.sceneKey ?? null,
      story_time: input.storyTime ?? null,
      story_time_ordinal: storyTimeOrdinal,
      status: 'canon',
      summary: input.summary,
      source_message_id: input.sourceMessageId ?? null,
      // Канон-событие переходит в project-scope (session_id = null), поэтому источник-сессию пишем в
      // attributes для провенанса: по нему «Очистить сцену» откатывает канон, добавленный этой сценой.
      attributes_json: jsonb(withSourceSessionProvenance(input.attributes, scope.sessionId)),
      // undefined → колонка берёт дефолт БД (мирознаемо); реальный reach ставит write-side завершения
      // (свидетели сцены) — иначе событие сцены знали бы все НПС проекта (0049).
      reach_json: input.reach === undefined ? undefined : jsonb(input.reach),
      created_at: nowIso(),
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  const links = await insertStoryEventLinks(db, event, input.entityLinks ?? []);

  return {
    ...event,
    entity_links: links,
  };
}

async function insertStoryEventLinks(
  db: StoryCompletionExecutor,
  event: StoryEventRow,
  links: readonly StoryCodexEventLinkInput[],
): Promise<StoryEventEntityRow[]> {
  if (links.length === 0) {
    return [];
  }

  return db
    .insertInto('story_event_entities')
    .values(
      links.map((link) => ({
        event_id: event.id,
        entity_id: link.entityId,
        role: link.role,
      })),
    )
    .returningAll()
    .execute();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Помечаем project-scoped канон-событие источником-сессией, чтобы reset мог откатить его по провенансу.
export const STORY_EVENT_SOURCE_SESSION_ATTRIBUTE = 'sourceSessionId';

function withSourceSessionProvenance(
  attributes: unknown,
  sessionId: string,
): Record<string, unknown> {
  const base = isRecord(attributes) ? attributes : {};

  return { ...base, [STORY_EVENT_SOURCE_SESSION_ATTRIBUTE]: sessionId };
}

function uniqueStrings(ids: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const id of ids) {
    if (seen.has(id)) {
      continue;
    }

    seen.add(id);
    result.push(id);
  }

  return result;
}

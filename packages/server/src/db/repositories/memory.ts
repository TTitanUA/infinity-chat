import { sql, type Kysely, type Transaction } from 'kysely';
import type { StoryReach } from '@shared/story-knowledge-reach';
import { createId, nowIso } from '../ids';
import { jsonb } from '../json';
import type {
  InfinityDatabase,
  MemoryCandidateRow,
  MemoryEventRow,
  MemoryItemRow,
} from '../schema';

export type CreateMemoryItemInput = {
  readonly scopeType: MemoryItemRow['scope_type'];
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly type: MemoryItemRow['type'];
  readonly priority?: number;
  readonly content: string;
  readonly sourceType?: MemoryItemRow['source_type'];
  readonly sourceMessageId?: string | null;
  readonly sourceFileId?: string | null;
  readonly pinned?: boolean;
  readonly confidence?: number | null;
  readonly metadata?: unknown;
  // Модель знания памяти (Ф-M1): кто этот факт знает. undefined → дефолт БД (мирознаемо).
  readonly reach?: StoryReach;
};

export type AddMemoryEventInput = {
  readonly eventType: string;
  readonly memoryItemId?: string | null;
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly payload?: unknown;
};

export type CreateMemoryCandidateInput = {
  readonly scopeType: MemoryCandidateRow['scope_type'];
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly type: MemoryCandidateRow['type'];
  readonly content: string;
  readonly confidence?: number | null;
  readonly sourceType?: MemoryCandidateRow['source_type'];
  readonly sourceMessageId?: string | null;
  readonly sourceFileId?: string | null;
  readonly metadata?: unknown;
  // Модель знания памяти (Ф-M1): несётся кандидатом, при approve копируется в memory_items.reach_json.
  readonly reach?: StoryReach;
};

export type CreateMemoryCandidatesFromExtractionResult = {
  readonly candidates: readonly MemoryCandidateRow[];
  readonly matchedCount: number;
  readonly createdCount: number;
  readonly reusedCount: number;
};

export type UpdateMemoryItemInput = {
  readonly id: string;
  readonly type?: MemoryItemRow['type'];
  readonly content?: string;
  readonly priority?: number;
  readonly pinned?: boolean;
  readonly status?: MemoryItemRow['status'];
  readonly metadata?: unknown;
  // Правка модели знания памяти (кто знает факт) — со страницы памяти.
  readonly reach?: StoryReach;
};

export type ApproveMemoryCandidateInput = {
  readonly candidateId: string;
  readonly content?: string;
  readonly type?: MemoryCandidateRow['type'];
  readonly priority?: number;
  readonly pinned?: boolean;
};

export type RejectMemoryCandidateInput = {
  readonly candidateId: string;
  readonly reason?: string;
};

export type ListProjectMemoryInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly includeArchived?: boolean;
};

export type ListMemoryItemHistoryInput = {
  readonly projectId: string;
  readonly memoryItemId: string;
};

export type ListMemoryCandidatesInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly status?: MemoryCandidateRow['status'];
};

export type ListMemoryEventsInput = {
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly memoryItemId?: string;
  readonly limit?: number;
};

export type ListActiveMemoryInput = {
  readonly scopeType: MemoryItemRow['scope_type'];
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly sourceFileId?: string;
};

export type ListMemoryItemsForReindexInput = {
  readonly projectId?: string | null;
  readonly limit?: number;
};

export type SupersedeMemoryItemsInput = {
  readonly ids: readonly string[];
  readonly supersededByMemoryItemId: string;
  readonly reviewId: string;
  readonly sessionId: string;
  readonly reason: string;
  readonly supersededInto: string;
};

export type ApproveMemoryCandidateResult = {
  readonly candidate: MemoryCandidateRow;
  readonly memoryItem: MemoryItemRow;
  readonly events: readonly [MemoryEventRow, MemoryEventRow];
};

export type CreateMemoryItemWithEventResult = {
  readonly memoryItem: MemoryItemRow;
  readonly event: MemoryEventRow;
};

export type UpdateMemoryItemWithEventsResult = {
  readonly memoryItem: MemoryItemRow;
  readonly events: readonly MemoryEventRow[];
};

export type SoftDeleteMemoryItemWithEventResult = {
  readonly memoryItem: MemoryItemRow;
  readonly event: MemoryEventRow;
};

export type RejectMemoryCandidateResult = {
  readonly candidate: MemoryCandidateRow;
  readonly event: MemoryEventRow;
};

export type MemoryRepository = {
  createMemoryItem(input: CreateMemoryItemInput): Promise<MemoryItemRow>;
  createMemoryItemWithEvent(
    input: CreateMemoryItemInput,
    event: AddMemoryEventInput,
  ): Promise<CreateMemoryItemWithEventResult>;
  addMemoryEvent(input: AddMemoryEventInput): Promise<MemoryEventRow>;
  createMemoryCandidate(input: CreateMemoryCandidateInput): Promise<MemoryCandidateRow>;
  createMemoryCandidatesFromExtraction(
    inputs: readonly CreateMemoryCandidateInput[],
  ): Promise<CreateMemoryCandidatesFromExtractionResult>;
  listActiveMemory(input: ListActiveMemoryInput): Promise<MemoryItemRow[]>;
  listMemoryItemsForReindex(input?: ListMemoryItemsForReindexInput): Promise<MemoryItemRow[]>;
  listProjectMemoryItemIds(projectId: string): Promise<string[]>;
  getMemoryItem(id: string): Promise<MemoryItemRow | null>;
  listMemoryItemsByIds(ids: readonly string[]): Promise<MemoryItemRow[]>;
  listProjectMemory(input: ListProjectMemoryInput): Promise<MemoryItemRow[]>;
  listMemoryItemHistory(input: ListMemoryItemHistoryInput): Promise<MemoryItemRow[]>;
  supersedeMemoryItems(input: SupersedeMemoryItemsInput): Promise<readonly MemoryItemRow[]>;
  updateMemoryItem(input: UpdateMemoryItemInput): Promise<MemoryItemRow>;
  updateMemoryItemWithEvents(
    input: UpdateMemoryItemInput,
    events: readonly AddMemoryEventInput[],
  ): Promise<UpdateMemoryItemWithEventsResult>;
  softDeleteMemoryItem(id: string): Promise<MemoryItemRow>;
  softDeleteMemoryItemWithEvent(
    id: string,
    event: AddMemoryEventInput,
  ): Promise<SoftDeleteMemoryItemWithEventResult>;
  listCandidates(input: ListMemoryCandidatesInput): Promise<MemoryCandidateRow[]>;
  approveCandidate(input: ApproveMemoryCandidateInput): Promise<ApproveMemoryCandidateResult>;
  rejectCandidate(input: RejectMemoryCandidateInput): Promise<RejectMemoryCandidateResult>;
  // Откат/редактирование хода игрока: pending-кандидаты, извлечённые из ПРЕЖНЕГО текста этого
  // сообщения, устаревают (контент сменился). Одобренные (memory_items) не трогаем — их автор
  // принял явно. Возвращает число удалённых.
  deletePendingCandidatesForSourceMessage(sourceMessageId: string): Promise<number>;
  listEvents(input: ListMemoryEventsInput): Promise<MemoryEventRow[]>;
};

type MemoryScopeInput = {
  readonly scopeType?: MemoryItemRow['scope_type'];
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly sourceFileId?: string | null;
};

function validateMemoryScope(input: MemoryScopeInput): void {
  if (!input.scopeType) {
    throw new Error('Memory scopeType is required.');
  }

  if (input.scopeType === 'user') {
    if (input.projectId || input.sessionId || input.sourceFileId) {
      throw new Error('User memory is global and cannot carry project, session, or file refs.');
    }

    return;
  }

  if (input.scopeType === 'project' && !input.projectId) {
    throw new Error('Project memory scope requires projectId.');
  }

  if (input.scopeType === 'session') {
    if (!input.projectId) {
      throw new Error('Session memory scope requires projectId.');
    }

    if (!input.sessionId) {
      throw new Error('Session memory scope requires sessionId.');
    }
  }

  if (input.scopeType === 'file' && !input.sourceFileId) {
    throw new Error('File memory scope requires sourceFileId.');
  }
}

function validateMemoryWriteScope(input: MemoryScopeInput): void {
  validateMemoryScope(input);

  if (input.scopeType === 'file' && !input.projectId) {
    throw new Error('File memory scope requires projectId.');
  }
}

function validateActiveMemoryReadScope(input: MemoryScopeInput): void {
  if (!input.scopeType) {
    throw new Error('Memory scopeType is required.');
  }

  if (input.sourceFileId && input.scopeType !== 'file') {
    throw new Error('sourceFileId can only be used with file memory scope.');
  }

  if ((input.scopeType === 'file' || input.sourceFileId) && !input.projectId) {
    throw new Error('File memory scope requires projectId.');
  }

  if (input.scopeType === 'user') {
    if (input.projectId || input.sessionId) {
      throw new Error('User memory is global and cannot carry project or session refs.');
    }

    return;
  }

  if (input.scopeType === 'project' && !input.projectId) {
    throw new Error('Project memory scope requires projectId.');
  }

  if (input.scopeType === 'session') {
    if (!input.projectId) {
      throw new Error('Session memory scope requires projectId.');
    }

    if (!input.sessionId) {
      throw new Error('Session memory scope requires sessionId.');
    }
  }
}

function asJsonObject(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return { ...value };
  }

  return {};
}

// Ссылка superseded-строки на новую версию факта (Ф4b): по ней строится lineage истории памяти.
function readSupersededByMemoryItemId(metadata: unknown): string | null {
  const value = asJsonObject(metadata).supersededByMemoryItemId;

  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

// Версии факта по возрастанию ординала хребта (Ф4b); NULL (память не из завершения) — в конец,
// дальше тай-брейк по created_at.
function compareMemoryHistoryByStoryTime(left: MemoryItemRow, right: MemoryItemRow): number {
  const leftOrdinal = left.story_time_ordinal;
  const rightOrdinal = right.story_time_ordinal;

  if (leftOrdinal !== rightOrdinal) {
    if (leftOrdinal === null) {
      return 1;
    }

    if (rightOrdinal === null) {
      return -1;
    }

    return leftOrdinal - rightOrdinal;
  }

  return new Date(left.created_at).getTime() - new Date(right.created_at).getTime();
}

type MemoryDbExecutor = Kysely<InfinityDatabase> | Transaction<InfinityDatabase>;

const notSupersededMemoryPredicate = sql<boolean>`
  metadata_json ->> 'superseded' IS DISTINCT FROM 'true'
`;

function normalizeExtractedCandidateContent(content: string): string {
  return content.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('ru');
}

function extractionKeyForCandidate(
  input: CreateMemoryCandidateInput,
  normalizedContent: string,
  extractor: string,
): string {
  return [
    extractor,
    input.scopeType,
    input.projectId ?? '',
    input.sessionId ?? '',
    input.sourceMessageId ?? '',
    input.sourceFileId ?? '',
    input.sourceType ?? 'message',
    input.type,
    normalizedContent,
  ].join('\u001f');
}

async function lockExtractionCandidateKey(
  executor: MemoryDbExecutor,
  extractionKey: string,
): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(1947337042, hashtext(${extractionKey}))`.execute(executor);
}

function eventPayloadWithMemoryItemId(
  input: AddMemoryEventInput,
  memoryItem: MemoryItemRow,
): unknown {
  if (input.payload !== undefined) {
    return input.payload;
  }

  return { memoryItemId: memoryItem.id };
}

async function insertMemoryItem(
  executor: MemoryDbExecutor,
  input: CreateMemoryItemInput,
): Promise<MemoryItemRow> {
  validateMemoryWriteScope(input);

  const timestamp = nowIso();

  return executor
    .insertInto('memory_items')
    .values({
      id: createId(),
      scope_type: input.scopeType,
      project_id: input.projectId ?? null,
      session_id: input.sessionId ?? null,
      type: input.type,
      status: 'active',
      priority: input.priority ?? 0,
      content: input.content,
      source_type: input.sourceType ?? 'manual',
      source_message_id: input.sourceMessageId ?? null,
      source_file_id: input.sourceFileId ?? null,
      pinned: input.pinned ?? false,
      confidence: input.confidence ?? null,
      metadata_json: jsonb(input.metadata ?? {}),
      // undefined → колонка берёт дефолт БД (мирознаемо); reach задаёт write-side политика.
      reach_json: input.reach === undefined ? undefined : jsonb(input.reach),
      created_at: timestamp,
      updated_at: timestamp,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
}

async function insertMemoryCandidate(
  executor: MemoryDbExecutor,
  input: CreateMemoryCandidateInput,
  metadata: unknown = input.metadata ?? {},
): Promise<MemoryCandidateRow> {
  validateMemoryWriteScope(input);

  const timestamp = nowIso();

  return executor
    .insertInto('memory_candidates')
    .values({
      id: createId(),
      scope_type: input.scopeType,
      project_id: input.projectId ?? null,
      session_id: input.sessionId ?? null,
      type: input.type,
      content: input.content,
      confidence: input.confidence ?? null,
      source_type: input.sourceType ?? 'message',
      source_message_id: input.sourceMessageId ?? null,
      source_file_id: input.sourceFileId ?? null,
      status: 'pending',
      metadata_json: jsonb(metadata),
      // undefined → дефолт БД; reach задаёт write-side политика извлечения (Ф-M2).
      reach_json: input.reach === undefined ? undefined : jsonb(input.reach),
      created_at: timestamp,
      updated_at: timestamp,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
}

async function findExistingExtractedCandidate(
  executor: MemoryDbExecutor,
  input: CreateMemoryCandidateInput,
  normalizedContent: string,
  extractor: string,
): Promise<MemoryCandidateRow | null> {
  const row = await executor
    .selectFrom('memory_candidates')
    .selectAll()
    .where('scope_type', '=', input.scopeType)
    .where(sql<boolean>`project_id IS NOT DISTINCT FROM ${input.projectId ?? null}`)
    .where(sql<boolean>`session_id IS NOT DISTINCT FROM ${input.sessionId ?? null}`)
    .where(sql<boolean>`source_message_id IS NOT DISTINCT FROM ${input.sourceMessageId ?? null}`)
    .where(sql<boolean>`source_file_id IS NOT DISTINCT FROM ${input.sourceFileId ?? null}`)
    .where('source_type', '=', input.sourceType ?? 'message')
    .where('type', '=', input.type)
    .where(
      sql<boolean>`lower(regexp_replace(btrim(content), '[[:space:]]+', ' ', 'g')) = ${normalizedContent}`,
    )
    .where(sql<boolean>`metadata_json ->> 'extractor' = ${extractor}`)
    .orderBy('created_at', 'asc')
    .orderBy('id', 'asc')
    .executeTakeFirst();

  return row ?? null;
}

function updateMemoryItemQuery(executor: MemoryDbExecutor, input: UpdateMemoryItemInput) {
  let query = executor.updateTable('memory_items').set({
    updated_at: nowIso(),
  });

  if (input.type !== undefined) {
    query = query.set({ type: input.type });
  }

  if (input.content !== undefined) {
    query = query.set({ content: input.content });
  }

  if (input.priority !== undefined) {
    query = query.set({ priority: input.priority });
  }

  if (input.pinned !== undefined) {
    query = query.set({ pinned: input.pinned });
  }

  if (input.status !== undefined) {
    query = query.set({ status: input.status });
  }

  if (input.metadata !== undefined) {
    query = query.set({ metadata_json: jsonb(input.metadata) });
  }

  if (input.reach !== undefined) {
    query = query.set({ reach_json: jsonb(input.reach) });
  }

  return query.where('id', '=', input.id).returningAll().executeTakeFirstOrThrow();
}

async function softDeleteMemoryItemQuery(
  executor: MemoryDbExecutor,
  id: string,
): Promise<MemoryItemRow> {
  return executor
    .updateTable('memory_items')
    .set({
      status: 'deleted',
      pinned: false,
      updated_at: nowIso(),
    })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirstOrThrow();
}

async function insertMemoryEvent(
  executor: MemoryDbExecutor,
  input: AddMemoryEventInput,
): Promise<MemoryEventRow> {
  return executor
    .insertInto('memory_events')
    .values({
      id: createId(),
      memory_item_id: input.memoryItemId ?? null,
      project_id: input.projectId ?? null,
      session_id: input.sessionId ?? null,
      event_type: input.eventType,
      payload_json: jsonb(input.payload ?? {}),
      created_at: nowIso(),
    })
    .returningAll()
    .executeTakeFirstOrThrow();
}

export async function supersedeMemoryItemsInExecutor(
  executor: MemoryDbExecutor,
  input: SupersedeMemoryItemsInput,
): Promise<MemoryItemRow[]> {
  const ids = uniqueStrings(input.ids);

  if (ids.length === 0) {
    return [];
  }

  const rows = await executor
    .selectFrom('memory_items')
    .selectAll()
    .where('id', 'in', ids)
    .forUpdate()
    .execute();
  const replacement = await executor
    .selectFrom('memory_items')
    .selectAll()
    .where('id', '=', input.supersededByMemoryItemId)
    .executeTakeFirst();

  if (replacement === undefined) {
    throw new RangeError(
      `Replacement memory item is unavailable for supersession: ${input.supersededByMemoryItemId}.`,
    );
  }

  const rowsById = new Map(rows.map((row) => [row.id, row]));
  const updatedById = new Map<string, MemoryItemRow>();
  const timestamp = nowIso();

  for (const id of ids) {
    const row = rowsById.get(id);

    if (row === undefined) {
      throw new RangeError(`Memory item cannot be superseded: ${id}.`);
    }

    if (!isSameSupersessionScope(row, replacement)) {
      throw new RangeError(`Memory item cannot be superseded outside replacement scope: ${id}.`);
    }
  }

  for (const id of ids) {
    const row = rowsById.get(id)!;

    const metadata = {
      ...asJsonObject(row.metadata_json),
      superseded: true,
      supersededAt: timestamp,
      supersededByMemoryItemId: input.supersededByMemoryItemId,
      supersededByReviewId: input.reviewId,
      supersededInSessionId: input.sessionId,
      supersededReason: input.reason,
      supersededInto: input.supersededInto,
    };
    const updated = await executor
      .updateTable('memory_items')
      .set({
        status: 'active',
        metadata_json: jsonb(metadata),
        updated_at: timestamp,
      })
      .where('id', '=', row.id)
      .returningAll()
      .executeTakeFirstOrThrow();

    await insertMemoryEvent(executor, {
      eventType: 'memory.superseded',
      memoryItemId: row.id,
      projectId: row.project_id,
      sessionId: input.sessionId,
      payload: {
        memoryItemId: row.id,
        supersededByMemoryItemId: input.supersededByMemoryItemId,
        reviewId: input.reviewId,
        sessionId: input.sessionId,
        reason: input.reason,
        supersededInto: input.supersededInto,
      },
    });
    updatedById.set(row.id, updated);
  }

  return ids.flatMap((id) => {
    const row = updatedById.get(id);

    return row === undefined ? [] : [row];
  });
}

function isSameSupersessionScope(row: MemoryItemRow, replacement: MemoryItemRow): boolean {
  return row.project_id === replacement.project_id;
}

function eventForMemoryItem(
  input: AddMemoryEventInput,
  memoryItem: MemoryItemRow,
): AddMemoryEventInput {
  return {
    eventType: input.eventType,
    memoryItemId: input.memoryItemId ?? memoryItem.id,
    projectId: input.projectId ?? memoryItem.project_id,
    sessionId: input.sessionId ?? memoryItem.session_id,
    payload: eventPayloadWithMemoryItemId(input, memoryItem),
  };
}

export function createMemoryRepository(db: Kysely<InfinityDatabase>): MemoryRepository {
  return {
    async createMemoryItem(input) {
      return insertMemoryItem(db, input);
    },

    createMemoryItemWithEvent(input, event) {
      return db.transaction().execute(async (trx) => {
        const memoryItem = await insertMemoryItem(trx, input);
        const createdEvent = await insertMemoryEvent(trx, eventForMemoryItem(event, memoryItem));

        return { memoryItem, event: createdEvent };
      });
    },

    async addMemoryEvent(input) {
      return insertMemoryEvent(db, input);
    },

    async createMemoryCandidate(input) {
      return insertMemoryCandidate(db, input);
    },

    createMemoryCandidatesFromExtraction(inputs) {
      return db.transaction().execute(async (trx) => {
        const candidates: MemoryCandidateRow[] = [];
        let createdCount = 0;
        let reusedCount = 0;

        for (const input of inputs) {
          validateMemoryWriteScope(input);

          const metadata = asJsonObject(input.metadata);
          const extractor =
            typeof metadata.extractor === 'string' ? metadata.extractor : 'unknown-extractor';
          const normalizedContent = normalizeExtractedCandidateContent(input.content);
          const extractionKey = extractionKeyForCandidate(input, normalizedContent, extractor);

          await lockExtractionCandidateKey(trx, extractionKey);

          const existing = await findExistingExtractedCandidate(
            trx,
            input,
            normalizedContent,
            extractor,
          );

          if (existing !== null) {
            candidates.push(existing);
            reusedCount += 1;
            continue;
          }

          const candidate = await insertMemoryCandidate(trx, input, {
            ...metadata,
            normalizedContent,
            extractionKey,
          });

          await insertMemoryEvent(trx, {
            eventType: 'memory.candidate.created',
            projectId: candidate.project_id,
            sessionId: candidate.session_id,
            payload: {
              candidateId: candidate.id,
              extractor,
            },
          });
          candidates.push(candidate);
          createdCount += 1;
        }

        return {
          candidates,
          matchedCount: inputs.length,
          createdCount,
          reusedCount,
        };
      });
    },

    async listActiveMemory(input) {
      validateActiveMemoryReadScope(input);

      let query = db
        .selectFrom('memory_items')
        .selectAll()
        .where('status', '=', 'active')
        .where(notSupersededMemoryPredicate)
        .where('scope_type', '=', input.scopeType);

      if (input.scopeType === 'file') {
        query = query.where(sql<boolean>`EXISTS (
          SELECT 1
          FROM files
          WHERE files.id = memory_items.source_file_id
            AND files.project_id = ${input.projectId}
        )`);
      } else if (input.projectId !== undefined) {
        query = query.where('project_id', '=', input.projectId);
      }

      if (input.sessionId !== undefined) {
        query = query.where('session_id', '=', input.sessionId);
      }

      if (input.sourceFileId !== undefined) {
        query = query.where('source_file_id', '=', input.sourceFileId);
      }

      return query
        .orderBy('pinned', 'desc')
        .orderBy('priority', 'desc')
        .orderBy('updated_at', 'desc')
        .execute();
    },

    listMemoryItemsForReindex(input = {}) {
      let query = db
        .selectFrom('memory_items')
        .selectAll()
        .where('status', '=', 'active')
        .where(notSupersededMemoryPredicate);

      if (input.projectId !== undefined && input.projectId !== null) {
        const projectId = input.projectId;
        query = query.where((eb) =>
          eb.or([
            eb('scope_type', '=', 'user'),
            eb('project_id', '=', projectId),
            sql<boolean>`EXISTS (
              SELECT 1
              FROM files
              WHERE files.id = memory_items.source_file_id
                AND files.project_id = ${projectId}
            )`,
          ]),
        );
      }

      query = query.orderBy('updated_at', 'asc').orderBy('id', 'asc');

      if (input.limit !== undefined) {
        query = query.limit(input.limit);
      }

      return query.execute();
    },

    async listProjectMemoryItemIds(projectId) {
      const rows = await db
        .selectFrom('memory_items')
        .select('id')
        .where((eb) =>
          eb.or([
            eb('project_id', '=', projectId),
            sql<boolean>`EXISTS (
              SELECT 1
              FROM sessions
              WHERE sessions.id = memory_items.session_id
                AND sessions.project_id = ${projectId}
            )`,
            sql<boolean>`EXISTS (
              SELECT 1
              FROM files
              WHERE files.id = memory_items.source_file_id
                AND files.project_id = ${projectId}
            )`,
            sql<boolean>`EXISTS (
              SELECT 1
              FROM messages
              WHERE messages.id = memory_items.source_message_id
                AND messages.project_id = ${projectId}
            )`,
          ]),
        )
        .orderBy('id', 'asc')
        .execute();

      return rows.map((row) => row.id);
    },

    async getMemoryItem(id) {
      const item = await db
        .selectFrom('memory_items')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();

      return item ?? null;
    },

    async listMemoryItemsByIds(ids) {
      if (ids.length === 0) {
        return [];
      }

      return db
        .selectFrom('memory_items')
        .selectAll()
        .where('id', 'in', [...ids])
        .orderBy(sql<number>`array_position(${[...ids]}::text[], id)`)
        .execute();
    },

    listProjectMemory(input) {
      const statuses: MemoryItemRow['status'][] = input.includeArchived
        ? ['active', 'archived']
        : ['active'];

      let query = db
        .selectFrom('memory_items')
        .selectAll()
        .where('status', 'in', statuses)
        .where(notSupersededMemoryPredicate)
        .where((eb) => {
          const scopes = [
            eb('scope_type', '=', 'user'),
            eb.and([eb('scope_type', '=', 'project'), eb('project_id', '=', input.projectId)]),
            eb.and([
              eb('scope_type', '=', 'file'),
              sql<boolean>`EXISTS (
                SELECT 1
                FROM files
                WHERE files.id = memory_items.source_file_id
                  AND files.project_id = ${input.projectId}
              )`,
            ]),
          ];

          if (input.sessionId) {
            scopes.push(
              eb.and([
                eb('scope_type', '=', 'session'),
                eb('project_id', '=', input.projectId),
                eb('session_id', '=', input.sessionId),
              ]),
            );
          }

          return eb.or(scopes);
        });

      query = query
        .orderBy('pinned', 'desc')
        .orderBy('priority', 'desc')
        .orderBy('updated_at', 'desc')
        .orderBy('id', 'desc');

      return query.execute();
    },

    async listMemoryItemHistory(input) {
      // История версий факта (Ф4b): текущее значение живёт в memory_items, прошлые — superseded-цепочка
      // (старая строка остаётся, помечена metadata.supersededByMemoryItemId → новая версия). Собираем
      // весь lineage связной компоненты от заданного факта (по ребру supersededBy в обе стороны), чтобы
      // показать «было→стало» по хребту независимо от точки входа. Память проекта ограничена — один
      // запрос, обход в коде. Возвращаем версии по возрастанию ординала хребта (NULL — в конец).
      const all = await db
        .selectFrom('memory_items')
        .selectAll()
        .where('scope_type', '=', 'project')
        .where('project_id', '=', input.projectId)
        .execute();
      const byId = new Map(all.map((row) => [row.id, row] as const));
      const start = byId.get(input.memoryItemId);

      if (start === undefined) {
        return [];
      }

      const predecessorsByTarget = new Map<string, MemoryItemRow[]>();

      for (const row of all) {
        const supersededBy = readSupersededByMemoryItemId(row.metadata_json);

        if (supersededBy !== null) {
          const list = predecessorsByTarget.get(supersededBy) ?? [];
          list.push(row);
          predecessorsByTarget.set(supersededBy, list);
        }
      }

      const lineage = new Map<string, MemoryItemRow>([[start.id, start]]);
      const queue: string[] = [start.id];

      while (queue.length > 0) {
        const id = queue.shift()!;
        const row = byId.get(id);
        const successorId = row === undefined ? null : readSupersededByMemoryItemId(row.metadata_json);

        if (successorId !== null && byId.has(successorId) && !lineage.has(successorId)) {
          lineage.set(successorId, byId.get(successorId)!);
          queue.push(successorId);
        }

        for (const predecessor of predecessorsByTarget.get(id) ?? []) {
          if (!lineage.has(predecessor.id)) {
            lineage.set(predecessor.id, predecessor);
            queue.push(predecessor.id);
          }
        }
      }

      return [...lineage.values()].sort(compareMemoryHistoryByStoryTime);
    },

    supersedeMemoryItems(input) {
      return db.transaction().execute((trx) => supersedeMemoryItemsInExecutor(trx, input));
    },

    updateMemoryItem(input) {
      return updateMemoryItemQuery(db, input);
    },

    updateMemoryItemWithEvents(input, events) {
      return db.transaction().execute(async (trx) => {
        const memoryItem = await updateMemoryItemQuery(trx, input);
        const insertedEvents: MemoryEventRow[] = [];

        for (const event of events) {
          insertedEvents.push(await insertMemoryEvent(trx, eventForMemoryItem(event, memoryItem)));
        }

        return { memoryItem, events: insertedEvents };
      });
    },

    softDeleteMemoryItem(id) {
      return softDeleteMemoryItemQuery(db, id);
    },

    softDeleteMemoryItemWithEvent(id, event) {
      return db.transaction().execute(async (trx) => {
        const memoryItem = await softDeleteMemoryItemQuery(trx, id);
        const deletedEvent = await insertMemoryEvent(trx, eventForMemoryItem(event, memoryItem));

        return { memoryItem, event: deletedEvent };
      });
    },

    listCandidates(input) {
      let query = db
        .selectFrom('memory_candidates')
        .selectAll()
        .where('project_id', '=', input.projectId)
        .where('status', '=', input.status ?? 'pending');

      if (input.sessionId !== undefined && input.sessionId !== null) {
        const sessionId = input.sessionId;
        query = query.where((eb) =>
          eb.or([eb('session_id', 'is', null), eb('session_id', '=', sessionId)]),
        );
      }

      return query.orderBy('updated_at', 'desc').orderBy('id', 'desc').execute();
    },

    approveCandidate(input) {
      return db.transaction().execute(async (trx) => {
        const candidate = await trx
          .selectFrom('memory_candidates')
          .selectAll()
          .where('id', '=', input.candidateId)
          .where('status', '=', 'pending')
          .forUpdate()
          .executeTakeFirst();

        if (candidate === undefined) {
          throw new RangeError('Кандидат памяти недоступен.');
        }

        validateMemoryWriteScope({
          scopeType: candidate.scope_type,
          projectId: candidate.project_id,
          sessionId: candidate.session_id,
          sourceFileId: candidate.source_file_id,
        });

        const timestamp = nowIso();
        const approvedContent = input.content ?? candidate.content;
        const approvedType = input.type ?? candidate.type;
        const wasEdited = approvedContent !== candidate.content || approvedType !== candidate.type;
        const updatedCandidate = await trx
          .updateTable('memory_candidates')
          .set({
            content: approvedContent,
            type: approvedType,
            status: wasEdited ? 'edited' : 'approved',
            updated_at: timestamp,
          })
          .where('id', '=', candidate.id)
          .returningAll()
          .executeTakeFirstOrThrow();
        const memoryItem = await trx
          .insertInto('memory_items')
          .values({
            id: createId(),
            scope_type: candidate.scope_type,
            project_id: candidate.project_id,
            session_id: candidate.session_id,
            type: approvedType,
            status: 'active',
            priority: input.priority ?? 0,
            content: approvedContent,
            source_type: candidate.source_type,
            source_message_id: candidate.source_message_id,
            source_file_id: candidate.source_file_id,
            pinned: input.pinned ?? false,
            confidence: candidate.confidence,
            metadata_json: candidate.metadata_json,
            // Перенос reach кандидата → memory_item (как и metadata): знание о видимости сохраняется.
            reach_json: candidate.reach_json,
            created_at: timestamp,
            updated_at: timestamp,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        const approvedEvent = await trx
          .insertInto('memory_events')
          .values({
            id: createId(),
            memory_item_id: memoryItem.id,
            project_id: memoryItem.project_id,
            session_id: memoryItem.session_id,
            event_type: 'memory.candidate.approved',
            payload_json: jsonb({
              candidateId: candidate.id,
              edited: wasEdited,
              memoryItemId: memoryItem.id,
            }),
            created_at: timestamp,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        const createdEvent = await trx
          .insertInto('memory_events')
          .values({
            id: createId(),
            memory_item_id: memoryItem.id,
            project_id: memoryItem.project_id,
            session_id: memoryItem.session_id,
            event_type: 'memory.created',
            payload_json: jsonb({
              source: 'candidate',
              candidateId: candidate.id,
              memoryItemId: memoryItem.id,
            }),
            created_at: timestamp,
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        return {
          candidate: updatedCandidate,
          memoryItem,
          events: [approvedEvent, createdEvent],
        };
      });
    },

    rejectCandidate(input) {
      return db.transaction().execute(async (trx) => {
        const candidate = await trx
          .selectFrom('memory_candidates')
          .selectAll()
          .where('id', '=', input.candidateId)
          .where('status', '=', 'pending')
          .forUpdate()
          .executeTakeFirst();

        if (candidate === undefined) {
          throw new RangeError('Кандидат памяти недоступен.');
        }

        const metadata = asJsonObject(candidate.metadata_json);

        if (input.reason !== undefined) {
          metadata.rejectionReason = input.reason;
        }

        const rejected = await trx
          .updateTable('memory_candidates')
          .set({
            status: 'rejected',
            metadata_json: jsonb(metadata),
            updated_at: nowIso(),
          })
          .where('id', '=', candidate.id)
          .returningAll()
          .executeTakeFirstOrThrow();
        const event = await trx
          .insertInto('memory_events')
          .values({
            id: createId(),
            memory_item_id: null,
            project_id: candidate.project_id,
            session_id: candidate.session_id,
            event_type: 'memory.candidate.rejected',
            payload_json: jsonb({ candidateId: candidate.id, reason: input.reason ?? null }),
            created_at: nowIso(),
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        return { candidate: rejected, event };
      });
    },

    async deletePendingCandidatesForSourceMessage(sourceMessageId) {
      const result = await db
        .deleteFrom('memory_candidates')
        .where('source_message_id', '=', sourceMessageId)
        .where('status', '=', 'pending')
        .executeTakeFirst();

      return Number(result.numDeletedRows);
    },

    listEvents(input) {
      let query = db.selectFrom('memory_events').selectAll();

      if (input.projectId !== undefined) {
        query = query.where('project_id', '=', input.projectId);
      }

      if (input.sessionId !== undefined && input.projectId !== undefined) {
        const sessionId = input.sessionId;
        query = query.where((eb) =>
          eb.or([eb('session_id', 'is', null), eb('session_id', '=', sessionId)]),
        );
      } else if (input.sessionId !== undefined) {
        query = query.where('session_id', '=', input.sessionId);
      }

      if (input.memoryItemId !== undefined) {
        query = query.where('memory_item_id', '=', input.memoryItemId);
      }

      return query
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit ?? 50)
        .execute();
    },
  };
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

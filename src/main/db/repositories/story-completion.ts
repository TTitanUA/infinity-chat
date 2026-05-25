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
import type { StoryCodexEventLinkInput, StoryCodexEventWithLinks } from './story-codex';

export type StoryCompletionMemoryPromotionInput = {
  readonly id?: string;
  readonly type: MemoryItemRow['type'];
  readonly content: string;
  readonly priority: number;
  readonly pinned: boolean;
  readonly confidence?: number | null;
  readonly metadata: unknown;
};

export type StoryCompletionEventInput = {
  readonly id?: string;
  readonly summary: string;
  readonly sceneKey?: string | null;
  readonly storyTime?: string | null;
  readonly sourceMessageId?: string | null;
  readonly attributes: unknown;
  readonly entityLinks?: readonly StoryCodexEventLinkInput[];
};

export type ApplyStoryCompletionReviewPersistenceInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly reviewId: string;
  readonly settings: unknown;
  readonly memoryPromotions: readonly StoryCompletionMemoryPromotionInput[];
  readonly storyEvents: readonly StoryCompletionEventInput[];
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

        const memoryItems: MemoryItemRow[] = [];
        const storyEvents: StoryCodexEventWithLinks[] = [];

        for (const promotion of input.memoryPromotions) {
          const memoryItem = await insertMemoryPromotion(trx, input, promotion);
          memoryItems.push(memoryItem);
          await insertMemoryEvent(trx, input, memoryItem);
        }

        for (const eventInput of input.storyEvents) {
          storyEvents.push(await insertStoryEvent(trx, input, eventInput));
        }

        const session = await trx
          .updateTable('sessions')
          .set({
            settings_json: jsonb(input.settings),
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

async function requirePendingCompletionReview(
  db: StoryCompletionExecutor,
  input: Pick<ApplyStoryCompletionReviewPersistenceInput, 'projectId' | 'reviewId' | 'sessionId'>,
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
}

async function insertMemoryPromotion(
  db: StoryCompletionExecutor,
  scope: ApplyStoryCompletionReviewPersistenceInput,
  promotion: StoryCompletionMemoryPromotionInput,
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

async function insertStoryEvent(
  db: StoryCompletionExecutor,
  scope: ApplyStoryCompletionReviewPersistenceInput,
  input: StoryCompletionEventInput,
): Promise<StoryCodexEventWithLinks> {
  const event = await db
    .insertInto('story_events')
    .values({
      id: input.id ?? createId(),
      project_id: scope.projectId,
      session_id: null,
      scene_key: input.sceneKey ?? null,
      story_time: input.storyTime ?? null,
      status: 'canon',
      summary: input.summary,
      source_message_id: input.sourceMessageId ?? null,
      attributes_json: jsonb(input.attributes),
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

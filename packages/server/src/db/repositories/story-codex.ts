import type { Kysely } from 'kysely';
import { createId, nowIso } from '@main/db/ids';
import { jsonb } from '@main/db/json';
import { isPostgresUniqueViolation } from '@main/db/postgres-errors';
import type {
  InfinityDatabase,
  StoryEntityKindRow,
  StoryEntityRow,
  StoryEventEntityRow,
  StoryEventRow,
  StoryRelationRow,
} from '@main/db/schema';
import {
  createNextStoryEntityRefSlug,
  resolveStoryEntityRefSlugSource,
} from '@main/story/story-entity-ref-slugs';

const storyEntityRefSlugUniqueIndex = 'idx_story_entities_project_ref_slug';
const storyEntityRefSlugInsertMaxAttempts = 20;
// Снос entity-visibility: колонка осталась в БД мёртвой (миграций нет), но Kysely требует её на
// INSERT (обычное поле таблицы, не ColumnType с необязательным insert-типом). Значение больше не
// несёт смысла — рантайм нигде это поле не читает. Пишем 'assistant-visible', а не SQL-default
// 'private': все существующие строки — 'assistant-visible', и при гипотетическом откате сноса
// private-новички тихо выпали бы из канона.
const deadStoryEntityVisibility = 'assistant-visible' as const;

export type ListStoryCodexEntitiesInput = {
  readonly projectId: string;
  readonly kindId?: StoryEntityRow['kind_id'];
  readonly includeArchived?: boolean;
};

export type CreateStoryCodexEntityInput = {
  readonly projectId: string;
  readonly kindId: StoryEntityRow['kind_id'];
  readonly label: string;
  readonly summary?: string;
  readonly attributes?: unknown;
  readonly attributeVisibility?: unknown;
};

export type UpdateStoryCodexEntityInput = {
  readonly projectId: string;
  readonly id: string;
  readonly label?: string;
  readonly summary?: string;
  readonly status?: Exclude<StoryEntityRow['status'], 'deleted'>;
  readonly attributes?: unknown;
  readonly attributeVisibility?: unknown;
};

export type ArchiveStoryCodexRecordInput = {
  readonly projectId: string;
  readonly id: string;
};

export type StoryCodexEventLinkInput = {
  readonly entityId: string;
  readonly role: string;
};

export type StoryCodexEventWithLinks = StoryEventRow & {
  readonly entity_links: StoryEventEntityRow[];
};

export type ListStoryCodexEventsInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly includeArchived?: boolean;
};

export type CreateStoryCodexEventInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly sceneKey?: string | null;
  readonly storyTime?: string | null;
  readonly status?: StoryEventRow['status'];
  readonly summary: string;
  readonly sourceMessageId?: string | null;
  readonly attributes?: unknown;
  // Модель знания события (0049): кто знает, что это произошло. undefined → мирознаемо (ручное
  // создание автором), скоуп по свидетелям ставит write-side завершения сцены.
  readonly reachJson?: unknown;
  readonly entityLinks?: readonly StoryCodexEventLinkInput[];
};

export type UpdateStoryCodexEventInput = {
  readonly projectId: string;
  readonly id: string;
  readonly sessionId?: string | null;
  readonly sceneKey?: string | null;
  readonly storyTime?: string | null;
  readonly status?: StoryEventRow['status'];
  readonly summary?: string;
  readonly sourceMessageId?: string | null;
  readonly attributes?: unknown;
  // undefined → колонку НЕ трогаем: чужой (уже суженный) reach не расширяется молча при правке
  // текста события — тот же контракт, что у updateRelation (Ф1 H-A, В1).
  readonly reachJson?: unknown;
  readonly entityLinks?: readonly StoryCodexEventLinkInput[];
};

export type ListStoryCodexRelationsInput = {
  readonly projectId: string;
  readonly includeArchived?: boolean;
};

export type CreateStoryCodexRelationInput = {
  readonly projectId: string;
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
  readonly relationType: string;
  readonly reachJson?: unknown;
  readonly attributes?: unknown;
};

export type UpdateStoryCodexRelationInput = {
  readonly projectId: string;
  readonly id: string;
  readonly relationType?: string;
  readonly reachJson?: unknown;
  readonly status?: Exclude<StoryRelationRow['status'], 'deleted'>;
  readonly attributes?: unknown;
};

export type StoryCodexRepository = {
  listEntityKinds(): Promise<StoryEntityKindRow[]>;
  listEntities(input: ListStoryCodexEntitiesInput): Promise<StoryEntityRow[]>;
  createEntity(input: CreateStoryCodexEntityInput): Promise<StoryEntityRow>;
  updateEntity(input: UpdateStoryCodexEntityInput): Promise<StoryEntityRow>;
  archiveEntity(input: ArchiveStoryCodexRecordInput): Promise<StoryEntityRow>;
  listEvents(input: ListStoryCodexEventsInput): Promise<StoryCodexEventWithLinks[]>;
  createEvent(input: CreateStoryCodexEventInput): Promise<StoryCodexEventWithLinks>;
  updateEvent(input: UpdateStoryCodexEventInput): Promise<StoryCodexEventWithLinks>;
  archiveEvent(input: ArchiveStoryCodexRecordInput): Promise<StoryCodexEventWithLinks>;
  listRelations(input: ListStoryCodexRelationsInput): Promise<StoryRelationRow[]>;
  createRelation(input: CreateStoryCodexRelationInput): Promise<StoryRelationRow>;
  updateRelation(input: UpdateStoryCodexRelationInput): Promise<StoryRelationRow>;
  archiveRelation(input: ArchiveStoryCodexRecordInput): Promise<StoryRelationRow>;
};

export function createStoryCodexRepository(db: Kysely<InfinityDatabase>): StoryCodexRepository {
  return {
    listEntityKinds() {
      return db
        .selectFrom('story_entity_kinds')
        .selectAll()
        .orderBy('label', 'asc')
        .orderBy('id', 'asc')
        .execute();
    },

    listEntities(input) {
      return db
        .selectFrom('story_entities')
        .selectAll()
        .where('project_id', '=', input.projectId)
        .$if(input.kindId !== undefined, (query) => query.where('kind_id', '=', input.kindId!))
        .$if(input.includeArchived !== true, (query) => query.where('status', '=', 'active'))
        .$if(input.includeArchived === true, (query) => query.where('status', '<>', 'deleted'))
        .orderBy('label', 'asc')
        .orderBy('id', 'asc')
        .execute();
    },

    async createEntity(input) {
      for (let attempt = 1; attempt <= storyEntityRefSlugInsertMaxAttempts; attempt += 1) {
        const timestamp = nowIso();
        const existingRefSlugs = await db
          .selectFrom('story_entities')
          .select('ref_slug')
          .where('project_id', '=', input.projectId)
          .where('ref_slug', 'is not', null)
          .execute();
        const refSlug = createNextStoryEntityRefSlug({
          projectId: input.projectId,
          kindId: input.kindId,
          label: resolveStoryEntityRefSlugSource({
            label: input.label,
            attributes: input.attributes,
          }),
          existingSlugs: existingRefSlugs.map((row) => row.ref_slug),
        });

        try {
          return await db
            .insertInto('story_entities')
            .values({
              id: createId(),
              project_id: input.projectId,
              kind_id: input.kindId,
              label: input.label,
              ref_slug: refSlug,
              summary: input.summary ?? '',
              // Легаси-колонка (снос entity-visibility): Kysely типизирует её как required-поле
              // INSERT (не ColumnType), поэтому SQL-default 'private' (миграция 0005) молча не
              // подставится без явного значения — константа здесь мертва смыслово, рантайм её не читает.
              visibility: deadStoryEntityVisibility,
              status: 'active',
              attributes_json: jsonb(input.attributes ?? {}),
              attribute_visibility_json: jsonb(input.attributeVisibility ?? {}),
              created_at: timestamp,
              updated_at: timestamp,
            })
            .returningAll()
            .executeTakeFirstOrThrow();
        } catch (error) {
          if (
            attempt < storyEntityRefSlugInsertMaxAttempts &&
            isPostgresUniqueViolation(error, storyEntityRefSlugUniqueIndex)
          ) {
            continue;
          }

          throw error;
        }
      }

      throw new RangeError('Unable to allocate story entity ref_slug after retries.');
    },

    updateEntity(input) {
      return db
        .updateTable('story_entities')
        .set({
          ...(input.label === undefined ? {} : { label: input.label }),
          ...(input.summary === undefined ? {} : { summary: input.summary }),
          ...(input.status === undefined ? {} : { status: input.status }),
          ...(input.attributes === undefined ? {} : { attributes_json: jsonb(input.attributes) }),
          ...(input.attributeVisibility === undefined
            ? {}
            : { attribute_visibility_json: jsonb(input.attributeVisibility) }),
          updated_at: nowIso(),
        })
        .where('project_id', '=', input.projectId)
        .where('id', '=', input.id)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    archiveEntity(input) {
      return this.updateEntity({ ...input, status: 'archived' });
    },

    async listEvents(input) {
      const baseQuery = db
        .selectFrom('story_events')
        .selectAll()
        .where('project_id', '=', input.projectId);
      const scopedQuery =
        input.sessionId === undefined
          ? baseQuery
          : input.sessionId === null
            ? baseQuery.where('session_id', 'is', null)
            : baseQuery.where('session_id', '=', input.sessionId);
      const events = await scopedQuery
        .$if(input.includeArchived !== true, (query) => query.where('status', '<>', 'archived'))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'asc')
        .execute();

      return attachEventLinks(db, events);
    },

    async createEvent(input) {
      return db.transaction().execute(async (trx) => {
        const event = await trx
          .insertInto('story_events')
          .values({
            id: createId(),
            project_id: input.projectId,
            session_id: input.sessionId ?? null,
            scene_key: input.sceneKey ?? null,
            story_time: input.storyTime ?? null,
            status: input.status ?? 'canon',
            summary: input.summary,
            source_message_id: input.sourceMessageId ?? null,
            attributes_json: jsonb(input.attributes ?? {}),
            reach_json: jsonb(input.reachJson ?? { all: true, holders: [] }),
            created_at: nowIso(),
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        const links = await replaceEventLinks(trx, event.id, input.entityLinks ?? []);

        return { ...event, entity_links: links };
      });
    },

    async updateEvent(input) {
      return db.transaction().execute(async (trx) => {
        const event = await trx
          .updateTable('story_events')
          .set({
            ...(input.sessionId === undefined ? {} : { session_id: input.sessionId }),
            ...(input.sceneKey === undefined ? {} : { scene_key: input.sceneKey }),
            ...(input.storyTime === undefined ? {} : { story_time: input.storyTime }),
            ...(input.status === undefined ? {} : { status: input.status }),
            ...(input.summary === undefined ? {} : { summary: input.summary }),
            ...(input.sourceMessageId === undefined
              ? {}
              : { source_message_id: input.sourceMessageId }),
            ...(input.attributes === undefined ? {} : { attributes_json: jsonb(input.attributes) }),
            ...(input.reachJson === undefined ? {} : { reach_json: jsonb(input.reachJson) }),
          })
          .where('project_id', '=', input.projectId)
          .where('id', '=', input.id)
          .returningAll()
          .executeTakeFirstOrThrow();

        if (input.entityLinks === undefined) {
          return (await attachEventLinks(trx, [event]))[0]!;
        }

        const links = await replaceEventLinks(trx, event.id, input.entityLinks);

        return { ...event, entity_links: links };
      });
    },

    async archiveEvent(input) {
      return this.updateEvent({ ...input, status: 'archived' });
    },

    listRelations(input) {
      return db
        .selectFrom('story_relations')
        .selectAll()
        .where('project_id', '=', input.projectId)
        .$if(input.includeArchived !== true, (query) => query.where('status', '=', 'active'))
        .$if(input.includeArchived === true, (query) => query.where('status', '<>', 'deleted'))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'asc')
        .execute();
    },

    createRelation(input) {
      const timestamp = nowIso();

      return db
        .insertInto('story_relations')
        .values({
          id: createId(),
          project_id: input.projectId,
          source_entity_id: input.sourceEntityId,
          target_entity_id: input.targetEntityId,
          relation_type: input.relationType,
          status: 'active',
          reach_json: jsonb(input.reachJson ?? { all: true, holders: [] }),
          attributes_json: jsonb(input.attributes ?? {}),
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    updateRelation(input) {
      return db
        .updateTable('story_relations')
        .set({
          ...(input.relationType === undefined ? {} : { relation_type: input.relationType }),
          ...(input.reachJson === undefined ? {} : { reach_json: jsonb(input.reachJson) }),
          ...(input.status === undefined ? {} : { status: input.status }),
          ...(input.attributes === undefined ? {} : { attributes_json: jsonb(input.attributes) }),
          updated_at: nowIso(),
        })
        .where('project_id', '=', input.projectId)
        .where('id', '=', input.id)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    archiveRelation(input) {
      return this.updateRelation({ ...input, status: 'archived' });
    },
  };
}

async function attachEventLinks(
  db: Kysely<InfinityDatabase>,
  events: readonly StoryEventRow[],
): Promise<StoryCodexEventWithLinks[]> {
  if (events.length === 0) {
    return [];
  }

  const eventIds = events.map((event) => event.id);
  const links = await db
    .selectFrom('story_event_entities')
    .selectAll()
    .where('event_id', 'in', eventIds)
    .orderBy('role', 'asc')
    .orderBy('entity_id', 'asc')
    .execute();
  const linksByEvent = new Map<string, StoryEventEntityRow[]>();

  for (const link of links) {
    const eventLinks = linksByEvent.get(link.event_id) ?? [];
    eventLinks.push(link);
    linksByEvent.set(link.event_id, eventLinks);
  }

  return events.map((event) => ({
    ...event,
    entity_links: linksByEvent.get(event.id) ?? [],
  }));
}

async function replaceEventLinks(
  db: Kysely<InfinityDatabase>,
  eventId: string,
  links: readonly StoryCodexEventLinkInput[],
): Promise<StoryEventEntityRow[]> {
  await db.deleteFrom('story_event_entities').where('event_id', '=', eventId).execute();

  if (links.length === 0) {
    return [];
  }

  return db
    .insertInto('story_event_entities')
    .values(
      links.map((link) => ({
        event_id: eventId,
        entity_id: link.entityId,
        role: link.role,
      })),
    )
    .returningAll()
    .execute();
}

import type { Kysely } from 'kysely';
import { createId, nowIso } from '@main/db/ids';
import { jsonb } from '@main/db/json';
import { isPostgresUniqueViolation } from '@main/db/postgres-errors';
import type {
  InfinityDatabase,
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

export type CreateStoryEntityInput = {
  readonly projectId: string;
  readonly kindId: StoryEntityRow['kind_id'];
  readonly label: string;
  readonly summary?: string;
  readonly status?: StoryEntityRow['status'];
  readonly attributes?: unknown;
};

export type CreateStoryEventEntityLinkInput = {
  readonly entityId: string;
  readonly role: string;
};

export type CreateStoryEventInput = {
  readonly projectId: string;
  readonly sessionId?: string | null;
  readonly sceneKey?: string | null;
  readonly storyTime?: string | null;
  readonly status?: StoryEventRow['status'];
  readonly summary: string;
  readonly sourceMessageId?: string | null;
  readonly attributes?: unknown;
  readonly entityLinks?: readonly CreateStoryEventEntityLinkInput[];
};

export type StoryEventWithLinks = StoryEventRow & {
  readonly entity_links: StoryEventEntityRow[];
};

export type CreateStoryRelationInput = {
  readonly projectId: string;
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
  readonly relationType: string;
  readonly reachJson?: unknown;
  readonly status?: StoryRelationRow['status'];
  readonly attributes?: unknown;
};

export type StoryEntitiesRepository = {
  create(input: CreateStoryEntityInput): Promise<StoryEntityRow>;
  listByProject(projectId: string): Promise<StoryEntityRow[]>;
};

export type StoryEventsRepository = {
  create(input: CreateStoryEventInput): Promise<StoryEventWithLinks>;
  listByProject(projectId: string): Promise<StoryEventWithLinks[]>;
};

export type StoryRelationsRepository = {
  create(input: CreateStoryRelationInput): Promise<StoryRelationRow>;
  listByProject(projectId: string): Promise<StoryRelationRow[]>;
};

export type StoryRepositories = {
  readonly entities: StoryEntitiesRepository;
  readonly events: StoryEventsRepository;
  readonly relations: StoryRelationsRepository;
};

export function createStoryRepositories(db: Kysely<InfinityDatabase>): StoryRepositories {
  return {
    entities: createStoryEntitiesRepository(db),
    events: createStoryEventsRepository(db),
    relations: createStoryRelationsRepository(db),
  };
}

function createStoryEntitiesRepository(db: Kysely<InfinityDatabase>): StoryEntitiesRepository {
  return {
    async create(input) {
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
              visibility: deadStoryEntityVisibility,
              status: input.status ?? 'active',
              attributes_json: jsonb(input.attributes ?? {}),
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

    listByProject(projectId) {
      return db
        .selectFrom('story_entities')
        .selectAll()
        .where('project_id', '=', projectId)
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .execute();
    },
  };
}

function createStoryEventsRepository(db: Kysely<InfinityDatabase>): StoryEventsRepository {
  return {
    async create(input) {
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
            created_at: nowIso(),
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        const links = input.entityLinks ?? [];

        if (links.length === 0) {
          return {
            ...event,
            entity_links: [],
          };
        }

        const entityLinks = await trx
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

        return {
          ...event,
          entity_links: entityLinks,
        };
      });
    },

    async listByProject(projectId) {
      const events = await db
        .selectFrom('story_events')
        .selectAll()
        .where('project_id', '=', projectId)
        .orderBy('created_at', 'desc')
        .orderBy('id', 'asc')
        .execute();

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
    },
  };
}

function createStoryRelationsRepository(db: Kysely<InfinityDatabase>): StoryRelationsRepository {
  return {
    async create(input) {
      const timestamp = nowIso();

      return db
        .insertInto('story_relations')
        .values({
          id: createId(),
          project_id: input.projectId,
          source_entity_id: input.sourceEntityId,
          target_entity_id: input.targetEntityId,
          relation_type: input.relationType,
          status: input.status ?? 'active',
          reach_json: jsonb(input.reachJson ?? { all: true, holders: [] }),
          attributes_json: jsonb(input.attributes ?? {}),
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    listByProject(projectId) {
      return db
        .selectFrom('story_relations')
        .selectAll()
        .where('project_id', '=', projectId)
        .orderBy('created_at', 'desc')
        .orderBy('id', 'asc')
        .execute();
    },
  };
}

import { sql, type Kysely } from 'kysely';
import {
  storyCharacterAgentConfigSchema,
  storyCharacterAgentIntentSchema,
  storyInitiativeScaleSchema,
  storyVoiceScaleSchema,
  type StoryCharacterAgentConfig,
  type StoryCharacterAgentIntent,
  type StoryInitiativeScale,
  type StoryVoiceScale,
} from '@shared/story-character-agents';
import { createId, nowIso } from '../ids';
import { decodeJson, jsonb } from '../json';
import type {
  InfinityDatabase,
  JsonValue,
  StoryCharacterAgentRow,
  StoryCharacterAgentRunRow,
} from '../schema';

export type UpsertStoryCharacterAgentConfigInput = {
  readonly projectId: string;
  readonly entityId: string;
  readonly config: Partial<StoryCharacterAgentConfig>;
};

export type ListEnabledStoryCharacterAgentsInput = {
  readonly projectId: string;
  readonly entityIds: readonly string[];
};

export type CreateStoryCharacterAgentRunInput = {
  readonly turnRunId: string;
  readonly projectId: string;
  readonly sessionId: string;
  readonly agentId: string;
  readonly entityId: string;
  readonly userMessageId: string;
  readonly narratorAssistantMessageId: string | null;
  readonly status: StoryCharacterAgentRunRow['status'];
  readonly sanitizedIntent: StoryCharacterAgentIntent;
  readonly trace: unknown;
  readonly error: unknown;
};

export type AttachNarratorAssistantMessageInput = {
  readonly runIds: readonly string[];
  readonly narratorAssistantMessageId: string;
};

export type StoryCharacterAgentListRow = {
  readonly id: string | null;
  readonly project_id: string;
  readonly entity_id: string;
  readonly ref_slug: string;
  readonly character_name: string;
  readonly character_summary: string;
  readonly enabled: boolean;
  readonly display_name: string;
  readonly public_persona: string;
  readonly private_notes: string;
  readonly goals_json: JsonValue;
  readonly boundaries_json: JsonValue;
  readonly initiative: StoryInitiativeScale;
  readonly voice: StoryVoiceScale;
  readonly created_at: StoryCharacterAgentRow['created_at'] | null;
  readonly updated_at: StoryCharacterAgentRow['updated_at'] | null;
};

export type StoryCharacterAgentsRepository = {
  upsertConfig(input: UpsertStoryCharacterAgentConfigInput): Promise<StoryCharacterAgentRow>;
  listByProject(projectId: string): Promise<StoryCharacterAgentListRow[]>;
  listEnabledByEntityIds(
    input: ListEnabledStoryCharacterAgentsInput,
  ): Promise<StoryCharacterAgentRow[]>;
  createRun(input: CreateStoryCharacterAgentRunInput): Promise<StoryCharacterAgentRunRow>;
  attachNarratorAssistantMessage(
    input: AttachNarratorAssistantMessageInput,
  ): Promise<StoryCharacterAgentRunRow[]>;
  listRunsForAssistantMessage(assistantMessageId: string): Promise<StoryCharacterAgentRunRow[]>;
};

const AGENT_COLUMNS = [
  'id',
  'project_id',
  'entity_id',
  'enabled',
  'display_name',
  'public_persona',
  'private_notes',
  'goals_json',
  'boundaries_json',
  'settings_json',
  'created_at',
  'updated_at',
] as const;

const RUN_COLUMNS = [
  'id',
  'turn_run_id',
  'project_id',
  'session_id',
  'agent_id',
  'entity_id',
  'user_message_id',
  'narrator_assistant_message_id',
  'status',
  'sanitized_intent_json',
  'trace_json',
  'error_json',
  'created_at',
] as const;

export function createStoryCharacterAgentsRepository(
  db: Kysely<InfinityDatabase>,
): StoryCharacterAgentsRepository {
  return {
    async upsertConfig(input) {
      await requireProjectCharacterEntity(db, input);
      const config = storyCharacterAgentConfigSchema.parse(input.config);
      const timestamp = nowIso();

      const row = await db
        .insertInto('story_character_agents')
        .values({
          id: createId(),
          project_id: input.projectId,
          entity_id: input.entityId,
          enabled: config.enabled,
          display_name: config.displayName,
          public_persona: config.publicPersona,
          private_notes: config.privateNotes,
          goals_json: jsonb(config.goals),
          boundaries_json: jsonb(config.boundaries),
          settings_json: jsonb({ initiative: config.initiative, voice: config.voice }),
          created_at: timestamp,
          updated_at: timestamp,
        })
        .onConflict((oc) =>
          oc.column('entity_id').doUpdateSet({
            enabled: config.enabled,
            display_name: config.displayName,
            public_persona: config.publicPersona,
            private_notes: config.privateNotes,
            goals_json: jsonb(config.goals),
            boundaries_json: jsonb(config.boundaries),
            settings_json: jsonb({ initiative: config.initiative, voice: config.voice }),
            updated_at: timestamp,
          }),
        )
        .returning(AGENT_COLUMNS)
        .executeTakeFirstOrThrow();

      return toAgentRow(row);
    },

    async listByProject(projectId) {
      const rows = await db
        .selectFrom('story_entities')
        .leftJoin('story_character_agents', (join) =>
          join
            .onRef('story_character_agents.entity_id', '=', 'story_entities.id')
            .onRef('story_character_agents.project_id', '=', 'story_entities.project_id'),
        )
        .select([
          'story_character_agents.id as id',
          'story_entities.project_id as project_id',
          'story_entities.id as entity_id',
          'story_entities.ref_slug as ref_slug',
          'story_entities.label as character_name',
          'story_entities.summary as character_summary',
          sql<boolean>`COALESCE(story_character_agents.enabled, false)`.as('enabled'),
          sql<string>`COALESCE(story_character_agents.display_name, story_entities.label)`.as(
            'display_name',
          ),
          sql<string>`COALESCE(story_character_agents.public_persona, '')`.as('public_persona'),
          sql<string>`COALESCE(story_character_agents.private_notes, '')`.as('private_notes'),
          sql<JsonValue>`COALESCE(story_character_agents.goals_json, '[]'::jsonb)`.as('goals_json'),
          sql<JsonValue>`COALESCE(story_character_agents.boundaries_json, '[]'::jsonb)`.as(
            'boundaries_json',
          ),
          sql<JsonValue>`COALESCE(story_character_agents.settings_json, '{}'::jsonb)`.as(
            'settings_json',
          ),
          'story_character_agents.created_at as created_at',
          'story_character_agents.updated_at as updated_at',
        ])
        .where('story_entities.project_id', '=', projectId)
        .where('story_entities.kind_id', '=', 'character')
        .where('story_entities.status', '<>', 'deleted')
        .orderBy('story_entities.label', 'asc')
        .orderBy('story_entities.id', 'asc')
        .execute();

      return rows.map((row) => ({
        id: row.id,
        project_id: row.project_id,
        entity_id: row.entity_id,
        ref_slug: row.ref_slug,
        character_name: row.character_name,
        character_summary: row.character_summary,
        enabled: row.enabled,
        display_name: row.display_name,
        public_persona: row.public_persona,
        private_notes: row.private_notes,
        goals_json: decodeJson<JsonValue>(row.goals_json),
        boundaries_json: decodeJson<JsonValue>(row.boundaries_json),
        initiative: readStoryInitiativeFromSettings(row.settings_json),
        voice: readStoryVoiceFromSettings(row.settings_json),
        created_at: row.created_at,
        updated_at: row.updated_at,
      }));
    },

    async listEnabledByEntityIds(input) {
      const entityIds = [...new Set(input.entityIds)];

      if (entityIds.length === 0) {
        return [];
      }

      const rows = await db
        .selectFrom('story_character_agents')
        .innerJoin('story_entities', 'story_entities.id', 'story_character_agents.entity_id')
        .select(AGENT_COLUMNS.map((column) => `story_character_agents.${column}` as const))
        .where('story_character_agents.project_id', '=', input.projectId)
        .where('story_character_agents.entity_id', 'in', entityIds)
        .where('story_character_agents.enabled', '=', true)
        .where('story_entities.project_id', '=', input.projectId)
        .where('story_entities.kind_id', '=', 'character')
        .where('story_entities.status', '<>', 'deleted')
        .orderBy('story_character_agents.created_at', 'asc')
        .orderBy('story_character_agents.id', 'asc')
        .execute();

      return rows.map(toAgentRow);
    },

    async createRun(input) {
      const sanitizedIntent = storyCharacterAgentIntentSchema.parse(input.sanitizedIntent);
      const row = await db
        .insertInto('story_character_agent_runs')
        .values({
          id: createId(),
          turn_run_id: input.turnRunId,
          project_id: input.projectId,
          session_id: input.sessionId,
          agent_id: input.agentId,
          entity_id: input.entityId,
          user_message_id: input.userMessageId,
          narrator_assistant_message_id: input.narratorAssistantMessageId,
          status: input.status,
          sanitized_intent_json: jsonb(sanitizedIntent),
          trace_json: jsonb(input.trace),
          error_json: input.error === null ? null : jsonb(input.error),
          created_at: nowIso(),
        })
        .returning(RUN_COLUMNS)
        .executeTakeFirstOrThrow();

      return toRunRow(row);
    },

    async attachNarratorAssistantMessage(input) {
      if (input.runIds.length === 0) {
        return [];
      }

      const rows = await db
        .updateTable('story_character_agent_runs')
        .set({ narrator_assistant_message_id: input.narratorAssistantMessageId })
        .where('id', 'in', [...new Set(input.runIds)])
        .returning(RUN_COLUMNS)
        .execute();

      return rows.map(toRunRow);
    },

    async listRunsForAssistantMessage(assistantMessageId) {
      const rows = await db
        .selectFrom('story_character_agent_runs')
        .select(RUN_COLUMNS)
        .where('narrator_assistant_message_id', '=', assistantMessageId)
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .execute();

      return rows.map(toRunRow);
    },
  };
}

async function requireProjectCharacterEntity(
  db: Kysely<InfinityDatabase>,
  input: { readonly projectId: string; readonly entityId: string },
): Promise<void> {
  const row = await db
    .selectFrom('story_entities')
    .select('id')
    .where('id', '=', input.entityId)
    .where('project_id', '=', input.projectId)
    .where('kind_id', '=', 'character')
    .where('status', '<>', 'deleted')
    .executeTakeFirst();

  if (row === undefined) {
    throw new RangeError('Story character agent must be linked to an active character entity.');
  }
}

export function readStoryInitiativeFromSettings(settings: unknown): StoryInitiativeScale {
  if (typeof settings === 'object' && settings !== null && !Array.isArray(settings)) {
    const parsed = storyInitiativeScaleSchema.safeParse(
      (settings as { readonly initiative?: unknown }).initiative,
    );

    if (parsed.success) {
      return parsed.data;
    }
  }

  return 'med';
}

export function readStoryVoiceFromSettings(settings: unknown): StoryVoiceScale {
  if (typeof settings === 'object' && settings !== null && !Array.isArray(settings)) {
    const parsed = storyVoiceScaleSchema.safeParse(
      (settings as { readonly voice?: unknown }).voice,
    );

    if (parsed.success) {
      return parsed.data;
    }
  }

  return 'natural';
}

function toAgentRow(row: StoryCharacterAgentRow): StoryCharacterAgentRow {
  return {
    ...row,
    goals_json: decodeJson<JsonValue>(row.goals_json),
    boundaries_json: decodeJson<JsonValue>(row.boundaries_json),
    settings_json: decodeJson<JsonValue>(row.settings_json),
  };
}

function toRunRow(row: StoryCharacterAgentRunRow): StoryCharacterAgentRunRow {
  return {
    ...row,
    sanitized_intent_json: decodeJson<JsonValue>(row.sanitized_intent_json),
    trace_json: decodeJson<JsonValue>(row.trace_json),
    error_json: row.error_json === null ? null : decodeJson<JsonValue>(row.error_json),
  };
}

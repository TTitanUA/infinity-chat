import { decodeJson } from '@main/db/json';
import type { Repositories, StoryCharacterAgentListRow } from '@main/db/repositories';
import type { TimestampValue } from '@main/db/schema';
import { ipcContracts, type IpcRequest, type IpcResponse, type JsonValue } from '@shared/ipc';
import { storyCharacterAgentConfigSchema } from '@shared/story-character-agents';

export type StoryCharacterAgentsService = {
  listCharacterAgents(
    input: IpcRequest<'storyCharacterAgents:list'>,
  ): Promise<IpcResponse<'storyCharacterAgents:list'>>;
  updateCharacterAgent(
    input: IpcRequest<'storyCharacterAgents:update'>,
  ): Promise<IpcResponse<'storyCharacterAgents:update'>>;
};

export function createStoryCharacterAgentsService(
  repositories: Repositories,
): StoryCharacterAgentsService {
  return {
    async listCharacterAgents(input) {
      const parsed = ipcContracts['storyCharacterAgents:list'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return (await repositories.storyCharacterAgents.listByProject(parsed.projectId)).map(
        mapAgentListRow,
      );
    },

    async updateCharacterAgent(input) {
      const parsed = ipcContracts['storyCharacterAgents:update'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);
      const config = storyCharacterAgentConfigSchema.parse(parsed.config);

      await repositories.storyCharacterAgents.upsertConfig({
        projectId: parsed.projectId,
        entityId: parsed.entityId,
        config,
      });

      const row = (await repositories.storyCharacterAgents.listByProject(parsed.projectId)).find(
        (agent) => agent.entity_id === parsed.entityId,
      );

      if (row === undefined || row.id === null) {
        throw new RangeError('Story character agent configuration is unavailable.');
      }

      return mapAgentConfigRow(row);
    },
  };
}

async function requireStoryProject(repositories: Repositories, projectId: string): Promise<void> {
  const project = await repositories.projects.getProject(projectId);

  if (!project) {
    throw new RangeError('Проект недоступен.');
  }

  if (project.type !== 'interactive-story') {
    throw new RangeError('Проект не является интерактивной историей.');
  }
}

function mapAgentListRow(
  row: StoryCharacterAgentListRow,
): IpcResponse<'storyCharacterAgents:list'>[number] {
  if (row.ref_slug.trim().length === 0) {
    throw new RangeError(`Story character entity is missing ref_slug: ${row.entity_id}.`);
  }

  const goals = parseStringList(row.goals_json);
  const boundaries = parseStringList(row.boundaries_json);

  return {
    id: row.id,
    projectId: row.project_id,
    entityId: row.entity_id,
    refSlug: row.ref_slug,
    characterName: row.character_name,
    characterSummary: row.character_summary,
    enabled: row.enabled,
    displayName: row.display_name || row.character_name,
    initiative: row.initiative,
    voice: row.voice,
    goals,
    boundaries,
    createdAt: row.created_at === null ? null : timestampToIso(row.created_at),
    updatedAt: row.updated_at === null ? null : timestampToIso(row.updated_at),
  };
}

// Public list item and full config DTO are now identical — no private channel left to redact.
function mapAgentConfigRow(
  row: StoryCharacterAgentListRow,
): IpcResponse<'storyCharacterAgents:update'> {
  return mapAgentListRow(row);
}

function parseStringList(value: JsonValue): string[] {
  const decoded = decodeJson<unknown>(value);

  if (!Array.isArray(decoded)) {
    return [];
  }

  return decoded.filter((entry): entry is string => typeof entry === 'string');
}

function timestampToIso(value: TimestampValue): string {
  if (value instanceof Date) {
    return value.toISOString();
  }

  return new Date(value).toISOString();
}

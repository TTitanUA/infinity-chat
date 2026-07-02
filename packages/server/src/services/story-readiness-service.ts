import { decodeJson } from '@main/db/json';
import type { Repositories, StoryCharacterAgentListRow } from '@main/db/repositories';
import { mapStoryCodexEntity } from '@main/story/story-codex-dtos';
import {
  buildStoryReadinessChecklist,
  parseStoryReadinessSceneSettings,
  type StoryReadinessSceneSession,
} from '@main/story/story-readiness-checklist';
import { ipcContracts, type IpcRequest, type IpcResponse, type JsonValue } from '@shared/ipc';
import { storyProjectDraftSettingsSchema } from '@shared/story-settings';

export type StoryReadinessService = {
  getChecklist(
    input: IpcRequest<'storyReadiness:getChecklist'>,
  ): Promise<IpcResponse<'storyReadiness:getChecklist'>>;
};

export function createStoryReadinessService(repositories: Repositories): StoryReadinessService {
  return {
    async getChecklist(input) {
      const parsed = ipcContracts['storyReadiness:getChecklist'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);

      if (!project) {
        throw new RangeError('Проект недоступен.');
      }

      if (project.type !== 'interactive-story') {
        throw new RangeError('Проект не является интерактивной историей.');
      }

      const [sessions, entityRows, agentRows] = await Promise.all([
        repositories.sessions.listSessions(parsed.projectId),
        repositories.storyCodex.listEntities({ projectId: parsed.projectId }),
        repositories.storyCharacterAgents.listByProject(parsed.projectId),
      ]);

      const draftMarkdown = readDraftMarkdown(project.settings_json);
      const sceneSessions = collectStoryReadinessSceneSessions(sessions);
      const entities = entityRows.map(mapStoryCodexEntity);
      const agents = agentRows.filter(isSavedAgent).map(mapAgentListRow);

      const items = buildStoryReadinessChecklist({
        draftMarkdown,
        sceneSessions,
        entities,
        agents,
      });

      return { items };
    },
  };
}

function readDraftMarkdown(settingsJson: JsonValue): string {
  const settings = decodeJson<unknown>(settingsJson);
  const storySettings =
    isRecord(settings) && isRecord(settings.story) ? settings.story : {};
  const parsed = storyProjectDraftSettingsSchema.safeParse(storySettings);

  return parsed.success ? parsed.data.draftMarkdown : '';
}

function collectStoryReadinessSceneSessions(
  sessions: readonly { readonly id: string; readonly title: string; readonly settings_json: JsonValue }[],
): StoryReadinessSceneSession[] {
  const sceneSessions: StoryReadinessSceneSession[] = [];

  for (const session of sessions) {
    const settings = decodeJson<unknown>(session.settings_json);
    const storySettings = isRecord(settings) ? settings.story : undefined;
    const story = parseStoryReadinessSceneSettings(storySettings);

    if (story === null) {
      continue;
    }

    sceneSessions.push({ id: session.id, title: session.title, story });
  }

  return sceneSessions;
}

// Черновик агента (id === null, ни разу не сохранённый) не в счёт — «включён» подразумевает
// сохранённую конфигурацию, а не дефолтную заглушку строки story_entities без агента.
function isSavedAgent(row: StoryCharacterAgentListRow): boolean {
  return row.id !== null;
}

function mapAgentListRow(row: StoryCharacterAgentListRow): {
  readonly entityId: string;
  readonly enabled: boolean;
  readonly displayName: string;
  readonly goals: string[];
} {
  return {
    entityId: row.entity_id,
    enabled: row.enabled,
    displayName: row.display_name || row.character_name,
    goals: parseStringList(row.goals_json),
  };
}

function parseStringList(value: JsonValue): string[] {
  const decoded = decodeJson<unknown>(value);

  if (!Array.isArray(decoded)) {
    return [];
  }

  return decoded.filter((entry): entry is string => typeof entry === 'string');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

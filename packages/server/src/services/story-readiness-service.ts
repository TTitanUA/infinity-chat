import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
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

      const [sessions, entityRows] = await Promise.all([
        repositories.sessions.listSessions(parsed.projectId),
        repositories.storyCodex.listEntities({ projectId: parsed.projectId }),
      ]);

      const draftMarkdown = readDraftMarkdown(project.settings_json);
      const sceneSessions = collectStoryReadinessSceneSessions(sessions);
      const entities = entityRows.map(mapStoryCodexEntity);

      const items = buildStoryReadinessChecklist({
        draftMarkdown,
        sceneSessions,
        entities,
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

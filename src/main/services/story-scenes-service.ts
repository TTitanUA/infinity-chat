import { decodeJson } from '@main/db/json';
import type { ProjectRow, SessionRow } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { mergeSessionStorySettings } from '@main/projects/session-configuration';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import {
  confirmedStoryScenePreparationSchema,
  createDefaultStorySceneSettings,
  storySceneSessionSettingsSchema,
  type StoryScenePreparation,
  type StorySceneSessionSettings,
} from '@shared/story-settings';
import { mapSession } from './mappers';

export type StoryScenesService = {
  create(input: IpcRequest<'storyScenes:create'>): Promise<IpcResponse<'storyScenes:create'>>;
  updatePreparation(
    input: IpcRequest<'storyScenes:updatePreparation'>,
  ): Promise<IpcResponse<'storyScenes:updatePreparation'>>;
  confirmPreparation(
    input: IpcRequest<'storyScenes:confirmPreparation'>,
  ): Promise<IpcResponse<'storyScenes:confirmPreparation'>>;
};

export function createStoryScenesService(repositories: Repositories): StoryScenesService {
  return {
    async create(input) {
      const parsed = ipcContracts['storyScenes:create'].input.parse(input);
      const project = await loadStoryProject(repositories, parsed.projectId);
      const storySettings = createSceneSettings(parsed.preparation);

      if (parsed.preparation !== undefined) {
        await validatePreparationReferences(repositories, project.id, parsed.preparation);
      }

      return mapSession(
        await repositories.sessions.createSession({
          projectId: project.id,
          title: parsed.title,
          settings: {
            story: storySettings,
          },
        }),
      );
    },

    async updatePreparation(input) {
      const parsed = ipcContracts['storyScenes:updatePreparation'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      const project = await loadStoryProject(repositories, session.project_id);

      requireStorySceneSession(session);
      await validatePreparationReferences(repositories, project.id, parsed.preparation);

      const storySettings = storySceneSessionSettingsSchema.parse({
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
        sceneSetup: parsed.preparation,
      });

      return mapSession(
        await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, storySettings),
        }),
      );
    },

    async confirmPreparation(input) {
      const parsed = ipcContracts['storyScenes:confirmPreparation'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);

      const project = await loadStoryProject(repositories, session.project_id);
      requireStorySceneSession(session);

      const preparation = confirmedStoryScenePreparationSchema.parse(
        readExistingSceneSetup(session),
      );
      await validatePreparationReferences(repositories, project.id, preparation);

      const confirmedAt = new Date().toISOString();
      const storySettings = storySceneSessionSettingsSchema.parse({
        sessionKind: 'scene',
        phase: 'ready',
        preparationRequired: false,
        sceneSetup: {
          ...preparation,
          confirmed: true,
          confirmedAt,
        },
        readyAt: confirmedAt,
      });

      return mapSession(
        await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, storySettings),
        }),
      );
    },
  };
}

function createSceneSettings(preparation?: StoryScenePreparation): StorySceneSessionSettings {
  return storySceneSessionSettingsSchema.parse({
    ...createDefaultStorySceneSettings(),
    ...(preparation === undefined ? {} : { sceneSetup: preparation }),
  });
}

async function loadSession(repositories: Repositories, sessionId: string): Promise<SessionRow> {
  const session = await repositories.sessions.getSession(sessionId);

  if (!session) {
    throw new RangeError('Сессия недоступна.');
  }

  return session;
}

async function loadStoryProject(
  repositories: Repositories,
  projectId: string,
): Promise<ProjectRow> {
  const project = await repositories.projects.getProject(projectId);

  if (!project) {
    throw new RangeError('Проект недоступен.');
  }

  if (project.type !== 'interactive-story') {
    throw new RangeError('Проект не является интерактивной историей.');
  }

  return project;
}

function readExistingSceneSetup(session: SessionRow): unknown {
  const settings = decodeJson<unknown>(session.settings_json);

  if (!isRecord(settings) || !isRecord(settings.story)) {
    return undefined;
  }

  return settings.story.sceneSetup;
}

function requireStorySceneSession(session: SessionRow): StorySceneSessionSettings {
  const settings = decodeJson<unknown>(session.settings_json);

  if (!isRecord(settings) || !isRecord(settings.story)) {
    throw new RangeError('Сессия не является сценой истории.');
  }

  const parsed = storySceneSessionSettingsSchema.safeParse(settings.story);

  if (!parsed.success) {
    throw new RangeError('Сессия не является сценой истории.');
  }

  return parsed.data;
}

async function validatePreparationReferences(
  repositories: Repositories,
  projectId: string,
  preparation: StoryScenePreparation,
): Promise<void> {
  const { references } = preparation;

  if (references.storyEntityIds.length > 0 || references.storyEventIds.length > 0) {
    throw new RangeError('Story entity and event references are not supported yet.');
  }

  for (const fileId of references.fileIds) {
    const file = await repositories.files.getFile(fileId);

    if (!file || file.project_id !== projectId) {
      throw new RangeError('Файл сцены недоступен.');
    }
  }

  for (const memoryItemId of references.memoryItemIds) {
    const memoryItem = await repositories.memory.getMemoryItem(memoryItemId);

    if (!memoryItem || memoryItem.project_id !== projectId || memoryItem.status !== 'active') {
      throw new RangeError('Запись памяти сцены недоступна.');
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

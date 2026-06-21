import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapProjectAiChatSettings } from './mappers';

export type ProjectAiChatSettingsService = {
  getSettings(
    input: IpcRequest<'projectAiChats:getSettings'>,
  ): Promise<IpcResponse<'projectAiChats:getSettings'>>;
  updateSettings(
    input: IpcRequest<'projectAiChats:updateSettings'>,
  ): Promise<IpcResponse<'projectAiChats:updateSettings'>>;
  listSettings(
    input: IpcRequest<'projectAiChats:listSettings'>,
  ): Promise<IpcResponse<'projectAiChats:listSettings'>>;
  deleteSettings(
    input: IpcRequest<'projectAiChats:deleteSettings'>,
  ): Promise<IpcResponse<'projectAiChats:deleteSettings'>>;
};

export function createProjectAiChatSettingsService(
  repositories: Repositories,
): ProjectAiChatSettingsService {
  return {
    async getSettings(input) {
      const parsed = ipcContracts['projectAiChats:getSettings'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);

      if (!project) {
        throw new RangeError('Проект недоступен.');
      }

      const existing = await repositories.projectAiChatSettings.getSettings(parsed);

      if (existing !== null) {
        return mapProjectAiChatSettings(existing);
      }

      return mapProjectAiChatSettings(
        await repositories.projectAiChatSettings.upsertSettings({
          projectId: project.id,
          chatKey: parsed.chatKey,
          providerId: project.provider_id,
          chatModelId: project.provider_id === null ? null : project.chat_model_id,
          temperature: 0.7,
          topP: 1,
          settings: {},
        }),
      );
    },

    async updateSettings(input) {
      const parsed = ipcContracts['projectAiChats:updateSettings'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);

      if (!project) {
        throw new RangeError('Проект недоступен.');
      }

      await validateChatRuntimeSelection(repositories, {
        providerId: parsed.providerId,
        chatModelId: parsed.chatModelId,
      });

      return mapProjectAiChatSettings(
        await repositories.projectAiChatSettings.upsertSettings({
          projectId: project.id,
          chatKey: parsed.chatKey,
          providerId: parsed.providerId,
          chatModelId: parsed.chatModelId,
          temperature: parsed.temperature,
          topP: parsed.topP,
          settings: parsed.settings,
        }),
      );
    },

    async listSettings(input) {
      const parsed = ipcContracts['projectAiChats:listSettings'].input.parse(input);
      const rows = await repositories.projectAiChatSettings.listSettings({
        projectId: parsed.projectId,
      });

      return rows.map(mapProjectAiChatSettings);
    },

    async deleteSettings(input) {
      const parsed = ipcContracts['projectAiChats:deleteSettings'].input.parse(input);

      return { deleted: await repositories.projectAiChatSettings.deleteSettings(parsed) };
    },
  };
}

async function validateChatRuntimeSelection(
  repositories: Repositories,
  input: {
    readonly providerId: string | null;
    readonly chatModelId: string | null;
  },
): Promise<void> {
  if (input.providerId === null) {
    if (input.chatModelId !== null) {
      throw new RangeError('Сначала выберите провайдера.');
    }

    return;
  }

  const provider = await repositories.providers.getProvider(input.providerId);

  if (!provider || !isDbTrue(provider.enabled)) {
    throw new RangeError('Выбранный провайдер недоступен.');
  }

  if (input.chatModelId === null) {
    return;
  }

  const chatModel = await repositories.providers.getModel(input.chatModelId);

  if (
    chatModel === null ||
    chatModel.provider_id !== provider.id ||
    chatModel.model_type !== 'chat'
  ) {
    throw new RangeError('Выбранная модель чата недоступна для этого провайдера.');
  }
}

function isDbTrue(value: unknown): boolean {
  return value === true || value === 1;
}

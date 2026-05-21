import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';

const DEFAULT_MODELS_KEY = 'defaultModels';

type DefaultModelSelection = IpcResponse<'models:getDefaultSelection'>;

const EMPTY_SELECTION: DefaultModelSelection = {
  providerId: null,
  chatModelId: null,
  embeddingModelId: null,
};

export type ModelSelectionService = {
  getDefaultSelection(): Promise<IpcResponse<'models:getDefaultSelection'>>;
  setDefaultSelection(
    input: IpcRequest<'models:setDefaultSelection'>,
  ): Promise<IpcResponse<'models:setDefaultSelection'>>;
};

export function createModelSelectionService(repositories: Repositories): ModelSelectionService {
  return {
    async getDefaultSelection() {
      const stored = await repositories.appSettings.get<unknown>(DEFAULT_MODELS_KEY);

      if (stored === null) {
        return EMPTY_SELECTION;
      }

      return ipcContracts['models:getDefaultSelection'].output.parse(stored);
    },

    async setDefaultSelection(input) {
      const parsed = ipcContracts['models:setDefaultSelection'].input.parse(input);
      await validateDefaultSelection(repositories, parsed);
      await repositories.appSettings.set(DEFAULT_MODELS_KEY, parsed);

      return parsed;
    },
  };
}

async function validateDefaultSelection(
  repositories: Repositories,
  selection: DefaultModelSelection,
): Promise<void> {
  if (selection.providerId === null) {
    if (selection.chatModelId !== null || selection.embeddingModelId !== null) {
      throw new RangeError('Сначала выберите провайдера.');
    }

    return;
  }

  const provider = await repositories.providers.getProvider(selection.providerId);

  if (!provider || !isDbTrue(provider.enabled)) {
    throw new RangeError('Выбранный провайдер недоступен.');
  }

  const models = await repositories.providers.listModels(selection.providerId);

  if (selection.chatModelId !== null) {
    const chatModel = models.find((model) => model.id === selection.chatModelId);

    if (!chatModel || chatModel.model_type !== 'chat') {
      throw new RangeError('Выбранная модель чата недоступна для этого провайдера.');
    }
  }

  if (selection.embeddingModelId !== null) {
    const embeddingModel = models.find((model) => model.id === selection.embeddingModelId);

    if (
      !embeddingModel ||
      (embeddingModel.model_type !== 'embedding' && !isDbTrue(embeddingModel.supports_embeddings))
    ) {
      throw new RangeError('Выбранная embedding-модель недоступна для этого провайдера.');
    }
  }
}

function isDbTrue(value: unknown): boolean {
  return value === true || value === 1;
}

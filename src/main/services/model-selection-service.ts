import type { Repositories } from '@main/db/repositories';
import type { ProviderModelRow } from '@main/db/schema';
import {
  OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
  ipcContracts,
  providerModelRerankerSettingsInputSchema,
  type IpcRequest,
  type IpcResponse,
} from '@shared/ipc';
import { looksLikeRerankerModel } from '@shared/lib/model-classification';
import { z } from 'zod';
import { mapProviderModel } from './mappers';

const DEFAULT_MODELS_KEY = 'defaultModels';
const PROVIDER_MODEL_SELECTIONS_KEY = 'providerModelSelections';

type DefaultModelSelection = IpcResponse<'models:getDefaultSelection'>;
type ProviderModelSelectionType = IpcRequest<'models:addProviderModel'>['modelType'];
type RerankerSettingsInput = NonNullable<
  IpcRequest<'models:addProviderModel'>['rerankerSettings']
>;
type ProviderModelSettings = {
  readonly reranker?: RerankerSettingsInput;
};
type ProviderModelSelections = Record<
  string,
  {
    readonly selectedChatModelIds: readonly string[];
    readonly selectedEmbeddingModelIds: readonly string[];
    readonly selectedRerankerModelIds: readonly string[];
  }
>;

const EMPTY_SELECTION: DefaultModelSelection = {
  providerId: null,
  chatModelId: null,
  embeddingModelId: null,
  rerankerModelId: null,
};

export type ModelSelectionService = {
  getDefaultSelection(): Promise<IpcResponse<'models:getDefaultSelection'>>;
  setDefaultSelection(
    input: IpcRequest<'models:setDefaultSelection'>,
  ): Promise<IpcResponse<'models:setDefaultSelection'>>;
  setDefaultProvider(
    input: IpcRequest<'models:setDefaultProvider'>,
  ): Promise<IpcResponse<'models:setDefaultProvider'>>;
  getProviderSelections(
    input: IpcRequest<'models:getProviderSelections'>,
  ): Promise<IpcResponse<'models:getProviderSelections'>>;
  addProviderModel(
    input: IpcRequest<'models:addProviderModel'>,
  ): Promise<IpcResponse<'models:addProviderModel'>>;
  updateProviderModel(
    input: IpcRequest<'models:updateProviderModel'>,
  ): Promise<IpcResponse<'models:updateProviderModel'>>;
  removeProviderModelSelection(
    input: IpcRequest<'models:removeProviderModelSelection'>,
  ): Promise<IpcResponse<'models:removeProviderModelSelection'>>;
  setDefaultProviderModel(
    input: IpcRequest<'models:setDefaultProviderModel'>,
  ): Promise<IpcResponse<'models:setDefaultProviderModel'>>;
};

const providerModelSelectionsSchema = z.record(
  z.string().trim().min(1),
  z
    .object({
      selectedChatModelIds: z.array(z.string().trim().min(1)).default([]),
      selectedEmbeddingModelIds: z.array(z.string().trim().min(1)).default([]),
      selectedRerankerModelIds: z.array(z.string().trim().min(1)).default([]),
    })
    .strict(),
);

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

    async setDefaultProvider(input) {
      const parsed = ipcContracts['models:setDefaultProvider'].input.parse(input);

      if (parsed.providerId === null) {
        await repositories.appSettings.set(DEFAULT_MODELS_KEY, EMPTY_SELECTION);

        return EMPTY_SELECTION;
      }

      await validateEnabledProvider(repositories, parsed.providerId);

      const current = await getDefaultSelection(repositories);
      const chatModelId = await preserveDefaultForProvider(
        repositories,
        current.chatModelId,
        parsed.providerId,
      );
      const embeddingModelId = await preserveDefaultForProvider(
        repositories,
        current.embeddingModelId,
        parsed.providerId,
      );
      const rerankerModelId = await preserveDefaultForProvider(
        repositories,
        current.rerankerModelId,
        parsed.providerId,
      );
      const selection = {
        providerId: parsed.providerId,
        chatModelId,
        embeddingModelId,
        rerankerModelId,
      };

      await repositories.appSettings.set(DEFAULT_MODELS_KEY, selection);

      return selection;
    },

    async getProviderSelections(input) {
      const parsed = ipcContracts['models:getProviderSelections'].input.parse(input);
      const selections = await getProviderModelSelections(repositories);
      const providerSelections = selections[parsed.providerId] ?? emptyProviderSelection();
      const selectedIds = new Set([
        ...providerSelections.selectedChatModelIds,
        ...providerSelections.selectedEmbeddingModelIds,
        ...providerSelections.selectedRerankerModelIds,
      ]);
      const selectedModels = (await repositories.providers.listModels(parsed.providerId))
        .filter((model) => selectedIds.has(model.id))
        .map(mapProviderModel);
      const defaults = await getDefaultSelection(repositories);

      return {
        providerId: parsed.providerId,
        selectedModels,
        defaultChatModelId:
          defaults.providerId === parsed.providerId ? defaults.chatModelId : null,
        defaultEmbeddingModelId:
          defaults.providerId === parsed.providerId ? defaults.embeddingModelId : null,
        defaultRerankerModelId:
          defaults.providerId === parsed.providerId ? defaults.rerankerModelId : null,
      };
    },

    async addProviderModel(input) {
      const hasExplicitTokenizerProfile = Object.prototype.hasOwnProperty.call(
        input,
        'tokenizerProfile',
      );
      const parsed = ipcContracts['models:addProviderModel'].input.parse(input);
      await validateEnabledProvider(repositories, parsed.providerId);
      const settings = toProviderModelSettings(parsed.rerankerSettings);

      const existing = await repositories.providers.findModelByProviderModelId({
        providerId: parsed.providerId,
        providerModelId: parsed.providerModelId,
      });
      const row =
        existing === null
          ? await repositories.providers.createModel({
              providerId: parsed.providerId,
              name: parsed.displayName,
              providerModelId: parsed.providerModelId,
              displayName: parsed.displayName,
              modelType: parsed.modelType,
              contextWindow: parsed.tokenLimit,
              tokenizerProfile: parsed.tokenizerProfile ?? { kind: 'estimated' },
              ...(settings === undefined ? {} : { settings }),
              supportsStreaming: parsed.modelType === 'chat',
              supportsVision: false,
              supportsEmbeddings: parsed.modelType === 'embedding',
            })
          : await updateExistingProviderModelSelection(
              repositories,
              existing,
              hasExplicitTokenizerProfile
                ? parsed
                : { ...parsed, tokenizerProfile: undefined },
            );

      await addModelSelection(repositories, parsed.providerId, row.id, parsed.modelType);
      await ensureDefaultForType(repositories, parsed.providerId, row.id, parsed.modelType);

      return mapProviderModel(row);
    },

    async updateProviderModel(input) {
      const parsed = ipcContracts['models:updateProviderModel'].input.parse(input);
      const settings =
        parsed.rerankerSettings === undefined
          ? undefined
          : await resolveUpdatedProviderModelSettings(
              repositories,
              parsed.modelId,
              parsed.rerankerSettings,
            );

      return mapProviderModel(
        await repositories.providers.updateModel({
          id: parsed.modelId,
          displayName: parsed.displayName,
          contextWindow: parsed.tokenLimit,
          ...(settings === undefined ? {} : { settings }),
          ...(parsed.tokenizerProfile === undefined
            ? {}
            : { tokenizerProfile: parsed.tokenizerProfile }),
        }),
      );
    },

    async removeProviderModelSelection(input) {
      const parsed = ipcContracts['models:removeProviderModelSelection'].input.parse(input);
      const selections = await getProviderModelSelections(repositories);
      const current = selections[parsed.providerId] ?? emptyProviderSelection();
      const nextSelections = {
        ...selections,
        [parsed.providerId]: {
          selectedChatModelIds: current.selectedChatModelIds.filter(
            (id) => id !== parsed.modelId,
          ),
          selectedEmbeddingModelIds: current.selectedEmbeddingModelIds.filter(
            (id) => id !== parsed.modelId,
          ),
          selectedRerankerModelIds: current.selectedRerankerModelIds.filter(
            (id) => id !== parsed.modelId,
          ),
        },
      };

      await setProviderModelSelections(repositories, nextSelections);
      await clearDefaultModelId(repositories, parsed.providerId, parsed.modelId);

      return { providerId: parsed.providerId };
    },

    async setDefaultProviderModel(input) {
      const parsed = ipcContracts['models:setDefaultProviderModel'].input.parse(input);
      await validateEnabledProvider(repositories, parsed.providerId);

      if (parsed.modelId !== null) {
        await validateSelectedProviderModel(
          repositories,
          parsed.providerId,
          parsed.modelId,
          parsed.modelType,
        );
      }

      const current = await getDefaultSelection(repositories);
      const selection = {
        providerId: parsed.providerId,
        chatModelId:
          parsed.modelType === 'chat'
            ? parsed.modelId
            : preserveModelForProvider(current, parsed.providerId, 'chat'),
        embeddingModelId:
          parsed.modelType === 'embedding'
            ? parsed.modelId
            : preserveModelForProvider(current, parsed.providerId, 'embedding'),
        rerankerModelId:
          parsed.modelType === 'reranker'
            ? parsed.modelId
            : preserveModelForProvider(current, parsed.providerId, 'reranker'),
      };

      await repositories.appSettings.set(DEFAULT_MODELS_KEY, selection);

      return selection;
    },
  };
}

async function getDefaultSelection(repositories: Repositories): Promise<DefaultModelSelection> {
  const stored = await repositories.appSettings.get<unknown>(DEFAULT_MODELS_KEY);

  if (stored === null) {
    return EMPTY_SELECTION;
  }

  return ipcContracts['models:getDefaultSelection'].output.parse(stored);
}

async function validateDefaultSelection(
  repositories: Repositories,
  selection: DefaultModelSelection,
): Promise<void> {
  if (selection.providerId === null) {
    if (
      selection.chatModelId !== null ||
      selection.embeddingModelId !== null ||
      selection.rerankerModelId !== null
    ) {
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

  if (selection.rerankerModelId !== null) {
    const rerankerModel = models.find((model) => model.id === selection.rerankerModelId);

    if (!rerankerModel || !modelSupportsSelectionType(rerankerModel, 'reranker')) {
      throw new RangeError('Выбранная reranker-модель недоступна для этого провайдера.');
    }
  }
}

async function validateEnabledProvider(
  repositories: Repositories,
  providerId: string,
): Promise<void> {
  const provider = await repositories.providers.getProvider(providerId);

  if (!provider || !isDbTrue(provider.enabled)) {
    throw new RangeError('Выбранный провайдер недоступен.');
  }
}

async function preserveDefaultForProvider(
  repositories: Repositories,
  modelId: string | null,
  providerId: string,
): Promise<string | null> {
  if (modelId === null) {
    return null;
  }

  const model = await repositories.providers.getModel(modelId);

  return model?.provider_id === providerId ? model.id : null;
}

async function getProviderModelSelections(
  repositories: Repositories,
): Promise<ProviderModelSelections> {
  const stored = await repositories.appSettings.get<unknown>(PROVIDER_MODEL_SELECTIONS_KEY);

  if (stored === null || stored === undefined || typeof stored !== 'object' || Array.isArray(stored)) {
    return {};
  }

  const parsed = providerModelSelectionsSchema.safeParse(stored);

  if (!parsed.success) {
    return {};
  }

  return normalizeProviderModelSelections(parsed.data);
}

async function setProviderModelSelections(
  repositories: Repositories,
  selections: ProviderModelSelections,
): Promise<void> {
  await repositories.appSettings.set(
    PROVIDER_MODEL_SELECTIONS_KEY,
    normalizeProviderModelSelections(selections),
  );
}

function normalizeProviderModelSelections(
  selections: ProviderModelSelections,
): ProviderModelSelections {
  return Object.fromEntries(
    Object.entries(selections).map(([providerId, providerSelections]) => [
      providerId,
      {
        selectedChatModelIds: uniqueIds(providerSelections.selectedChatModelIds),
        selectedEmbeddingModelIds: uniqueIds(providerSelections.selectedEmbeddingModelIds),
        selectedRerankerModelIds: uniqueIds(providerSelections.selectedRerankerModelIds),
      },
    ]),
  );
}

function uniqueIds(ids: readonly string[]): string[] {
  return Array.from(new Set(ids.map((id) => id.trim()).filter((id) => id.length > 0)));
}

function emptyProviderSelection(): ProviderModelSelections[string] {
  return {
    selectedChatModelIds: [],
    selectedEmbeddingModelIds: [],
    selectedRerankerModelIds: [],
  };
}

async function addModelSelection(
  repositories: Repositories,
  providerId: string,
  modelId: string,
  modelType: ProviderModelSelectionType,
): Promise<void> {
  const selections = await getProviderModelSelections(repositories);
  const current = selections[providerId] ?? emptyProviderSelection();
  const next = {
    ...selections,
    [providerId]: {
      selectedChatModelIds:
        modelType === 'chat'
          ? uniqueIds([...current.selectedChatModelIds, modelId])
          : uniqueIds(current.selectedChatModelIds),
      selectedEmbeddingModelIds:
        modelType === 'embedding'
          ? uniqueIds([...current.selectedEmbeddingModelIds, modelId])
          : uniqueIds(current.selectedEmbeddingModelIds),
      selectedRerankerModelIds:
        modelType === 'reranker'
          ? uniqueIds([...current.selectedRerankerModelIds, modelId])
          : uniqueIds(current.selectedRerankerModelIds),
    },
  };

  await setProviderModelSelections(repositories, next);
}

async function ensureDefaultForType(
  repositories: Repositories,
  providerId: string,
  modelId: string,
  modelType: ProviderModelSelectionType,
): Promise<void> {
  const current = await getDefaultSelection(repositories);
  const shouldSetChat =
    modelType === 'chat' && (current.providerId !== providerId || current.chatModelId === null);
  const shouldSetEmbedding =
    modelType === 'embedding' &&
    (current.providerId !== providerId || current.embeddingModelId === null);
  const shouldSetReranker =
    modelType === 'reranker' &&
    (current.providerId !== providerId || current.rerankerModelId === null);

  if (!shouldSetChat && !shouldSetEmbedding && !shouldSetReranker && current.providerId === providerId) {
    return;
  }

  const selection = {
    providerId,
    chatModelId: shouldSetChat ? modelId : preserveModelForProvider(current, providerId, 'chat'),
    embeddingModelId: shouldSetEmbedding
      ? modelId
      : preserveModelForProvider(current, providerId, 'embedding'),
    rerankerModelId: shouldSetReranker
      ? modelId
      : preserveModelForProvider(current, providerId, 'reranker'),
  };

  await repositories.appSettings.set(DEFAULT_MODELS_KEY, selection);
}

function preserveModelForProvider(
  current: DefaultModelSelection,
  providerId: string,
  modelType: ProviderModelSelectionType,
): string | null {
  if (current.providerId !== providerId) {
    return null;
  }

  if (modelType === 'chat') {
    return current.chatModelId;
  }

  if (modelType === 'embedding') {
    return current.embeddingModelId;
  }

  return current.rerankerModelId;
}

async function clearDefaultModelId(
  repositories: Repositories,
  providerId: string,
  modelId: string,
): Promise<void> {
  const current = await getDefaultSelection(repositories);

  if (current.providerId !== providerId) {
    return;
  }

  const selection = {
    providerId,
    chatModelId: current.chatModelId === modelId ? null : current.chatModelId,
    embeddingModelId:
      current.embeddingModelId === modelId ? null : current.embeddingModelId,
    rerankerModelId: current.rerankerModelId === modelId ? null : current.rerankerModelId,
  };

  await repositories.appSettings.set(DEFAULT_MODELS_KEY, selection);
}

async function validateSelectedProviderModel(
  repositories: Repositories,
  providerId: string,
  modelId: string,
  modelType: ProviderModelSelectionType,
): Promise<ProviderModelRow> {
  const model = await repositories.providers.getModel(modelId);

  if (!model || model.provider_id !== providerId || !modelSupportsSelectionType(model, modelType)) {
    throw new RangeError('Выбранная модель недоступна для этого провайдера.');
  }

  const selections = await getProviderModelSelections(repositories);
  const providerSelections = selections[providerId] ?? emptyProviderSelection();
  const selectedIds =
    modelType === 'chat'
      ? providerSelections.selectedChatModelIds
      : modelType === 'embedding'
        ? providerSelections.selectedEmbeddingModelIds
        : providerSelections.selectedRerankerModelIds;

  if (!selectedIds.includes(modelId)) {
    throw new RangeError('Выбранная модель не добавлена для этого провайдера.');
  }

  return model;
}

function modelSupportsSelectionType(
  model: ProviderModelRow,
  modelType: ProviderModelSelectionType,
): boolean {
  if (modelType === 'chat') {
    return model.model_type === 'chat';
  }

  if (modelType === 'embedding') {
    return model.model_type === 'embedding' || isDbTrue(model.supports_embeddings);
  }

  return (
    model.model_type === 'reranker' ||
    (model.model_type === 'embedding' &&
      looksLikeRerankerModel(model.provider_model_id, model.display_name, model.name))
  );
}

async function updateExistingProviderModelSelection(
  repositories: Repositories,
  existing: ProviderModelRow,
  input: IpcRequest<'models:addProviderModel'>,
): Promise<ProviderModelRow> {
  if (!modelSupportsSelectionType(existing, input.modelType)) {
    throw new RangeError('Эта модель уже существует с несовместимым типом.');
  }

  const settings = toProviderModelSettings(input.rerankerSettings);

  return repositories.providers.updateModel({
    id: existing.id,
    displayName: input.displayName,
    ...(input.tokenLimit === undefined ? {} : { contextWindow: input.tokenLimit }),
    ...(settings === undefined ? {} : { settings }),
    ...(input.tokenizerProfile === undefined
      ? {}
      : { tokenizerProfile: input.tokenizerProfile }),
  });
}

function toProviderModelSettings(
  input: RerankerSettingsInput | undefined,
): ProviderModelSettings | undefined {
  if (input === undefined) {
    return undefined;
  }

  return {
    reranker: {
      endpoint: input.endpoint,
      apiKey: input.apiKey,
      model: input.model,
    },
  };
}

async function resolveUpdatedProviderModelSettings(
  repositories: Repositories,
  modelId: string,
  input: RerankerSettingsInput,
): Promise<ProviderModelSettings> {
  const apiKey =
    input.apiKey === OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL
      ? await getExistingRerankerApiKey(repositories, modelId)
      : input.apiKey;

  return {
    reranker: {
      endpoint: input.endpoint,
      apiKey,
      model: input.model,
    },
  };
}

async function getExistingRerankerApiKey(
  repositories: Repositories,
  modelId: string,
): Promise<string> {
  const model = await repositories.providers.getModel(modelId);

  if (model === null) {
    return '';
  }

  const settings = parseProviderModelSettings(model.settings_json);

  return settings?.reranker?.apiKey ?? '';
}

function parseProviderModelSettings(value: unknown): ProviderModelSettings | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || !('reranker' in value)) {
    return null;
  }

  const parsed = providerModelRerankerSettingsInputSchema.safeParse(
    (value as { readonly reranker?: unknown }).reranker,
  );

  if (!parsed.success) {
    return null;
  }

  return {
    reranker: parsed.data,
  };
}

function isDbTrue(value: unknown): boolean {
  return value === true || value === 1;
}

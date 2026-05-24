import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { looksLikeRerankerModel } from '@shared/lib/model-classification';

export const DEFAULT_MODEL_TOKEN_LIMIT = 8096;

export type ModelSettingsTab = 'chat' | 'embedding' | 'reranker';
export type ProviderModelCandidate = IpcResponse<'providers:listModels'>[number];
export type TokenizerProfileInput = IpcRequest<'models:addProviderModel'>['tokenizerProfile'];
export type TokenizerProfileDraft = {
  readonly mode: 'estimated' | 'hf';
  readonly tokenizerId: string;
};
export type RerankerSettingsDraft = {
  readonly endpoint: string;
  readonly apiKey: string;
  readonly model: string;
};

export type ModelCandidateDraft = {
  readonly providerModelId: string;
  readonly displayName: string;
};

export type AddProviderModelFormInput = {
  readonly providerId: string;
  readonly providerModelId: string;
  readonly displayName: string;
  readonly modelType: ModelSettingsTab;
  readonly tokenLimit: number;
  readonly tokenizerProfile?: TokenizerProfileDraft;
  readonly rerankerSettings?: RerankerSettingsDraft;
};

export type AddProviderModelInput = IpcRequest<'models:addProviderModel'>;

export function modelTypeFromSettingsTab(tab: ModelSettingsTab): ModelSettingsTab {
  return tab;
}

export function getModelTypeDescription(tab: ModelSettingsTab): string {
  if (tab === 'embedding') {
    return 'Embedding-модели превращают текст в векторы для индексации файлов, памяти и семантического поиска.';
  }

  if (tab === 'reranker') {
    return 'Reranker-модели нужны для пересортировки найденных фрагментов перед тем, как они попадут в контекст ответа.';
  }

  return 'Chat-модели отвечают на сообщения пользователя и используют выбранный контекст проекта.';
}

export function getTokenLimitLabel(modelType: ModelSettingsTab): string {
  return modelType === 'chat' ? 'Контекстное окно' : 'Лимит входа';
}

export function getTokenLimitHelp(modelType: ModelSettingsTab): string {
  if (modelType === 'embedding') {
    return 'Максимум токенов текста, который можно отправить в embedding-модель за один запрос. Лучше указывать значение на 500-1000 токенов меньше заявленного лимита модели, чтобы индексация не падала на длинных фрагментах.';
  }

  if (modelType === 'reranker') {
    return 'Максимум токенов пары запрос+фрагмент, которую можно отправить в reranker-модель. Лучше указывать значение на 500-1000 токенов меньше заявленного лимита модели, чтобы пересортировка работала стабильнее.';
  }

  return 'Сколько токенов модель стабильно держит в контексте. Лучше указывать значение на 500-1000 токенов меньше заявленного лимита модели, так ответы и память работают стабильнее.';
}

export function isModelCandidateVisibleForType(
  candidate: ProviderModelCandidate,
  modelType: ModelSettingsTab,
): boolean {
  if (modelType === 'embedding') {
    return candidate.modelType === 'embedding' || candidate.supportsEmbeddings === true;
  }

  if (modelType === 'reranker') {
    return (
      candidate.modelType === 'reranker' ||
      (candidate.modelType === 'embedding' &&
        looksLikeRerankerModel(candidate.providerModelId, candidate.displayName, candidate.name))
    );
  }

  return candidate.modelType === 'chat';
}

export function filterModelCandidates(
  candidates: readonly ProviderModelCandidate[],
  query: string,
): ProviderModelCandidate[] {
  const normalizedQuery = query.trim().toLowerCase();

  if (normalizedQuery.length === 0) {
    return [...candidates];
  }

  return candidates.filter((candidate) => {
    const providerModelId = candidate.providerModelId.toLowerCase();
    const displayName = candidate.displayName.toLowerCase();

    return providerModelId.includes(normalizedQuery) || displayName.includes(normalizedQuery);
  });
}

export function createModelDraftFromInput(
  candidates: readonly ProviderModelCandidate[],
  value: string,
): ModelCandidateDraft | null {
  const trimmedValue = value.trim();

  if (trimmedValue.length === 0) {
    return null;
  }

  const exactCandidate = candidates.find(
    (candidate) =>
      candidate.providerModelId.toLowerCase() === trimmedValue.toLowerCase() ||
      candidate.displayName.toLowerCase() === trimmedValue.toLowerCase(),
  );

  if (exactCandidate) {
    return {
      displayName: exactCandidate.displayName,
      providerModelId: exactCandidate.providerModelId,
    };
  }

  return {
    displayName: trimmedValue,
    providerModelId: trimmedValue,
  };
}

export function toTokenizerProfileInput(draft?: TokenizerProfileDraft): TokenizerProfileInput {
  const tokenizerId = draft?.tokenizerId.trim() ?? '';

  if (draft?.mode !== 'hf' || tokenizerId.length === 0) {
    return { kind: 'estimated' };
  }

  return {
    kind: 'hf',
    tokenizerId,
    localOnly: true,
    trustRemoteCode: false,
    chatTemplate: 'auto',
  };
}

export function toRerankerSettingsInput(
  draft?: RerankerSettingsDraft,
): AddProviderModelInput['rerankerSettings'] | null {
  const endpoint = draft?.endpoint.trim() ?? '';
  const apiKey = draft?.apiKey.trim() ?? '';
  const model = draft?.model.trim() ?? '';

  if (endpoint.length === 0 || model.length === 0) {
    return null;
  }

  try {
    new URL(endpoint);
  } catch {
    return null;
  }

  return {
    endpoint,
    apiKey,
    model,
  };
}

export function createAddProviderModelInput(
  input: AddProviderModelFormInput,
): AddProviderModelInput | null {
  const providerModelId = input.providerModelId.trim();
  const displayName = input.displayName.trim();

  if (providerModelId.length === 0 || displayName.length === 0) {
    return null;
  }

  if (!Number.isInteger(input.tokenLimit) || input.tokenLimit < 256 || input.tokenLimit > 1000000) {
    return null;
  }

  const rerankerSettings =
    input.modelType === 'reranker'
      ? toRerankerSettingsInput(input.rerankerSettings)
      : undefined;

  if (input.modelType === 'reranker' && rerankerSettings === null) {
    return null;
  }

  return {
    displayName,
    modelType: input.modelType,
    providerId: input.providerId,
    providerModelId,
    tokenLimit: input.tokenLimit,
    tokenizerProfile: toTokenizerProfileInput(input.tokenizerProfile),
    ...(rerankerSettings === undefined || rerankerSettings === null ? {} : { rerankerSettings }),
  };
}

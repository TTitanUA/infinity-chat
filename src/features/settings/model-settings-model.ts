import type { IpcResponse } from '@shared/ipc';

export const DEFAULT_MODEL_TOKEN_LIMIT = 8096;

export type ModelSettingsTab = 'chat' | 'embedding';
export type ProviderModelCandidate = IpcResponse<'providers:listModels'>[number];

export type ModelCandidateDraft = {
  readonly providerModelId: string;
  readonly displayName: string;
};

export type AddProviderModelFormInput = {
  readonly providerId: string;
  readonly providerModelId: string;
  readonly displayName: string;
  readonly modelType: 'chat' | 'embedding';
  readonly tokenLimit: number;
};

export function modelTypeFromSettingsTab(tab: ModelSettingsTab): 'chat' | 'embedding' {
  return tab;
}

export function getTokenLimitLabel(modelType: 'chat' | 'embedding'): string {
  return modelType === 'embedding' ? 'Лимит входа' : 'Контекстное окно';
}

export function getTokenLimitHelp(modelType: 'chat' | 'embedding'): string {
  return modelType === 'embedding'
    ? 'Максимум токенов текста, который можно отправить в embedding-модель за один запрос. Лучше указывать значение на 500-1000 токенов меньше заявленного лимита модели, чтобы индексация не падала на длинных фрагментах.'
    : 'Сколько токенов модель стабильно держит в контексте. Лучше указывать значение на 500-1000 токенов меньше заявленного лимита модели, так ответы и память работают стабильнее.';
}

export function isModelCandidateVisibleForType(
  candidate: ProviderModelCandidate,
  modelType: 'chat' | 'embedding',
): boolean {
  if (modelType === 'embedding') {
    return candidate.modelType === 'embedding' || candidate.supportsEmbeddings === true;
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

export function createAddProviderModelInput(
  input: AddProviderModelFormInput,
): AddProviderModelFormInput | null {
  const providerModelId = input.providerModelId.trim();
  const displayName = input.displayName.trim();

  if (providerModelId.length === 0 || displayName.length === 0) {
    return null;
  }

  if (!Number.isInteger(input.tokenLimit) || input.tokenLimit < 256 || input.tokenLimit > 1000000) {
    return null;
  }

  return {
    displayName,
    modelType: input.modelType,
    providerId: input.providerId,
    providerModelId,
    tokenLimit: input.tokenLimit,
  };
}

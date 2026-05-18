import type { IpcResponse } from '@shared/ipc';

export type ProviderListItem = IpcResponse<'providers:list'>[number];
export type ProviderModelListItem = IpcResponse<'providers:listModels'>[number];
export type ProjectTitleValidationError = 'required';

export type DefaultModels = {
  readonly chatModelId: string | null;
  readonly embeddingModelId: string | null;
};

export function parseTagsInput(value: string): string[] {
  const seenTags = new Set<string>();
  const tags: string[] = [];

  for (const tag of value.split(',')) {
    const normalizedTag = tag.trim();

    if (normalizedTag.length === 0 || seenTags.has(normalizedTag)) {
      continue;
    }

    seenTags.add(normalizedTag);
    tags.push(normalizedTag);
  }

  return tags;
}

export function validateProjectTitle(value: string): ProjectTitleValidationError | null {
  return value.trim().length === 0 ? 'required' : null;
}

export function getEnabledProviders(providers: readonly ProviderListItem[]): ProviderListItem[] {
  return providers.filter((provider) => provider.enabled);
}

function isEmbeddingCapable(model: ProviderModelListItem): boolean {
  return model.modelType === 'embedding' || model.supportsEmbeddings;
}

export function findDefaultModels(models: readonly ProviderModelListItem[]): DefaultModels {
  return {
    chatModelId: models.find((model) => model.modelType === 'chat')?.id ?? null,
    embeddingModelId: models.find(isEmbeddingCapable)?.id ?? null,
  };
}

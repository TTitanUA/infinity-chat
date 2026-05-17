import type { Repositories } from '@main/db/repositories';
import type { IpcResponse } from '@shared/ipc';

export type ProviderCapabilitySummary = Pick<
  IpcResponse<'health:get'>,
  'providers' | 'models' | 'embeddings' | 'vision'
>;

export async function getProviderCapabilitySummary(
  repositories: Repositories,
): Promise<ProviderCapabilitySummary> {
  const providers = await repositories.providers.listProviders();
  const enabledProviders = providers.filter((provider) => provider.enabled === 1);
  const models = (
    await Promise.all(
      enabledProviders.map((provider) => repositories.providers.listModels(provider.id)),
    )
  ).flat();
  const chatCount = models.filter((model) => model.model_type === 'chat').length;
  const embeddingCount = models.filter(
    (model) => model.model_type === 'embedding' || model.supports_embeddings === 1,
  ).length;
  const visionCount = models.filter(
    (model) => model.model_type === 'vision' || model.supports_vision === 1,
  ).length;

  return {
    providers: {
      configured: enabledProviders.length > 0,
      count: providers.length,
      enabledCount: enabledProviders.length,
    },
    models: {
      chatConfigured: chatCount > 0,
      chatCount,
    },
    embeddings: {
      configured: embeddingCount > 0,
      count: embeddingCount,
    },
    vision: {
      available: visionCount > 0,
      count: visionCount,
    },
  };
}

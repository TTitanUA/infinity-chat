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
  const enabledProviders = providers.filter((provider) => isDbTrue(provider.enabled));
  const models = (
    await Promise.all(
      enabledProviders.map((provider) => repositories.providers.listModels(provider.id)),
    )
  ).flat();
  const chatCount = models.filter((model) => model.model_type === 'chat').length;
  const visionCount = models.filter(
    (model) => model.model_type === 'vision' || isDbTrue(model.supports_vision),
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
    // Provider embedding models are metadata only; readiness belongs to the internal runtime.
    embeddings: {
      configured: false,
      count: 0,
    },
    vision: {
      available: visionCount > 0,
      count: visionCount,
    },
  };
}

function isDbTrue(value: unknown): boolean {
  return value === true || value === 1;
}

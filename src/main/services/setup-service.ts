import type { DatabasePaths } from '@main/db/paths';
import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { getProviderCapabilitySummary } from './provider-capabilities';

export type SetupService = {
  getStatus(): Promise<IpcResponse<'setup:getStatus'>>;
  complete(input: IpcRequest<'setup:complete'>): Promise<IpcResponse<'setup:complete'>>;
};

const mockProviderName = 'Mock Provider';
const mockModels = [
  {
    name: 'mock-chat',
    modelType: 'chat',
    contextWindow: 8192,
    supportsStreaming: true,
    supportsVision: false,
    supportsEmbeddings: false,
  },
  {
    name: 'mock-embeddings',
    modelType: 'embedding',
    contextWindow: null,
    supportsStreaming: false,
    supportsVision: false,
    supportsEmbeddings: true,
  },
  {
    name: 'mock-vision',
    modelType: 'vision',
    contextWindow: 8192,
    supportsStreaming: false,
    supportsVision: true,
    supportsEmbeddings: false,
  },
] as const;

export function createSetupService(
  paths: DatabasePaths,
  repositories: Repositories,
): SetupService {
  async function getConfigured(): Promise<boolean> {
    return (await repositories.appSettings.get<boolean>('configured')) === true;
  }

  async function getLocale(): Promise<'ru'> {
    const storedLocale = await repositories.appSettings.get<string>('locale');

    return storedLocale === 'ru' ? 'ru' : 'ru';
  }

  async function buildStatus(): Promise<IpcResponse<'setup:getStatus'>> {
    return {
      configured: await getConfigured(),
      locale: await getLocale(),
      dataDirectory: paths.dataDir,
      databasePath: paths.dbPath,
      ...(await getProviderCapabilitySummary(repositories)),
    };
  }

  async function ensureMockProvider(): Promise<void> {
    const providers = await repositories.providers.listProviders();
    const existing = providers.find(
      (provider) =>
        provider.enabled === 1 && provider.kind === 'mock' && provider.name === mockProviderName,
    );
    const provider =
      existing ??
      (await repositories.providers.createProvider({
        enabled: 1,
        kind: 'mock',
        name: mockProviderName,
        settings: { source: 'setup' },
      }));
    const existingModels = await repositories.providers.listModels(provider.id);
    const existingModelNames = new Set(existingModels.map((model) => model.name));

    for (const model of mockModels) {
      if (existingModelNames.has(model.name)) {
        continue;
      }

      await repositories.providers.createModel({
        providerId: provider.id,
        ...model,
      });
    }
  }

  return {
    getStatus: buildStatus,

    async complete(input) {
      const parsed = ipcContracts['setup:complete'].input.parse(input);

      if (parsed.providerMode === 'mock') {
        await ensureMockProvider();
      }

      await repositories.appSettings.set('locale', parsed.locale);
      await repositories.appSettings.set('configured', true);

      return buildStatus();
    },
  };
}

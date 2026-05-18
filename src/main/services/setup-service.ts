import type { Kysely } from 'kysely';
import type { DatabasePaths } from '@main/db/paths';
import type { Repositories } from '@main/db/repositories';
import { createId, nowIso } from '@main/db/ids';
import { encodeJson } from '@main/db/json';
import type { InfinityDatabase, ProviderRow } from '@main/db/schema';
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
  db: Kysely<InfinityDatabase>,
): SetupService {
  let completionQueue: Promise<void> = Promise.resolve();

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

  async function ensureMockProvider(trx: Kysely<InfinityDatabase>): Promise<void> {
    const timestamp = nowIso();
    const provider =
      (await trx
        .selectFrom('providers')
        .selectAll()
        .where('enabled', '=', 1)
        .where('kind', '=', 'mock')
        .where('name', '=', mockProviderName)
        .executeTakeFirst()) ??
      (await createMockProvider(trx, timestamp));

    await reconcileMockModels(trx, provider, timestamp);
  }

  async function createMockProvider(
    trx: Kysely<InfinityDatabase>,
    timestamp: string,
  ): Promise<ProviderRow> {
    return trx
      .insertInto('providers')
      .values({
        id: createId(),
        name: mockProviderName,
        kind: 'mock',
        base_url: null,
        enabled: 1,
        settings_json: encodeJson({ source: 'setup' }),
        created_at: timestamp,
        updated_at: timestamp,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  async function reconcileMockModels(
    trx: Kysely<InfinityDatabase>,
    provider: ProviderRow,
    timestamp: string,
  ): Promise<void> {
    const existingModels = await trx
      .selectFrom('provider_models')
      .selectAll()
      .where('provider_id', '=', provider.id)
      .execute();
    const existingModelsByName = new Map(existingModels.map((model) => [model.name, model]));

    for (const model of mockModels) {
      const existingModel = existingModelsByName.get(model.name);

      if (!existingModel) {
        await trx
          .insertInto('provider_models')
          .values({
            id: createId(),
            provider_id: provider.id,
            name: model.name,
            model_type: model.modelType,
            context_window: model.contextWindow,
            supports_streaming: model.supportsStreaming ? 1 : 0,
            supports_vision: model.supportsVision ? 1 : 0,
            supports_embeddings: model.supportsEmbeddings ? 1 : 0,
            created_at: timestamp,
            updated_at: timestamp,
          })
          .execute();
        continue;
      }

      await trx
        .updateTable('provider_models')
        .set({
          model_type: model.modelType,
          context_window: model.contextWindow,
          supports_streaming: model.supportsStreaming ? 1 : 0,
          supports_vision: model.supportsVision ? 1 : 0,
          supports_embeddings: model.supportsEmbeddings ? 1 : 0,
          updated_at: timestamp,
        })
        .where('id', '=', existingModel.id)
        .execute();
    }
  }

  async function setAppSetting(
    trx: Kysely<InfinityDatabase>,
    key: string,
    value: unknown,
    timestamp: string,
  ): Promise<void> {
    await trx
      .insertInto('app_settings')
      .values({
        key,
        value_json: encodeJson(value),
        updated_at: timestamp,
      })
      .onConflict((oc) =>
        oc.column('key').doUpdateSet({
          value_json: encodeJson(value),
          updated_at: timestamp,
        }),
      )
      .execute();
  }

  async function runCompletion(
    input: IpcRequest<'setup:complete'>,
  ): Promise<IpcResponse<'setup:complete'>> {
    const parsed = ipcContracts['setup:complete'].input.parse(input);

    await db.transaction().execute(async (trx) => {
      const timestamp = nowIso();

      if (parsed.providerMode === 'mock') {
        await ensureMockProvider(trx);
      }

      await setAppSetting(trx, 'locale', parsed.locale, timestamp);
      await setAppSetting(trx, 'configured', true, timestamp);
    });

    return buildStatus();
  }

  async function enqueueCompletion(
    input: IpcRequest<'setup:complete'>,
  ): Promise<IpcResponse<'setup:complete'>> {
    const operation = completionQueue.then(() => runCompletion(input));
    completionQueue = operation.then(
      () => undefined,
      () => undefined,
    );

    return operation;
  }

  return {
    getStatus: buildStatus,
    complete: enqueueCompletion,
  };
}

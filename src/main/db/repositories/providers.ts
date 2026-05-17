import type { Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { encodeJson } from '../json';
import type { InfinityDatabase, ProviderModelRow, ProviderRow } from '../schema';

type BooleanInput = 0 | 1 | boolean;

export type CreateProviderInput = {
  readonly name: string;
  readonly kind: 'mock' | 'openai-compatible';
  readonly baseUrl?: string | null;
  readonly enabled?: BooleanInput;
  readonly settings?: unknown;
};

export type CreateProviderModelInput = {
  readonly providerId: string;
  readonly name: string;
  readonly modelType: 'chat' | 'embedding' | 'vision';
  readonly contextWindow?: number | null;
  readonly supportsStreaming?: boolean;
  readonly supportsVision?: boolean;
  readonly supportsEmbeddings?: boolean;
};

export type ProvidersRepository = {
  createProvider(input: CreateProviderInput): Promise<ProviderRow>;
  createModel(input: CreateProviderModelInput): Promise<ProviderModelRow>;
  listProviders(): Promise<ProviderRow[]>;
  listModels(providerId: string): Promise<ProviderModelRow[]>;
};

function toBooleanInt(value: BooleanInput | undefined, defaultValue: 0 | 1): 0 | 1 {
  if (value === undefined) {
    return defaultValue;
  }

  return value === true || value === 1 ? 1 : 0;
}

export function createProvidersRepository(db: Kysely<InfinityDatabase>): ProvidersRepository {
  return {
    async createProvider(input) {
      const timestamp = nowIso();

      return db
        .insertInto('providers')
        .values({
          id: createId(),
          name: input.name,
          kind: input.kind,
          base_url: input.baseUrl ?? null,
          enabled: toBooleanInt(input.enabled, 1),
          settings_json: encodeJson(input.settings ?? {}),
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async createModel(input) {
      const timestamp = nowIso();

      return db
        .insertInto('provider_models')
        .values({
          id: createId(),
          provider_id: input.providerId,
          name: input.name,
          model_type: input.modelType,
          context_window: input.contextWindow ?? null,
          supports_streaming: input.supportsStreaming ? 1 : 0,
          supports_vision: input.supportsVision ? 1 : 0,
          supports_embeddings: input.supportsEmbeddings ? 1 : 0,
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    listProviders() {
      return db.selectFrom('providers').selectAll().orderBy('created_at', 'asc').execute();
    },

    listModels(providerId) {
      return db
        .selectFrom('provider_models')
        .selectAll()
        .where('provider_id', '=', providerId)
        .orderBy('created_at', 'asc')
        .execute();
    },
  };
}

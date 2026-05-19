import type { Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { jsonb } from '../json';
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

export type UpdateProviderInput = {
  readonly id: string;
  readonly name?: string;
  readonly baseUrl?: string | null;
  readonly enabled?: BooleanInput;
  readonly settings?: unknown;
};

export type ReplaceProviderModelsInput = {
  readonly providerId: string;
  readonly models: readonly CreateProviderModelInput[];
};

export type ProvidersRepository = {
  createProvider(input: CreateProviderInput): Promise<ProviderRow>;
  createModel(input: CreateProviderModelInput): Promise<ProviderModelRow>;
  getProvider(id: string): Promise<ProviderRow | null>;
  updateProvider(input: UpdateProviderInput): Promise<ProviderRow>;
  replaceModels(input: ReplaceProviderModelsInput): Promise<ProviderModelRow[]>;
  listProviders(): Promise<ProviderRow[]>;
  listModels(providerId: string): Promise<ProviderModelRow[]>;
};

function toBoolean(value: BooleanInput | undefined, defaultValue: boolean): boolean {
  if (value === undefined) {
    return defaultValue;
  }

  return value === true || value === 1;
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
          enabled: toBoolean(input.enabled, true),
          settings_json: jsonb(input.settings ?? {}),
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
          supports_streaming: input.supportsStreaming ?? false,
          supports_vision: input.supportsVision ?? false,
          supports_embeddings: input.supportsEmbeddings ?? false,
          created_at: timestamp,
          updated_at: timestamp,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async getProvider(id) {
      return (
        (await db.selectFrom('providers').selectAll().where('id', '=', id).executeTakeFirst()) ??
        null
      );
    },

    async updateProvider(input) {
      const timestamp = nowIso();

      return db
        .updateTable('providers')
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.baseUrl !== undefined ? { base_url: input.baseUrl } : {}),
          ...(input.enabled !== undefined ? { enabled: toBoolean(input.enabled, true) } : {}),
          ...(input.settings !== undefined ? { settings_json: jsonb(input.settings) } : {}),
          updated_at: timestamp,
        })
        .where('id', '=', input.id)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async replaceModels(input) {
      return db.transaction().execute(async (trx) => {
        await trx
          .deleteFrom('provider_models')
          .where('provider_id', '=', input.providerId)
          .execute();

        const rows: ProviderModelRow[] = [];

        for (const model of input.models) {
          const timestamp = nowIso();
          rows.push(
            await trx
              .insertInto('provider_models')
              .values({
                id: createId(),
                provider_id: input.providerId,
                name: model.name,
                model_type: model.modelType,
                context_window: model.contextWindow ?? null,
                supports_streaming: model.supportsStreaming ?? false,
                supports_vision: model.supportsVision ?? false,
                supports_embeddings: model.supportsEmbeddings ?? false,
                created_at: timestamp,
                updated_at: timestamp,
              })
              .returningAll()
              .executeTakeFirstOrThrow(),
          );
        }

        return rows;
      });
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

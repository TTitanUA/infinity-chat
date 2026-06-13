import type { Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { jsonb } from '../json';
import type { InfinityDatabase, ProviderModelRow, ProviderRow } from '../schema';

type BooleanInput = 0 | 1 | boolean;
type TokenizerProfileInput = unknown;

const defaultTokenizerProfile = { kind: 'estimated' } as const;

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
  readonly providerModelId?: string;
  readonly displayName?: string;
  readonly modelType: 'chat' | 'embedding' | 'vision' | 'reranker';
  readonly contextWindow?: number | null;
  readonly tokenizerProfile?: TokenizerProfileInput;
  readonly settings?: unknown;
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
  getModel(id: string): Promise<ProviderModelRow | null>;
  findModelByProviderModelId(input: {
    readonly providerId: string;
    readonly providerModelId: string;
  }): Promise<ProviderModelRow | null>;
  updateProvider(input: UpdateProviderInput): Promise<ProviderRow>;
  updateModel(input: {
    readonly id: string;
    readonly displayName?: string;
    readonly contextWindow?: number | null;
    readonly modelType?: 'chat' | 'embedding' | 'vision' | 'reranker';
    readonly supportsStreaming?: boolean;
    readonly supportsVision?: boolean;
    readonly supportsEmbeddings?: boolean;
    readonly tokenizerProfile?: TokenizerProfileInput;
    readonly settings?: unknown;
  }): Promise<ProviderModelRow>;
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
      const providerModelId = input.providerModelId ?? input.name;
      const displayName = input.displayName ?? input.name;

      return db
        .insertInto('provider_models')
        .values({
          id: createId(),
          provider_id: input.providerId,
          name: displayName,
          provider_model_id: providerModelId,
          display_name: displayName,
          model_type: input.modelType,
          context_window: input.contextWindow ?? null,
          tokenizer_profile_json: jsonb(input.tokenizerProfile ?? defaultTokenizerProfile),
          settings_json: jsonb(input.settings ?? {}),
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

    async getModel(id) {
      return (
        (await db
          .selectFrom('provider_models')
          .selectAll()
          .where('id', '=', id)
          .executeTakeFirst()) ?? null
      );
    },

    async findModelByProviderModelId(input) {
      return (
        (await db
          .selectFrom('provider_models')
          .selectAll()
          .where('provider_id', '=', input.providerId)
          .where('provider_model_id', '=', input.providerModelId)
          .executeTakeFirst()) ?? null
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

    async updateModel(input) {
      const timestamp = nowIso();

      return db
        .updateTable('provider_models')
        .set({
          ...(input.displayName !== undefined
            ? { name: input.displayName, display_name: input.displayName }
            : {}),
          ...(input.contextWindow !== undefined ? { context_window: input.contextWindow } : {}),
          ...(input.modelType !== undefined ? { model_type: input.modelType } : {}),
          ...(input.tokenizerProfile !== undefined
            ? { tokenizer_profile_json: jsonb(input.tokenizerProfile) }
            : {}),
          ...(input.settings !== undefined ? { settings_json: jsonb(input.settings) } : {}),
          ...(input.supportsStreaming !== undefined
            ? { supports_streaming: input.supportsStreaming }
            : {}),
          ...(input.supportsVision !== undefined ? { supports_vision: input.supportsVision } : {}),
          ...(input.supportsEmbeddings !== undefined
            ? { supports_embeddings: input.supportsEmbeddings }
            : {}),
          updated_at: timestamp,
        })
        .where('id', '=', input.id)
        .returningAll()
        .executeTakeFirstOrThrow();
    },

    async replaceModels(input) {
      return db.transaction().execute(async (trx) => {
        const rows: ProviderModelRow[] = [];

        for (const model of input.models) {
          const timestamp = nowIso();
          const providerModelId = model.providerModelId ?? model.name;
          const displayName = model.displayName ?? model.name;
          const existing =
            (await trx
              .selectFrom('provider_models')
              .selectAll()
              .where('provider_id', '=', input.providerId)
              .where('provider_model_id', '=', providerModelId)
              .executeTakeFirst()) ?? null;

          if (existing !== null) {
            rows.push(
              await trx
                .updateTable('provider_models')
                .set({
                  model_type: model.modelType,
                  ...(model.tokenizerProfile !== undefined
                    ? { tokenizer_profile_json: jsonb(model.tokenizerProfile) }
                    : {}),
                  ...(model.settings !== undefined ? { settings_json: jsonb(model.settings) } : {}),
                  supports_streaming: model.supportsStreaming ?? false,
                  supports_vision: model.supportsVision ?? false,
                  supports_embeddings: model.supportsEmbeddings ?? false,
                  updated_at: timestamp,
                })
                .where('id', '=', existing.id)
                .returningAll()
                .executeTakeFirstOrThrow(),
            );
            continue;
          }

          rows.push(
            await trx
              .insertInto('provider_models')
              .values({
                id: createId(),
                provider_id: input.providerId,
                name: displayName,
                provider_model_id: providerModelId,
                display_name: displayName,
                model_type: model.modelType,
                context_window: model.contextWindow ?? null,
                tokenizer_profile_json: jsonb(model.tokenizerProfile ?? defaultTokenizerProfile),
                settings_json: jsonb(model.settings ?? {}),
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

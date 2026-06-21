import type { Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { jsonb } from '../json';
import type { InfinityDatabase, ProjectAiChatSettingsRow } from '../schema';

export type GetProjectAiChatSettingsInput = {
  readonly projectId: string;
  readonly chatKey: string;
};

export type UpsertProjectAiChatSettingsInput = GetProjectAiChatSettingsInput & {
  readonly providerId: string | null;
  readonly chatModelId: string | null;
  readonly temperature: number;
  readonly topP: number;
  readonly settings?: unknown;
};

export type ProjectAiChatSettingsRepository = {
  getSettings(input: GetProjectAiChatSettingsInput): Promise<ProjectAiChatSettingsRow | null>;
  listSettings(input: { readonly projectId: string }): Promise<ProjectAiChatSettingsRow[]>;
  upsertSettings(input: UpsertProjectAiChatSettingsInput): Promise<ProjectAiChatSettingsRow>;
  deleteSettings(input: GetProjectAiChatSettingsInput): Promise<boolean>;
};

export function createProjectAiChatSettingsRepository(
  db: Kysely<InfinityDatabase>,
): ProjectAiChatSettingsRepository {
  return {
    async getSettings(input) {
      return (
        (await db
          .selectFrom('project_ai_chat_settings')
          .selectAll()
          .where('project_id', '=', input.projectId)
          .where('chat_key', '=', input.chatKey)
          .executeTakeFirst()) ?? null
      );
    },

    async listSettings(input) {
      return db
        .selectFrom('project_ai_chat_settings')
        .selectAll()
        .where('project_id', '=', input.projectId)
        .execute();
    },

    async deleteSettings(input) {
      const result = await db
        .deleteFrom('project_ai_chat_settings')
        .where('project_id', '=', input.projectId)
        .where('chat_key', '=', input.chatKey)
        .executeTakeFirst();

      return (result.numDeletedRows ?? 0n) > 0n;
    },

    async upsertSettings(input) {
      const timestamp = nowIso();

      return db
        .insertInto('project_ai_chat_settings')
        .values({
          id: createId(),
          project_id: input.projectId,
          chat_key: input.chatKey,
          provider_id: input.providerId,
          chat_model_id: input.chatModelId,
          temperature: input.temperature,
          top_p: input.topP,
          settings_json: jsonb(input.settings ?? {}),
          created_at: timestamp,
          updated_at: timestamp,
        })
        .onConflict((oc) =>
          oc.columns(['project_id', 'chat_key']).doUpdateSet({
            provider_id: input.providerId,
            chat_model_id: input.chatModelId,
            temperature: input.temperature,
            top_p: input.topP,
            settings_json: jsonb(input.settings ?? {}),
            updated_at: timestamp,
          }),
        )
        .returningAll()
        .executeTakeFirstOrThrow();
    },
  };
}

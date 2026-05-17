import type { Kysely } from 'kysely';
import { nowIso } from '../ids';
import { decodeJson, encodeJson } from '../json';
import type { InfinityDatabase } from '../schema';

export type AppSettingsRepository = {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
};

export function createAppSettingsRepository(
  db: Kysely<InfinityDatabase>,
): AppSettingsRepository {
  return {
    async get<T>(key: string) {
      const row = await db
        .selectFrom('app_settings')
        .select('value_json')
        .where('key', '=', key)
        .executeTakeFirst();

      return row ? decodeJson<T>(row.value_json) : null;
    },

    async set(key: string, value: unknown) {
      const updatedAt = nowIso();

      await db
        .insertInto('app_settings')
        .values({
          key,
          value_json: encodeJson(value),
          updated_at: updatedAt,
        })
        .onConflict((oc) =>
          oc.column('key').doUpdateSet({
            value_json: encodeJson(value),
            updated_at: updatedAt,
          }),
        )
        .execute();
    },
  };
}

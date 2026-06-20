import { sql, type Kysely } from 'kysely';
import { nowIso } from '../ids';
import { jsonb } from '../json';
import type { InfinityDatabase, SessionRow } from '../schema';

export type ResetStorySceneGeneratedDataInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly settings: unknown;
};

export type StorySceneResetRepository = {
  resetGeneratedData(input: ResetStorySceneGeneratedDataInput): Promise<SessionRow>;
};

export function createStorySceneResetRepository(
  db: Kysely<InfinityDatabase>,
): StorySceneResetRepository {
  return {
    resetGeneratedData(input) {
      return db.transaction().execute(async (trx) => {
        const timestamp = nowIso();

        await sql`SELECT pg_advisory_xact_lock(1947337041, hashtext(${input.sessionId}))`.execute(
          trx,
        );

        const session = await trx
          .selectFrom('sessions')
          .select('id')
          .where('id', '=', input.sessionId)
          .where('project_id', '=', input.projectId)
          .forUpdate()
          .executeTakeFirst();

        if (session === undefined) {
          throw new RangeError('Сессия недоступна.');
        }

        const activeMessage = await trx
          .selectFrom('messages')
          .select('id')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .where('status', 'in', ['pending', 'streaming'])
          .limit(1)
          .executeTakeFirst();

        if (activeMessage !== undefined) {
          throw new RangeError('Нельзя очистить сцену, пока ход еще генерируется.');
        }

        await trx
          .deleteFrom('background_jobs')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();
        await trx
          .deleteFrom('chat_message_traces')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();
        await trx
          .deleteFrom('story_character_agent_runs')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();
        await trx
          .deleteFrom('story_subjective_proposals')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();
        await trx
          .deleteFrom('story_subjective_states')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();
        await trx
          .deleteFrom('story_state_deltas')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();
        await trx
          .deleteFrom('story_state_snapshots')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();
        await trx
          .deleteFrom('story_events')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();
        // Канон-события, повышенные в project-scope (session_id = null) при завершении ЭТОЙ сцены,
        // помечены источником-сессией в attributes — откатываем их по провенансу.
        await trx
          .deleteFrom('story_events')
          .where('project_id', '=', input.projectId)
          .where('session_id', 'is', null)
          .where(sql<boolean>`attributes_json->>'sourceSessionId' = ${input.sessionId}`)
          .execute();
        await trx
          .deleteFrom('summaries')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();
        await trx
          .deleteFrom('memory_events')
          .where((eb) =>
            eb.or([
              eb('session_id', '=', input.sessionId),
              sql<boolean>`memory_item_id IN (
                SELECT id
                FROM memory_items
                WHERE project_id = ${input.projectId}
                  AND session_id = ${input.sessionId}
              )`,
            ]),
          )
          .execute();
        await trx
          .deleteFrom('memory_candidates')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();
        await trx
          .deleteFrom('memory_items')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();
        await trx
          .deleteFrom('messages')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();

        return trx
          .updateTable('sessions')
          .set({
            settings_json: jsonb(input.settings),
            last_message_at: null,
            updated_at: timestamp,
          })
          .where('id', '=', input.sessionId)
          .where('project_id', '=', input.projectId)
          .returningAll()
          .executeTakeFirstOrThrow();
      });
    },
  };
}

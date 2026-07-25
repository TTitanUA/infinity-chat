import { sql, type Kysely } from 'kysely';
import { nowIso } from '../ids';
import { jsonb } from '../json';
import type { InfinityDatabase, SessionRow } from '../schema';
import {
  revertStorySceneRevisionsInExecutor,
  type RevertStorySceneResult,
} from './story-entity-revisions';
import { rollbackStorySubjectiveStatesForMessagesInExecutor } from './story-subjective';

export type ResetStorySceneGeneratedDataInput = {
  readonly projectId: string;
  readonly sessionId: string;
  // Вызывается ПОД advisory-локом после forUpdate-чтения сессии: сервис парсит актуальные
  // настройки сцены, авторитетно бросает фазовые гейты (RangeError) и возвращает пересобранные
  // draft-настройки для записи.
  readonly buildSettings: (currentSettingsJson: unknown) => unknown;
};

export type ResetStorySceneGeneratedDataResult = {
  readonly session: SessionRow;
  // id удалённой сессионной памяти — сервис best-effort чистит по ним векторный индекс.
  readonly deletedMemoryItemIds: string[];
  readonly revert: RevertStorySceneResult;
};

export type StorySceneResetRepository = {
  resetGeneratedData(
    input: ResetStorySceneGeneratedDataInput,
  ): Promise<ResetStorySceneGeneratedDataResult>;
};

export function createStorySceneResetRepository(
  db: Kysely<InfinityDatabase>,
): StorySceneResetRepository {
  return {
    resetGeneratedData(input) {
      // Одна транзакция на весь откат сцены (редизайн resetGenerated): pre-image replay психики,
      // страховочный revert ревизий и все делиты либо применяются целиком, либо не применяются
      // вовсе — прежняя раздельная пара транзакций (revertScene ДО гвардов) оставляла проект в
      // полу-откаченном состоянии при отказе/падении между ними.
      return db.transaction().execute(async (trx) => {
        const timestamp = nowIso();

        // Шаг 1: advisory-лок + forUpdate-чтение сессии — сериализует reset с самим собой и с
        // конкурентными правками настроек сцены.
        await sql`SELECT pg_advisory_xact_lock(1947337041, hashtext(${input.sessionId}))`.execute(
          trx,
        );

        const session = await trx
          .selectFrom('sessions')
          .selectAll()
          .where('id', '=', input.sessionId)
          .where('project_id', '=', input.projectId)
          .forUpdate()
          .executeTakeFirst();

        if (session === undefined) {
          throw new RangeError('Сессия недоступна.');
        }

        // Шаг 2: пересборка настроек ПОД локом — колбэк сервиса повторяет фазовые гейты
        // авторитетно (между ранней проверкой сервиса и транзакцией фаза могла смениться).
        const settings = input.buildSettings(session.settings_json);

        // Шаг 3: гварды живой работы — активный ход и запущенная фоновая задача сцены.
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

        // Running-джоб (scene-checkpoint и т.п.) пишет по уже прочитанным строкам — удаление
        // из-под него воскресило бы сводку по несуществующим сообщениям. Queued-джобы не
        // блокируют: их снимает делит background_jobs ниже.
        const runningJob = await trx
          .selectFrom('background_jobs')
          .select('id')
          .where('session_id', '=', input.sessionId)
          .where('status', '=', 'running')
          .limit(1)
          .executeTakeFirst();

        if (runningJob !== undefined) {
          throw new RangeError('Дождитесь завершения фоновой задачи сцены.');
        }

        // Шаг 4: id ассистентских сообщений (pre-image replay) и памяти сцены (чистка векторов) —
        // собираем ДО делитов, пока строки живы.
        const assistantMessages = await trx
          .selectFrom('messages')
          .select('id')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .where('role', '=', 'assistant')
          .execute();
        const memoryItems = await trx
          .selectFrom('memory_items')
          .select('id')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();

        // Шаг 5: pre-image replay — project-scope durable-психика возвращается «как до сцены»
        // (update→restore, create→delete); гвард «последний писатель» встроен в executor.
        // Обязательно ДО удаления сообщений: FK журнала pre-image — CASCADE по messages.
        await rollbackStorySubjectiveStatesForMessagesInExecutor(trx, {
          sessionId: input.sessionId,
          assistantMessageIds: assistantMessages.map((row) => row.id),
        });

        // Шаг 6: страховочный revert ревизий по source_session_id (не по scene key = title:
        // переименование/одноимённость сцены не задевают чужой durable-вклад). Для незавершённой
        // сцены ревизий обычно ноль (их пишет только completion-apply) — ненулевые счётчики
        // сервис репортит как неожиданное легаси.
        const revert = await revertStorySceneRevisionsInExecutor(trx, {
          projectId: input.projectId,
          filter: { kind: 'sessionId', sourceSessionId: input.sessionId },
        });

        // Шаг 7: сессионные данные сцены.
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
          .deleteFrom('story_subjective_proposals')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .execute();
        // ТОЛЬКО не-project scope: project-scope durable-психику уже обработал replay шага 5, а
        // её строки без pre-image (GM-reveal/легаси) намеренно переживают — under-delete вместо
        // прежнего over-delete, убивавшего вклад прошлых сцен через рефреш session_id.
        await trx
          .deleteFrom('story_subjective_states')
          .where('project_id', '=', input.projectId)
          .where('session_id', '=', input.sessionId)
          .where('scope', '<>', 'project')
          .execute();
        // Остатки pre-image журнала сцены (например, от ранее выкинутых веток) снимаем явно, не
        // полагаясь на каскад messages.
        await trx
          .deleteFrom('story_subjective_preimages')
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
        // помечены источником-сессией в attributes — откатываем их по провенансу. Для незавершённой
        // сцены таких быть не должно (фазовый гейт), это легаси-гигиена.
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

        // Шаг 8: настройки + сброс отметки последнего сообщения.
        const updatedSession = await trx
          .updateTable('sessions')
          .set({
            settings_json: jsonb(settings),
            last_message_at: null,
            updated_at: timestamp,
          })
          .where('id', '=', input.sessionId)
          .where('project_id', '=', input.projectId)
          .returningAll()
          .executeTakeFirstOrThrow();

        return {
          session: updatedSession,
          deletedMemoryItemIds: memoryItems.map((row) => row.id),
          revert,
        };
      });
    },
  };
}

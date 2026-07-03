import type { Repositories } from '@main/db/repositories';
import type { ProjectRow, SessionRow } from '@main/db/schema';
import { buildStoryCanonContext } from './story-canon-context';
import type { StoryCanonSemanticRetriever } from './story-canon-semantic-retriever';
import { resolveStoryRerankerSelection } from './story-reranker-selection';
import { createHttpStoryReranker } from './story-reranker';

/**
 * Recall соавтора (Ф5): канон истории + отобранная проектная память под текст сообщения автора.
 * По духу — то же самое, что и `buildStoryCharacterSceneKnowledge` (character-setup), но своя
 * упрощённая копия, а не переиспользование приватной `selectStoryProjectMemories` — соавтору не
 * нужны profileContext/subjectiveContext/relationFacts, только канон + память.
 *
 * ВАЖНО: recall НИКОГДА не должен ронять ход соавтора — сеть/реранкер могут быть недоступны, это
 * не повод потерять ответ диспетчера. Любая ошибка глушится в {canonContext:null, memories:[]}.
 *
 * Известное ограничение (сознательно не чиним в Ф5-A): семантический ретривер канона отдаёт только
 * visibility!=='private' сущности/события. Приватные сущности соавтор всё равно видит — но через
 * ДИРЕКТОРИЮ снапшота (copilot-project-snapshot.ts), не через этот recall.
 */

export type CopilotRecallResult = {
  readonly canonContext: string | null;
  readonly memories: readonly string[];
};

export type CopilotRecall = (query: string) => Promise<CopilotRecallResult>;

const COPILOT_RECALL_TOP_K = 8;
const COPILOT_RECALL_CANDIDATE_TEXT_MAX = 600;

const EMPTY_RECALL_RESULT: CopilotRecallResult = { canonContext: null, memories: [] };

export function createCopilotRecall(input: {
  readonly repositories: Repositories;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly semanticRetriever?: StoryCanonSemanticRetriever;
}): CopilotRecall {
  return async (query: string): Promise<CopilotRecallResult> => {
    try {
      const [canonContext, memories] = await Promise.all([
        recallCopilotCanonContext(input, query),
        selectCopilotProjectMemories(input, query),
      ]);

      return { canonContext, memories };
    } catch {
      // Recall — вспомогательный контекст, а не ядро хода: сеть/реранкер/БД могут упасть, но
      // диспетчер/операция должны всё равно получить ответ (пусть и без найденного контекста).
      return EMPTY_RECALL_RESULT;
    }
  };
}

async function recallCopilotCanonContext(
  input: {
    readonly repositories: Repositories;
    readonly project: ProjectRow;
    readonly session: SessionRow;
    readonly semanticRetriever?: StoryCanonSemanticRetriever;
  },
  query: string,
): Promise<string | null> {
  try {
    const canon = await buildStoryCanonContext({
      repositories: input.repositories,
      project: input.project,
      session: input.session,
      semanticQuery: query,
      ...(input.semanticRetriever === undefined ? {} : { semanticRetriever: input.semanticRetriever }),
    });

    return canon.message?.content ?? null;
  } catch {
    return null;
  }
}

// Проектная память под запрос автора: реранкер отбирает top-K, когда сконфигурирован и запрос
// непуст; иначе — упорядоченный фолбэк (pinned → priority → updated_at, все убыв.), top-K.
async function selectCopilotProjectMemories(
  input: { readonly repositories: Repositories; readonly project: ProjectRow; readonly session: SessionRow },
  query: string,
): Promise<string[]> {
  const { repositories } = input;
  const rows = await repositories.memory.listProjectMemory({
    projectId: input.project.id,
    sessionId: input.session.id,
  });
  const active = rows
    .filter((row) => row.status === 'active' && row.content.trim().length > 0)
    .map((row) => ({
      id: row.id,
      content: row.content.trim(),
      pinned: row.pinned,
      priority: row.priority,
      updatedAt: row.updated_at,
    }));

  if (active.length === 0) {
    return [];
  }

  const trimmedQuery = query.trim();
  const selection = await resolveStoryRerankerSelection(repositories, input.project);

  if (selection !== undefined && trimmedQuery.length > 0) {
    const reranker = createHttpStoryReranker();

    try {
      const result = await reranker.rerank({
        query: trimmedQuery,
        candidates: active.map((row) => ({
          id: row.id,
          kind: 'mem' as const,
          text: row.content.slice(0, COPILOT_RECALL_CANDIDATE_TEXT_MAX),
        })),
        selection,
        topK: COPILOT_RECALL_TOP_K,
      });

      return result.selected.map((ranked) => ranked.candidate.text);
    } catch {
      // Реранкер упал — отдаём упорядоченный фолбэк ниже.
    }
  }

  return orderCopilotMemoryFallback(active)
    .slice(0, COPILOT_RECALL_TOP_K)
    .map((row) => row.content);
}

function orderCopilotMemoryFallback<
  T extends { readonly pinned: boolean; readonly priority: number; readonly updatedAt: unknown },
>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (left, right) =>
      Number(right.pinned) - Number(left.pinned) ||
      right.priority - left.priority ||
      toTimestamp(right.updatedAt) - toTimestamp(left.updatedAt),
  );
}

function toTimestamp(value: unknown): number {
  if (value instanceof Date) {
    return value.getTime();
  }

  const parsed = typeof value === 'string' ? Date.parse(value) : NaN;

  return Number.isFinite(parsed) ? parsed : 0;
}

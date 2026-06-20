import {
  rerankDocumentsOverHttp,
  type HttpRerankerConfig,
  type RerankIdScore,
} from '@main/providers/http-reranker';
import { resolveProviderLoopbackHost } from '@main/providers/provider-loopback';
import type { StoryCandidate } from '@shared/story-scene-memory';

/**
 * Реранкер хода сцены v2 (keystone retrieval'а — см. `00plans/story-turn-loop-v2-plan.md`).
 *
 * Ранжирует пул кандидатов под запрос конкретного потребителя (НПС / писатель) и отдаёт top-k.
 * Это НЕ LLM-вызов: cross-encoder по HTTP, <1с. Fail-loud: если реранкер не сконфигурирован —
 * ход не стартует (никаких тихих фоллбэков, реранкер — ядро, не опция).
 */

type FetchLike = typeof fetch;

export type StoryRerankerSelection = {
  readonly modelId: string;
  readonly endpoint: string;
  readonly apiKey?: string;
  readonly model: string;
};

export type StoryRankedCandidate = {
  readonly candidate: StoryCandidate;
  readonly score?: number;
};

// Данные для инспектора retrieval'а: что подали, что отобрали, с какими скорами.
export type StoryRerankDebug = {
  readonly modelId: string;
  readonly query: string;
  readonly candidateCount: number;
  readonly topK: number;
  readonly ranked: readonly RerankIdScore[];
};

export type StoryRerankResult = {
  readonly selected: readonly StoryRankedCandidate[];
  readonly debug: StoryRerankDebug;
};

export type StoryReranker = {
  readonly rerank: (input: {
    readonly query: string;
    readonly candidates: readonly StoryCandidate[];
    readonly selection: StoryRerankerSelection;
    readonly topK: number;
  }) => Promise<StoryRerankResult>;
};

export class StoryRerankerUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StoryRerankerUnavailableError';
  }
}

// Fail-loud precheck. Вызывается на входе хода: нет конфигурации реранкера → жёсткая ошибка.
export function assertStoryRerankerSelection(
  selection: StoryRerankerSelection | null | undefined,
): asserts selection is StoryRerankerSelection {
  if (
    selection === null ||
    selection === undefined ||
    selection.endpoint.length === 0 ||
    selection.model.length === 0
  ) {
    throw new StoryRerankerUnavailableError(
      'Реранкер сцены недоступен: модель и endpoint не сконфигурированы для проекта. Ход не может стартовать.',
    );
  }
}

export type HttpStoryRerankerOptions = {
  readonly fetch?: FetchLike;
  readonly timeoutMs?: number;
  readonly loopbackHost?: string;
};

export function createHttpStoryReranker(options: HttpStoryRerankerOptions = {}): StoryReranker {
  const fetchImpl = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const loopbackHost = options.loopbackHost ?? resolveProviderLoopbackHost();

  return {
    async rerank(input) {
      assertStoryRerankerSelection(input.selection);

      // Уникальный ключ кандидата = `kind:id` — разводит коллизии id между видами кандидатов
      // и не зависит от того, отдаёт сервер index или id.
      const keyOf = (candidate: StoryCandidate): string => `${candidate.kind}:${candidate.id}`;
      const debugBase = {
        modelId: input.selection.modelId,
        query: input.query,
        candidateCount: input.candidates.length,
        topK: input.topK,
      };

      if (input.candidates.length === 0) {
        return { selected: [], debug: { ...debugBase, ranked: [] } };
      }

      const config: HttpRerankerConfig = {
        endpoint: input.selection.endpoint,
        apiKey: input.selection.apiKey ?? '',
        model: input.selection.model,
      };
      const ranked = await rerankDocumentsOverHttp({
        fetchImpl,
        timeoutMs,
        config,
        query: input.query,
        documents: input.candidates.map((candidate) => candidate.text),
        ids: input.candidates.map(keyOf),
        ...(loopbackHost === undefined ? {} : { loopbackHost }),
      });

      const byKey = new Map(input.candidates.map((candidate) => [keyOf(candidate), candidate]));
      const selected: StoryRankedCandidate[] = [];

      for (const entry of ranked) {
        const candidate = byKey.get(entry.id);

        if (candidate === undefined) {
          continue;
        }

        selected.push({ candidate, ...(entry.score === undefined ? {} : { score: entry.score }) });

        if (selected.length >= input.topK) {
          break;
        }
      }

      return { selected, debug: { ...debugBase, ranked } };
    },
  };
}

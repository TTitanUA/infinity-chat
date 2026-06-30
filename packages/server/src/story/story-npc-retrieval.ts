import type { StoryCandidate } from '@shared/story-scene-memory';
import { selectStoryCandidatesForSubject } from './story-candidate-pool';
import type {
  StoryReranker,
  StoryRerankerSelection,
  StoryRerankResult,
} from './story-reranker';

/**
 * Запрос на реранк под конкретного НПС и параллельный реранк активных НПС (шаг 5 пайплайна).
 *
 * Запрос НПС = его агенда + текущий фокус (currentThought/drive) + beatHint + действие игрока +
 * с кем взаимодействует. Реранкер по этому запросу выбирает top-k из общего пула под этого НПС —
 * у каждого свой срез, поэтому индивидуальность не плывёт.
 */
export function buildStoryNpcRerankQuery(input: {
  readonly agenda: string;
  readonly currentThought: string | null;
  readonly drive: string | null;
  readonly beatHint: string | null;
  readonly visibleAction: string;
  readonly addressees: readonly string[];
}): string {
  const addresseeLine =
    input.addressees.length > 0 ? `с кем: ${input.addressees.join(', ')}` : null;

  return [
    input.agenda,
    input.currentThought,
    input.drive,
    input.beatHint,
    input.visibleAction,
    addresseeLine,
  ]
    .map((part) => part?.trim() ?? '')
    .filter((part) => part.length > 0)
    .join('. ');
}

export type StoryNpcRerankRequest = {
  readonly entityId: string;
  readonly query: string;
  // Глубина контекста этого НПС (№ 9 п.2). Не задано → общий `topK` запроса.
  readonly topK?: number;
};

// Реранкаем общий пул под каждого активного НПС параллельно; возвращаем срез на entityId.
// Пул перед реранком субъект-скоупится под холдера (firewall Ф3): чужие субъект-привязанные
// кандидаты (связи/память другого персонажа) в его срез не попадают.
export async function rerankStoryCandidatesForNpcs(input: {
  readonly reranker: StoryReranker;
  readonly selection: StoryRerankerSelection;
  readonly pool: readonly StoryCandidate[];
  readonly requests: readonly StoryNpcRerankRequest[];
  readonly topK: number;
}): Promise<Map<string, StoryRerankResult>> {
  const entries = await Promise.all(
    input.requests.map(
      async (request) =>
        [
          request.entityId,
          await input.reranker.rerank({
            query: request.query,
            candidates: selectStoryCandidatesForSubject(input.pool, request.entityId),
            selection: input.selection,
            topK: request.topK ?? input.topK,
          }),
        ] as const,
    ),
  );

  return new Map(entries);
}

import { ProviderError } from '@main/providers/provider-errors';
import { rewriteLoopbackHost } from '@main/providers/provider-loopback';

/**
 * Generic cross-encoder rerank-over-HTTP protocol (bge / OpenAI-compatible `/rerank`).
 * Shared by the chat memory reranker and the story turn-loop reranker so the wire format
 * lives in exactly one place. Callers map their own candidate ids onto the returned order.
 */

type FetchLike = typeof fetch;

export type HttpRerankerConfig = {
  readonly endpoint: string;
  readonly apiKey: string;
  readonly model: string;
};

export type RerankIdScore = {
  readonly id: string;
  readonly score?: number;
};

type RerankResultEntry = {
  readonly id?: unknown;
  readonly index?: unknown;
  readonly relevance_score?: unknown;
  readonly score?: unknown;
};

type RerankResponsePayload = {
  readonly results?: unknown;
  readonly data?: unknown;
};

export async function rerankDocumentsOverHttp(input: {
  readonly fetchImpl: FetchLike;
  readonly timeoutMs: number;
  readonly config: HttpRerankerConfig;
  readonly query: string;
  readonly documents: readonly string[];
  readonly ids: readonly string[];
  // Когда бэкенд в Docker, а реранкер слушает на loopback хоста (127.0.0.1 / localhost) — переписываем
  // хост на шлюз контейнера, иначе fetch не достучится. См. provider-loopback и openai-compatible-adapter.
  readonly loopbackHost?: string;
}): Promise<RerankIdScore[]> {
  const response = await requestRerank(input.fetchImpl, input.timeoutMs, {
    endpoint: rewriteLoopbackHost(input.config.endpoint, input.loopbackHost),
    apiKey: input.config.apiKey,
    model: input.config.model,
    query: input.query,
    documents: input.documents,
  });

  return mapRerankEntriesToIds(extractRerankEntries(response), input.ids);
}

async function requestRerank(
  fetchImpl: FetchLike,
  timeoutMs: number,
  input: {
    readonly endpoint: string;
    readonly apiKey: string;
    readonly model: string;
    readonly query: string;
    readonly documents: readonly string[];
  },
): Promise<RerankResponsePayload> {
  let response: Response;

  try {
    response = await fetchImpl(input.endpoint, {
      body: JSON.stringify({
        model: input.model,
        query: input.query,
        documents: input.documents,
      }),
      headers: {
        ...(input.apiKey.length > 0 ? { Authorization: `Bearer ${input.apiKey}` } : {}),
        'Content-Type': 'application/json',
      },
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new ProviderError({
      code: 'provider_network',
      message: error instanceof Error ? error.message : 'Reranker request failed.',
      retryable: true,
    });
  }

  if (!response.ok) {
    throw new ProviderError({
      code:
        response.status === 401 || response.status === 403
          ? 'provider_auth'
          : 'provider_bad_request',
      message: `Reranker returned HTTP ${response.status}.`,
      status: response.status,
    });
  }

  return (await response.json()) as RerankResponsePayload;
}

function extractRerankEntries(payload: RerankResponsePayload): RerankResultEntry[] {
  const entries = Array.isArray(payload.results)
    ? payload.results
    : Array.isArray(payload.data)
      ? payload.data
      : [];

  return entries.filter(isRerankResultEntry);
}

function mapRerankEntriesToIds(
  entries: readonly RerankResultEntry[],
  ids: readonly string[],
): RerankIdScore[] {
  const results: RerankIdScore[] = [];

  for (const entry of entries) {
    const id = resolveEntryId(entry, ids);

    if (id === null) {
      continue;
    }

    results.push({ id, ...optionalScore(entry) });
  }

  return results;
}

function isRerankResultEntry(value: unknown): value is RerankResultEntry {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function resolveEntryId(entry: RerankResultEntry, ids: readonly string[]): string | null {
  if (typeof entry.id === 'string' && entry.id.length > 0) {
    return entry.id;
  }

  if (typeof entry.index !== 'number' || !Number.isInteger(entry.index)) {
    return null;
  }

  return ids[entry.index] ?? null;
}

function optionalScore(entry: RerankResultEntry): { readonly score?: number } {
  const score = typeof entry.relevance_score === 'number' ? entry.relevance_score : entry.score;

  return typeof score === 'number' && Number.isFinite(score) ? { score } : {};
}

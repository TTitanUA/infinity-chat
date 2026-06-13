import { ProviderError } from '@main/providers/provider-errors';
import type {
  MemoryReranker,
  MemoryRerankerCandidate,
  MemoryRerankerResult,
  MemoryRerankerSelection,
} from './memory-context-retriever';

type FetchLike = typeof fetch;

export type HttpMemoryRerankerOptions = {
  readonly fetch?: FetchLike;
  readonly timeoutMs?: number;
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

export function createHttpMemoryReranker(options: HttpMemoryRerankerOptions = {}): MemoryReranker {
  const fetchImpl = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30000;

  return {
    async rerankMemory(input) {
      const config = parseConfiguredReranker(input.reranker);
      const response = await requestRerank(fetchImpl, timeoutMs, {
        ...config,
        query: input.query,
        documents: input.candidates.map((candidate) => candidate.content),
      });

      return parseRerankResponse(response, input.candidates);
    },
  };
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

function parseConfiguredReranker(input: MemoryRerankerSelection): {
  readonly endpoint: string;
  readonly apiKey: string;
  readonly model: string;
} {
  if (!input.endpoint || !input.model) {
    throw new ProviderError({
      code: 'provider_bad_request',
      message: 'Reranker endpoint and model are required.',
    });
  }

  return {
    endpoint: input.endpoint,
    apiKey: input.apiKey ?? '',
    model: input.model,
  };
}

function parseRerankResponse(
  payload: RerankResponsePayload,
  candidates: readonly MemoryRerankerCandidate[],
): MemoryRerankerResult[] {
  const entries = Array.isArray(payload.results)
    ? payload.results
    : Array.isArray(payload.data)
      ? payload.data
      : [];
  const results: MemoryRerankerResult[] = [];

  for (const entry of entries) {
    if (!isRerankResultEntry(entry)) {
      continue;
    }

    const id = resolveResultId(entry, candidates);

    if (id === null) {
      continue;
    }

    results.push({
      id,
      ...optionalScore(entry),
    });
  }

  return results;
}

function isRerankResultEntry(value: unknown): value is RerankResultEntry {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function resolveResultId(
  entry: RerankResultEntry,
  candidates: readonly MemoryRerankerCandidate[],
): string | null {
  if (typeof entry.id === 'string' && entry.id.length > 0) {
    return entry.id;
  }

  if (typeof entry.index !== 'number' || !Number.isInteger(entry.index)) {
    return null;
  }

  return candidates[entry.index]?.id ?? null;
}

function optionalScore(entry: RerankResultEntry): { readonly score?: number } {
  const score = typeof entry.relevance_score === 'number' ? entry.relevance_score : entry.score;

  return typeof score === 'number' && Number.isFinite(score) ? { score } : {};
}

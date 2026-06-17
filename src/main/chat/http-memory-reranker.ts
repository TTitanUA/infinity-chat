import { ProviderError } from '@main/providers/provider-errors';
import { rerankDocumentsOverHttp, type HttpRerankerConfig } from '@main/providers/http-reranker';
import type { MemoryReranker, MemoryRerankerSelection } from './memory-context-retriever';

type FetchLike = typeof fetch;

export type HttpMemoryRerankerOptions = {
  readonly fetch?: FetchLike;
  readonly timeoutMs?: number;
};

export function createHttpMemoryReranker(options: HttpMemoryRerankerOptions = {}): MemoryReranker {
  const fetchImpl = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30000;

  return {
    async rerankMemory(input) {
      return rerankDocumentsOverHttp({
        fetchImpl,
        timeoutMs,
        config: parseConfiguredReranker(input.reranker),
        query: input.query,
        documents: input.candidates.map((candidate) => candidate.content),
        ids: input.candidates.map((candidate) => candidate.id),
      });
    },
  };
}

function parseConfiguredReranker(input: MemoryRerankerSelection): HttpRerankerConfig {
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

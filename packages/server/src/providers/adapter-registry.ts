import { createMockProviderAdapter } from './mock-provider-adapter';
import { createOpenAiCompatibleAdapter } from './openai-compatible-adapter';
import { resolveProviderLoopbackHost } from './provider-loopback';
import type { ProviderAdapter, ProviderKind } from './types';

export type ProviderAdapterRegistry = {
  readonly get: (kind: ProviderKind) => ProviderAdapter;
};

export function createProviderAdapterRegistry(): ProviderAdapterRegistry {
  const loopbackHost = resolveProviderLoopbackHost();
  const adapters = new Map<ProviderKind, ProviderAdapter>([
    ['mock', createMockProviderAdapter()],
    [
      'openai-compatible',
      createOpenAiCompatibleAdapter(loopbackHost !== undefined ? { loopbackHost } : {}),
    ],
  ]);

  return {
    get(kind) {
      const adapter = adapters.get(kind);

      if (!adapter) {
        throw new RangeError(`Unsupported provider adapter kind: ${kind}`);
      }

      return adapter;
    },
  };
}

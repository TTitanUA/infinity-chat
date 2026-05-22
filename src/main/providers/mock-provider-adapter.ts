import type { ProviderAdapter, ProviderChatStreamInput } from './types';

type MockProviderAdapterOptions = {
  readonly chunkSize?: number;
};

function buildMockResponse(input: ProviderChatStreamInput): string {
  const lastUserMessage = [...input.messages].reverse().find((message) => message.role === 'user');

  return `Mock ответ: ${lastUserMessage?.content ?? 'пустой запрос'}`;
}

export function createMockProviderAdapter(
  options: MockProviderAdapterOptions = {},
): ProviderAdapter {
  const chunkSize = options.chunkSize ?? 8;

  return {
    kind: 'mock',

    async listModels() {
      return [
        {
          name: 'mock-chat',
          modelType: 'chat',
          contextWindow: 8192,
          supportsStreaming: true,
          supportsVision: false,
          supportsEmbeddings: false,
        },
        {
          name: 'mock-embeddings',
          modelType: 'embedding',
          contextWindow: null,
          supportsStreaming: false,
          supportsVision: false,
          supportsEmbeddings: true,
        },
        {
          name: 'mock-vision',
          modelType: 'vision',
          contextWindow: 8192,
          supportsStreaming: false,
          supportsVision: true,
          supportsEmbeddings: false,
        },
        {
          name: 'mock-reranker',
          modelType: 'reranker',
          contextWindow: 4096,
          supportsStreaming: false,
          supportsVision: false,
          supportsEmbeddings: false,
        },
      ];
    },

    async *streamChat(input) {
      const response = buildMockResponse(input);

      for (let index = 0; index < response.length; index += chunkSize) {
        if (input.signal.aborted) {
          return;
        }

        yield { type: 'delta', delta: response.slice(index, index + chunkSize) };
      }

      yield { type: 'completed', finishReason: 'stop' };
    },
  };
}

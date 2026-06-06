import type { ProviderAdapter, ProviderChatCompletionInput } from './types';

type MockProviderAdapterOptions = {
  readonly chunkSize?: number;
};

function buildMockResponse(input: ProviderChatCompletionInput): string {
  const promptText = input.messages.map((message) => message.content).join('\n');

  if (promptText.includes('scene-state continuity extraction pass')) {
    return JSON.stringify({
      version: 1,
      stats: [],
      flags: [],
      scene: {},
      debug: {
        mechanicsUsed: ['mock'],
        rationale: 'Mock scene-state extraction leaves state unchanged.',
      },
    });
  }

  if (promptText.includes('story character agent intent request')) {
    const displayName =
      promptText.match(/^agent\.displayName:\s*(.+)$/imu)?.[1]?.trim() || 'Персонаж';

    return JSON.stringify({
      publicIntent: `${displayName} reacts to the player action in the mock scene.`,
      speech: 'Я рядом.',
      action: 'stays present in the scene',
      visibleEmotion: 'calm',
      publicConstraints: ['mock-intent'],
    });
  }

  if (promptText.includes('Сгенерируй варианты следующего действия игрока')) {
    return JSON.stringify({
      choices: [
        {
          label: 'Осмотреться',
          actionText: 'Я внимательно осматриваюсь и ищу тихую деталь, с которой можно начать.',
          tags: ['observe'],
          risk: null,
          tone: 'calm',
          mechanicHooks: {},
          rationale: 'Mock choice for E2E story smoke.',
        },
        {
          label: 'Поговорить',
          actionText: 'Я мягко начинаю разговор и уточняю, что здесь происходит.',
          tags: ['social'],
          risk: null,
          tone: 'warm',
          mechanicHooks: {},
          rationale: 'Mock choice for E2E story smoke.',
        },
        {
          label: 'Действовать',
          actionText: 'Я выбираю простое действие, которое двигает сцену вперед.',
          tags: ['act'],
          risk: null,
          tone: 'direct',
          mechanicHooks: {},
          rationale: 'Mock choice for E2E story smoke.',
        },
      ],
    });
  }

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

    async completeChat(input) {
      return {
        content: buildMockResponse(input),
        finishReason: 'stop',
      };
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

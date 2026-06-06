// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createMockProviderAdapter } from '@main/providers/mock-provider-adapter';
import type { ProviderChatMessage } from '@main/providers/types';

async function collectMockText(messages: readonly ProviderChatMessage[]): Promise<string> {
  const adapter = createMockProviderAdapter({ chunkSize: 6 });
  const chunks: string[] = [];

  for await (const event of adapter.streamChat({
    providerId: 'provider-1',
    model: 'mock-chat',
    messages,
    settings: {},
    signal: new AbortController().signal,
  })) {
    if (event.type === 'delta') {
      chunks.push(event.delta);
    }
  }

  return chunks.join('');
}

describe('mock provider adapter', () => {
  it('completes chat with the full deterministic mock response', async () => {
    const adapter = createMockProviderAdapter({ chunkSize: 1 });

    await expect(
      adapter.completeChat({
        providerId: 'provider-1',
        model: 'mock-chat',
        messages: [{ role: 'user', content: 'Привет' }],
        settings: {},
        signal: new AbortController().signal,
      }),
    ).resolves.toEqual({
      content: 'Mock ответ: Привет',
      finishReason: 'stop',
    });
  });

  it('lists deterministic mock models', async () => {
    const adapter = createMockProviderAdapter();

    await expect(adapter.listModels({ providerId: 'provider-1', settings: {} })).resolves.toEqual([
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
    ]);
  });

  it('streams a deterministic response in content deltas', async () => {
    await expect(collectMockText([{ role: 'user', content: 'Привет' }])).resolves.toBe(
      'Mock ответ: Привет',
    );
  });

  it('returns deterministic JSON for legacy story scene-state extraction prompts', async () => {
    const raw = await collectMockText([
      {
        role: 'system',
        content:
          'You are a scene-state continuity extraction pass for an interactive story runtime.',
      },
      { role: 'user', content: 'Player action: открыть дверь' },
    ]);

    expect(JSON.parse(raw)).toEqual({
      version: 1,
      stats: [],
      flags: [],
      scene: {},
      debug: {
        mechanicsUsed: ['mock'],
        rationale: 'Mock scene-state extraction leaves state unchanged.',
      },
    });
  });

  it('returns deterministic JSON for story character agent intent prompts', async () => {
    const raw = await collectMockText([
      {
        role: 'system',
        content: 'story character agent intent request\nagent.displayName: Анна',
      },
      { role: 'user', content: 'Return JSON shape:' },
    ]);

    expect(JSON.parse(raw)).toEqual({
      publicIntent: 'Анна reacts to the player action in the mock scene.',
      speech: 'Я рядом.',
      action: 'stays present in the scene',
      visibleEmotion: 'calm',
      publicConstraints: ['mock-intent'],
    });
  });

  it('returns deterministic JSON for story choice generation prompts', async () => {
    const raw = await collectMockText([
      {
        role: 'user',
        content:
          'Сгенерируй варианты следующего действия игрока для интерактивной истории.\nНужно 3 вариантов.',
      },
    ]);

    expect(JSON.parse(raw)).toEqual({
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
  });
});

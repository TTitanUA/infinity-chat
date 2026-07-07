// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import {
  buildCopilotDispatcherMessages,
  buildCopilotDispatcherSystemPrompt,
  CopilotDispatcherError,
  runCopilotDispatcher,
  sanitizeCopilotDispatcherRaw,
} from '@main/story/copilot-dispatcher';
import type { CopilotOperationKind } from '@shared/story-copilot';
import type { StoryStageCall } from '@main/story/story-stage-model-selection';

function adapterReturning(...contents: string[]): { adapter: ProviderAdapter; completeChat: ReturnType<typeof vi.fn> } {
  const queue = [...contents];
  const completeChat = vi.fn(
    async (): Promise<ProviderChatCompletionResult> => ({
      content: queue.shift() ?? '{}',
      finishReason: 'stop',
    }),
  );

  return {
    adapter: { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never,
    completeChat,
  };
}

function stageCall(adapter: ProviderAdapter): StoryStageCall {
  return { adapter, providerId: 'provider-1', model: 'model-1', settings: {} };
}

const BASE_MESSAGES = buildCopilotDispatcherMessages({
  snapshotBlock: '[Параметры истории]\nЖанры: Мистика.',
  recall: { canonContext: null, memories: [] },
  threadHistory: [],
  userMessage: 'Создай нового персонажа — соседку Анны.',
});

describe('runCopilotDispatcher', () => {
  it('returns a reply decision parsed on the first attempt', async () => {
    const { adapter, completeChat } = adapterReturning(
      JSON.stringify({ action: 'reply', text: 'Уточни, о каком персонаже речь.' }),
    );

    const decision = await runCopilotDispatcher({ call: stageCall(adapter), messages: BASE_MESSAGES });

    expect(decision).toEqual({ action: 'reply', text: 'Уточни, о каком персонаже речь.' });
    expect(completeChat).toHaveBeenCalledTimes(1);
  });

  it('returns an operation decision for entity.create with kindId', async () => {
    const { adapter } = adapterReturning(
      JSON.stringify({
        action: 'operation',
        operation: 'entity.create',
        kindId: 'character',
        instruction: 'Создай соседку Анны по имени Ольга.',
      }),
    );

    const decision = await runCopilotDispatcher({ call: stageCall(adapter), messages: BASE_MESSAGES });

    expect(decision).toEqual({
      action: 'operation',
      operation: 'entity.create',
      kindId: 'character',
      instruction: 'Создай соседку Анны по имени Ольга.',
    });
  });

  it('retries once on garbage, includes the retry hint on the second call, and captures both traces', async () => {
    const { adapter, completeChat } = adapterReturning(
      'это не json вообще',
      JSON.stringify({ action: 'reply', text: 'Готово со второй попытки.' }),
    );
    const traces: unknown[] = [];

    const decision = await runCopilotDispatcher({
      call: stageCall(adapter),
      messages: BASE_MESSAGES,
      captureTrace: (trace) => traces.push(trace),
    });

    expect(decision).toEqual({ action: 'reply', text: 'Готово со второй попытки.' });
    expect(completeChat).toHaveBeenCalledTimes(2);
    expect(traces).toHaveLength(2);

    const secondCallArgs = completeChat.mock.calls[1]?.[0] as { messages: { role: string; content: string }[] };
    const hasRetryHint = secondCallArgs.messages.some(
      (message) => message.role === 'system' && message.content.includes('не распарсился'),
    );

    expect(hasRetryHint).toBe(true);

    const firstCallArgs = completeChat.mock.calls[0]?.[0] as { messages: { role: string; content: string }[] };
    const firstHasRetryHint = firstCallArgs.messages.some((message) =>
      message.content.includes('не распарсился'),
    );

    expect(firstHasRetryHint).toBe(false);
  });

  it('throws CopilotDispatcherError after 3 failed attempts', async () => {
    const { adapter, completeChat } = adapterReturning('мусор 1', 'мусор 2', 'мусор 3');

    await expect(
      runCopilotDispatcher({ call: stageCall(adapter), messages: BASE_MESSAGES }),
    ).rejects.toBeInstanceOf(CopilotDispatcherError);
    expect(completeChat).toHaveBeenCalledTimes(3);
  });

  it('maps common operation aliases via the sanitizer before validation', async () => {
    const { adapter } = adapterReturning(
      JSON.stringify({
        action: 'operation',
        operation: 'entity_create',
        kindId: 'character',
        instruction: 'Создай персонажа.',
      }),
    );

    const decision = await runCopilotDispatcher({ call: stageCall(adapter), messages: BASE_MESSAGES });

    expect(decision).toMatchObject({ action: 'operation', operation: 'entity.create' });
  });
});

describe('sanitizeCopilotDispatcherRaw', () => {
  it('passes through a well-formed reply object unchanged', () => {
    expect(sanitizeCopilotDispatcherRaw({ action: 'reply', text: 'Ответ.' })).toEqual({
      action: 'reply',
      text: 'Ответ.',
    });
  });

  it('maps entity_create, create, patch, scene, audit aliases', () => {
    expect(sanitizeCopilotDispatcherRaw({ action: 'operation', operation: 'entity_create' })).toMatchObject({
      operation: 'entity.create',
    });
    expect(sanitizeCopilotDispatcherRaw({ action: 'operation', operation: 'create' })).toMatchObject({
      operation: 'entity.create',
    });
    expect(sanitizeCopilotDispatcherRaw({ action: 'operation', operation: 'patch' })).toMatchObject({
      operation: 'entity.patch',
    });
    expect(sanitizeCopilotDispatcherRaw({ action: 'operation', operation: 'scene' })).toMatchObject({
      operation: 'scene.propose',
    });
    expect(sanitizeCopilotDispatcherRaw({ action: 'operation', operation: 'audit' })).toMatchObject({
      operation: 'audit.fill',
    });
  });

  it('leaves an already-canonical operation name untouched', () => {
    expect(sanitizeCopilotDispatcherRaw({ action: 'operation', operation: 'scene.propose' })).toMatchObject({
      operation: 'scene.propose',
    });
  });

  // Ф7c: алиасы для scene.patch/profile-field.create/attribute-template.create.
  it('maps scene_patch, field, and template aliases (Ф7c)', () => {
    expect(sanitizeCopilotDispatcherRaw({ action: 'operation', operation: 'scene_patch' })).toMatchObject({
      operation: 'scene.patch',
    });
    expect(sanitizeCopilotDispatcherRaw({ action: 'operation', operation: 'field' })).toMatchObject({
      operation: 'profile-field.create',
    });
    expect(sanitizeCopilotDispatcherRaw({ action: 'operation', operation: 'template' })).toMatchObject({
      operation: 'attribute-template.create',
    });
  });

  it('returns non-record input unchanged', () => {
    expect(sanitizeCopilotDispatcherRaw('мусор')).toBe('мусор');
    expect(sanitizeCopilotDispatcherRaw(null)).toBeNull();
  });
});

describe('buildCopilotDispatcherSystemPrompt extraction routing', () => {
  // Репорт: «извлеки связи персонажей» уходило в beliefs.extract — на экранах с ОБЕИМИ операциями
  // (world-wiki/draft) нужно явное правило-дизамбигуация «связи → relations, убеждения → beliefs».
  it('emits a relations-vs-beliefs disambiguation rule when both operations are available', () => {
    const ops: CopilotOperationKind[] = ['relations.extract', 'beliefs.extract'];
    const prompt = buildCopilotDispatcherSystemPrompt(ops);

    expect(prompt).toContain('РАЗЛИЧАЙ связи и убеждения');
    expect(prompt).toContain('«связи» ВСЕГДА относится к relations.extract');
  });

  it('omits the disambiguation rule when beliefs.extract is not available', () => {
    const ops: CopilotOperationKind[] = ['relations.extract'];
    const prompt = buildCopilotDispatcherSystemPrompt(ops);

    expect(prompt).not.toContain('РАЗЛИЧАЙ связи и убеждения');
  });
});

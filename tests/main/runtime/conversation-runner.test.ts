// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { TokenizerRuntime } from '@main/chat/tokenizer-runtime';
import type { MessageRow } from '@main/db/schema';
import { ProviderError } from '@main/providers/provider-errors';
import type { ProviderAdapter } from '@main/providers/types';
import {
  runProviderConversation,
  type ConversationStreamEvent,
} from '@main/runtime/conversation-runner';

const timestamp = '2026-05-25T10:00:00.000Z';

function messageRow(overrides: Partial<MessageRow>): MessageRow {
  return {
    id: 'message-1',
    project_id: 'project-1',
    session_id: 'session-1',
    order_index: 0,
    role: 'user',
    status: 'complete',
    content: 'Hello',
    metadata_json: {},
    token_count: null,
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

function createTokenizerRuntime(): TokenizerRuntime {
  return {
    countText: vi.fn(async (input) => ({
      tokens: input.text.length,
      source: 'exact',
      profile: input.profile ?? { kind: 'estimated' },
      tokenizer: { id: 'fake-text', family: 'fake', version: 1 },
    })),
    countMessages: vi.fn(async () => ({
      tokens: 0,
      source: 'exact',
      profile: { kind: 'estimated' },
      tokenizer: { id: 'fake-messages', family: 'fake', version: 1 },
    })),
  };
}

describe('runProviderConversation', () => {
  it('streams deltas, completes the assistant message, emits lifecycle events, and returns mapped messages', async () => {
    const userMessage = messageRow({ id: 'user-1', role: 'user', content: 'Say hi' });
    const assistantStreamingMessage = messageRow({
      id: 'assistant-1',
      role: 'assistant',
      status: 'streaming',
      content: '',
      order_index: 1,
      metadata_json: { runId: 'run-1', providerId: 'provider-1' },
    });
    const updatedMessages: unknown[] = [];
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        expect(input).toMatchObject({
          providerId: 'provider-1',
          model: 'model-1',
          messages: [{ role: 'user', content: 'Say hi' }],
          settings: { temperature: 0.2 },
        });
        yield { type: 'delta', delta: 'Hel' };
        yield { type: 'delta', delta: 'lo' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const emit = vi.fn<(event: ConversationStreamEvent) => void>();

    const result = await runProviderConversation({
      repositories: {
        messages: {
          updateMessage: vi.fn(async (input) => {
            updatedMessages.push(input);
            return messageRow({
              ...assistantStreamingMessage,
              content: input.content ?? assistantStreamingMessage.content,
              status: input.status ?? assistantStreamingMessage.status,
              metadata_json: input.metadata ?? assistantStreamingMessage.metadata_json,
              token_count: input.tokenCount ?? assistantStreamingMessage.token_count,
            });
          }),
        },
      },
      adapter,
      runId: 'run-1',
      userMessage,
      assistantMessage: assistantStreamingMessage,
      providerInput: {
        providerId: 'provider-1',
        model: 'model-1',
        messages: [{ role: 'user', content: 'Say hi' }],
        settings: { temperature: 0.2 },
      },
      tokenizerRuntime: createTokenizerRuntime(),
      tokenizerProfile: { kind: 'estimated' },
      emit,
    });

    expect(updatedMessages).toEqual([
      { id: 'assistant-1', content: 'Hello', status: 'complete', tokenCount: 5 },
    ]);
    expect(emit.mock.calls.map(([event]) => event.type)).toEqual([
      'started',
      'delta',
      'delta',
      'completed',
    ]);
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'delta', delta: 'Hel', content: 'Hel' }),
    );
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'delta', delta: 'lo', content: 'Hello' }),
    );
    expect(result).toMatchObject({
      runId: 'run-1',
      userMessage: { id: 'user-1', content: 'Say hi' },
      assistantMessage: {
        id: 'assistant-1',
        role: 'assistant',
        status: 'complete',
        content: 'Hello',
        tokenCount: 5,
      },
    });
  });

  it('persists partial content as an assistant error, emits failed, calls the error hook, and rethrows provider errors', async () => {
    const providerError = new ProviderError({
      code: 'provider_network',
      message: 'Network down',
      retryable: true,
    });
    const userMessage = messageRow({ id: 'user-1', role: 'user', content: 'Say hi' });
    const assistantStreamingMessage = messageRow({
      id: 'assistant-1',
      role: 'assistant',
      status: 'streaming',
      content: '',
      order_index: 1,
      metadata_json: { runId: 'run-1' },
    });
    const updateMessage = vi.fn(async (input) =>
      messageRow({
        ...assistantStreamingMessage,
        content: input.content ?? assistantStreamingMessage.content,
        status: input.status ?? assistantStreamingMessage.status,
        metadata_json: input.metadata ?? assistantStreamingMessage.metadata_json,
      }),
    );
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Partial' };
        throw providerError;
      },
    };
    const emit = vi.fn<(event: ConversationStreamEvent) => void>();
    const onProviderError = vi.fn();

    await expect(
      runProviderConversation({
        repositories: { messages: { updateMessage } },
        adapter,
        runId: 'run-1',
        userMessage,
        assistantMessage: assistantStreamingMessage,
        providerInput: {
          providerId: 'provider-1',
          model: 'model-1',
          messages: [{ role: 'user', content: 'Say hi' }],
          settings: {},
        },
        tokenizerRuntime: createTokenizerRuntime(),
        tokenizerProfile: { kind: 'estimated' },
        emit,
        onProviderError,
      }),
    ).rejects.toBe(providerError);

    expect(updateMessage).toHaveBeenCalledWith({
      id: 'assistant-1',
      content: 'Partial',
      status: 'error',
      metadata: {
        runId: 'run-1',
        error: {
          code: 'unavailable',
          message: 'Не удалось подключиться к провайдеру.',
        },
      },
    });
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'delta', delta: 'Partial', content: 'Partial' }),
    );
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'failed',
        assistantMessageId: 'assistant-1',
        error: {
          code: 'unavailable',
          message: 'Не удалось подключиться к провайдеру.',
        },
      }),
    );
    expect(onProviderError).toHaveBeenCalledWith({
      error: {
        code: 'unavailable',
        message: 'Не удалось подключиться к провайдеру.',
      },
      partialContent: 'Partial',
      streamError: providerError,
    });
  });

  it('still emits failed and rethrows the original provider error when the provider error hook fails', async () => {
    const providerError = new ProviderError({
      code: 'provider_network',
      message: 'Network down',
      retryable: true,
    });
    const hookError = new Error('provider error hook failed');
    const userMessage = messageRow({ id: 'user-1', role: 'user', content: 'Say hi' });
    const assistantStreamingMessage = messageRow({
      id: 'assistant-1',
      role: 'assistant',
      status: 'streaming',
      content: '',
      order_index: 1,
      metadata_json: { runId: 'run-1' },
    });
    const updateMessage = vi.fn(async (input) =>
      messageRow({
        ...assistantStreamingMessage,
        content: input.content ?? assistantStreamingMessage.content,
        status: input.status ?? assistantStreamingMessage.status,
        metadata_json: input.metadata ?? assistantStreamingMessage.metadata_json,
      }),
    );
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Partial' };
        throw providerError;
      },
    };
    const emit = vi.fn<(event: ConversationStreamEvent) => void>();
    const onProviderError = vi.fn(async () => {
      throw hookError;
    });

    await expect(
      runProviderConversation({
        repositories: { messages: { updateMessage } },
        adapter,
        runId: 'run-1',
        userMessage,
        assistantMessage: assistantStreamingMessage,
        providerInput: {
          providerId: 'provider-1',
          model: 'model-1',
          messages: [{ role: 'user', content: 'Say hi' }],
          settings: {},
        },
        tokenizerRuntime: createTokenizerRuntime(),
        tokenizerProfile: { kind: 'estimated' },
        emit,
        onProviderError,
      }),
    ).rejects.toBe(providerError);

    expect(onProviderError).toHaveBeenCalledOnce();
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'failed',
        assistantMessageId: 'assistant-1',
        error: {
          code: 'unavailable',
          message: 'Не удалось подключиться к провайдеру.',
        },
      }),
    );
  });

  it('returns the completed assistant message when the provider response hook fails', async () => {
    const hookError = new Error('provider response hook failed');
    const userMessage = messageRow({ id: 'user-1', role: 'user', content: 'Say hi' });
    const assistantStreamingMessage = messageRow({
      id: 'assistant-1',
      role: 'assistant',
      status: 'streaming',
      content: '',
      order_index: 1,
      metadata_json: { runId: 'run-1' },
    });
    const updateMessage = vi.fn(async (input) =>
      messageRow({
        ...assistantStreamingMessage,
        content: input.content ?? assistantStreamingMessage.content,
        status: input.status ?? assistantStreamingMessage.status,
        metadata_json: input.metadata ?? assistantStreamingMessage.metadata_json,
        token_count: input.tokenCount ?? assistantStreamingMessage.token_count,
      }),
    );
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Done' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const emit = vi.fn<(event: ConversationStreamEvent) => void>();
    const onProviderResponse = vi.fn(async () => {
      throw hookError;
    });

    const result = await runProviderConversation({
      repositories: { messages: { updateMessage } },
      adapter,
      runId: 'run-1',
      userMessage,
      assistantMessage: assistantStreamingMessage,
      providerInput: {
        providerId: 'provider-1',
        model: 'model-1',
        messages: [{ role: 'user', content: 'Say hi' }],
        settings: {},
      },
      tokenizerRuntime: createTokenizerRuntime(),
      tokenizerProfile: { kind: 'estimated' },
      emit,
      onProviderResponse,
    });

    expect(result.assistantMessage).toMatchObject({
      id: 'assistant-1',
      status: 'complete',
      content: 'Done',
      tokenCount: 4,
    });
    expect(updateMessage).toHaveBeenCalledTimes(1);
    expect(updateMessage).toHaveBeenCalledWith({
      id: 'assistant-1',
      content: 'Done',
      status: 'complete',
      tokenCount: 4,
    });
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'completed' }));
    expect(emit).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'failed' }));
  });

  it('keeps the completed lifecycle unchanged when no completed-content validator is provided', async () => {
    const userMessage = messageRow({ id: 'user-1', role: 'user', content: 'Say hi' });
    const assistantStreamingMessage = messageRow({
      id: 'assistant-1',
      role: 'assistant',
      status: 'streaming',
      content: '',
      order_index: 1,
      metadata_json: { runId: 'run-1' },
    });
    const updateMessage = vi.fn(async (input) =>
      messageRow({
        ...assistantStreamingMessage,
        content: input.content ?? assistantStreamingMessage.content,
        status: input.status ?? assistantStreamingMessage.status,
        metadata_json: input.metadata ?? assistantStreamingMessage.metadata_json,
        token_count: input.tokenCount ?? assistantStreamingMessage.token_count,
      }),
    );
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Done' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const emit = vi.fn<(event: ConversationStreamEvent) => void>();

    await runProviderConversation({
      repositories: { messages: { updateMessage } },
      adapter,
      runId: 'run-1',
      userMessage,
      assistantMessage: assistantStreamingMessage,
      providerInput: {
        providerId: 'provider-1',
        model: 'model-1',
        messages: [{ role: 'user', content: 'Say hi' }],
        settings: {},
      },
      tokenizerRuntime: createTokenizerRuntime(),
      tokenizerProfile: { kind: 'estimated' },
      emit,
    });

    expect(emit.mock.calls.map(([event]) => event.type)).toEqual(['started', 'delta', 'completed']);
  });

  it('persists raw streamed content as an assistant error when completed-content validation fails', async () => {
    const validationError = {
      code: 'unavailable' as const,
      message: 'Нарратор вернул JSON вместо прозы сцены.',
    };
    const userMessage = messageRow({ id: 'user-1', role: 'user', content: 'Say hi' });
    const assistantStreamingMessage = messageRow({
      id: 'assistant-1',
      role: 'assistant',
      status: 'streaming',
      content: '',
      order_index: 1,
      metadata_json: { runId: 'run-1', providerId: 'provider-1' },
    });
    const updateMessage = vi.fn(async (input) =>
      messageRow({
        ...assistantStreamingMessage,
        content: input.content ?? assistantStreamingMessage.content,
        status: input.status ?? assistantStreamingMessage.status,
        metadata_json: input.metadata ?? assistantStreamingMessage.metadata_json,
        token_count: input.tokenCount ?? assistantStreamingMessage.token_count,
      }),
    );
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: '{"choices":[]}' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const emit = vi.fn<(event: ConversationStreamEvent) => void>();
    const tokenizerRuntime = createTokenizerRuntime();

    await expect(
      runProviderConversation({
        repositories: { messages: { updateMessage } },
        adapter,
        runId: 'run-1',
        userMessage,
        assistantMessage: assistantStreamingMessage,
        providerInput: {
          providerId: 'provider-1',
          model: 'model-1',
          messages: [{ role: 'user', content: 'Say hi' }],
          settings: {},
        },
        tokenizerRuntime,
        tokenizerProfile: { kind: 'estimated' },
        emit,
        validateCompletedContent: (content) =>
          content === '{"choices":[]}' ? validationError : undefined,
      }),
    ).rejects.toThrow('Нарратор вернул JSON вместо прозы сцены.');

    expect(tokenizerRuntime.countText).not.toHaveBeenCalled();
    expect(emit.mock.calls.map(([event]) => event.type)).toEqual(['started', 'delta', 'failed']);
    expect(updateMessage).toHaveBeenCalledWith({
      id: 'assistant-1',
      content: '{"choices":[]}',
      status: 'error',
      metadata: {
        runId: 'run-1',
        providerId: 'provider-1',
        error: validationError,
      },
    });
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'failed',
        assistantMessageId: 'assistant-1',
        error: validationError,
      }),
    );
  });
});

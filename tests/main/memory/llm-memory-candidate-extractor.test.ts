// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createLlmMemoryCandidateExtractor } from '@main/memory/llm-memory-candidate-extractor';
import type { ProviderAdapter } from '@main/providers/types';
import type { MessageRow, ProviderModelRow, ProviderRow } from '@main/db/schema';

const now = '2026-05-20T10:00:00.000Z';

function message(overrides: Partial<MessageRow>): MessageRow {
  return {
    id: overrides.id ?? 'message-1',
    project_id: overrides.project_id ?? 'project-1',
    session_id: overrides.session_id ?? 'session-1',
    order_index: overrides.order_index ?? 0,
    role: overrides.role ?? 'user',
    status: overrides.status ?? 'complete',
    content: overrides.content ?? '',
    metadata_json: overrides.metadata_json ?? {},
    token_count: overrides.token_count ?? null,
    created_at: overrides.created_at ?? now,
    updated_at: overrides.updated_at ?? now,
  };
}

function provider(overrides: Partial<ProviderRow> = {}): ProviderRow {
  return {
    id: overrides.id ?? 'provider-1',
    name: overrides.name ?? 'Memory Provider',
    kind: overrides.kind ?? 'mock',
    base_url: overrides.base_url ?? null,
    enabled: overrides.enabled ?? true,
    settings_json: overrides.settings_json ?? {},
    created_at: overrides.created_at ?? now,
    updated_at: overrides.updated_at ?? now,
  };
}

function chatModel(overrides: Partial<ProviderModelRow> = {}): ProviderModelRow {
  return {
    id: overrides.id ?? 'model-1',
    provider_id: overrides.provider_id ?? 'provider-1',
    name: overrides.name ?? 'Mock Chat',
    provider_model_id: overrides.provider_model_id ?? 'mock-chat',
    display_name: overrides.display_name ?? 'Mock Chat',
    model_type: overrides.model_type ?? 'chat',
    context_window: overrides.context_window ?? 8192,
    tokenizer_profile_json: overrides.tokenizer_profile_json ?? { kind: 'estimated' },
    settings_json: overrides.settings_json ?? {},
    supports_streaming: overrides.supports_streaming ?? true,
    supports_vision: overrides.supports_vision ?? false,
    supports_embeddings: overrides.supports_embeddings ?? false,
    created_at: overrides.created_at ?? now,
    updated_at: overrides.updated_at ?? now,
  };
}

describe('LLM memory candidate extractor', () => {
  it('completes a hidden extraction prompt through the selected provider and maps JSON candidates', async () => {
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: vi.fn(async () => []),
      streamChat: vi.fn(() => {
        throw new Error('hidden memory extraction must not use streaming');
      }),
      completeChat: vi.fn(async () => {
        return {
          content:
            '```json\n{"candidates":[{"sourceMessageId":"message-user","type":"fact","content":"сегодня 24.05.2026","confidence":0.91}]}\n```',
          finishReason: 'stop',
        };
      }),
    };
    const extractor = createLlmMemoryCandidateExtractor({
      adapterRegistry: {
        get: vi.fn(() => adapter),
      },
    });
    const selectedProvider = provider({ settings_json: { apiKey: 'secret' } });
    const selectedModel = chatModel();

    await expect(
      extractor.extract({
        messages: [
          message({
            id: 'message-user',
            role: 'user',
            content:
              'Да вот тебя Вася настраиваю. Будем сейчас тестить RAG. А пока запомни что сегодня\n24.05.2026',
          }),
          message({
            id: 'message-assistant',
            role: 'assistant',
            content: 'Понял, запомнил.',
          }),
          message({
            id: 'message-streaming',
            role: 'assistant',
            status: 'streaming',
            content: 'ignored',
          }),
        ],
        scope: { projectId: 'project-1', sessionId: 'session-1' },
        knownMemory: [
          {
            source: 'pending-candidate',
            type: 'fact',
            content: 'Артем любит программирование, машины и бокс.',
          },
        ],
        provider: selectedProvider,
        chatModel: selectedModel,
      }),
    ).resolves.toEqual([
      {
        scopeType: 'project',
        projectId: 'project-1',
        sessionId: 'session-1',
        type: 'fact',
        content: 'сегодня 24.05.2026',
        confidence: 0.91,
        sourceType: 'message',
        sourceMessageId: 'message-user',
        metadata: {
          extractor: 'llm-memory-v1',
          sourceRole: 'user',
          providerId: 'provider-1',
          modelId: 'model-1',
          providerModelId: 'mock-chat',
        },
      },
    ]);

    expect(adapter.completeChat).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: 'provider-1',
        settings: { apiKey: 'secret' },
        model: 'mock-chat',
        messages: [
          expect.objectContaining({ role: 'system', content: expect.stringContaining('JSON') }),
          expect.objectContaining({
            role: 'user',
            content: expect.stringContaining('message-user'),
          }),
        ],
      }),
    );
    expect(adapter.streamChat).not.toHaveBeenCalled();
    expect(
      JSON.stringify(vi.mocked(adapter.completeChat).mock.calls[0]?.[0].messages),
    ).not.toContain('message-streaming');
    expect(JSON.stringify(vi.mocked(adapter.completeChat).mock.calls[0]?.[0].messages)).toContain(
      'knownMemory',
    );
    expect(JSON.stringify(vi.mocked(adapter.completeChat).mock.calls[0]?.[0].messages)).toContain(
      'Артем любит программирование, машины и бокс.',
    );
    expect(
      String(vi.mocked(adapter.completeChat).mock.calls[0]?.[0].messages[0]?.content),
    ).toContain('Не возвращай кандидаты, которые уже есть');
  });

  it('instructs the model to skip negotiation procedure and undecided intentions (Ф3/H-C prompt tightening)', async () => {
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: vi.fn(async () => []),
      streamChat: vi.fn(() => {
        throw new Error('hidden memory extraction must not use streaming');
      }),
      completeChat: vi.fn(async () => ({
        content: '{"candidates":[]}',
        finishReason: 'stop',
      })),
    };
    const extractor = createLlmMemoryCandidateExtractor({
      adapterRegistry: { get: vi.fn(() => adapter) },
    });

    await extractor.extract({
      messages: [message({ id: 'message-user', role: 'user', content: 'Осип настаивает.' })],
      scope: { projectId: 'project-1', sessionId: 'session-1' },
      provider: provider(),
      chatModel: chatModel(),
    });

    const systemContent = String(
      vi.mocked(adapter.completeChat).mock.calls[0]?.[0].messages[0]?.content,
    );

    expect(systemContent).toContain('НЕ извлекай ход/тактику разговора');
    expect(systemContent).toContain('намерения без принятого решения');
    expect(systemContent).toContain('решения, раскрытия, обязательства');
  });
});

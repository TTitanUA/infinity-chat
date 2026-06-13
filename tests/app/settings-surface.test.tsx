import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { useUiStore } from '@app/state';
import {
  DEFAULT_MODEL_TOKEN_LIMIT,
  createAddProviderModelInput,
  createModelDraftFromInput,
  filterModelCandidates,
  getModelTypeDescription,
  getTokenLimitHelp,
  isModelCandidateVisibleForType,
  modelTypeFromSettingsTab,
  toTokenizerProfileInput,
} from '@features/settings/model-settings-model';
import { SettingsSurface } from '@features/settings/SettingsSurface';
import { isVisibleInSettingsMode } from '@features/settings/settings-visibility';
import { OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

describe('settings visibility', () => {
  it('shows basic rows in every mode and gates advanced/expert rows', () => {
    expect(isVisibleInSettingsMode('basic', 'basic')).toBe(true);
    expect(isVisibleInSettingsMode('advanced', 'basic')).toBe(false);
    expect(isVisibleInSettingsMode('advanced', 'advanced')).toBe(true);
    expect(isVisibleInSettingsMode('expert', 'advanced')).toBe(false);
    expect(isVisibleInSettingsMode('expert', 'expert')).toBe(true);
  });
});

describe('model settings model', () => {
  const candidates = [
    {
      contextWindow: 4096,
      createdAt: '2026-05-20T10:00:00.000Z',
      displayName: 'Holodeck Mythomax',
      id: 'catalog-1',
      modelType: 'chat',
      name: 'Holodeck Mythomax',
      providerId: 'provider-1',
      providerModelId: 'davidau/tiefighter-holodeck',
      supportsEmbeddings: false,
      supportsStreaming: true,
      supportsVision: false,
      updatedAt: '2026-05-20T10:00:00.000Z',
    },
    {
      contextWindow: 8192,
      createdAt: '2026-05-20T10:00:00.000Z',
      displayName: 'Embedding Mini',
      id: 'catalog-2',
      modelType: 'embedding',
      name: 'Embedding Mini',
      providerId: 'provider-1',
      providerModelId: 'text-embedding-mini',
      supportsEmbeddings: true,
      supportsStreaming: false,
      supportsVision: false,
      updatedAt: '2026-05-20T10:00:00.000Z',
    },
  ];

  it('filters model candidates by provider model id and display name', () => {
    expect(filterModelCandidates(candidates, 'tiefighter')).toEqual([candidates[0]]);
    expect(filterModelCandidates(candidates, 'embedding mini')).toEqual([candidates[1]]);
  });

  it('accepts a free-form typed model id when it is not in suggestions', () => {
    expect(createModelDraftFromInput(candidates, 'custom/free-form')).toEqual({
      displayName: 'custom/free-form',
      providerModelId: 'custom/free-form',
    });
  });

  it('maps the active inner tab to the provider model type', () => {
    expect(modelTypeFromSettingsTab('chat')).toBe('chat');
    expect(modelTypeFromSettingsTab('embedding')).toBe('embedding');
    expect(modelTypeFromSettingsTab('reranker')).toBe('reranker');
  });

  it('uses the expected token defaults and help text', () => {
    expect(DEFAULT_MODEL_TOKEN_LIMIT).toBe(8096);
    expect(getTokenLimitHelp('chat')).toContain('500-1000');
    expect(getTokenLimitHelp('embedding')).toContain('500-1000');
    expect(getTokenLimitHelp('reranker')).toContain('запрос+фрагмент');
  });

  it('builds tokenizer profile input from model drafts', () => {
    expect(toTokenizerProfileInput({ mode: 'estimated', tokenizerId: '' })).toEqual({
      kind: 'estimated',
    });
    expect(toTokenizerProfileInput({ mode: 'hf', tokenizerId: '  Qwen/Qwen3-8B  ' })).toEqual({
      kind: 'hf',
      tokenizerId: 'Qwen/Qwen3-8B',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto',
    });
    expect(toTokenizerProfileInput({ mode: 'hf', tokenizerId: '   ' })).toEqual({
      kind: 'estimated',
    });
  });

  it('includes tokenizer profile in add-model input', () => {
    expect(
      createAddProviderModelInput({
        providerId: 'provider-1',
        providerModelId: ' qwen/qwen3 ',
        displayName: ' Qwen 3 ',
        modelType: 'chat',
        tokenLimit: 32768,
        tokenizerProfile: { mode: 'hf', tokenizerId: ' Qwen/Qwen3-8B ' },
      }),
    ).toEqual({
      providerId: 'provider-1',
      providerModelId: 'qwen/qwen3',
      displayName: 'Qwen 3',
      modelType: 'chat',
      tokenLimit: 32768,
      tokenizerProfile: {
        kind: 'hf',
        tokenizerId: 'Qwen/Qwen3-8B',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    });
  });

  it('includes dedicated reranker connection settings in add-model input', () => {
    expect(
      createAddProviderModelInput({
        providerId: 'provider-1',
        providerModelId: ' text-embedding-bge-reranker-v2-m3 ',
        displayName: ' BGE Reranker ',
        modelType: 'reranker',
        tokenLimit: 4096,
        rerankerSettings: {
          endpoint: ' https://rerank.example.test/v1/rerank ',
          apiKey: ' secret-rerank-key ',
          model: ' bge-reranker-v2-m3 ',
        },
      } as Parameters<typeof createAddProviderModelInput>[0] & {
        rerankerSettings: { endpoint: string; apiKey: string; model: string };
      }),
    ).toEqual({
      providerId: 'provider-1',
      providerModelId: 'text-embedding-bge-reranker-v2-m3',
      displayName: 'BGE Reranker',
      modelType: 'reranker',
      tokenLimit: 4096,
      tokenizerProfile: { kind: 'estimated' },
      rerankerSettings: {
        endpoint: 'https://rerank.example.test/v1/rerank',
        apiKey: 'secret-rerank-key',
        model: 'bge-reranker-v2-m3',
      },
    });
  });

  it('describes each model settings category', () => {
    expect(getModelTypeDescription('chat')).toContain('отвечают');
    expect(getModelTypeDescription('embedding')).toContain('индексации');
    expect(getModelTypeDescription('reranker')).toContain('пересортировки');
  });

  it('treats embedding-typed reranker candidates as available for reranker setup', () => {
    const embeddingTypedReranker = {
      contextWindow: 8192,
      createdAt: '2026-05-20T10:00:00.000Z',
      displayName: 'BGE Reranker v2 m3',
      id: 'catalog-reranker',
      modelType: 'embedding',
      name: 'text-embedding-bge-reranker-v2-m3',
      providerId: 'provider-1',
      providerModelId: 'text-embedding-bge-reranker-v2-m3',
      supportsEmbeddings: true,
      supportsStreaming: false,
      supportsVision: false,
      updatedAt: '2026-05-20T10:00:00.000Z',
    } as const;

    expect(isModelCandidateVisibleForType(embeddingTypedReranker, 'reranker')).toBe(true);
    expect(isModelCandidateVisibleForType(embeddingTypedReranker, 'embedding')).toBe(true);
  });
});

describe('SettingsSurface', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.getState().resetUiState();

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        appSettings: {
          get: vi.fn().mockImplementation(async (input) => {
            if (input.key === 'memorySettings') {
              return {
                key: 'memorySettings',
                value: {
                  automaticExtractionEnabled: true,
                  summaryRefreshEnabled: false,
                  retrievalBudgetLevel: 'balanced',
                  candidateReviewStrictness: 'balanced',
                },
              };
            }

            return { key: 'theme', value: 'infinity-dark' };
          }),
          set: vi
            .fn()
            .mockImplementation(async (input) => ({ key: input.key, value: input.value })),
        },
        health: {
          get: vi.fn().mockResolvedValue({
            backgroundJobs: { active: 0 },
            database: { status: 'ok' },
            embeddings: { configured: false, count: 0 },
            fileVault: { status: 'ok' },
            models: { chatConfigured: true, chatCount: 1 },
            overall: 'warning',
            providers: { configured: true, count: 1, enabledCount: 1 },
            qdrant: { status: 'ok' },
            vision: { available: false, count: 0 },
          }),
        },
        providers: {
          list: vi.fn().mockResolvedValue([
            {
              baseUrl: 'http://127.0.0.1:1234/v1',
              createdAt: '2026-05-20T10:00:00.000Z',
              enabled: true,
              id: 'provider-1',
              kind: 'openai-compatible',
              name: 'Local LM Studio',
              settings: { apiKey: 'secret-key', providerLocation: 'local' },
              updatedAt: '2026-05-20T10:00:00.000Z',
            },
          ]),
          listModels: vi.fn().mockResolvedValue([
            {
              contextWindow: 4096,
              createdAt: '2026-05-20T10:00:00.000Z',
              displayName: 'local-chat',
              id: 'model-1',
              modelType: 'chat',
              name: 'local-chat',
              providerId: 'provider-1',
              providerModelId: 'local-chat',
              supportsEmbeddings: false,
              supportsStreaming: true,
              supportsVision: false,
              updatedAt: '2026-05-20T10:00:00.000Z',
            },
          ]),
          probeOpenAiCompatible: vi.fn().mockResolvedValue({
            chatModelCount: 1,
            modelCount: 2,
          }),
          saveOpenAiCompatible: vi.fn().mockResolvedValue({
            baseUrl: 'http://127.0.0.1:1234/v1',
            createdAt: '2026-05-20T10:00:00.000Z',
            enabled: true,
            id: 'provider-2',
            kind: 'openai-compatible',
            name: 'Local',
            settings: { hasApiKey: false, providerLocation: 'local' },
            updatedAt: '2026-05-20T10:00:00.000Z',
          }),
          setEnabled: vi.fn().mockResolvedValue({
            baseUrl: 'http://127.0.0.1:1234/v1',
            createdAt: '2026-05-20T10:00:00.000Z',
            enabled: false,
            id: 'provider-1',
            kind: 'openai-compatible',
            name: 'Local LM Studio',
            settings: { hasApiKey: true, providerLocation: 'local' },
            updatedAt: '2026-05-20T10:00:00.000Z',
          }),
          syncModels: vi.fn().mockResolvedValue([]),
          updateOpenAiCompatible: vi.fn().mockResolvedValue({
            baseUrl: 'http://127.0.0.1:1234/v1',
            createdAt: '2026-05-20T10:00:00.000Z',
            enabled: true,
            id: 'provider-1',
            kind: 'openai-compatible',
            name: 'Local LM Studio Updated',
            settings: { hasApiKey: true, providerLocation: 'local' },
            updatedAt: '2026-05-20T10:00:00.000Z',
          }),
        },
        models: {
          addProviderModel: vi.fn().mockImplementation(async (input) => ({
            contextWindow: input.tokenLimit,
            createdAt: '2026-05-20T10:00:00.000Z',
            displayName: input.displayName,
            id: 'added-model',
            modelType: input.modelType,
            name: input.displayName,
            providerId: input.providerId,
            providerModelId: input.providerModelId,
            supportsEmbeddings: input.modelType === 'embedding',
            supportsStreaming: input.modelType === 'chat',
            supportsVision: false,
            tokenizerProfile: input.tokenizerProfile,
            updatedAt: '2026-05-20T10:00:00.000Z',
          })),
          getDefaultSelection: vi.fn().mockResolvedValue({
            providerId: 'provider-1',
            chatModelId: 'model-1',
            embeddingModelId: null,
            rerankerModelId: null,
          }),
          getProviderSelections: vi.fn().mockResolvedValue({
            defaultChatModelId: 'model-1',
            defaultEmbeddingModelId: null,
            defaultRerankerModelId: null,
            providerId: 'provider-1',
            selectedModels: [
              {
                contextWindow: 4096,
                createdAt: '2026-05-20T10:00:00.000Z',
                displayName: 'local-chat',
                id: 'model-1',
                modelType: 'chat',
                name: 'local-chat',
                providerId: 'provider-1',
                providerModelId: 'local-chat',
                supportsEmbeddings: false,
                supportsStreaming: true,
                supportsVision: false,
                updatedAt: '2026-05-20T10:00:00.000Z',
              },
            ],
          }),
          removeProviderModelSelection: vi.fn().mockResolvedValue({ providerId: 'provider-1' }),
          updateProviderModel: vi.fn().mockImplementation(async (input) => ({
            contextWindow: input.tokenLimit,
            createdAt: '2026-05-20T10:00:00.000Z',
            displayName: input.displayName,
            id: input.modelId,
            modelType: 'reranker',
            name: input.displayName,
            providerId: 'provider-1',
            providerModelId: input.rerankerSettings?.model ?? 'local-reranker',
            rerankerSettings: input.rerankerSettings
              ? {
                  endpoint: input.rerankerSettings.endpoint,
                  hasApiKey: input.rerankerSettings.apiKey.length > 0,
                  model: input.rerankerSettings.model,
                }
              : null,
            supportsEmbeddings: false,
            supportsStreaming: false,
            supportsVision: false,
            tokenizerProfile: { kind: 'estimated' },
            updatedAt: '2026-05-20T10:00:00.000Z',
          })),
          setDefaultProvider: vi.fn().mockImplementation(async (input) => ({
            providerId: input.providerId,
            chatModelId: input.providerId === 'provider-1' ? 'model-1' : null,
            embeddingModelId: null,
            rerankerModelId: null,
          })),
          setDefaultProviderModel: vi.fn().mockImplementation(async (input) => ({
            providerId: input.providerId,
            chatModelId: input.modelType === 'chat' ? input.modelId : 'model-1',
            embeddingModelId: input.modelType === 'embedding' ? input.modelId : null,
            rerankerModelId: input.modelType === 'reranker' ? input.modelId : null,
          })),
          setDefaultSelection: vi.fn().mockImplementation(async (input) => input),
        },
        memory: {
          reindex: vi.fn().mockResolvedValue({
            completedAt: null,
            createdAt: '2026-05-20T10:00:00.000Z',
            details: { trigger: 'settings' },
            error: null,
            id: 'job-memory-reindex',
            progress: 0,
            scopeId: null,
            scopeType: 'app',
            startedAt: null,
            status: 'queued',
            type: 'memory.reindex',
            updatedAt: '2026-05-20T10:00:00.000Z',
            userStatus: 'Переиндексируем память',
          }),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('renders routed settings without modal controls and switches tabs', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Настройки' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Закрыть настройки' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Отмена' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Готово' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));

    expect(await screen.findByText('Local LM Studio')).toBeInTheDocument();
  });

  it('renders only the simplified settings navigation tabs', () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    const settingsTabs = within(screen.getByRole('tablist', { name: 'Настройки' })).getAllByRole(
      'tab',
    );

    expect(settingsTabs.map((tab) => tab.textContent)).toEqual([
      'Общие',
      'Провайдеры',
      'Модели',
      'Память',
    ]);
    expect(screen.queryByRole('tab', { name: 'Интерфейс' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Эксперт' })).not.toBeInTheDocument();
  });

  it('does not render provider secrets from provider settings json', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));

    await waitFor(() => expect(window.infinity.providers.list).toHaveBeenCalled());
    expect(screen.queryByText('secret-key')).not.toBeInTheDocument();
  });

  it('does not render OpenAI-compatible actions for mock provider rows', async () => {
    vi.mocked(window.infinity.providers.list).mockResolvedValueOnce([
      {
        baseUrl: null,
        createdAt: '2026-05-20T10:00:00.000Z',
        enabled: true,
        id: 'provider-mock',
        kind: 'mock',
        name: 'Mock Provider',
        settings: {},
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
    ]);

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));

    expect(await screen.findByText('Mock Provider')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Проверить Mock Provider' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Изменить Mock Provider' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Отключить Mock Provider' })).toBeInTheDocument();
  });

  it('does not allow syncing disabled provider rows', async () => {
    vi.mocked(window.infinity.providers.list).mockResolvedValueOnce([
      {
        baseUrl: 'http://127.0.0.1:1234/v1',
        createdAt: '2026-05-20T10:00:00.000Z',
        enabled: false,
        id: 'provider-disabled',
        kind: 'openai-compatible',
        name: 'Disabled Local',
        settings: { hasApiKey: false, providerLocation: 'local' },
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
    ]);

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));

    const syncButton = await screen.findByRole('button', {
      name: 'Синхронизировать модели Disabled Local',
    });
    expect(syncButton).toBeDisabled();

    fireEvent.click(syncButton);

    expect(window.infinity.providers.syncModels).not.toHaveBeenCalled();
  });

  it('renders a user-facing warning when provider probe fails', async () => {
    vi.mocked(window.infinity.providers.probeOpenAiCompatible).mockRejectedValueOnce({
      userFacing: {
        code: 'provider_unavailable',
        message: 'Провайдер недоступен.',
      },
    });

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Проверить Local LM Studio' }));

    expect(await screen.findByText('Провайдер недоступен.')).toBeInTheDocument();
  });

  it('renders provider management details and actions in the providers tab', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));

    expect(await screen.findByText('Local LM Studio')).toBeInTheDocument();
    expect(
      await screen.findByText(/openai-compatible · local · http:\/\/127\.0\.0\.1:1234\/v1/),
    ).toBeInTheDocument();
    expect(await screen.findByText('Моделей: 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Добавить провайдера' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Проверить Local LM Studio' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Синхронизировать модели Local LM Studio' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Отключить Local LM Studio' })).toBeInTheDocument();
  });

  it('renders the providers empty state as a status region', async () => {
    vi.mocked(window.infinity.providers.list).mockResolvedValueOnce([]);

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));

    const emptyState = await screen.findByRole('status', {
      name: 'Провайдеры пока не настроены',
    });
    expect(emptyState).toHaveTextContent('Провайдеры пока не настроены');
  });

  it('renders default provider status and controls in the providers tab', async () => {
    vi.mocked(window.infinity.providers.list).mockResolvedValueOnce([
      {
        baseUrl: 'http://127.0.0.1:1234/v1',
        createdAt: '2026-05-20T10:00:00.000Z',
        enabled: true,
        id: 'provider-1',
        kind: 'openai-compatible',
        name: 'Local LM Studio',
        settings: { hasApiKey: false, providerLocation: 'local' },
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
      {
        baseUrl: 'http://127.0.0.1:8000/v1',
        createdAt: '2026-05-20T10:00:00.000Z',
        enabled: true,
        id: 'provider-2',
        kind: 'openai-compatible',
        name: 'Local vLLM',
        settings: { hasApiKey: false, providerLocation: 'local' },
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
      {
        baseUrl: 'http://127.0.0.1:9000/v1',
        createdAt: '2026-05-20T10:00:00.000Z',
        enabled: false,
        id: 'provider-disabled',
        kind: 'openai-compatible',
        name: 'Disabled Local',
        settings: { hasApiKey: false, providerLocation: 'local' },
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
    ]);

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));

    expect(await screen.findByText('Local LM Studio')).toBeInTheDocument();
    expect(screen.getByText('По умолчанию')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Сделать по умолчанию Local vLLM' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Сделать по умолчанию Disabled Local' }),
    ).not.toBeInTheDocument();
  });

  it('sets an enabled provider as default from the providers tab', async () => {
    vi.mocked(window.infinity.providers.list).mockResolvedValueOnce([
      {
        baseUrl: 'http://127.0.0.1:1234/v1',
        createdAt: '2026-05-20T10:00:00.000Z',
        enabled: true,
        id: 'provider-1',
        kind: 'openai-compatible',
        name: 'Local LM Studio',
        settings: { hasApiKey: false, providerLocation: 'local' },
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
      {
        baseUrl: 'http://127.0.0.1:8000/v1',
        createdAt: '2026-05-20T10:00:00.000Z',
        enabled: true,
        id: 'provider-2',
        kind: 'openai-compatible',
        name: 'Local vLLM',
        settings: { hasApiKey: false, providerLocation: 'local' },
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
    ]);

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Сделать по умолчанию Local vLLM' }));

    await waitFor(() => {
      expect(window.infinity.models.setDefaultProvider).toHaveBeenCalledWith({
        providerId: 'provider-2',
      });
    });
  });

  it('saves a local OpenAI-compatible provider without an API key', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Добавить провайдера' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Название' }), {
      target: { value: 'Local vLLM' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Base URL' }), {
      target: { value: 'http://127.0.0.1:8000/v1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(window.infinity.providers.saveOpenAiCompatible).toHaveBeenCalledWith(
        expect.objectContaining({
          apiKey: '',
          baseUrl: 'http://127.0.0.1:8000/v1',
          externalDataNoticeAccepted: false,
          name: 'Local vLLM',
          providerLocation: 'local',
        }),
      );
    });
  });

  it('requires API key and accepted notice for external providers', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Добавить провайдера' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Внешний' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    const apiKeyInput = screen.getByLabelText('API key');
    const apiKeyError = await screen.findByText('Для внешнего провайдера нужен API key.');

    expect(apiKeyInput).toHaveAttribute('aria-invalid', 'true');
    expect(apiKeyInput).toHaveAccessibleDescription('Для внешнего провайдера нужен API key.');
    expect(apiKeyError).toBeInTheDocument();
    expect(
      screen.getByText('Подтвердите отправку данных внешнему провайдеру.'),
    ).toBeInTheDocument();
    expect(window.infinity.providers.saveOpenAiCompatible).not.toHaveBeenCalled();
  });

  it('edits an existing OpenAI-compatible provider with the masked API key sentinel', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Изменить Local LM Studio' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Название' }), {
      target: { value: 'Local LM Studio Updated' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(window.infinity.providers.updateOpenAiCompatible).toHaveBeenCalledWith(
        expect.objectContaining({
          apiKey: '__keep_existing__',
          name: 'Local LM Studio Updated',
          providerId: 'provider-1',
        }),
      );
    });
  });

  it('probes, syncs, and toggles providers from the providers tab', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Проверить Local LM Studio' }));

    expect(await screen.findByText('Моделей: 2, chat: 1')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Синхронизировать модели Local LM Studio' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Отключить Local LM Studio' }));

    await waitFor(() => {
      expect(window.infinity.providers.probeOpenAiCompatible).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Local LM Studio' }),
      );
      expect(window.infinity.providers.syncModels).toHaveBeenCalledWith({
        providerId: 'provider-1',
      });
      expect(window.infinity.providers.setEnabled).toHaveBeenCalledWith({
        enabled: false,
        providerId: 'provider-1',
      });
    });
  });

  it('probes an existing redacted external provider without dropping the saved API key', async () => {
    vi.mocked(window.infinity.providers.list).mockResolvedValueOnce([
      {
        baseUrl: 'https://api.openai.com/v1',
        createdAt: '2026-05-20T10:00:00.000Z',
        enabled: true,
        id: 'provider-external',
        kind: 'openai-compatible',
        name: 'OpenAI',
        settings: {
          externalDataNoticeAcceptedAt: '2026-05-20T10:00:00.000Z',
          hasApiKey: true,
          providerLocation: 'external',
          timeoutMs: 30000,
        },
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
    ]);

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Проверить OpenAI' }));

    await waitFor(() => {
      expect(window.infinity.providers.probeOpenAiCompatible).toHaveBeenCalledWith(
        expect.objectContaining({
          apiKey: OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
          providerId: 'provider-external',
          providerLocation: 'external',
        }),
      );
      expect(window.infinity.providers.probeOpenAiCompatible).not.toHaveBeenCalledWith(
        expect.objectContaining({
          apiKey: '',
          providerId: 'provider-external',
        }),
      );
    });
  });

  it('renders the curated Models tab with selected models only', async () => {
    vi.mocked(window.infinity.providers.listModels).mockResolvedValueOnce([
      {
        contextWindow: 4096,
        createdAt: '2026-05-20T10:00:00.000Z',
        displayName: 'Selected Chat',
        id: 'model-1',
        modelType: 'chat',
        name: 'Selected Chat',
        providerId: 'provider-1',
        providerModelId: 'selected-chat',
        supportsEmbeddings: false,
        supportsStreaming: true,
        supportsVision: false,
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
      {
        contextWindow: 8192,
        createdAt: '2026-05-20T10:00:00.000Z',
        displayName: 'Catalog Only',
        id: 'catalog-only',
        modelType: 'chat',
        name: 'Catalog Only',
        providerId: 'provider-1',
        providerModelId: 'catalog-only',
        supportsEmbeddings: false,
        supportsStreaming: true,
        supportsVision: false,
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
    ]);
    vi.mocked(window.infinity.models.getProviderSelections).mockResolvedValueOnce({
      defaultChatModelId: 'model-1',
      defaultEmbeddingModelId: null,
      defaultRerankerModelId: null,
      providerId: 'provider-1',
      selectedModels: [
        {
          contextWindow: 4096,
          createdAt: '2026-05-20T10:00:00.000Z',
          displayName: 'Selected Chat',
          id: 'model-1',
          modelType: 'chat',
          name: 'Selected Chat',
          providerId: 'provider-1',
          providerModelId: 'selected-chat',
          supportsEmbeddings: false,
          supportsStreaming: true,
          supportsVision: false,
          tokenizerProfile: {
            kind: 'hf',
            tokenizerId: 'Qwen/Qwen3-8B',
            localOnly: true,
            trustRemoteCode: false,
            chatTemplate: 'auto',
          },
          updatedAt: '2026-05-20T10:00:00.000Z',
        },
      ],
    });

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));

    expect(screen.queryByText('Провайдер по умолчанию')).not.toBeInTheDocument();
    expect(await screen.findByRole('combobox', { name: 'Текущий провайдер' })).toHaveValue(
      'provider-1',
    );
    expect(screen.getByRole('tab', { name: 'Models' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Embedding' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Rerankers' })).toBeInTheDocument();
    expect(screen.getByText(/отвечают на сообщения/)).toBeInTheDocument();
    expect(screen.getByText('Selected Chat')).toBeInTheDocument();
    expect(screen.getByText('По умолчанию')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Сделать по умолчанию Selected Chat' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Catalog Only')).not.toBeInTheDocument();
    expect(window.infinity.models.getProviderSelections).toHaveBeenCalledWith({
      providerId: 'provider-1',
    });
  });

  it('shows embedding-capable selected chat models in the Embedding tab actions', async () => {
    vi.mocked(window.infinity.models.getProviderSelections).mockResolvedValueOnce({
      defaultChatModelId: null,
      defaultEmbeddingModelId: null,
      defaultRerankerModelId: null,
      providerId: 'provider-1',
      selectedModels: [
        {
          contextWindow: 8192,
          createdAt: '2026-05-20T10:00:00.000Z',
          displayName: 'Dual Capability Chat',
          id: 'dual-chat-embedding',
          modelType: 'chat',
          name: 'Dual Capability Chat',
          providerId: 'provider-1',
          providerModelId: 'dual-chat-embedding',
          supportsEmbeddings: true,
          supportsStreaming: true,
          supportsVision: false,
          updatedAt: '2026-05-20T10:00:00.000Z',
        },
      ],
    });

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Embedding' }));

    expect(await screen.findByText('Dual Capability Chat')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Сделать по умолчанию Dual Capability Chat' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Удалить Dual Capability Chat' }));

    await waitFor(() => {
      expect(window.infinity.models.setDefaultProviderModel).toHaveBeenCalledWith({
        providerId: 'provider-1',
        modelType: 'embedding',
        modelId: 'dual-chat-embedding',
      });
      expect(window.infinity.models.removeProviderModelSelection).toHaveBeenCalledWith({
        providerId: 'provider-1',
        modelId: 'dual-chat-embedding',
      });
    });
  });

  it('adds a free-form chat model through the two-step wizard', async () => {
    vi.mocked(window.infinity.providers.listModels).mockResolvedValueOnce([
      {
        contextWindow: 4096,
        createdAt: '2026-05-20T10:00:00.000Z',
        displayName: 'Holodeck Mythomax',
        id: 'catalog-1',
        modelType: 'chat',
        name: 'Holodeck Mythomax',
        providerId: 'provider-1',
        providerModelId: 'davidau/tiefighter-holodeck',
        supportsEmbeddings: false,
        supportsStreaming: true,
        supportsVision: false,
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
    ]);

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Добавить модель' }));

    const dialog = screen.getByRole('dialog', { name: 'Добавить модель' });
    const modelInput = within(dialog).getByRole('combobox', { name: 'ID модели провайдера' });
    expect(
      within(dialog).getByText(/Начните вводить ID модели, чтобы увидеть подсказки/),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Можно ввести любое название модели вручную/),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('option', { name: /davidau\/tiefighter-holodeck/ }),
    ).not.toBeInTheDocument();

    fireEvent.change(modelInput, { target: { value: 'holodeck' } });

    const suggestedModel = within(dialog).getByRole('option', {
      name: 'davidau/tiefighter-holodeck',
    });
    expect(suggestedModel).toBeInTheDocument();
    expect(suggestedModel).toHaveAttribute('title', 'davidau/tiefighter-holodeck');
    expect(within(dialog).queryByText('Holodeck Mythomax')).not.toBeInTheDocument();

    fireEvent.change(modelInput, { target: { value: 'custom/free-form-chat' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить' }));

    expect(within(dialog).getByRole('textbox', { name: 'Отображаемое название' })).toHaveValue(
      'custom/free-form-chat',
    );
    expect(
      within(dialog).getByText('Понятное имя для списка моделей. ID провайдера не меняется.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('textbox', { name: 'Отображаемое название' }),
    ).toHaveAccessibleDescription('Понятное имя для списка моделей. ID провайдера не меняется.');
    expect(within(dialog).getByRole('spinbutton', { name: 'Контекстное окно' })).toHaveValue(8096);
    expect(
      within(dialog).getByRole('spinbutton', { name: 'Контекстное окно' }),
    ).toHaveAccessibleDescription(getTokenLimitHelp('chat'));
    expect(within(dialog).getByText(/500-1000/)).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('textbox', { name: 'Hugging Face tokenizer id' }),
    ).not.toBeInTheDocument();

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Отображаемое название' }), {
      target: { value: 'Free Chat' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить' }));

    await waitFor(() => {
      expect(window.infinity.models.addProviderModel).toHaveBeenCalledWith({
        providerId: 'provider-1',
        providerModelId: 'custom/free-form-chat',
        displayName: 'Free Chat',
        modelType: 'chat',
        tokenLimit: 8096,
        tokenizerProfile: { kind: 'estimated' },
      });
    });
  });

  it('adds a chat model with a Hugging Face tokenizer profile', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Добавить модель' }));

    const dialog = screen.getByRole('dialog', { name: 'Добавить модель' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'ID модели провайдера' }), {
      target: { value: 'qwen/qwen3' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить' }));

    fireEvent.click(within(dialog).getByRole('tab', { name: 'Hugging Face tokenizer' }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Hugging Face tokenizer id' }), {
      target: { value: ' Qwen/Qwen3-8B ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить' }));

    await waitFor(() => {
      expect(window.infinity.models.addProviderModel).toHaveBeenCalledWith({
        providerId: 'provider-1',
        providerModelId: 'qwen/qwen3',
        displayName: 'qwen/qwen3',
        modelType: 'chat',
        tokenLimit: 8096,
        tokenizerProfile: {
          kind: 'hf',
          tokenizerId: 'Qwen/Qwen3-8B',
          localOnly: true,
          trustRemoteCode: false,
          chatTemplate: 'auto',
        },
      });
    });
  });

  it('adds an embedding model with the embedding token label and help', async () => {
    vi.mocked(window.infinity.models.getProviderSelections).mockResolvedValueOnce({
      defaultChatModelId: null,
      defaultEmbeddingModelId: null,
      defaultRerankerModelId: null,
      providerId: 'provider-1',
      selectedModels: [],
    });

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Embedding' }));

    expect(
      screen.getByText('Добавьте embedding-модель для индексации файлов и памяти.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Добавить модель' }));
    const dialog = screen.getByRole('dialog', { name: 'Добавить модель' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'ID модели провайдера' }), {
      target: { value: 'text-embedding-custom' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить' }));

    expect(within(dialog).getByRole('spinbutton', { name: 'Лимит входа' })).toHaveValue(8096);
    expect(within(dialog).getByText(/500-1000/)).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('textbox', { name: 'Hugging Face tokenizer id' }),
    ).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить' }));

    await waitFor(() => {
      expect(window.infinity.models.addProviderModel).toHaveBeenCalledWith({
        providerId: 'provider-1',
        providerModelId: 'text-embedding-custom',
        displayName: 'text-embedding-custom',
        modelType: 'embedding',
        tokenLimit: 8096,
        tokenizerProfile: { kind: 'estimated' },
      });
    });
  });

  it('limits add-model suggestions to six single-line provider keys', async () => {
    vi.mocked(window.infinity.providers.listModels).mockResolvedValueOnce(
      Array.from({ length: 8 }, (_, index) => ({
        contextWindow: 4096,
        createdAt: '2026-05-20T10:00:00.000Z',
        displayName: `Gemma Friendly ${index}`,
        id: `catalog-gemma-${index}`,
        modelType: 'chat',
        name: `Gemma Friendly ${index}`,
        providerId: 'provider-1',
        providerModelId: `google/gemma-long-model-key-${index}`,
        supportsEmbeddings: false,
        supportsStreaming: true,
        supportsVision: false,
        updatedAt: '2026-05-20T10:00:00.000Z',
      })),
    );

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Добавить модель' }));
    const dialog = screen.getByRole('dialog', { name: 'Добавить модель' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'ID модели провайдера' }), {
      target: { value: 'gemma' },
    });

    const options = within(dialog).getAllByRole('option');
    expect(options).toHaveLength(6);
    expect(options[0]).toHaveTextContent('google/gemma-long-model-key-0');
    expect(options[0]).toHaveAttribute('title', 'google/gemma-long-model-key-0');
    expect(within(dialog).queryByText('Gemma Friendly 0')).not.toBeInTheDocument();
  });

  it('adds a reranker model with the reranker token help', async () => {
    const embeddingTypedReranker = {
      contextWindow: 8192,
      createdAt: '2026-05-20T10:00:00.000Z',
      displayName: 'BGE Reranker v2 m3',
      id: 'catalog-reranker',
      modelType: 'embedding',
      name: 'text-embedding-bge-reranker-v2-m3',
      providerId: 'provider-1',
      providerModelId: 'text-embedding-bge-reranker-v2-m3',
      supportsEmbeddings: true,
      supportsStreaming: false,
      supportsVision: false,
      updatedAt: '2026-05-20T10:00:00.000Z',
    } as const;

    vi.mocked(window.infinity.providers.listModels).mockResolvedValueOnce([embeddingTypedReranker]);
    vi.mocked(window.infinity.models.getProviderSelections)
      .mockResolvedValueOnce({
        defaultChatModelId: null,
        defaultEmbeddingModelId: null,
        defaultRerankerModelId: null,
        providerId: 'provider-1',
        selectedModels: [],
      })
      .mockResolvedValueOnce({
        defaultChatModelId: null,
        defaultEmbeddingModelId: null,
        defaultRerankerModelId: embeddingTypedReranker.id,
        providerId: 'provider-1',
        selectedModels: [embeddingTypedReranker],
      });
    vi.mocked(window.infinity.models.addProviderModel).mockResolvedValueOnce(
      embeddingTypedReranker,
    );

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Rerankers' }));

    expect(screen.getByText(/пересортировки найденных фрагментов/)).toBeInTheDocument();
    expect(
      screen.getByText('Добавьте reranker-модель для пересортировки результатов поиска.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Добавить модель' }));
    const dialog = screen.getByRole('dialog', { name: 'Добавить модель' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'ID модели провайдера' }), {
      target: { value: 'reranker' },
    });
    const suggestedReranker = within(dialog).getByRole('option', {
      name: 'text-embedding-bge-reranker-v2-m3',
    });
    expect(suggestedReranker).toBeInTheDocument();
    fireEvent.click(suggestedReranker);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить' }));

    expect(within(dialog).getByRole('spinbutton', { name: 'Лимит входа' })).toHaveValue(8096);
    expect(within(dialog).getByText(/запрос\+фрагмент/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Endpoint реранкера' }), {
      target: { value: 'https://rerank.example.test/v1/rerank' },
    });
    fireEvent.change(within(dialog).getByLabelText('API key реранкера'), {
      target: { value: 'secret-rerank-key' },
    });
    expect(within(dialog).getByRole('textbox', { name: 'Модель реранкера' })).toHaveValue(
      'text-embedding-bge-reranker-v2-m3',
    );
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Модель реранкера' }), {
      target: { value: 'bge-reranker-v2-m3' },
    });
    expect(
      within(dialog).queryByRole('textbox', { name: 'Hugging Face tokenizer id' }),
    ).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Добавить' }));

    await waitFor(() => {
      expect(window.infinity.models.addProviderModel).toHaveBeenCalledWith({
        providerId: 'provider-1',
        providerModelId: 'text-embedding-bge-reranker-v2-m3',
        displayName: 'BGE Reranker v2 m3',
        modelType: 'reranker',
        tokenLimit: 8096,
        tokenizerProfile: { kind: 'estimated' },
        rerankerSettings: {
          endpoint: 'https://rerank.example.test/v1/rerank',
          apiKey: 'secret-rerank-key',
          model: 'bge-reranker-v2-m3',
        },
      });
    });
    expect(screen.queryByRole('dialog', { name: 'Добавить модель' })).not.toBeInTheDocument();
    expect(await screen.findByText('BGE Reranker v2 m3')).toBeInTheDocument();
    expect(
      screen.getByText('text-embedding-bge-reranker-v2-m3 · 8192 tokens · Токенайзер: оценка'),
    ).toBeInTheDocument();
    expect(screen.getByText('По умолчанию')).toBeInTheDocument();
  });

  it('updates reranker endpoint credentials for a selected model', async () => {
    vi.mocked(window.infinity.models.getProviderSelections).mockResolvedValueOnce({
      defaultChatModelId: null,
      defaultEmbeddingModelId: null,
      defaultRerankerModelId: 'reranker-model-1',
      providerId: 'provider-1',
      selectedModels: [
        {
          contextWindow: 4096,
          createdAt: '2026-05-20T10:00:00.000Z',
          displayName: 'Local Reranker',
          id: 'reranker-model-1',
          modelType: 'reranker',
          name: 'Local Reranker',
          providerId: 'provider-1',
          providerModelId: 'local-reranker',
          rerankerSettings: {
            endpoint: 'https://old-rerank.example.test/v1/rerank',
            hasApiKey: true,
            model: 'old-reranker',
          },
          supportsEmbeddings: false,
          supportsStreaming: false,
          supportsVision: false,
          tokenizerProfile: { kind: 'estimated' },
          updatedAt: '2026-05-20T10:00:00.000Z',
        },
      ],
    });

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Rerankers' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Настроить Local Reranker' }));

    const dialog = screen.getByRole('dialog', { name: 'Настроить реранкер' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Отображаемое название' }), {
      target: { value: 'Updated Reranker' },
    });
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: 'Лимит входа' }), {
      target: { value: '8192' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Endpoint реранкера' }), {
      target: { value: 'https://new-rerank.example.test/v1/rerank' },
    });
    fireEvent.change(within(dialog).getByLabelText('API key реранкера'), {
      target: { value: 'new-rerank-key' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Модель реранкера' }), {
      target: { value: 'new-reranker' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(window.infinity.models.updateProviderModel).toHaveBeenCalledWith({
        modelId: 'reranker-model-1',
        displayName: 'Updated Reranker',
        tokenLimit: 8192,
        rerankerSettings: {
          endpoint: 'https://new-rerank.example.test/v1/rerank',
          apiKey: 'new-rerank-key',
          model: 'new-reranker',
        },
      });
    });
  });

  it('preserves an existing reranker API key when the edit field stays empty', async () => {
    vi.mocked(window.infinity.models.getProviderSelections).mockResolvedValueOnce({
      defaultChatModelId: null,
      defaultEmbeddingModelId: null,
      defaultRerankerModelId: 'reranker-model-1',
      providerId: 'provider-1',
      selectedModels: [
        {
          contextWindow: 4096,
          createdAt: '2026-05-20T10:00:00.000Z',
          displayName: 'Local Reranker',
          id: 'reranker-model-1',
          modelType: 'reranker',
          name: 'Local Reranker',
          providerId: 'provider-1',
          providerModelId: 'local-reranker',
          rerankerSettings: {
            endpoint: 'https://rerank.example.test/v1/rerank',
            hasApiKey: true,
            model: 'local-reranker',
          },
          supportsEmbeddings: false,
          supportsStreaming: false,
          supportsVision: false,
          tokenizerProfile: { kind: 'estimated' },
          updatedAt: '2026-05-20T10:00:00.000Z',
        },
      ],
    });

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Rerankers' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Настроить Local Reranker' }));

    const dialog = screen.getByRole('dialog', { name: 'Настроить реранкер' });
    expect(within(dialog).getByLabelText('API key реранкера')).toHaveValue('');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(window.infinity.models.updateProviderModel).toHaveBeenCalledWith({
        modelId: 'reranker-model-1',
        displayName: 'Local Reranker',
        tokenLimit: 4096,
        rerankerSettings: {
          endpoint: 'https://rerank.example.test/v1/rerank',
          apiKey: OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
          model: 'local-reranker',
        },
      });
    });
  });

  it('shows only embedding-capable suggestions in the embedding add-model wizard', async () => {
    vi.mocked(window.infinity.providers.listModels).mockResolvedValueOnce([
      {
        contextWindow: 4096,
        createdAt: '2026-05-20T10:00:00.000Z',
        displayName: 'Chat Only Catalog',
        id: 'catalog-chat-only',
        modelType: 'chat',
        name: 'Chat Only Catalog',
        providerId: 'provider-1',
        providerModelId: 'catalog-chat-only',
        supportsEmbeddings: false,
        supportsStreaming: true,
        supportsVision: false,
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
      {
        contextWindow: 8192,
        createdAt: '2026-05-20T10:00:00.000Z',
        displayName: 'Embedding Catalog',
        id: 'catalog-embedding',
        modelType: 'embedding',
        name: 'Embedding Catalog',
        providerId: 'provider-1',
        providerModelId: 'catalog-embedding',
        supportsEmbeddings: true,
        supportsStreaming: false,
        supportsVision: false,
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
      {
        contextWindow: 8192,
        createdAt: '2026-05-20T10:00:00.000Z',
        displayName: 'Dual Capability',
        id: 'catalog-dual',
        modelType: 'chat',
        name: 'Dual Capability',
        providerId: 'provider-1',
        providerModelId: 'catalog-dual-capability',
        supportsEmbeddings: true,
        supportsStreaming: true,
        supportsVision: false,
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
    ]);
    vi.mocked(window.infinity.models.getProviderSelections).mockResolvedValueOnce({
      defaultChatModelId: null,
      defaultEmbeddingModelId: null,
      defaultRerankerModelId: null,
      providerId: 'provider-1',
      selectedModels: [],
    });

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Embedding' }));
    fireEvent.click(screen.getByRole('button', { name: 'Добавить модель' }));

    const dialog = screen.getByRole('dialog', { name: 'Добавить модель' });
    expect(within(dialog).queryByRole('listbox')).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'ID модели провайдера' }), {
      target: { value: 'catalog' },
    });

    const listbox = within(dialog).getByRole('listbox');
    expect(
      within(listbox).queryByRole('option', { name: /catalog-chat-only/ }),
    ).not.toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: /catalog-embedding/ })).toBeInTheDocument();
    expect(
      within(listbox).getByRole('option', { name: /catalog-dual-capability/ }),
    ).toBeInTheDocument();
  });

  it('selects an add-model wizard suggestion with ArrowDown and Enter', async () => {
    vi.mocked(window.infinity.providers.listModels).mockResolvedValueOnce([
      {
        contextWindow: 4096,
        createdAt: '2026-05-20T10:00:00.000Z',
        displayName: 'Holodeck Mythomax',
        id: 'catalog-1',
        modelType: 'chat',
        name: 'Holodeck Mythomax',
        providerId: 'provider-1',
        providerModelId: 'davidau/tiefighter-holodeck',
        supportsEmbeddings: false,
        supportsStreaming: true,
        supportsVision: false,
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
    ]);

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Добавить модель' }));

    const dialog = screen.getByRole('dialog', { name: 'Добавить модель' });
    const modelInput = within(dialog).getByRole('combobox', { name: 'ID модели провайдера' });

    fireEvent.change(modelInput, { target: { value: 'holodeck' } });
    fireEvent.keyDown(modelInput, { key: 'ArrowDown' });
    fireEvent.keyDown(modelInput, { key: 'Enter' });

    expect(modelInput).toHaveValue('davidau/tiefighter-holodeck');
    expect(
      within(dialog).queryByRole('textbox', { name: 'Отображаемое название' }),
    ).not.toBeInTheDocument();
  });

  it('closes the add-model wizard with Escape', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Добавить модель' }));

    const dialog = screen.getByRole('dialog', { name: 'Добавить модель' });
    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'ID модели провайдера' }), {
      key: 'Escape',
    });

    expect(screen.queryByRole('dialog', { name: 'Добавить модель' })).not.toBeInTheDocument();
  });

  it('sets and removes curated provider models', async () => {
    vi.mocked(window.infinity.models.getProviderSelections).mockResolvedValueOnce({
      defaultChatModelId: null,
      defaultEmbeddingModelId: null,
      defaultRerankerModelId: null,
      providerId: 'provider-1',
      selectedModels: [
        {
          contextWindow: 4096,
          createdAt: '2026-05-20T10:00:00.000Z',
          displayName: 'local-chat',
          id: 'model-1',
          modelType: 'chat',
          name: 'local-chat',
          providerId: 'provider-1',
          providerModelId: 'local-chat',
          supportsEmbeddings: false,
          supportsStreaming: true,
          supportsVision: false,
          tokenizerProfile: {
            kind: 'hf',
            tokenizerId: 'Qwen/Qwen3-8B',
            localOnly: true,
            trustRemoteCode: false,
            chatTemplate: 'auto',
          },
          updatedAt: '2026-05-20T10:00:00.000Z',
        },
      ],
    });

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));
    expect(
      await screen.findByRole('button', { name: 'Сделать по умолчанию local-chat' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('local-chat · 4096 tokens · Токенайзер: Qwen/Qwen3-8B'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Сделать по умолчанию local-chat' }));
    fireEvent.click(screen.getByRole('button', { name: 'Удалить local-chat' }));

    await waitFor(() => {
      expect(window.infinity.models.setDefaultProviderModel).toHaveBeenCalledWith({
        providerId: 'provider-1',
        modelType: 'chat',
        modelId: 'model-1',
      });
      expect(window.infinity.models.removeProviderModelSelection).toHaveBeenCalledWith({
        providerId: 'provider-1',
        modelId: 'model-1',
      });
    });
  });

  it('shows the chat selected-model empty state', async () => {
    vi.mocked(window.infinity.models.getProviderSelections).mockResolvedValueOnce({
      defaultChatModelId: null,
      defaultEmbeddingModelId: null,
      defaultRerankerModelId: null,
      providerId: 'provider-1',
      selectedModels: [],
    });

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));

    expect(
      await screen.findByText('Добавьте chat-модель для этого провайдера.'),
    ).toBeInTheDocument();
  });

  it('renders Memory settings controls without opening memory review', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Память' }));

    expect(await screen.findByText('Автоматически искать кандидаты')).toBeInTheDocument();
    expect(screen.getByLabelText('Автоматически искать кандидаты')).toBeChecked();
    expect(screen.queryByText('Настройки памяти пока не добавлены')).not.toBeInTheDocument();
    expect(window.infinity.health.get).not.toHaveBeenCalled();
    expect(screen.queryByText('Открыть память текущей сессии')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Открыть память/ })).not.toBeInTheDocument();
  });

  it('saves memory settings and gates advanced and expert controls by settings mode', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Память' }));
    fireEvent.click(await screen.findByLabelText('Автоматически искать кандидаты'));

    await waitFor(() => {
      expect(window.infinity.appSettings.set).toHaveBeenCalledWith({
        key: 'memorySettings',
        value: expect.objectContaining({ automaticExtractionEnabled: false }),
      });
    });
    expect(screen.queryByRole('tablist', { name: 'Бюджет памяти' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Общие' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Advanced' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Память' }));

    expect(await screen.findByRole('tablist', { name: 'Бюджет памяти' })).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'Строгость кандидатов' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Переиндексировать память' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Общие' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Expert' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Память' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Переиндексировать память' }));

    await waitFor(() => expect(window.infinity.memory.reindex).toHaveBeenCalled());
  });

  it('shows the settings mode selector only on the general tab after selecting expert mode', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('tablist', { name: 'Режим настроек' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Expert' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));

    expect(screen.queryByRole('tablist', { name: 'Режим настроек' })).not.toBeInTheDocument();
    expect(useUiStore.getState().settingsMode).toBe('expert');
    expect(await screen.findByText('Local LM Studio')).toBeInTheDocument();
  });

  it('does not render deprecated general settings rows in any mode', () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Expert' }));

    expect(screen.queryByText('Проверка состояния при запуске')).not.toBeInTheDocument();
    expect(screen.queryByText('Хранить данные локально')).not.toBeInTheDocument();
  });

  it('keeps language and theme rows in general settings', () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    expect(screen.getByText('Язык интерфейса')).toBeInTheDocument();
    expect(screen.getByText('Тема')).toBeInTheDocument();
  });

  it('persists and applies a selected interface theme from advanced general settings', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Advanced' }));

    const themeSelect = await screen.findByRole('combobox', { name: 'Тема интерфейса' });
    fireEvent.change(themeSelect, { target: { value: 'infinity-contrast' } });

    await waitFor(() => {
      expect(window.infinity.appSettings.set).toHaveBeenCalledWith({
        key: 'theme',
        value: 'infinity-contrast',
      });
      expect(document.documentElement.dataset.theme).toBe('infinity-contrast');
    });
  });
});

import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { useUiStore } from '@app/state';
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

describe('SettingsSurface', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.getState().resetUiState();

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        appSettings: {
          get: vi.fn().mockResolvedValue({ key: 'theme', value: 'infinity-dark' }),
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
              id: 'model-1',
              modelType: 'chat',
              name: 'local-chat',
              providerId: 'provider-1',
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
          getDefaultSelection: vi.fn().mockResolvedValue({
            providerId: 'provider-1',
            chatModelId: 'model-1',
            embeddingModelId: null,
          }),
          setDefaultSelection: vi.fn().mockImplementation(async (input) => input),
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
    expect(
      screen.getByRole('button', { name: 'Отключить Mock Provider' }),
    ).toBeInTheDocument();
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
    expect(await screen.findByText(/openai-compatible · local · http:\/\/127\.0\.0\.1:1234\/v1/)).toBeInTheDocument();
    expect(await screen.findByText('Моделей: 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Добавить провайдера' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Проверить Local LM Studio' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Синхронизировать модели Local LM Studio' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Отключить Local LM Studio' })).toBeInTheDocument();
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

    expect(await screen.findByText('Для внешнего провайдера нужен API key.')).toBeInTheDocument();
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

    fireEvent.click(screen.getByRole('button', { name: 'Синхронизировать модели Local LM Studio' }));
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

  it('saves app-level default model selection from the Models tab', async () => {
    vi.mocked(window.infinity.providers.listModels).mockResolvedValueOnce([
      {
        contextWindow: 4096,
        createdAt: '2026-05-20T10:00:00.000Z',
        id: 'model-1',
        modelType: 'chat',
        name: 'local-chat',
        providerId: 'provider-1',
        supportsEmbeddings: false,
        supportsStreaming: true,
        supportsVision: false,
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
      {
        contextWindow: null,
        createdAt: '2026-05-20T10:00:00.000Z',
        id: 'embedding-1',
        modelType: 'embedding',
        name: 'local-embedding',
        providerId: 'provider-1',
        supportsEmbeddings: true,
        supportsStreaming: false,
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

    expect(await screen.findByRole('combobox', { name: 'Провайдер по умолчанию' })).toHaveValue(
      'provider-1',
    );
    expect(screen.getByRole('combobox', { name: 'Модель чата по умолчанию' })).toHaveValue(
      'model-1',
    );
    expect(screen.getByRole('combobox', { name: 'Embedding-модель по умолчанию' })).toHaveValue('');

    fireEvent.change(screen.getByRole('combobox', { name: 'Embedding-модель по умолчанию' }), {
      target: { value: 'embedding-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить модели' }));

    await waitFor(() => {
      expect(window.infinity.models.setDefaultSelection).toHaveBeenCalledWith({
        providerId: 'provider-1',
        chatModelId: 'model-1',
        embeddingModelId: 'embedding-1',
      });
    });
  });

  it('keeps a saved embedding-capable chat model selected in the Models tab', async () => {
    vi.mocked(window.infinity.providers.listModels).mockResolvedValueOnce([
      {
        contextWindow: 4096,
        createdAt: '2026-05-20T10:00:00.000Z',
        id: 'model-1',
        modelType: 'chat',
        name: 'local-chat',
        providerId: 'provider-1',
        supportsEmbeddings: false,
        supportsStreaming: true,
        supportsVision: false,
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
      {
        contextWindow: 8192,
        createdAt: '2026-05-20T10:00:00.000Z',
        id: 'chat-embeddings',
        modelType: 'chat',
        name: 'local-chat-embeddings',
        providerId: 'provider-1',
        supportsEmbeddings: true,
        supportsStreaming: true,
        supportsVision: false,
        updatedAt: '2026-05-20T10:00:00.000Z',
      },
    ]);
    vi.mocked(window.infinity.models.getDefaultSelection).mockResolvedValueOnce({
      providerId: 'provider-1',
      chatModelId: 'model-1',
      embeddingModelId: 'chat-embeddings',
    });

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));

    const embeddingSelect = await screen.findByRole('combobox', {
      name: 'Embedding-модель по умолчанию',
    });
    expect(embeddingSelect).toHaveValue('chat-embeddings');
    expect(
      within(embeddingSelect).getByRole('option', { name: 'local-chat-embeddings' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить модели' }));

    await waitFor(() => {
      expect(window.infinity.models.setDefaultSelection).toHaveBeenCalledWith({
        providerId: 'provider-1',
        chatModelId: 'model-1',
        embeddingModelId: 'chat-embeddings',
      });
    });
  });

  it('reconciles app-level default model selections after provider models refresh', async () => {
    vi.mocked(window.infinity.providers.listModels)
      .mockResolvedValueOnce([
        {
          contextWindow: 4096,
          createdAt: '2026-05-20T10:00:00.000Z',
          id: 'model-1',
          modelType: 'chat',
          name: 'local-chat',
          providerId: 'provider-1',
          supportsEmbeddings: false,
          supportsStreaming: true,
          supportsVision: false,
          updatedAt: '2026-05-20T10:00:00.000Z',
        },
        {
          contextWindow: null,
          createdAt: '2026-05-20T10:00:00.000Z',
          id: 'embedding-1',
          modelType: 'embedding',
          name: 'local-embedding',
          providerId: 'provider-1',
          supportsEmbeddings: true,
          supportsStreaming: false,
          supportsVision: false,
          updatedAt: '2026-05-20T10:00:00.000Z',
        },
      ])
      .mockResolvedValueOnce([
        {
          contextWindow: 8192,
          createdAt: '2026-05-20T10:00:00.000Z',
          id: 'model-2',
          modelType: 'chat',
          name: 'local-chat-refreshed',
          providerId: 'provider-1',
          supportsEmbeddings: false,
          supportsStreaming: true,
          supportsVision: false,
          updatedAt: '2026-05-20T10:00:00.000Z',
        },
      ]);
    const queryClient = createInfinityQueryClient();

    render(
      <QueryClientProvider client={queryClient}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Модели' }));

    expect(await screen.findByRole('combobox', { name: 'Модель чата по умолчанию' })).toHaveValue(
      'model-1',
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Embedding-модель по умолчанию' }), {
      target: { value: 'embedding-1' },
    });

    await queryClient.invalidateQueries({ queryKey: ['settings', 'models'] });

    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Модель чата по умолчанию' })).toHaveValue(
        'model-2',
      );
      expect(screen.getByRole('combobox', { name: 'Embedding-модель по умолчанию' })).toHaveValue('');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить модели' }));

    await waitFor(() => {
      expect(window.infinity.models.setDefaultSelection).toHaveBeenCalledWith({
        providerId: 'provider-1',
        chatModelId: 'model-2',
        embeddingModelId: null,
      });
    });
    expect(window.infinity.models.setDefaultSelection).not.toHaveBeenCalledWith({
      providerId: 'provider-1',
      chatModelId: 'model-1',
      embeddingModelId: 'embedding-1',
    });
  });

  it('shows a Models tab empty state when enabled providers have no synced chat models', async () => {
    vi.mocked(window.infinity.providers.listModels).mockResolvedValueOnce([
      {
        contextWindow: null,
        createdAt: '2026-05-20T10:00:00.000Z',
        id: 'embedding-1',
        modelType: 'embedding',
        name: 'local-embedding',
        providerId: 'provider-1',
        supportsEmbeddings: true,
        supportsStreaming: false,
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

    expect(await screen.findByText('У включенных провайдеров нет синхронизированных chat-моделей.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Сохранить модели' })).not.toBeInTheDocument();
  });

  it('renders Memory settings as a quiet placeholder without opening memory review', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Память' }));

    expect(
      await screen.findByText('Настройки памяти пока не добавлены'),
    ).toBeInTheDocument();
    expect(window.infinity.health.get).not.toHaveBeenCalled();
    expect(screen.queryByText('Открыть память текущей сессии')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Открыть память/ })).not.toBeInTheDocument();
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

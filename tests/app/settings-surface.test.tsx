import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { useUiStore } from '@app/state';
import { SettingsSurface } from '@features/settings/SettingsSurface';
import { isVisibleInSettingsMode } from '@features/settings/settings-visibility';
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
          probeOpenAiCompatible: vi.fn(),
          saveOpenAiCompatible: vi.fn(),
          syncModels: vi.fn().mockResolvedValue([]),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('renders settings as a dialog-capable surface and switches tabs', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Настройки' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));

    expect(await screen.findByText('Local LM Studio')).toBeInTheDocument();
  });

  it('does not render provider secrets from provider settings json', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдеры' }));

    await waitFor(() => expect(window.infinity.providers.list).toHaveBeenCalled());
    expect(screen.queryByText('secret-key')).not.toBeInTheDocument();
  });

  it('stores settings mode in the app UI store and reveals expert rows only in expert mode', () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(screen.queryByText('Журнал диагностики')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Expert' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Эксперт' }));

    expect(useUiStore.getState().settingsMode).toBe('expert');
    expect(screen.getByText('Журнал диагностики')).toBeInTheDocument();
  });

  it('persists and applies a selected interface theme from advanced settings', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <SettingsSurface onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Advanced' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Интерфейс' }));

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

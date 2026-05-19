import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { HealthScreen } from '@features/health/HealthScreen';

describe('HealthScreen backend integration', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        health: {
          get: vi.fn().mockResolvedValue({
            overall: 'warning',
            database: {
              status: 'ok',
            },
            qdrant: {
              status: 'ok',
            },
            fileVault: {
              status: 'ok',
            },
            providers: {
              configured: false,
              count: 0,
              enabledCount: 0,
            },
            models: {
              chatConfigured: false,
              chatCount: 0,
            },
            embeddings: {
              configured: false,
              count: 0,
            },
            vision: {
              available: false,
              count: 0,
            },
            backgroundJobs: {
              active: 1,
            },
          }),
        },
        jobs: {
          listActive: vi.fn().mockResolvedValue([
            {
              id: 'job-1',
              type: 'health.check',
              status: 'running',
              scopeType: 'app',
              projectId: null,
              sessionId: null,
              fileId: null,
              progress: 0.5,
              userStatus: 'Фоновая проверка',
              details: {},
              error: null,
              createdAt: '2026-05-18T00:00:00.000Z',
              updatedAt: '2026-05-18T00:00:00.000Z',
              startedAt: '2026-05-18T00:00:00.000Z',
              finishedAt: null,
            },
          ]),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('renders backend health and active background jobs', async () => {
    render(<HealthScreen />);

    expect(screen.getByRole('heading', { name: 'Состояние приложения' })).toBeInTheDocument();

    await waitFor(() => {
      expect(window.infinity.health.get).toHaveBeenCalledTimes(1);
      expect(window.infinity.jobs.listActive).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByText('База данных активна')).toBeInTheDocument();
    expect(screen.getByText('Postgres: ok')).toBeInTheDocument();
    expect(screen.getByText('Qdrant: ok')).toBeInTheDocument();
    expect(screen.getByText('Хранилище файлов: ok')).toBeInTheDocument();
    expect(screen.getByText('Провайдер не настроен')).toBeInTheDocument();
    expect(screen.getByText('Модель чата не выбрана')).toBeInTheDocument();
    expect(screen.getByText('Embeddings runtime не настроен')).toBeInTheDocument();
    expect(screen.queryByText('Vision недоступен')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/mock-user-data|127\.0\.0\.1|secret|token|password/i),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Фоновая проверка')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.queryByText('Открываем проекты...')).not.toBeInTheDocument();
  });

  it('calls onReady after backend health loads', async () => {
    const onReady = vi.fn();

    render(<HealthScreen onReady={onReady} />);

    await waitFor(() => {
      expect(onReady).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByText('Открываем проекты...')).toBeInTheDocument();
  });

  it('renders user-facing API errors quietly', async () => {
    vi.mocked(window.infinity.health.get).mockRejectedValueOnce({
      userFacing: {
        code: 'internal',
        message: 'Не удалось выполнить действие. Попробуйте еще раз.',
      },
    });

    render(<HealthScreen />);

    expect(
      await screen.findByText('Не удалось выполнить действие. Попробуйте еще раз.'),
    ).toBeInTheDocument();
  });
});

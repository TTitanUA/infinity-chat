import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { HealthOverlay } from '@features/health/HealthOverlay';
import { BackgroundJobsOverlay } from '@features/jobs';
import type { ElectronBridge } from '@shared/lib/electron-api';

describe('health and jobs overlays', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        health: {
          get: vi.fn().mockResolvedValue({
            backgroundJobs: { active: 1 },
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
        jobs: {
          listActive: vi.fn().mockResolvedValue([
            {
              createdAt: '2026-05-20T10:00:00.000Z',
              details: { storageKey: 'hidden' },
              error: null,
              fileId: 'file-1',
              finishedAt: null,
              id: 'job-1',
              progress: 0.5,
              projectId: 'project-1',
              scopeType: 'file',
              sessionId: 'session-1',
              startedAt: '2026-05-20T10:00:10.000Z',
              status: 'running',
              type: 'file.ingest',
              updatedAt: '2026-05-20T10:01:00.000Z',
              userStatus: 'Индексируем файл',
            },
          ]),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('renders health details as a dialog', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <HealthOverlay onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('dialog', { name: 'Состояние приложения' })).toBeInTheDocument();
    expect(screen.getByText(/Postgres/)).toBeInTheDocument();
  });

  it('renders active background jobs without leaking backend details', async () => {
    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <BackgroundJobsOverlay onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('dialog', { name: 'Фоновые задачи' })).toBeInTheDocument();
    expect(await screen.findByText('Индексируем файл')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.queryByText('hidden')).not.toBeInTheDocument();
  });
});

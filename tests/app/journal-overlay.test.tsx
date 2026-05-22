import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { JournalOverlay } from '@features/journal';
import type { ElectronBridge } from '@shared/lib/electron-api';

const emptyJournalResponse = {
  entries: [],
  nextCursor: null,
};

function renderOverlay() {
  return render(
    <QueryClientProvider client={createInfinityQueryClient()}>
      <JournalOverlay onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe('JournalOverlay', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses the title-only accessible dialog name', async () => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        journal: {
          list: vi.fn().mockResolvedValue(emptyJournalResponse),
          clear: vi.fn().mockResolvedValue({ deletedCount: 0 }),
        },
      } satisfies Partial<ElectronBridge>,
    });

    renderOverlay();

    expect(await screen.findByRole('dialog', { name: 'Журнал' })).toBeInTheDocument();
    expect(
      screen.queryByRole('dialog', {
        name: /Последние события приложения и payloads локальных моделей\./,
      }),
    ).not.toBeInTheDocument();
  });

  it('lists entries, filters and clears the journal', async () => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        journal: {
          list: vi.fn().mockResolvedValue({
            entries: [
              {
                id: 'entry-1',
                createdAt: '2026-05-20T10:00:00.000Z',
                level: 'error',
                source: 'provider',
                area: 'chat',
                event: 'provider.chat.failed',
                message: 'Provider failed.',
                projectId: null,
                sessionId: null,
                fileId: null,
                jobId: null,
                providerId: 'provider-1',
                runId: 'run-1',
                correlationId: null,
                durationMs: 55,
                details: { model: 'local-model' },
                payload: { messages: [{ role: 'user', content: 'hello' }] },
                error: { message: 'bad response' },
              },
            ],
            nextCursor: null,
          }),
          clear: vi.fn().mockResolvedValue({ deletedCount: 1 }),
        },
      } satisfies Partial<ElectronBridge>,
    });

    renderOverlay();

    expect(await screen.findByText('provider.chat.failed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Payload' }));
    expect(screen.getByText(/hello/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Уровень'), { target: { value: 'error' } });
    await waitFor(() => {
      expect(window.infinity.journal.list).toHaveBeenCalledWith(
        expect.objectContaining({ levels: ['error'] }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Очистить журнал' }));
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить очистку' }));

    await waitFor(() => {
      expect(window.infinity.journal.clear).toHaveBeenCalledWith({});
    });
  });

  it('debounces search before requesting filtered entries', async () => {
    const list = vi.fn().mockResolvedValue(emptyJournalResponse);
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        journal: {
          list,
          clear: vi.fn().mockResolvedValue({ deletedCount: 0 }),
        },
      } satisfies Partial<ElectronBridge>,
    });

    renderOverlay();

    await waitFor(() => {
      expect(list).toHaveBeenCalledTimes(1);
    });
    list.mockClear();

    vi.useFakeTimers();

    fireEvent.change(screen.getByLabelText('Поиск'), { target: { value: '  ipc  ' } });

    expect(screen.getByLabelText('Поиск')).toHaveValue('  ipc  ');
    expect(list).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(299);
    });

    expect(list).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
    });

    expect(list).toHaveBeenCalledWith(expect.objectContaining({ query: 'ipc' }));
  });
});

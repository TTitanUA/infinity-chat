import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { FileUploadOverlay } from '@features/files';
import { InfinityApiError, type IpcResponse } from '@shared/ipc';

function file(
  overrides: Partial<IpcResponse<'files:listProjectFiles'>[number]> = {},
): IpcResponse<'files:listProjectFiles'>[number] {
  return {
    id: 'file-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    originalName: 'notes.md',
    mimeType: 'text/markdown',
    kind: 'rag-text',
    sha256: 'a'.repeat(64),
    sizeBytes: 1536,
    status: 'indexed',
    metadata: {},
    createdAt: '2026-05-19T10:00:00.000Z',
    updatedAt: '2026-05-19T10:00:00.000Z',
    ...overrides,
  };
}

function renderOverlay(): ReturnType<typeof render> {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <FileUploadOverlay onClose={vi.fn()} projectId="project-1" sessionId="session-1" />
    </QueryClientProvider>,
  );
}

describe('FileUploadOverlay', () => {
  it('lists project files and starts native selection registration', async () => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        files: {
          listProjectFiles: vi.fn(async () => [file()]),
          selectAndRegister: vi.fn(async () => ({
            cancelled: false,
            files: [file()],
            rejected: [],
          })),
        },
        jobs: {
          listActive: vi.fn(async () => []),
        },
      },
    });

    renderOverlay();

    expect(await screen.findByText('notes.md')).toBeInTheDocument();
    expect(screen.getByText('1.5 KB')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Добавить файл' }));

    await waitFor(() => {
      expect(window.infinity.files.selectAndRegister).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
      });
    });
  });

  it('shows rejected file messages without closing the overlay', async () => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        files: {
          listProjectFiles: vi.fn(async () => []),
          selectAndRegister: vi.fn(async () => ({
            cancelled: false,
            files: [],
            rejected: [
              {
                originalName: 'archive.zip',
                message: 'Этот тип файла пока не поддерживается.',
              },
            ],
          })),
        },
        jobs: {
          listActive: vi.fn(async () => []),
        },
      },
    });

    renderOverlay();
    fireEvent.click(await screen.findByRole('button', { name: 'Добавить файл' }));

    expect(await screen.findByText('archive.zip')).toBeInTheDocument();
    expect(screen.getByText('Этот тип файла пока не поддерживается.')).toBeInTheDocument();
  });

  it('shows the user-facing upload error from the backend', async () => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        files: {
          listProjectFiles: vi.fn(async () => []),
          selectAndRegister: vi.fn(async () => {
            throw new InfinityApiError({
              code: 'unavailable',
              message: 'Хранилище файлов недоступно.',
            });
          }),
        },
        jobs: {
          listActive: vi.fn(async () => []),
        },
      },
    });

    renderOverlay();
    fireEvent.click(await screen.findByRole('button', { name: 'Добавить файл' }));

    expect(await screen.findByText('Хранилище файлов недоступно.')).toBeInTheDocument();
  });
});

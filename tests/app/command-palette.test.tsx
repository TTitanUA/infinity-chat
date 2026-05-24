import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { useUiStore } from '@app/state';
import { CommandPalette } from '@features/command-palette';
import type { ElectronBridge } from '@shared/lib/electron-api';

const navigate = vi.fn();

function renderPalette({ hasChatScope = true } = {}): ReturnType<typeof render> {
  return render(
    <QueryClientProvider client={createInfinityQueryClient()}>
      <CommandPalette
        hasChatScope={hasChatScope}
        navigate={navigate}
        onClose={() => useUiStore.getState().closeOverlay()}
        openOverlay={(overlay) => useUiStore.getState().openOverlay(overlay)}
      />
    </QueryClientProvider>,
  );
}

describe('CommandPalette', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.getState().resetUiState();
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        projects: {
          list: vi.fn().mockResolvedValue([
            {
              id: 'project-1',
              type: 'chat',
              title: 'Личный ассистент',
              language: 'ru',
              nsfw: false,
              tags: ['home'],
              providerId: null,
              chatModelId: null,
              embeddingModelId: null,
              createdAt: '2026-05-20T10:00:00.000Z',
              updatedAt: '2026-05-20T10:00:00.000Z',
              lastOpenedAt: '2026-05-20T10:00:00.000Z',
            },
          ]),
          get: vi.fn(),
          create: vi.fn(),
          createChat: vi.fn(),
          createStory: vi.fn(),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('filters commands and navigates to settings with Enter', async () => {
    useUiStore.getState().openOverlay('commandPalette');
    renderPalette();

    fireEvent.change(screen.getByRole('combobox', { name: 'Команда' }), {
      target: { value: 'настройки' },
    });
    await screen.findByRole('option', { name: /Открыть настройки/i });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Команда' }), { key: 'Enter' });

    expect(navigate).toHaveBeenCalledWith('/settings');
    expect(useUiStore.getState().activeOverlay).toBeNull();
    expect(useUiStore.getState().commandPaletteQuery).toBe('');
  });

  it('navigates to a project result and closes the palette', async () => {
    useUiStore.getState().openOverlay('commandPalette');
    renderPalette();

    fireEvent.change(screen.getByRole('combobox', { name: 'Команда' }), {
      target: { value: 'ассистент' },
    });
    fireEvent.click(await screen.findByRole('option', { name: /Личный ассистент/i }));

    expect(navigate).toHaveBeenCalledWith('/projects/project-1');
    expect(useUiStore.getState().activeOverlay).toBeNull();
  });

  it('keeps chat-scoped commands disabled outside a chat route', async () => {
    useUiStore.getState().openOverlay('commandPalette');
    renderPalette({ hasChatScope: false });

    expect(await screen.findByRole('option', { name: /Открыть память/i })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('closes on Escape', () => {
    useUiStore.getState().openOverlay('commandPalette');
    renderPalette();

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Команда' }), { key: 'Escape' });

    expect(useUiStore.getState().activeOverlay).toBeNull();
  });

  it('shows a calm project load error without blocking global commands', async () => {
    vi.mocked(window.infinity.projects.list).mockRejectedValue(new Error('project load failed'));
    useUiStore.getState().openOverlay('commandPalette');
    renderPalette();

    expect(await screen.findByText('Не удалось загрузить проекты.')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Команда' }), {
      target: { value: 'фоновые' },
    });

    await waitFor(() => {
      expect(screen.getByRole('option', { name: /Фоновые задачи/i })).toBeInTheDocument();
    });
  });
});

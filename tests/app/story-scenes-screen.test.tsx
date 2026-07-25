import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StoryScenesScreen } from '@features/story';
import { useCopilotPanelController } from '@features/story/copilot/copilot-panel-controller';
import type { ElectronBridge } from '@shared/lib/electron-api';

type SessionsListResult = Awaited<ReturnType<ElectronBridge['sessions']['list']>>;
type ProjectGetResult = Awaited<ReturnType<ElectronBridge['projects']['get']>>;

function storyProject(overrides: Partial<NonNullable<ProjectGetResult>> = {}): ProjectGetResult {
  return {
    id: 'project-1',
    title: 'Проект',
    type: 'interactive-story',
    language: 'ru',
    status: 'active',
    settings: {},
    createdAt: '2026-07-01T07:00:00.000Z',
    updatedAt: '2026-07-01T07:00:00.000Z',
    ...overrides,
  } as NonNullable<ProjectGetResult>;
}

function sceneSession(
  id: string,
  phase: 'draft' | 'ready' | 'playing' | 'completed' | 'completing',
  overrides: Partial<SessionsListResult[number]> = {},
): SessionsListResult[number] {
  return {
    id,
    projectId: 'project-1',
    title: `Сцена ${id}`,
    status: 'active',
    settings: { story: { sessionKind: 'scene', phase, preparationRequired: phase === 'draft' } },
    storyTimeOrdinal: null,
    storyTimeLabel: null,
    createdAt: '2026-07-01T07:00:00.000Z',
    updatedAt: '2026-07-01T07:00:00.000Z',
    lastMessageAt: null,
    ...overrides,
  };
}

function stubInfinity(
  sessions: SessionsListResult,
  project: ProjectGetResult = storyProject(),
  createResult: SessionsListResult[number] = sceneSession('new-scene', 'draft'),
): { create: ReturnType<typeof vi.fn> } {
  const create = vi.fn().mockResolvedValue(createResult);

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      projects: {
        get: vi.fn().mockResolvedValue(project),
      },
      sessions: {
        list: vi.fn().mockResolvedValue(sessions),
      },
      storyScenes: {
        create,
      },
    } satisfies Partial<ElectronBridge>,
  });

  return { create };
}

function renderScreen(overrides: Partial<Parameters<typeof StoryScenesScreen>[0]> = {}) {
  const handlers = {
    onBackToProject: vi.fn(),
    onOpenCompletionReview: vi.fn(),
    onOpenScenePreparation: vi.fn(),
    onOpenSceneSession: vi.fn(),
  };

  render(<StoryScenesScreen projectId="project-1" {...handlers} {...overrides} />);

  return handlers;
}

describe('StoryScenesScreen', () => {
  beforeEach(() => {
    // Экран открывает панель соавтора из пустого состояния — сбрасываем глобальный zustand-стор,
    // чтобы префилл одного теста не протёк в следующий.
    useCopilotPanelController.setState({ isOpen: false, prefill: null });
  });

  it('lists scenes grouped by phase and routes row actions by phase', async () => {
    stubInfinity([
      sceneSession('draft-1', 'draft'),
      sceneSession('playing-1', 'playing'),
      sceneSession('completed-1', 'completed', {
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completionReview: { status: 'pending' },
          },
        },
      }),
    ]);

    const handlers = renderScreen();

    const playingSection = await screen.findByRole('region', { name: 'Идут' });
    const completedSection = screen.getByRole('region', { name: 'Завершённые' });
    const draftSection = screen.getByRole('region', { name: 'Черновики' });

    // Идущая сцена открывается как сессия (транскрипт), черновик — как подготовка.
    fireEvent.click(within(playingSection).getByRole('button', { name: /Открыть/ }));
    expect(handlers.onOpenSceneSession).toHaveBeenCalledWith('playing-1');

    fireEvent.click(within(draftSection).getByRole('button', { name: /Открыть/ }));
    expect(handlers.onOpenScenePreparation).toHaveBeenCalledWith('draft-1');

    // Завершённая с pending-ревью подсвечена и ведёт в итоги.
    expect(within(completedSection).getByText('итоги ждут ревью')).toBeInTheDocument();
    fireEvent.click(within(completedSection).getByRole('button', { name: /Итоги/ }));
    expect(handlers.onOpenCompletionReview).toHaveBeenCalledWith('completed-1');
  });

  it('offers the "Итоги" action for a scene mid-completion-gathering, grouped under "Идут"', async () => {
    stubInfinity([sceneSession('completing-1', 'completing')]);

    const handlers = renderScreen();

    const playingSection = await screen.findByRole('region', { name: 'Идут' });

    fireEvent.click(within(playingSection).getByRole('button', { name: /Итоги/ }));
    expect(handlers.onOpenCompletionReview).toHaveBeenCalledWith('completing-1');
  });

  it('names row actions with the scene title for screen readers', async () => {
    stubInfinity([sceneSession('draft-1', 'draft')]);

    renderScreen();

    expect(
      await screen.findByRole('button', { name: 'Открыть подготовку сцены «Сцена draft-1»' }),
    ).toBeInTheDocument();
  });

  it('opens the copilot panel prefilled with the first-scene prompt from the empty state', async () => {
    stubInfinity([]);

    renderScreen();

    fireEvent.click(await screen.findByRole('button', { name: /Предложить первую сцену/ }));

    const controller = useCopilotPanelController.getState();

    expect(controller.isOpen).toBe(true);
    expect(controller.prefill?.prompt).toBe(
      'Предложи первую сцену истории: участников, место и завязку, чтобы можно было начать играть.',
    );
  });

  it('rejects non-interactive-story projects instead of rendering the empty state', async () => {
    stubInfinity([], storyProject({ type: 'chat' }));

    renderScreen();

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Список сцен доступен только в проектах интерактивных историй.',
      );
    });
    expect(screen.queryByRole('button', { name: /Предложить первую сцену/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Создать сцену/ })).toBeNull();
  });

  it('creates a draft scene manually from the empty state and opens the preparation editor', async () => {
    const { create } = stubInfinity([]);

    const handlers = renderScreen();

    await screen.findByText('Сцен пока нет.');
    fireEvent.click(screen.getByRole('button', { name: /Создать сцену/ }));

    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({ projectId: 'project-1', title: 'Новая сцена' });
    });
    // Ручная сцена открывается в редакторе подготовки — тем же маршрутом, что и «Открыть» у черновика.
    expect(handlers.onOpenScenePreparation).toHaveBeenCalledWith('new-scene');
  });

  it('offers a manual create action in the header when scenes already exist', async () => {
    const { create } = stubInfinity([sceneSession('playing-1', 'playing')]);

    const handlers = renderScreen();

    await screen.findByRole('region', { name: 'Идут' });
    fireEvent.click(screen.getByRole('button', { name: /Создать сцену/ }));

    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({ projectId: 'project-1', title: 'Новая сцена' });
    });
    expect(handlers.onOpenScenePreparation).toHaveBeenCalledWith('new-scene');
  });

  it('surfaces an error and stays on the list when manual scene creation fails', async () => {
    const create = vi.fn().mockRejectedValue(new Error('boom'));
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        projects: { get: vi.fn().mockResolvedValue(storyProject()) },
        sessions: { list: vi.fn().mockResolvedValue([]) },
        storyScenes: { create },
      } satisfies Partial<ElectronBridge>,
    });

    const handlers = renderScreen();

    await screen.findByText('Сцен пока нет.');
    fireEvent.click(screen.getByRole('button', { name: /Создать сцену/ }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Не удалось создать сцену.');
    });
    expect(handlers.onOpenScenePreparation).not.toHaveBeenCalled();
  });

  it('reloads the list after the copilot applies a scene proposal', async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValue([sceneSession('playing-1', 'playing')]);

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        projects: { get: vi.fn().mockResolvedValue(storyProject()) },
        sessions: { list },
      } satisfies Partial<ElectronBridge>,
    });

    renderScreen();

    expect(await screen.findByText('Сцен пока нет.')).toBeInTheDocument();

    // «Принять» scene.propose в панели соавтора бампает seq — экран обязан перечитать сцены без F5.
    act(() => {
      useCopilotPanelController.getState().notifyProposalApplied('scene.propose');
    });

    expect(await screen.findByRole('region', { name: 'Идут' })).toBeInTheDocument();
  });

  it('reports a load error with a retry action that reloads the list', async () => {
    const list = vi
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue([sceneSession('playing-1', 'playing')]);

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        projects: { get: vi.fn().mockResolvedValue(storyProject()) },
        sessions: { list },
      } satisfies Partial<ElectronBridge>,
    });

    renderScreen();

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Не удалось загрузить список сцен.');
    });

    fireEvent.click(screen.getByRole('button', { name: /Повторить/ }));

    expect(await screen.findByRole('region', { name: 'Идут' })).toBeInTheDocument();
  });
});

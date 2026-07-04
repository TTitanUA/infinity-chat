import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createAppRouter } from '@app/routing/router';
import { InfinityQueryProvider } from '@app/query';
import { useCopilotPanelController } from '@features/story/copilot/copilot-panel-controller';
import type { IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type Project = NonNullable<IpcResponse<'projects:get'>>;
type ProjectListItem = IpcResponse<'projects:list'>[number];

beforeAll(() => {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: vi.fn(),
  });
});

const timestamp = '2026-07-03T10:00:00.000Z';

function project(overrides: Partial<Project> = {}): Project {
  return {
    chatModelId: null,
    createdAt: timestamp,
    embeddingModelId: null,
    id: 'story-project-1',
    language: 'ru',
    lastOpenedAt: timestamp,
    nsfw: false,
    providerId: null,
    status: 'active',
    tags: [],
    title: 'Мир приключений',
    type: 'interactive-story',
    updatedAt: timestamp,
    ...overrides,
  };
}

function projectListItem(overrides: Partial<ProjectListItem> = {}): ProjectListItem {
  return {
    chatModelId: null,
    createdAt: timestamp,
    embeddingModelId: null,
    id: 'story-project-1',
    language: 'ru',
    lastOpenedAt: timestamp,
    nsfw: false,
    providerId: null,
    status: 'active',
    tags: [],
    title: 'Мир приключений',
    type: 'interactive-story',
    updatedAt: timestamp,
    ...overrides,
  };
}

/**
 * CopilotPanelHost смонтирован в AppShell для ВСЕХ маршрутов (см. RootLayout в routes.tsx), поэтому
 * любой рендер через createAppRouter должен замокать полный набор доменов, которые дёргают другие
 * story-экраны на пути — этот файл проверяет только его собственную логику (резолв projectId,
 * гейтинг по типу проекта, язычок/панель), не глубину конкретного экрана. `projectsList` —
 * отдельно от `projects.get` (единичный проект по маршрутному id): им пользуется
 * `CopilotProjectPicker` на библиотечных маршрутах, где `projects:get` вообще не дёргается.
 * `storyLibrary.listTemplates`/`.listGroups` — минимальный мок, чтобы `/library` route
 * (StoryAttributeLibraryScreen) не падал на монтировании; сам контент библиотеки этот файл не
 * проверяет.
 */
function mockInfinity(
  options: {
    readonly project?: Project | null;
    readonly projectsList?: readonly ProjectListItem[];
  } = {},
): void {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      setup: {
        getStatus: vi.fn(async () => ({
          configured: true,
          dataDirectory: 'F:\\mock-user-data\\data',
          databasePath: 'postgres://127.0.0.1:17001/infinity_chat',
          embeddings: { configured: false, count: 0 },
          locale: 'ru',
          models: { chatConfigured: false, chatCount: 0 },
          providers: { configured: false, count: 0, enabledCount: 0 },
          vision: { available: false, count: 0 },
        })),
      },
      projects: {
        get: vi.fn(async () => (options.project === undefined ? project() : options.project)),
        list: vi.fn(async () => options.projectsList ?? []),
      },
      sessions: {
        list: vi.fn(async () => []),
      },
      copilot: {
        listThreads: vi.fn(async () => []),
        createThread: vi.fn(),
        closeThread: vi.fn(),
        createProposal: vi.fn(),
        listProposals: vi.fn(async () => []),
        applyProposal: vi.fn(),
        rejectProposal: vi.fn(),
        sendTurn: vi.fn(),
        onStreamEvent: vi.fn(() => () => undefined),
      },
      storyCodex: {
        listEntities: vi.fn(async () => []),
      },
      storyLibrary: {
        listTemplates: vi.fn(async () => []),
        listGroups: vi.fn(async () => []),
      },
      projectAiChats: {
        getSettings: vi.fn(async (input: { readonly chatKey: string }) => ({
          id: 'settings-1',
          projectId: 'story-project-1',
          chatKey: input.chatKey,
          providerId: null,
          chatModelId: null,
          temperature: 1,
          topP: 1,
          settings: {},
          createdAt: timestamp,
          updatedAt: timestamp,
        })),
      },
      models: {
        getProviderSelections: vi.fn(),
      },
    } satisfies Partial<ElectronBridge>,
  });
}

function renderRoute(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));

  render(
    <InfinityQueryProvider>
      <RouterProvider router={router} />
    </InfinityQueryProvider>,
  );

  return router;
}

describe('CopilotPanelHost', () => {
  beforeEach(() => {
    useCopilotPanelController.setState({ isOpen: false, prefill: null });
    window.localStorage.clear();
  });

  it('не рендерит язычок/панель, когда в контексте нет проекта (например /projects)', async () => {
    mockInfinity();

    renderRoute('/projects');

    await waitFor(() => expect(window.infinity.projects.list).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Открыть соавтора' })).not.toBeInTheDocument();
  });

  it('не рендерит язычок/панель для проекта типа chat', async () => {
    mockInfinity({ project: project({ type: 'chat' }) });

    renderRoute('/projects/story-project-1');

    await waitFor(() => expect(window.infinity.projects.get).toHaveBeenCalledWith({ id: 'story-project-1' }));
    expect(screen.queryByRole('button', { name: 'Открыть соавтора' })).not.toBeInTheDocument();
  });

  it('рендерит язычок для interactive-story проекта на /projects/$projectId', async () => {
    mockInfinity();

    renderRoute('/projects/story-project-1');

    expect(await screen.findByRole('button', { name: 'Открыть соавтора' })).toBeInTheDocument();
  });

  it('резолвит projectId с вложенного story-маршрута (не только с /projects/$projectId)', async () => {
    mockInfinity();

    renderRoute('/projects/story-project-1/story/draft');

    expect(await screen.findByRole('button', { name: 'Открыть соавтора' })).toBeInTheDocument();
    expect(window.infinity.projects.get).toHaveBeenCalledWith({ id: 'story-project-1' });
  });

  it('клик по язычку открывает панель, дальше клик по крестику сворачивает её обратно в язычок', async () => {
    mockInfinity();

    renderRoute('/projects/story-project-1');

    const tab = await screen.findByRole('button', { name: 'Открыть соавтора' });
    tab.click();

    expect(await screen.findByRole('complementary', { name: 'Соавтор' })).toBeInTheDocument();
    await waitFor(() => expect(window.infinity.copilot.listThreads).toHaveBeenCalled());

    screen.getByRole('button', { name: 'Свернуть панель соавтора' }).click();

    expect(await screen.findByRole('button', { name: 'Открыть соавтора' })).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Соавтор' })).not.toBeInTheDocument();
  });

  describe('на библиотечном маршруте (/library*)', () => {
    it('рендерит язычок соавтора без projectId в маршруте (регресс на мёртвую кнопку)', async () => {
      mockInfinity();

      renderRoute('/library');

      expect(await screen.findByRole('button', { name: 'Открыть соавтора' })).toBeInTheDocument();
      // На /library нет $projectId — projects:get маршрутным id не дёргается вовсе.
      expect(window.infinity.projects.get).not.toHaveBeenCalled();
    });

    it('клик по язычку до выбора проекта рендерит пикер со списком story-проектов (не chat/roleplay/архивные)', async () => {
      mockInfinity({
        projectsList: [
          projectListItem({ id: 'story-a', title: 'Мир приключений', updatedAt: '2026-07-01T10:00:00.000Z' }),
          projectListItem({
            id: 'chat-a',
            title: 'Чужой чат',
            type: 'chat',
            updatedAt: '2026-07-03T10:00:00.000Z',
          }),
          projectListItem({
            id: 'archived-a',
            title: 'Заброшенная история',
            status: 'archived',
            updatedAt: '2026-07-04T10:00:00.000Z',
          }),
          projectListItem({ id: 'story-b', title: 'Вторая история', updatedAt: '2026-07-02T10:00:00.000Z' }),
        ],
      });

      renderRoute('/library');

      const tab = await screen.findByRole('button', { name: 'Открыть соавтора' });
      tab.click();

      expect(await screen.findByRole('complementary', { name: 'Соавтор' })).toBeInTheDocument();
      expect(
        screen.getByText(
          'Соавтор работает в контексте проекта. Выберите, в каком проекте вести тред — предложенные шаблоны атрибутов попадут в общую библиотеку.',
        ),
      ).toBeInTheDocument();

      const projectAButton = await screen.findByRole('button', { name: 'Мир приключений' });
      const projectBButton = screen.getByRole('button', { name: 'Вторая история' });
      expect(projectAButton).toBeInTheDocument();
      expect(projectBButton).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Чужой чат' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Заброшенная история' })).not.toBeInTheDocument();

      // Свежий по updatedAt (story-b, 07-02) идёт раньше более старого (story-a, 07-01).
      const rowLabels = screen
        .getAllByRole('button')
        .map((button) => button.textContent)
        .filter((text): text is string => text === 'Мир приключений' || text === 'Вторая история');
      expect(rowLabels).toEqual(['Вторая история', 'Мир приключений']);

      // Панель ещё не создана (CopilotPanel не смонтирован) — тредов не грузим до выбора проекта.
      expect(window.infinity.copilot.listThreads).not.toHaveBeenCalled();
    });

    it('пустой список story-проектов показывает пустое состояние пикера', async () => {
      mockInfinity({ projectsList: [] });

      renderRoute('/library');

      (await screen.findByRole('button', { name: 'Открыть соавтора' })).click();

      expect(
        await screen.findByText('Пока нет проектов истории — соавтору нужен проект для треда.'),
      ).toBeInTheDocument();
    });

    it('ошибка загрузки списка проектов показывает error-текст пикера', async () => {
      mockInfinity();
      vi.mocked(window.infinity.projects.list).mockRejectedValue(new Error('boom'));

      renderRoute('/library');

      (await screen.findByRole('button', { name: 'Открыть соавтора' })).click();

      expect(
        await screen.findByText('Не удалось загрузить список проектов.'),
      ).toBeInTheDocument();
    });

    it('выбор проекта в пикере переключает на обычную CopilotPanel с этим projectId', async () => {
      mockInfinity({
        projectsList: [projectListItem({ id: 'story-a', title: 'Мир приключений' })],
      });

      renderRoute('/library');

      (await screen.findByRole('button', { name: 'Открыть соавтора' })).click();

      const projectButton = await screen.findByRole('button', { name: 'Мир приключений' });
      projectButton.click();

      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Мир приключений' })).not.toBeInTheDocument(),
      );
      expect(screen.getByRole('complementary', { name: 'Соавтор' })).toBeInTheDocument();
      await waitFor(() =>
        expect(window.infinity.copilot.listThreads).toHaveBeenCalledWith({ projectId: 'story-a' }),
      );
      expect(screen.getByLabelText('Тред соавтора')).toBeInTheDocument();
    });

    it('prefill из кнопки библиотеки лежит в сторе до выбора проекта, затем доезжает до композера', async () => {
      mockInfinity({
        projectsList: [projectListItem({ id: 'story-a', title: 'Мир приключений' })],
      });
      vi.mocked(window.infinity.copilot.listThreads).mockResolvedValue([
        {
          id: 'thread-1',
          title: 'Библиотечный тред',
          status: 'active',
          scope: null,
          closedSummary: null,
          createdAt: timestamp,
          pendingProposalCount: 0,
        },
      ]);
      useCopilotPanelController.getState().open({ prompt: 'Предложи шаблон атрибута: ' });

      renderRoute('/library');

      // Панель уже "открыта" контроллером (open() выставляет isOpen: true) — сразу виден пикер,
      // а не свёрнутый язычок, ровно как её открыла бы кнопка «Соавтор» библиотеки.
      const projectButton = await screen.findByRole('button', { name: 'Мир приключений' });
      projectButton.click();

      await waitFor(() =>
        expect(screen.getByLabelText('Сообщение соавтору')).toHaveValue(
          'Предложи шаблон атрибута: ',
        ),
      );
    });

    it('закрытие и повторное открытие панели на library не сбрасывает выбранный проект', async () => {
      mockInfinity({
        projectsList: [projectListItem({ id: 'story-a', title: 'Мир приключений' })],
      });

      renderRoute('/library');

      (await screen.findByRole('button', { name: 'Открыть соавтора' })).click();
      const projectButton = await screen.findByRole('button', { name: 'Мир приключений' });
      projectButton.click();

      await waitFor(() =>
        expect(window.infinity.copilot.listThreads).toHaveBeenCalledWith({ projectId: 'story-a' }),
      );

      screen.getByRole('button', { name: 'Свернуть панель соавтора' }).click();
      expect(await screen.findByRole('button', { name: 'Открыть соавтора' })).toBeInTheDocument();

      vi.mocked(window.infinity.copilot.listThreads).mockClear();
      screen.getByRole('button', { name: 'Открыть соавтора' }).click();

      // Пикер не появляется снова — сразу обычная панель того же проекта (тред продолжается).
      expect(screen.queryByRole('button', { name: 'Мир приключений' })).not.toBeInTheDocument();
      expect(await screen.findByRole('complementary', { name: 'Соавтор' })).toBeInTheDocument();
      await waitFor(() =>
        expect(window.infinity.copilot.listThreads).toHaveBeenCalledWith({ projectId: 'story-a' }),
      );
    });
  });
});

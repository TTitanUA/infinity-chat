import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createAppRouter } from '@app/routing/router';
import { InfinityQueryProvider } from '@app/query';
import { useCopilotPanelController } from '@features/story/copilot/copilot-panel-controller';
import type { IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type Project = NonNullable<IpcResponse<'projects:get'>>;

beforeAll(() => {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: vi.fn(),
  });
});

const timestamp = '2026-07-03T10:00:00.000Z';
const LIBRARY_SCOPE_PROJECT_ID = 'library-project-1';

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

/**
 * CopilotPanelHost смонтирован в AppShell для ВСЕХ маршрутов (см. RootLayout в routes.tsx), поэтому
 * любой рендер через createAppRouter должен замокать полный набор доменов, которые дёргают другие
 * story-экраны на пути — этот файл проверяет только его собственную логику (резолв projectId,
 * гейтинг по типу проекта, язычок/панель), не глубину конкретного экрана.
 *
 * Библиотечные маршруты (`/library*`) больше не несут пикер проектов (снесён по жёсткому фидбеку
 * пользователя) — вместо него хост резолвит скрытый служебный проект-контейнер через
 * `copilot.ensureLibraryScope`, мок которого настраивается через `ensureLibraryScope`
 * (по умолчанию — успешный резолв на `LIBRARY_SCOPE_PROJECT_ID`). `storyLibrary.listTemplates`/
 * `.listGroups` — минимальный мок, чтобы `/library` route (StoryAttributeLibraryScreen) не падал на
 * монтировании; сам контент библиотеки этот файл не проверяет.
 */
function mockInfinity(
  options: {
    readonly project?: Project | null;
    readonly ensureLibraryScope?: () => Promise<{ readonly projectId: string }>;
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
        list: vi.fn(async () => []),
      },
      sessions: {
        list: vi.fn(async () => []),
      },
      copilot: {
        ensureLibraryScope: vi.fn(
          options.ensureLibraryScope ?? (async () => ({ projectId: LIBRARY_SCOPE_PROJECT_ID })),
        ),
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

  it('обычные маршруты (не /library*) не зовут copilot.ensureLibraryScope', async () => {
    mockInfinity();

    renderRoute('/projects/story-project-1');

    (await screen.findByRole('button', { name: 'Открыть соавтора' })).click();

    await waitFor(() => expect(window.infinity.copilot.listThreads).toHaveBeenCalled());
    expect(window.infinity.copilot.ensureLibraryScope).not.toHaveBeenCalled();
  });

  describe('на библиотечном маршруте (/library*)', () => {
    it('рендерит язычок соавтора без projectId в маршруте (регресс на мёртвую кнопку)', async () => {
      mockInfinity();

      renderRoute('/library');

      expect(await screen.findByRole('button', { name: 'Открыть соавтора' })).toBeInTheDocument();
      // На /library нет $projectId — projects:get маршрутным id не дёргается вовсе, и ensureLibraryScope
      // ещё не звался (ленивый резолв — только при открытии панели, не при монтировании хоста).
      expect(window.infinity.projects.get).not.toHaveBeenCalled();
      expect(window.infinity.copilot.ensureLibraryScope).not.toHaveBeenCalled();
    });

    it('пока канал ensureLibraryScope в полёте — лоадер, не панель и не пикер (пикер снесён целиком)', async () => {
      let resolveEnsureLibraryScope: ((result: { readonly projectId: string }) => void) | null = null;
      const ensureLibraryScope = vi.fn(
        () =>
          new Promise<{ readonly projectId: string }>((resolve) => {
            resolveEnsureLibraryScope = resolve;
          }),
      );
      mockInfinity({ ensureLibraryScope });

      renderRoute('/library');

      (await screen.findByRole('button', { name: 'Открыть соавтора' })).click();

      expect(await screen.findByText('Готовлю соавтора библиотеки…')).toBeInTheDocument();
      expect(screen.queryByRole('complementary', { name: 'Соавтор' })).not.toBeInTheDocument();

      resolveEnsureLibraryScope?.({ projectId: LIBRARY_SCOPE_PROJECT_ID });

      expect(await screen.findByRole('complementary', { name: 'Соавтор' })).toBeInTheDocument();
    });

    it('клик по язычку резолвит library-скоуп и монтирует обычную CopilotPanel с полученным projectId', async () => {
      mockInfinity();

      renderRoute('/library');

      const tab = await screen.findByRole('button', { name: 'Открыть соавтора' });
      tab.click();

      expect(await screen.findByRole('complementary', { name: 'Соавтор' })).toBeInTheDocument();
      expect(window.infinity.copilot.ensureLibraryScope).toHaveBeenCalledTimes(1);
      await waitFor(() =>
        expect(window.infinity.copilot.listThreads).toHaveBeenCalledWith({
          projectId: LIBRARY_SCOPE_PROJECT_ID,
        }),
      );
      expect(screen.getByLabelText('Тред соавтора')).toBeInTheDocument();
      // Никаких упоминаний «проекта» ВНУТРИ панели соавтора (scope — сама панель, не вся страница
      // /library: экран библиотеки атрибутов легитимно упоминает «проект» в своём собственном тексте).
      const panel = screen.getByRole('complementary', { name: 'Соавтор' });
      expect(within(panel).queryByText(/проект/iu)).not.toBeInTheDocument();
    });

    it('ошибка канала ensureLibraryScope показывает плашку с retry, повторный клик резолвит успешно', async () => {
      const ensureLibraryScope = vi
        .fn<() => Promise<{ readonly projectId: string }>>()
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValueOnce({ projectId: LIBRARY_SCOPE_PROJECT_ID });
      mockInfinity({ ensureLibraryScope });

      renderRoute('/library');

      (await screen.findByRole('button', { name: 'Открыть соавтора' })).click();

      expect(
        await screen.findByText('Не удалось подготовить соавтора библиотеки.'),
      ).toBeInTheDocument();
      const retryButton = screen.getByRole('button', { name: 'Повторить' });

      retryButton.click();

      expect(await screen.findByRole('complementary', { name: 'Соавтор' })).toBeInTheDocument();
      expect(ensureLibraryScope).toHaveBeenCalledTimes(2);
      await waitFor(() =>
        expect(window.infinity.copilot.listThreads).toHaveBeenCalledWith({
          projectId: LIBRARY_SCOPE_PROJECT_ID,
        }),
      );
    });

    it('повторное открытие панели после успешного резолва не вызывает ensureLibraryScope заново', async () => {
      mockInfinity();

      renderRoute('/library');

      (await screen.findByRole('button', { name: 'Открыть соавтора' })).click();
      await waitFor(() =>
        expect(window.infinity.copilot.listThreads).toHaveBeenCalledWith({
          projectId: LIBRARY_SCOPE_PROJECT_ID,
        }),
      );
      expect(window.infinity.copilot.ensureLibraryScope).toHaveBeenCalledTimes(1);

      screen.getByRole('button', { name: 'Свернуть панель соавтора' }).click();
      expect(await screen.findByRole('button', { name: 'Открыть соавтора' })).toBeInTheDocument();

      vi.mocked(window.infinity.copilot.listThreads).mockClear();
      screen.getByRole('button', { name: 'Открыть соавтора' }).click();

      expect(await screen.findByRole('complementary', { name: 'Соавтор' })).toBeInTheDocument();
      await waitFor(() =>
        expect(window.infinity.copilot.listThreads).toHaveBeenCalledWith({
          projectId: LIBRARY_SCOPE_PROJECT_ID,
        }),
      );
      expect(window.infinity.copilot.ensureLibraryScope).toHaveBeenCalledTimes(1);
    });
  });
});

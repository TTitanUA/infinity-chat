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

/**
 * CopilotPanelHost смонтирован в AppShell для ВСЕХ маршрутов (см. RootLayout в routes.tsx), поэтому
 * любой рендер через createAppRouter должен замокать полный набор доменов, которые дёргают другие
 * story-экраны на пути — этот файл проверяет только его собственную логику (резолв projectId,
 * гейтинг по типу проекта, язычок/панель), не глубину конкретного экрана.
 */
function mockInfinity(options: { readonly project?: Project | null } = {}): void {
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
});

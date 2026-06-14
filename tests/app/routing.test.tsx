import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { InfinityQueryProvider } from '@app/query';
import type { IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { createAppRouter } from '@app/routing/router';

type ChatMessage = IpcResponse<'messages:listRecent'>[number];
type ChatMessagePage = IpcResponse<'messages:listPage'>;

beforeAll(() => {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: vi.fn(),
  });
});

function setupStatus(): IpcResponse<'setup:getStatus'> {
  return {
    configured: true,
    dataDirectory: 'F:\\mock-user-data\\data',
    databasePath: 'postgres://127.0.0.1:17001/infinity_chat',
    embeddings: {
      configured: false,
      count: 0,
    },
    locale: 'ru',
    models: {
      chatConfigured: false,
      chatCount: 0,
    },
    providers: {
      configured: false,
      count: 0,
      enabledCount: 0,
    },
    vision: {
      available: false,
      count: 0,
    },
  };
}

function healthStatus(): IpcResponse<'health:get'> {
  return {
    backgroundJobs: {
      active: 0,
    },
    database: {
      status: 'ok',
    },
    qdrant: {
      status: 'ok',
    },
    fileVault: {
      status: 'ok',
    },
    embeddings: {
      configured: false,
      count: 0,
    },
    models: {
      chatConfigured: false,
      chatCount: 0,
    },
    overall: 'warning',
    providers: {
      configured: false,
      count: 0,
      enabledCount: 0,
    },
    vision: {
      available: false,
      count: 0,
    },
  };
}

function projectsList(): IpcResponse<'projects:list'> {
  return [
    {
      chatModelId: 'model-chat',
      createdAt: '2026-05-18T07:20:00.000Z',
      embeddingModelId: null,
      id: 'personal-assistant',
      language: 'ru',
      lastOpenedAt: '2026-05-18T07:22:00.000Z',
      nsfw: false,
      providerId: 'provider-local',
      status: 'active',
      tags: ['работа', 'продуктивность'],
      title: 'Личный ассистент',
      type: 'chat',
      updatedAt: '2026-05-18T07:22:00.000Z',
    },
  ];
}

function sessionsList(): IpcResponse<'sessions:list'> {
  return [
    {
      createdAt: '2026-05-18T07:20:00.000Z',
      id: 'default',
      lastMessageAt: null,
      projectId: 'personal-assistant',
      settings: {},
      status: 'active',
      title: 'Основная сессия',
      updatedAt: '2026-05-18T07:20:00.000Z',
    },
  ];
}

function chatMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'message-1',
    projectId: 'personal-assistant',
    sessionId: 'default',
    orderIndex: 1,
    role: 'assistant',
    status: 'complete',
    content: 'Сообщение маршрута',
    metadata: {},
    tokenCount: null,
    createdAt: '2026-05-18T07:30:00.000Z',
    updatedAt: '2026-05-18T07:30:00.000Z',
    ...overrides,
  };
}

function messagePage(messages: readonly ChatMessage[] = []): ChatMessagePage {
  return {
    messages: [...messages],
    pageInfo: {
      oldestOrderIndex: messages[0]?.orderIndex ?? null,
      newestOrderIndex: messages.at(-1)?.orderIndex ?? null,
      hasMoreBefore: false,
      hasMoreAfter: false,
    },
  };
}

function mockInfinity(): void {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      setup: {
        complete: vi.fn().mockResolvedValue(setupStatus()),
        getStatus: vi.fn().mockResolvedValue(setupStatus()),
      },
      health: {
        get: vi.fn().mockResolvedValue(healthStatus()),
      },
      jobs: {
        listActive: vi.fn().mockResolvedValue([]),
      },
      messages: {
        listRecent: vi.fn().mockResolvedValue([]),
        listPage: vi.fn().mockResolvedValue(messagePage()),
        getAround: vi.fn().mockResolvedValue(
          messagePage([
            chatMessage({
              id: 'message-target',
              content: 'Сообщение из query-параметра',
            }),
          ]),
        ),
        search: vi.fn().mockResolvedValue([]),
        append: vi.fn(),
      },
      chatRuntime: {
        onStreamEvent: vi.fn().mockReturnValue(vi.fn()),
        sendMessage: vi.fn(),
      },
      projects: {
        createChat: vi.fn().mockResolvedValue({
          defaultSession: {
            createdAt: '2026-05-18T07:20:00.000Z',
            id: 'session-1',
            lastMessageAt: null,
            projectId: 'project-1',
            settings: {},
            status: 'active',
            title: 'Основная сессия',
            updatedAt: '2026-05-18T07:20:00.000Z',
          },
          project: {
            chatModelId: null,
            createdAt: '2026-05-18T07:20:00.000Z',
            embeddingModelId: null,
            id: 'project-1',
            language: 'ru',
            lastOpenedAt: null,
            nsfw: false,
            providerId: null,
            status: 'active',
            tags: [],
            title: 'Новый чат',
            type: 'chat',
            updatedAt: '2026-05-18T07:20:00.000Z',
          },
        }),
        createStory: vi.fn(),
        get: vi.fn().mockResolvedValue(projectsList()[0] ?? null),
        list: vi.fn().mockResolvedValue(projectsList()),
      },
      sessions: {
        create: vi.fn(),
        get: vi.fn().mockResolvedValue(sessionsList()[0] ?? null),
        list: vi.fn().mockResolvedValue(sessionsList()),
      },
      storyScenes: {
        applyCompletionReview: vi.fn(),
        getCompletionReview: vi.fn().mockResolvedValue(null),
      },
      providers: {
        list: vi.fn().mockResolvedValue([]),
        listModels: vi.fn().mockResolvedValue([]),
        probeOpenAiCompatible: vi.fn().mockResolvedValue({ chatModelCount: 1, modelCount: 1 }),
        saveOpenAiCompatible: vi.fn(),
        syncModels: vi.fn().mockResolvedValue([]),
      },
      windowControls: {
        close: vi.fn().mockResolvedValue(undefined),
        getState: vi.fn().mockResolvedValue({ isMaximized: false }),
        minimize: vi.fn().mockResolvedValue(undefined),
        toggleMaximize: vi.fn().mockResolvedValue({ isMaximized: false }),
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

function renderRouteHistory(initialEntries: string[], initialIndex: number) {
  const router = createAppRouter(createMemoryHistory({ initialEntries, initialIndex }));

  render(
    <InfinityQueryProvider>
      <RouterProvider router={router} />
    </InfinityQueryProvider>,
  );

  return router;
}

describe('stage 1 routing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInfinity();
  });

  it.each([
    ['/', 'Состояние приложения'],
    ['/setup', 'Состояние приложения'],
    ['/health', 'Состояние приложения'],
    ['/health/startup', 'Состояние приложения'],
    ['/projects', 'Проекты'],
    ['/projects/new', 'Создание проекта'],
    ['/projects/personal-assistant', 'Личный ассистент'],
    ['/projects/personal-assistant/sessions/default', 'Сессия'],
    ['/projects/personal-assistant/sessions/default/completion', 'Завершение сцены'],
    ['/settings', 'Настройки'],
  ])('renders %s', async (path, heading) => {
    renderRoute(path);

    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.getByText('Infinity Chat')).toBeInTheDocument();
  });

  it('keeps project overview route on the project hub and loads scoped sessions', async () => {
    const router = renderRoute('/projects/personal-assistant');

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/projects/personal-assistant');
    expect(window.infinity.sessions.list).toHaveBeenCalledWith({
      projectId: 'personal-assistant',
    });
    expect(window.infinity.projects.get).toHaveBeenCalledWith({
      id: 'personal-assistant',
    });
  });

  it('passes session route messageId search to the chat screen highlighter', async () => {
    renderRoute('/projects/personal-assistant/sessions/default?messageId=message-target');

    await waitFor(() => {
      expect(window.infinity.messages.getAround).toHaveBeenCalledWith({
        messageId: 'message-target',
        beforeLimit: 40,
        afterLimit: 20,
      });
    });
    expect(await screen.findByText('Сообщение из query-параметра')).toBeInTheDocument();
  });

  it('keeps project overview without a composer when no sessions exist', async () => {
    vi.mocked(window.infinity.sessions.list).mockResolvedValueOnce([]);

    const router = renderRoute('/projects/personal-assistant');

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/projects/personal-assistant');
    expect(
      screen.queryByRole('textbox', { name: 'Напишите сообщение...' }),
    ).not.toBeInTheDocument();
  });

  it('marks the general settings tab as selected', async () => {
    renderRoute('/settings');

    expect(await screen.findByRole('heading', { name: 'Настройки' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Общие', selected: true })).toBeInTheDocument();
  });

  it('returns from settings to the previous route', async () => {
    const router = renderRouteHistory(['/projects', '/settings'], 1);

    expect(await screen.findByRole('heading', { name: 'Настройки' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects');
    });
    expect(await screen.findByRole('heading', { name: 'Проекты' })).toBeInTheDocument();
  });

  it('falls back to projects when settings has no previous route', async () => {
    const router = renderRoute('/settings');

    expect(await screen.findByRole('heading', { name: 'Настройки' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects');
    });
  });

  it('keeps manual health route open after the ready delay', async () => {
    vi.useFakeTimers();

    try {
      const router = renderRoute('/health');

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(screen.getByRole('heading', { name: 'Состояние приложения' })).toBeInTheDocument();

      await act(async () => {
        vi.advanceTimersByTime(900);
        await Promise.resolve();
      });

      expect(router.state.location.pathname).toBe('/health');
      expect(screen.getByRole('heading', { name: 'Состояние приложения' })).toBeInTheDocument();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('continues from startup health to projects after the ready delay', async () => {
    vi.useFakeTimers();

    try {
      const router = renderRoute('/health/startup');

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(screen.getByRole('heading', { name: 'Состояние приложения' })).toBeInTheDocument();

      await act(async () => {
        vi.advanceTimersByTime(900);
        await Promise.resolve();
      });

      expect(router.state.location.pathname).toBe('/projects');
      expect(screen.getByRole('heading', { name: 'Проекты' })).toBeInTheDocument();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not continue from startup health after navigating away before the ready delay', async () => {
    vi.useFakeTimers();

    try {
      const router = renderRoute('/health/startup');

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(screen.getByRole('heading', { name: 'Состояние приложения' })).toBeInTheDocument();

      await act(async () => {
        vi.advanceTimersByTime(800);
        await router.navigate({ to: '/settings' });
        await Promise.resolve();
      });

      expect(router.state.location.pathname).toBe('/settings');
      expect(screen.getByRole('heading', { name: 'Настройки' })).toBeInTheDocument();

      await act(async () => {
        vi.advanceTimersByTime(100);
        await Promise.resolve();
      });

      expect(router.state.location.pathname).toBe('/settings');
      expect(screen.getByRole('heading', { name: 'Настройки' })).toBeInTheDocument();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

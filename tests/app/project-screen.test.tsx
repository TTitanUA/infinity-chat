import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { InfinityQueryProvider, createInfinityQueryClient } from '@app/query';
import { createAppRouter } from '@app/routing/router';
import { ProjectSettingsOverlay } from '@features/projects/ProjectSettingsOverlay';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type Project = NonNullable<IpcResponse<'projects:get'>>;
type Session = IpcResponse<'sessions:list'>[number];
type MessagePage = IpcResponse<'messages:listPage'>;
type SearchResult = IpcResponse<'messages:search'>[number];
type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];
type ProjectConfiguration = IpcResponse<'projects:getConfiguration'>;
type Deferred<T> = {
  readonly promise: Promise<T>;
  readonly reject: (reason?: unknown) => void;
  readonly resolve: (value: T) => void;
};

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

function project(overrides: Partial<Project> = {}): Project {
  return {
    chatModelId: 'model-chat',
    createdAt: '2026-05-18T07:20:00.000Z',
    embeddingModelId: null,
    id: 'project-1',
    language: 'ru',
    lastOpenedAt: '2026-05-18T07:22:00.000Z',
    nsfw: false,
    providerId: 'provider-local',
    status: 'active',
    tags: ['работа', 'память'],
    title: 'Личный ассистент',
    type: 'chat',
    updatedAt: '2026-05-18T07:22:00.000Z',
    ...overrides,
  };
}

function session(overrides: Partial<Session> = {}): Session {
  return {
    createdAt: '2026-05-18T07:20:00.000Z',
    id: 'session-1',
    lastMessageAt: '2026-05-18T07:30:00.000Z',
    projectId: 'project-1',
    settings: {},
    status: 'active',
    title: 'Основная сессия',
    updatedAt: '2026-05-18T07:30:00.000Z',
    ...overrides,
  };
}

function emptyMessagePage(): MessagePage {
  return {
    messages: [],
    pageInfo: {
      hasMoreAfter: false,
      hasMoreBefore: false,
      newestOrderIndex: null,
      oldestOrderIndex: null,
    },
  };
}

function searchMessage(overrides: Partial<SearchResult['message']> = {}): SearchResult['message'] {
  return {
    id: 'message-search',
    projectId: 'project-1',
    sessionId: 'session-search',
    orderIndex: 5,
    role: 'assistant',
    status: 'complete',
    content: 'Ответ про луну',
    metadata: {},
    tokenCount: null,
    createdAt: '2026-05-18T07:31:00.000Z',
    updatedAt: '2026-05-18T07:31:00.000Z',
    ...overrides,
  };
}

function searchResult(overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    message: searchMessage(),
    rank: -1,
    snippet: 'Нашли \u0002луна\u0003 в проекте',
    contextBefore: [],
    contextAfter: [],
    ...overrides,
  };
}

function memoryItem(overrides: Partial<MemoryItem> = {}): MemoryItem {
  return {
    id: 'memory-1',
    scopeType: 'project',
    projectId: 'project-1',
    sessionId: null,
    type: 'fact',
    status: 'active',
    priority: 0,
    content: 'Проектная память.',
    sourceType: 'manual',
    sourceMessageId: null,
    sourceFileId: null,
    pinned: false,
    confidence: null,
    metadata: {},
    createdAt: '2026-05-18T07:40:00.000Z',
    updatedAt: '2026-05-18T07:40:00.000Z',
    ...overrides,
  };
}

function projectConfiguration(overrides: Partial<ProjectConfiguration> = {}): ProjectConfiguration {
  return {
    chatModelId: 'model-chat',
    embeddingModelId: null,
    memory: {
      enabled: true,
      scopes: ['user', 'project', 'session', 'file'],
      selectedMemoryIds: [],
      types: ['fact', 'preference', 'rule', 'note', 'project-state', 'session-state'],
    },
    projectId: 'project-1',
    prompts: {
      systemPrompt: '',
    },
    providerId: 'provider-local',
    rerankerModelId: null,
    ...overrides,
  };
}

function deferred<T>(): Deferred<T> {
  let resolve: ((value: T) => void) | undefined;
  let reject: ((reason?: unknown) => void) | undefined;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return {
    promise,
    reject: (reason?: unknown) => reject?.(reason),
    resolve: (value: T) => resolve?.(value),
  };
}

function renderProjectRoute({
  initialEntries = ['/projects/project-1'],
  projectConfigurationValue = projectConfiguration(),
  projectValue = project(),
  projectsDelete: projectsDeleteOverride,
  projectsGet,
  projectsSelectStoryTemplate: projectsSelectStoryTemplateOverride,
  projectsUpdateDetails: projectsUpdateDetailsOverride,
  sessionsValue = [
    session(),
    session({
      id: 'session-archived',
      status: 'archived',
      title: 'Архивная сессия',
    }),
  ],
  sessionsCreate: sessionsCreateOverride,
  sessionsDelete: sessionsDeleteOverride,
  sessionsList: sessionsListOverride,
  sessionsUpdate: sessionsUpdateOverride,
  searchResults = [],
  storyScenesCreate: storyScenesCreateOverride,
}: {
  readonly initialEntries?: readonly string[];
  readonly projectConfigurationValue?: ProjectConfiguration;
  readonly projectValue?: Project | null;
  readonly projectsDelete?: (
    input: IpcRequest<'projects:delete'>,
  ) => Promise<IpcResponse<'projects:delete'>>;
  readonly projectsGet?: (
    input: IpcRequest<'projects:get'>,
  ) => Promise<IpcResponse<'projects:get'>>;
  readonly projectsSelectStoryTemplate?: (
    input: IpcRequest<'projects:selectStoryTemplate'>,
  ) => Promise<IpcResponse<'projects:selectStoryTemplate'>>;
  readonly projectsUpdateDetails?: (
    input: IpcRequest<'projects:updateDetails'>,
  ) => Promise<IpcResponse<'projects:updateDetails'>>;
  readonly sessionsValue?: readonly Session[];
  readonly sessionsCreate?: (
    input: IpcRequest<'sessions:create'>,
  ) => Promise<IpcResponse<'sessions:create'>>;
  readonly sessionsDelete?: (
    input: IpcRequest<'sessions:delete'>,
  ) => Promise<IpcResponse<'sessions:delete'>>;
  readonly sessionsList?: (
    input: IpcRequest<'sessions:list'>,
  ) => Promise<IpcResponse<'sessions:list'>>;
  readonly sessionsUpdate?: (
    input: IpcRequest<'sessions:update'>,
  ) => Promise<IpcResponse<'sessions:update'>>;
  readonly searchResults?: readonly SearchResult[];
  readonly storyScenesCreate?: (
    input: IpcRequest<'storyScenes:create'>,
  ) => Promise<IpcResponse<'storyScenes:create'>>;
} = {}) {
  let currentProject = projectValue;
  let currentSessions = [...sessionsValue];
  const projectsGetMock = vi.fn(projectsGet ?? (async () => currentProject));
  const projectsUpdateDetails = vi.fn(
    projectsUpdateDetailsOverride ??
      (async (input: IpcRequest<'projects:updateDetails'>) => {
        const updated = {
          ...(currentProject ?? project({ id: input.id })),
          ...('title' in input && input.title !== undefined ? { title: input.title } : {}),
          ...('nsfw' in input && input.nsfw !== undefined ? { nsfw: input.nsfw } : {}),
          ...('status' in input && input.status !== undefined ? { status: input.status } : {}),
          updatedAt: '2026-05-18T08:00:00.000Z',
        } satisfies Project;

        currentProject = updated;

        return updated;
      }),
  );
  const projectsDelete = vi.fn(
    projectsDeleteOverride ??
      (async (input: IpcRequest<'projects:delete'>) => {
        currentProject = null;

        return { id: input.id };
      }),
  );
  const projectsSelectStoryTemplate = vi.fn(
    projectsSelectStoryTemplateOverride ??
      (async (input: IpcRequest<'projects:selectStoryTemplate'>) => {
        const updated = {
          ...(currentProject ?? project({ id: input.projectId, type: 'interactive-story' })),
          storySetup: {
            draftMarkdown: currentProject?.storySetup?.draftMarkdown ?? '',
            setupPhase: 'drafting',
            templateId: input.templateId,
          },
          updatedAt: '2026-05-18T08:00:00.000Z',
        } satisfies Project;

        currentProject = updated;

        return updated;
      }),
  );
  const sessionsList = vi.fn(sessionsListOverride ?? (async () => [...currentSessions]));
  const sessionsCreate = vi.fn(
    sessionsCreateOverride ??
      (async (input: IpcRequest<'sessions:create'>) => {
        const created = session({
          id: 'session-new',
          lastMessageAt: null,
          projectId: input.projectId,
          title: input.title,
        });

        currentSessions = [created, ...currentSessions];

        return created;
      }),
  );
  const storyScenesCreate = vi.fn(
    storyScenesCreateOverride ??
      (async (input: IpcRequest<'storyScenes:create'>) => {
        const created = session({
          id: 'scene-new',
          lastMessageAt: null,
          projectId: input.projectId,
          title: input.title,
        });

        currentSessions = [created, ...currentSessions];

        return created;
      }),
  );
  const sessionsUpdate = vi.fn(
    sessionsUpdateOverride ??
      (async (input: IpcRequest<'sessions:update'>) => {
        const current =
          currentSessions.find((item) => item.id === input.id) ?? session({ id: input.id });
        const updated = {
          ...current,
          ...('status' in input && input.status !== undefined ? { status: input.status } : {}),
          ...('title' in input && input.title !== undefined ? { title: input.title } : {}),
          updatedAt: '2026-05-18T08:00:00.000Z',
        } satisfies Session;

        currentSessions = currentSessions.map((item) => (item.id === input.id ? updated : item));

        return updated;
      }),
  );
  const sessionsDelete = vi.fn(
    sessionsDeleteOverride ??
      (async (input: IpcRequest<'sessions:delete'>) => {
        const removed = currentSessions.find((item) => item.id === input.id);

        currentSessions = currentSessions.filter((item) => item.id !== input.id);

        return {
          id: input.id,
          projectId: removed?.projectId ?? 'project-1',
        };
      }),
  );
  const messagesSearch = vi.fn(async () => [...searchResults]);
  const memoryListProjectMemory = vi.fn(async () => [memoryItem()]);
  const journalList = vi.fn(async () => ({ entries: [], nextCursor: null }));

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
        append: vi.fn(),
        getAround: vi.fn().mockResolvedValue(emptyMessagePage()),
        listPage: vi.fn().mockResolvedValue(emptyMessagePage()),
        listRecent: vi.fn().mockResolvedValue([]),
        search: messagesSearch,
      },
      chatRuntime: {
        onStreamEvent: vi.fn().mockReturnValue(vi.fn()),
        sendMessage: vi.fn(),
      },
      projects: {
        delete: projectsDelete,
        get: projectsGetMock,
        getConfiguration: vi.fn(async () => projectConfigurationValue),
        list: vi.fn().mockResolvedValue(currentProject ? [currentProject] : []),
        selectStoryTemplate: projectsSelectStoryTemplate,
        updateDetails: projectsUpdateDetails,
        updateConfiguration: vi.fn(
          async (input: IpcRequest<'projects:updateConfiguration'>) => input,
        ),
      },
      models: {
        getProviderSelections: vi.fn(async (input: { readonly providerId: string }) => ({
          defaultChatModelId: null,
          defaultEmbeddingModelId: null,
          defaultRerankerModelId: null,
          providerId: input.providerId,
          selectedModels: [],
        })),
      },
      sessions: {
        create: sessionsCreate,
        delete: sessionsDelete,
        get: vi.fn(
          async (input: IpcRequest<'sessions:get'>) =>
            currentSessions.find((item) => item.id === input.id) ?? null,
        ),
        list: sessionsList,
        update: sessionsUpdate,
      },
      storyScenes: {
        create: storyScenesCreate,
        updatePreparation: vi.fn(),
        confirmPreparation: vi.fn(),
      },
      providers: {
        list: vi.fn().mockResolvedValue([]),
        listModels: vi.fn().mockResolvedValue([]),
        probeOpenAiCompatible: vi.fn().mockResolvedValue({ chatModelCount: 1, modelCount: 1 }),
        saveOpenAiCompatible: vi.fn(),
        syncModels: vi.fn().mockResolvedValue([]),
      },
      memory: {
        listProjectMemory: memoryListProjectMemory,
        listCandidates: vi.fn(async () => []),
        listEvents: vi.fn(async () => []),
        createManual: vi.fn(async () => memoryItem({ id: 'memory-created' })),
        update: vi.fn(async (input: IpcRequest<'memory:update'>) =>
          memoryItem({ id: input.id, pinned: input.pinned ?? false }),
        ),
        delete: vi.fn(async (input: IpcRequest<'memory:delete'>) => memoryItem({ id: input.id })),
        approveCandidate: vi.fn(async () => memoryItem({ id: 'memory-approved' })),
        rejectCandidate: vi.fn(async () => ({
          id: 'candidate-rejected',
          scopeType: 'project',
          projectId: 'project-1',
          sessionId: null,
          type: 'fact',
          content: 'Отклонено.',
          confidence: null,
          sourceType: 'message',
          sourceMessageId: null,
          sourceFileId: null,
          status: 'rejected',
          metadata: {},
          createdAt: '2026-05-18T07:41:00.000Z',
          updatedAt: '2026-05-18T07:41:00.000Z',
        })),
        extractCandidates: vi.fn(),
      },
      journal: {
        list: journalList,
        clear: vi.fn(async () => ({ deletedCount: 0 })),
      },
      windowControls: {
        close: vi.fn().mockResolvedValue(undefined),
        getState: vi.fn().mockResolvedValue({ isMaximized: false }),
        minimize: vi.fn().mockResolvedValue(undefined),
        toggleMaximize: vi.fn().mockResolvedValue({ isMaximized: false }),
      },
    } satisfies Partial<ElectronBridge>,
  });

  const router = createAppRouter(createMemoryHistory({ initialEntries: [...initialEntries] }));

  const view = render(
    <InfinityQueryProvider>
      <RouterProvider router={router} />
    </InfinityQueryProvider>,
  );

  return {
    router,
    journalList,
    memoryListProjectMemory,
    messagesSearch,
    projectsDelete,
    projectsSelectStoryTemplate,
    projectsUpdateDetails,
    sessionsCreate,
    sessionsDelete,
    sessionsList,
    sessionsUpdate,
    storyScenesCreate,
    unmount: view.unmount,
  };
}

function renderProjectSettingsOverlay({
  projectRef = { current: project() },
  projectsDelete: projectsDeleteOverride,
  projectsUpdateDetails: projectsUpdateDetailsOverride,
}: {
  readonly projectRef?: { current: Project | null };
  readonly projectsDelete?: (
    input: IpcRequest<'projects:delete'>,
  ) => Promise<IpcResponse<'projects:delete'>>;
  readonly projectsUpdateDetails?: (
    input: IpcRequest<'projects:updateDetails'>,
  ) => Promise<IpcResponse<'projects:updateDetails'>>;
} = {}) {
  const queryClient = createInfinityQueryClient();
  const projectsUpdateDetails = vi.fn(
    projectsUpdateDetailsOverride ??
      (async (input: IpcRequest<'projects:updateDetails'>) => ({
        ...(projectRef.current ?? project({ id: input.id })),
        ...input,
        updatedAt: '2026-05-18T08:00:00.000Z',
      })),
  );
  const projectsDelete = vi.fn(
    projectsDeleteOverride ?? (async (input: IpcRequest<'projects:delete'>) => ({ id: input.id })),
  );
  const projectsGet = vi.fn(async () => projectRef.current);

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      projects: {
        delete: projectsDelete,
        get: projectsGet,
        getConfiguration: vi.fn(async () => projectConfiguration()),
        updateDetails: projectsUpdateDetails,
        updateConfiguration: vi.fn(
          async (input: IpcRequest<'projects:updateConfiguration'>) => input,
        ),
      },
      models: {
        getProviderSelections: vi.fn(async (input: { readonly providerId: string }) => ({
          defaultChatModelId: null,
          defaultEmbeddingModelId: null,
          defaultRerankerModelId: null,
          providerId: input.providerId,
          selectedModels: [],
        })),
      },
      providers: {
        list: vi.fn().mockResolvedValue([]),
      },
    } satisfies Partial<ElectronBridge>,
  });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <ProjectSettingsOverlay onClose={vi.fn()} projectId="project-1" />
    </QueryClientProvider>,
  );

  return {
    ...view,
    projectRef,
    projectsDelete,
    projectsGet,
    projectsUpdateDetails,
    queryClient,
  };
}

describe('ProjectScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the project hub, metadata, scoped sessions, and top action buttons', async () => {
    renderProjectRoute();

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
    expect(window.infinity.projects.get).toHaveBeenCalledWith({ id: 'project-1' });
    expect(window.infinity.sessions.list).toHaveBeenCalledWith({ projectId: 'project-1' });
    expect(screen.getByText('Chat')).toBeInTheDocument();
    expect(screen.getByText('работа')).toBeInTheDocument();
    expect(screen.getByText('память')).toBeInTheDocument();
    expect(screen.getByText('ru')).toBeInTheDocument();
    expect(screen.getByText('Готов')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Создать сессию' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Настройки проекта' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Память проекта' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Поиск по проекту' })).not.toBeDisabled();
    expect(screen.getByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    expect(screen.queryByText('Архивная сессия')).not.toBeInTheDocument();
  });

  it('opens project settings on the general tab', async () => {
    renderProjectRoute();

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();

    const button = screen.getByRole('button', { name: 'Настройки проекта' });

    expect(button).not.toBeDisabled();

    fireEvent.click(button);

    const dialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });

    expect(within(dialog).getByRole('tab', { name: 'Общее' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await within(dialog).findByRole('textbox', { name: 'Название проекта' })).toHaveValue(
      'Личный ассистент',
    );
    expect(within(dialog).getByRole('checkbox', { name: 'NSFW' })).not.toBeChecked();
  });

  it('renames a project and updates the NSFW flag from the general tab', async () => {
    const { projectsUpdateDetails } = renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Настройки проекта' }));

    const dialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });
    const titleInput = await within(dialog).findByRole('textbox', { name: 'Название проекта' });

    fireEvent.change(titleInput, { target: { value: 'Переименованный проект' } });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'NSFW' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить настройки проекта' }));

    await waitFor(() => {
      expect(projectsUpdateDetails).toHaveBeenCalledWith({
        id: 'project-1',
        nsfw: true,
        title: 'Переименованный проект',
      });
    });
    expect(window.infinity.projects.updateConfiguration).not.toHaveBeenCalled();
  });

  it('edits the project system prompt from project settings', async () => {
    renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Настройки проекта' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Промпты' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Редактировать системный промпт' }));

    expect(screen.queryByRole('dialog', { name: 'Настройки проекта' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Системный промпт' })).toBeInTheDocument();

    const editor = await screen.findByRole('textbox', { name: 'Markdown системного промпта' });
    fireEvent.change(editor, { target: { value: '# Новый проектный промпт\nПроверяй факты.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));

    expect(await screen.findByRole('dialog', { name: 'Настройки проекта' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить настройки проекта' }));

    await waitFor(() => {
      expect(window.infinity.projects.updateConfiguration).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          prompts: {
            systemPrompt: '# Новый проектный промпт\nПроверяй факты.',
          },
        }),
      );
    });
  });

  it('refreshes the project hub after saving project configuration changes', async () => {
    const { sessionsList } = renderProjectRoute();

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
    expect(sessionsList).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Настройки проекта' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Память' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Факт' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить настройки проекта' }));

    await waitFor(() => {
      expect(window.infinity.projects.updateConfiguration).toHaveBeenCalledWith(
        expect.objectContaining({
          memory: expect.objectContaining({
            types: expect.not.arrayContaining(['fact']),
          }),
        }),
      );
    });
    await waitFor(() => {
      expect(sessionsList).toHaveBeenCalledTimes(2);
    });
  });

  it('archives an active project after confirmation and refreshes the hub', async () => {
    const { projectsUpdateDetails } = renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Настройки проекта' }));

    const dialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Архивировать проект' }));

    const confirmDialog = await screen.findByRole('dialog', { name: 'Архивировать проект?' });

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(
      within(confirmDialog).getByText(
        'Проект исчезнет из обычного списка и будет доступен через фильтр архивных.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Архивировать' }));

    await waitFor(() => {
      expect(projectsUpdateDetails).toHaveBeenCalledWith({
        id: 'project-1',
        status: 'archived',
      });
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Архивировать проект?' }),
      ).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Архив')).toBeInTheDocument();
  });

  it('restores an archived project after confirmation and refreshes the hub', async () => {
    const { projectsUpdateDetails } = renderProjectRoute({
      projectValue: project({ status: 'archived' }),
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Настройки проекта' }));

    const dialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Восстановить проект' }));

    const confirmDialog = await screen.findByRole('dialog', { name: 'Восстановить проект?' });

    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Восстановить' }));

    await waitFor(() => {
      expect(projectsUpdateDetails).toHaveBeenCalledWith({
        id: 'project-1',
        status: 'active',
      });
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Восстановить проект?' }),
      ).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Готов')).toBeInTheDocument();
  });

  it('deletes a project after confirmation and navigates back to projects', async () => {
    const { projectsDelete, router } = renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Настройки проекта' }));

    const dialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Удалить проект' }));

    const confirmDialog = await screen.findByRole('dialog', { name: 'Удалить проект?' });

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(
      within(confirmDialog).getByText(
        'Будут удалены сессии, сообщения, файлы, память и связанные данные проекта.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(projectsDelete).toHaveBeenCalledWith({ id: 'project-1' });
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects');
    });
  });

  it('keeps unsaved general draft edits when project details refetch', async () => {
    const projectRef = { current: project() };
    const { projectsGet, queryClient } = renderProjectSettingsOverlay({ projectRef });

    const titleInput = await screen.findByRole('textbox', { name: 'Название проекта' });

    fireEvent.change(titleInput, { target: { value: 'Черновое название' } });

    projectRef.current = project({
      title: 'Название с сервера',
      updatedAt: '2026-05-18T08:10:00.000Z',
    });

    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: ['project-settings', 'project-1', 'details'],
      });
    });

    await waitFor(() => {
      expect(projectsGet).toHaveBeenCalledTimes(2);
    });
    expect(titleInput).toHaveValue('Черновое название');
  });

  it('does not carry a failed archive error into a new delete confirmation', async () => {
    renderProjectSettingsOverlay({
      projectsUpdateDetails: async () => {
        throw new Error('archive failed');
      },
    });

    const settingsDialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });

    fireEvent.click(
      await within(settingsDialog).findByRole('button', { name: 'Архивировать проект' }),
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Архивировать',
      }),
    );

    const archiveDialog = await screen.findByRole('dialog', { name: 'Архивировать проект?' });

    expect(
      await within(archiveDialog).findByText('Не удалось сохранить настройки проекта.'),
    ).toBeInTheDocument();

    const cancelButtons = within(archiveDialog).getAllByRole('button', { name: 'Отмена' });
    const cancelButton = cancelButtons.at(-1);

    expect(cancelButton).toBeDefined();
    fireEvent.click(cancelButton as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'Удалить проект' }));

    const deleteDialog = await screen.findByRole('dialog', { name: 'Удалить проект?' });

    expect(
      within(deleteDialog).queryByText('Не удалось сохранить настройки проекта.'),
    ).not.toBeInTheDocument();
  });

  it('opens project search and navigates to the result session with a message search param', async () => {
    const result = searchResult({
      message: searchMessage({
        id: 'message-found',
        sessionId: 'session-found',
      }),
    });
    const { messagesSearch, router } = renderProjectRoute({ searchResults: [result] });

    fireEvent.click(await screen.findByRole('button', { name: 'Поиск по проекту' }));

    expect(await screen.findByRole('dialog', { name: 'Поиск по сообщениям' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Область поиска' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Поисковый запрос'), {
      target: { value: 'луна' },
    });

    await waitFor(() => {
      expect(messagesSearch).toHaveBeenCalledWith({
        projectId: 'project-1',
        query: 'луна',
        limit: 20,
        contextLimit: 2,
      });
    });

    fireEvent.click(await screen.findByRole('button', { name: /Перейти к сообщению/i }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/sessions/session-found');
      expect(router.state.location.search).toEqual({ messageId: 'message-found' });
    });
  });

  it('opens project memory in project scope without session-only extraction', async () => {
    const { journalList, memoryListProjectMemory } = renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Память проекта' }));

    expect(
      await screen.findByRole('complementary', { name: 'Память проекта' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(memoryListProjectMemory).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: null,
      });
    });
    expect(journalList).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Кандидаты ищутся из конкретной сессии' }),
    ).toBeDisabled();
  });

  it('does not let a stale session refresh overwrite a newer project route', async () => {
    const staleProjectRefresh = deferred<Project | null>();
    const staleSessionRefresh = deferred<IpcResponse<'sessions:list'>>();
    const callsByProject = new Map<string, number>();
    const { router } = renderProjectRoute({
      projectsGet: async ({ id }) => {
        const callCount = callsByProject.get(id) ?? 0;

        callsByProject.set(id, callCount + 1);

        if (id === 'project-1' && callCount === 1) {
          return staleProjectRefresh.promise;
        }

        return project({
          id,
          title: id === 'project-2' ? 'Второй проект' : 'Личный ассистент',
        });
      },
      sessionsList: async ({ projectId }) => {
        const callCount = callsByProject.get(`sessions:${projectId}`) ?? 0;

        callsByProject.set(`sessions:${projectId}`, callCount + 1);

        if (projectId === 'project-1' && callCount === 1) {
          return staleSessionRefresh.promise;
        }

        return [session({ id: `${projectId}-session`, projectId })];
      },
    });

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Создать сессию' }));

    await waitFor(() => {
      expect(window.infinity.sessions.create).toHaveBeenCalledWith({
        projectId: 'project-1',
        title: 'Новая сессия',
      });
    });

    await act(async () => {
      await router.navigate({ to: '/projects/project-2' });
    });

    expect(await screen.findByRole('heading', { name: 'Второй проект' })).toBeInTheDocument();

    await act(async () => {
      staleProjectRefresh.resolve(project({ title: 'Старый проект' }));
      staleSessionRefresh.resolve([session({ title: 'Старая сессия' })]);
      await staleProjectRefresh.promise;
      await staleSessionRefresh.promise;
    });

    expect(screen.getByRole('heading', { name: 'Второй проект' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Старый проект' })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/projects/project-2');
  });

  it('navigates to a session route when a session row is opened', async () => {
    const { router } = renderProjectRoute();

    fireEvent.click(await screen.findByRole('link', { name: /Основная сессия/ }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/sessions/session-1');
    });
  });

  it('shows archived sessions through the session status filter', async () => {
    renderProjectRoute();

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Архивные' }));

    expect(await screen.findByRole('link', { name: /Архивная сессия/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Основная сессия/ })).not.toBeInTheDocument();
  });

  it('shows all project sessions through the all session status filter', async () => {
    renderProjectRoute();

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Архивная сессия/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Все' }));

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Архивная сессия/ })).toBeInTheDocument();
  });

  it('shows an empty state when there are no sessions for the current filter', async () => {
    renderProjectRoute({ sessionsValue: [] });

    expect(await screen.findByText('Сессии проекта пока не найдены.')).toBeInTheDocument();
  });

  it('keeps project metadata visible when the project sessions fail to load', async () => {
    renderProjectRoute({
      sessionsList: async () => {
        throw new Error('sessions failed');
      },
    });

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
    expect(screen.getByText('Не удалось открыть сессии проекта.')).toBeInTheDocument();
    expect(screen.queryByText('Не удалось загрузить проект.')).not.toBeInTheDocument();
  });

  it('shows a load error when project data cannot be loaded', async () => {
    renderProjectRoute({ projectValue: null });

    expect(await screen.findByText('Не удалось загрузить проект.')).toBeInTheDocument();
  });

  it('creates a chat project session and navigates to its chat route', async () => {
    const { router, sessionsCreate, storyScenesCreate } = renderProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Создать сессию' }));

    await waitFor(() => {
      expect(sessionsCreate).toHaveBeenCalledWith({
        projectId: 'project-1',
        title: 'Новая сессия',
      });
    });
    expect(storyScenesCreate).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/sessions/session-new');
    });
  });

  it('renders a Story Hub template gate for unconfigured interactive-story projects', async () => {
    const { router, sessionsCreate, storyScenesCreate } = renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'template-pending',
          templateId: null,
          draftMarkdown: '',
        },
      }),
      sessionsValue: [],
    });

    expect(await screen.findByRole('heading', { name: 'Тихий город' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Выберите шаблон истории' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Slice of life' })).toBeInTheDocument();
    expect(screen.getByText('Черновик истории')).toBeInTheDocument();
    expect(screen.getByText('Недоступно до выбора шаблона')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Создать сессию' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Основная сессия/ })).not.toBeInTheDocument();
    expect(sessionsCreate).not.toHaveBeenCalled();
    expect(storyScenesCreate).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/projects/project-1');
  });

  it('selects a Story Hub template and unlocks the draft workspace', async () => {
    const { projectsSelectStoryTemplate } = renderProjectRoute({
      projectValue: project({
        title: 'Тихий город',
        type: 'interactive-story',
        storySetup: {
          setupPhase: 'template-pending',
          templateId: null,
          draftMarkdown: '',
        },
      }),
      sessionsValue: [],
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Slice of life' }));

    await waitFor(() => {
      expect(projectsSelectStoryTemplate).toHaveBeenCalledWith({
        projectId: 'project-1',
        templateId: 'slice-of-life',
      });
    });
    expect(await screen.findByText('Доступно')).toBeInTheDocument();
    expect(screen.queryByText('Недоступно до выбора шаблона')).not.toBeInTheDocument();
  });

  it('does not create a generic session for a roleplay project', async () => {
    const { router, sessionsCreate, storyScenesCreate } = renderProjectRoute({
      projectValue: project({ type: 'roleplay' }),
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Создать сессию' }));

    expect(await screen.findByText('Не удалось обновить сессию.')).toBeInTheDocument();
    expect(sessionsCreate).not.toHaveBeenCalled();
    expect(storyScenesCreate).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/projects/project-1');
  });

  it('renames a session through the shared modal flow and refreshes the row', async () => {
    const { sessionsUpdate } = renderProjectRoute();

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Переименовать сессию: Основная сессия' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Название сессии' }), {
      target: { value: 'Новая тема' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сессию' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-1',
        title: 'Новая тема',
      });
    });
    expect(await screen.findByRole('link', { name: /Новая тема/ })).toBeInTheDocument();
    expect(screen.queryByText('Основная сессия')).not.toBeInTheDocument();
  });

  it('keeps rename failures inside the active modal', async () => {
    renderProjectRoute({
      sessionsUpdate: async () => {
        throw new Error('rename failed');
      },
    });

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Переименовать сессию: Основная сессия' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Название сессии' }), {
      target: { value: 'Новая тема' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сессию' }));

    const dialog = await screen.findByRole('dialog', { name: 'Переименовать сессию' });

    expect(within(dialog).getByRole('alert')).toHaveTextContent('Не удалось обновить сессию.');
    expect(screen.queryByText('Новая тема')).not.toBeInTheDocument();
  });

  it('archives a session, hides it from active sessions, then restores it from archived sessions', async () => {
    const { sessionsUpdate } = renderProjectRoute({
      sessionsValue: [session()],
    });

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Архивировать сессию: Основная сессия' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-1',
        status: 'archived',
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /Основная сессия/ })).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Архивные' }));

    const archivedRow = await screen.findByRole('link', { name: /Основная сессия/ });
    expect(within(archivedRow).getByText('Архив')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Восстановить сессию: Основная сессия' }));

    await waitFor(() => {
      expect(sessionsUpdate).toHaveBeenCalledWith({
        id: 'session-1',
        status: 'active',
      });
    });
  });

  it('deletes a session after confirmation and stays on the project hub', async () => {
    const { router, sessionsDelete } = renderProjectRoute();

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить сессию: Основная сессия' }));

    expect(await screen.findByRole('dialog', { name: 'Удалить сессию?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(sessionsDelete).toHaveBeenCalledWith({ id: 'session-1' });
    });
    expect(router.state.location.pathname).toBe('/projects/project-1');
    expect(screen.queryByRole('link', { name: /Основная сессия/ })).not.toBeInTheDocument();
  });

  it('keeps delete failures inside the confirmation dialog', async () => {
    renderProjectRoute({
      sessionsDelete: async () => {
        throw new Error('delete failed');
      },
    });

    expect(await screen.findByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить сессию: Основная сессия' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Удалить' }));

    const dialog = await screen.findByRole('dialog', { name: 'Удалить сессию?' });

    expect(within(dialog).getByRole('alert')).toHaveTextContent('Не удалось обновить сессию.');
    expect(screen.getByRole('link', { name: /Основная сессия/ })).toBeInTheDocument();
  });

  it('does not reference a missing project title from loading and error states', async () => {
    const loadingProject = deferred<Project | null>();
    const loadingSessions = deferred<IpcResponse<'sessions:list'>>();
    const view = renderProjectRoute({
      projectsGet: async () => loadingProject.promise,
      sessionsList: async () => loadingSessions.promise,
    });

    const loadingSection = (await screen.findByText('Загружаем проект...')).closest('section');

    expect(loadingSection).not.toHaveAttribute('aria-labelledby', 'project-title');
    view.unmount();

    renderProjectRoute({ projectValue: null });

    await screen.findByText('Не удалось загрузить проект.');

    const errorSection = screen.getByText('Не удалось загрузить проект.').closest('section');

    expect(errorSection).not.toHaveAttribute('aria-labelledby', 'project-title');
  });
});

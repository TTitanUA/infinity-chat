import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { storyParameterPresets } from '@shared/story-settings';
import { createAppRouter } from '@app/routing/router';

beforeAll(() => {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: vi.fn(),
  });
});

const enabledProvider = {
  baseUrl: 'https://provider.test/v1',
  createdAt: '2026-05-18T07:20:00.000Z',
  enabled: true,
  id: 'provider-1',
  kind: 'mock',
  name: 'Provider One',
  settings: {},
  updatedAt: '2026-05-18T07:20:00.000Z',
} satisfies IpcResponse<'providers:list'>[number];

const externalProvider = {
  ...enabledProvider,
  id: 'external-provider',
  kind: 'openai-compatible',
  name: 'OpenAI',
  settings: {
    providerLocation: 'external',
  },
} satisfies IpcResponse<'providers:list'>[number];

const localOpenAiProvider = {
  ...enabledProvider,
  id: 'local-openai-provider',
  kind: 'openai-compatible',
  name: 'LMStudio',
  settings: {
    providerLocation: 'local',
  },
} satisfies IpcResponse<'providers:list'>[number];

const disabledProvider = {
  ...enabledProvider,
  enabled: false,
  id: 'provider-disabled',
  name: 'Disabled Provider',
} satisfies IpcResponse<'providers:list'>[number];

const secondProvider = {
  ...enabledProvider,
  id: 'provider-2',
  name: 'Provider Two',
} satisfies IpcResponse<'providers:list'>[number];

const chatModel = {
  contextWindow: 128000,
  createdAt: '2026-05-18T07:20:00.000Z',
  displayName: 'Chat Model',
  id: 'chat-model-1',
  modelType: 'chat',
  name: 'Chat Model',
  providerId: 'provider-1',
  providerModelId: 'chat-model-provider-id-1',
  supportsEmbeddings: false,
  supportsStreaming: true,
  supportsVision: false,
  updatedAt: '2026-05-18T07:20:00.000Z',
} satisfies IpcResponse<'providers:listModels'>[number];

const secondChatModel = {
  ...chatModel,
  id: 'chat-model-2',
  name: 'Second Chat Model',
  providerId: 'provider-2',
} satisfies IpcResponse<'providers:listModels'>[number];

const embeddingModel = {
  ...chatModel,
  id: 'embedding-model-1',
  modelType: 'embedding',
  name: 'Embedding Model',
  supportsEmbeddings: true,
  supportsStreaming: false,
} satisfies IpcResponse<'providers:listModels'>[number];

const secondEmbeddingModel = {
  ...embeddingModel,
  id: 'embedding-model-2',
  name: 'Second Embedding Model',
  providerId: 'provider-2',
} satisfies IpcResponse<'providers:listModels'>[number];

const embeddingOnlyModel = {
  ...embeddingModel,
  id: 'embedding-only',
  name: 'Embedding Only',
} satisfies IpcResponse<'providers:listModels'>[number];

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
      configured: true,
      count: 1,
      enabledCount: 1,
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
      configured: true,
      count: 1,
    },
    models: {
      chatConfigured: true,
      chatCount: 1,
    },
    overall: 'ok',
    providers: {
      configured: true,
      count: 1,
      enabledCount: 1,
    },
    vision: {
      available: false,
      count: 0,
    },
  };
}

function createdProject(): IpcResponse<'projects:createChat'> {
  return {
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
      chatModelId: 'chat-model-1',
      createdAt: '2026-05-18T07:20:00.000Z',
      embeddingModelId: null,
      id: 'project-1',
      language: 'ru',
      lastOpenedAt: '2026-05-18T07:20:00.000Z',
      nsfw: true,
      providerId: 'provider-1',
      tags: ['alpha', 'beta'],
      title: 'Новый чат',
      type: 'chat',
      updatedAt: '2026-05-18T07:20:00.000Z',
    },
  };
}

function createdStoryProject() {
  return {
    project: {
      chatModelId: null,
      createdAt: '2026-05-18T07:20:00.000Z',
      embeddingModelId: null,
      id: 'story-project-1',
      language: 'ru',
      lastOpenedAt: '2026-05-18T07:20:00.000Z',
      nsfw: false,
      providerId: null,
      tags: ['slice'],
      title: 'Тихий город',
      type: 'interactive-story',
      updatedAt: '2026-05-18T07:20:00.000Z',
      storySetup: {
        setupPhase: 'drafting',
        templateId: 'slice-of-life',
        draftMarkdown: '',
      },
    },
  };
}

function mockInfinity(
  options: {
    readonly createChat?: (
      input: IpcRequest<'projects:createChat'>,
    ) => Promise<IpcResponse<'projects:createChat'>>;
    readonly createStory?: (
      input: IpcRequest<'projects:createStory'>,
    ) => Promise<IpcResponse<'projects:createStory'>>;
    readonly updateStoryParameters?: (
      input: IpcRequest<'projects:updateStoryParameters'>,
    ) => Promise<IpcResponse<'projects:updateStoryParameters'>>;
    readonly getProviderSelections?: (
      input: IpcRequest<'models:getProviderSelections'>,
    ) => Promise<IpcResponse<'models:getProviderSelections'>>;
    readonly listModels?: (
      input: IpcRequest<'providers:listModels'>,
    ) => Promise<IpcResponse<'providers:listModels'>>;
    readonly defaultSelection?: IpcResponse<'models:getDefaultSelection'>;
    readonly providersList?: () => Promise<IpcResponse<'providers:list'>>;
  } = {},
): void {
  const createChat = options.createChat ?? vi.fn().mockResolvedValue(createdProject());
  const createStory = options.createStory ?? vi.fn().mockResolvedValue(createdStoryProject());
  const updateStoryParameters =
    options.updateStoryParameters ?? vi.fn().mockResolvedValue(createdStoryProject().project);
  const providersList =
    options.providersList ?? vi.fn().mockResolvedValue([enabledProvider, disabledProvider]);
  const listModels = options.listModels ?? vi.fn().mockResolvedValue([chatModel, embeddingModel]);
  const getProviderSelections =
    options.getProviderSelections ??
    vi.fn(async (input: IpcRequest<'models:getProviderSelections'>) => ({
      providerId: input.providerId,
      selectedModels: input.providerId === 'provider-2' ? [secondChatModel] : [chatModel],
      defaultChatModelId: input.providerId === 'provider-2' ? secondChatModel.id : chatModel.id,
      defaultEmbeddingModelId: null,
      defaultRerankerModelId: null,
    }));

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      appSettings: {
        get: vi.fn().mockResolvedValue({ key: 'locale', value: 'ru' }),
        set: vi.fn().mockResolvedValue({ key: 'locale', value: 'ru' }),
      },
      files: {
        listProjectFiles: vi.fn().mockResolvedValue([]),
      },
      getAppInfo: vi.fn().mockResolvedValue({
        name: 'Infinity Chat',
        platform: 'win32',
        version: '0.1.0',
      }),
      health: {
        get: vi.fn().mockResolvedValue(healthStatus()),
      },
      chatRuntime: {
        onStreamEvent: vi.fn(() => () => undefined),
        sendMessage: vi.fn(),
      },
      jobs: {
        create: vi.fn().mockResolvedValue({
          createdAt: '2026-05-18T07:20:00.000Z',
          details: {},
          error: null,
          fileId: null,
          finishedAt: null,
          id: 'job-1',
          progress: 0,
          projectId: null,
          scopeType: 'app',
          sessionId: null,
          startedAt: null,
          status: 'queued',
          type: 'test',
          updatedAt: '2026-05-18T07:20:00.000Z',
          userStatus: 'Queued',
        }),
        listActive: vi.fn().mockResolvedValue([]),
        update: vi.fn().mockResolvedValue({
          createdAt: '2026-05-18T07:20:00.000Z',
          details: {},
          error: null,
          fileId: null,
          finishedAt: null,
          id: 'job-1',
          progress: 1,
          projectId: null,
          scopeType: 'app',
          sessionId: null,
          startedAt: null,
          status: 'succeeded',
          type: 'test',
          updatedAt: '2026-05-18T07:20:00.000Z',
          userStatus: 'Done',
        }),
      },
      memory: {
        createManual: vi.fn().mockResolvedValue({
          confidence: null,
          content: 'memory',
          createdAt: '2026-05-18T07:20:00.000Z',
          id: 'memory-1',
          metadata: {},
          pinned: false,
          priority: 0,
          projectId: 'project-1',
          scopeType: 'project',
          sessionId: null,
          sourceFileId: null,
          sourceMessageId: null,
          sourceType: 'manual',
          status: 'active',
          type: 'note',
          updatedAt: '2026-05-18T07:20:00.000Z',
        }),
        listActive: vi.fn().mockResolvedValue([]),
      },
      messages: {
        append: vi.fn().mockResolvedValue({
          content: 'hello',
          createdAt: '2026-05-18T07:20:00.000Z',
          id: 'message-1',
          metadata: {},
          orderIndex: 0,
          projectId: 'project-1',
          role: 'user',
          sessionId: 'session-1',
          status: 'complete',
          tokenCount: null,
          updatedAt: '2026-05-18T07:20:00.000Z',
        }),
        listRecent: vi.fn().mockResolvedValue([]),
      },
      models: {
        getDefaultSelection: vi.fn().mockResolvedValue(
          options.defaultSelection ?? {
            providerId: null,
            chatModelId: null,
            embeddingModelId: null,
          },
        ),
        getProviderSelections,
        addProviderModel: vi.fn(),
        removeProviderModelSelection: vi.fn(),
        setDefaultProvider: vi.fn(),
        setDefaultProviderModel: vi.fn(),
        setDefaultSelection: vi.fn(),
        updateProviderModel: vi.fn(),
      },
      ping: vi.fn().mockResolvedValue('pong'),
      projects: {
        create: vi.fn().mockResolvedValue(createdProject().project),
        createChat,
        createStory,
        get: vi.fn().mockResolvedValue(createdProject().project),
        list: vi.fn().mockResolvedValue([]),
        updateStoryParameters,
      },
      providers: {
        list: providersList,
        listModels,
        probeOpenAiCompatible: vi.fn(),
        saveOpenAiCompatible: vi.fn(),
        syncModels: vi.fn().mockResolvedValue([]),
      },
      sessions: {
        create: vi.fn().mockResolvedValue(createdProject().defaultSession),
        get: vi.fn().mockResolvedValue(createdProject().defaultSession),
        list: vi.fn().mockResolvedValue([createdProject().defaultSession]),
      },
      setup: {
        complete: vi.fn().mockResolvedValue(setupStatus()),
        getStatus: vi.fn().mockResolvedValue(setupStatus()),
      },
      windowControls: {
        close: vi.fn().mockResolvedValue(undefined),
        getState: vi.fn().mockResolvedValue({ isMaximized: false }),
        minimize: vi.fn().mockResolvedValue(undefined),
        toggleMaximize: vi.fn().mockResolvedValue({ isMaximized: false }),
      },
    } satisfies ElectronBridge,
  });
}

function renderNewProjectRoute() {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/projects/new'] }));

  render(<RouterProvider router={router} />);

  return router;
}

async function moveToProviderStep(title = 'Новый чат'): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: 'Продолжить' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Название проекта' }), {
    target: { value: title },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
}

describe('NewProjectScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInfinity();
  });

  it('shows project type choices with Chat enabled and selected', async () => {
    renderNewProjectRoute();

    expect(await screen.findByRole('heading', { name: 'Создание проекта' })).toBeInTheDocument();
    expect(screen.getByTestId('new-project-wizard')).toHaveAttribute('data-layout', 'setup-like');
    expect(screen.getByText('Выберите рабочий формат проекта.')).toBeInTheDocument();
    expect(
      screen.getByText('Обычный диалог с выбранным провайдером, памятью и файлами.'),
    ).toBeInTheDocument();

    const typeGroup = screen.getByRole('radiogroup', { name: 'Тип проекта' });

    expect(within(typeGroup).getByRole('radio', { name: 'Chat' })).toBeChecked();
    expect(within(typeGroup).getByRole('radio', { name: 'Story' })).toBeEnabled();
    expect(within(typeGroup).getByRole('radio', { name: 'Roleplay' })).toBeDisabled();
  });

  it('validates title before leaving the details step', async () => {
    renderNewProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    expect(screen.getByText('Название обязательно')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Название проекта' })).toBeInTheDocument();
  });

  it('creates a chat project with provider and model selection, then opens the default session', async () => {
    const createChat = vi.fn().mockResolvedValue(createdProject());
    const providersList = vi.fn().mockResolvedValue([localOpenAiProvider, disabledProvider]);
    const getProviderSelections = vi.fn(
      async (input: IpcRequest<'models:getProviderSelections'>) => ({
        providerId: input.providerId,
        selectedModels: [chatModel],
        defaultChatModelId: 'chat-model-1',
        defaultEmbeddingModelId: null,
        defaultRerankerModelId: null,
      }),
    );
    mockInfinity({ createChat, getProviderSelections, providersList });
    const router = renderNewProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Название проекта' }), {
      target: { value: '  Новый чат  ' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Теги' }), {
      target: { value: 'alpha, beta, alpha' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'NSFW' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    const providerGroup = await screen.findByRole('radiogroup', { name: 'Провайдер' });
    fireEvent.click(within(providerGroup).getByRole('radio', { name: 'LMStudio' }));

    expect(screen.getAllByText('Локальный').length).toBeGreaterThan(0);
    expect(screen.queryByText(/данные могут отправляться наружу/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    await waitFor(() => {
      expect(getProviderSelections).toHaveBeenCalledWith({ providerId: 'local-openai-provider' });
    });

    expect(await screen.findByRole('combobox', { name: 'Модель чата' })).toHaveValue(
      'chat-model-1',
    );
    expect(screen.getByRole('heading', { name: 'Модель' })).toBeInTheDocument();
    expect(screen.queryByText(/embeddings/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    expect(screen.getByRole('checkbox', { name: 'Память включена' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Файлы включены' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Создать проект' }));

    await waitFor(() => {
      expect(createChat).toHaveBeenCalledTimes(1);
    });
    expect(createChat).toHaveBeenCalledWith({
      chatModelId: 'chat-model-1',
      embeddingModelId: null,
      language: 'ru',
      nsfw: true,
      providerId: 'local-openai-provider',
      settings: {
        filesEnabled: true,
        memoryEnabled: true,
      },
      tags: ['alpha', 'beta'],
      title: 'Новый чат',
    });
    expect(providersList).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/project-1/sessions/session-1');
    });
  });

  it('creates a story project from the two-step wizard without model fields', async () => {
    const createStory = vi.fn().mockResolvedValue(createdStoryProject());
    const updateStoryParameters = vi.fn().mockResolvedValue(createdStoryProject().project);
    mockInfinity({ createStory, updateStoryParameters });
    const router = renderNewProjectRoute();

    const typeGroup = await screen.findByRole('radiogroup', { name: 'Тип проекта' });
    const storyRadio = within(typeGroup).getByRole('radio', { name: 'Story' });

    expect(storyRadio).not.toBeDisabled();
    fireEvent.click(storyRadio);
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    // Ф8: дефолт шага деталей — «Симпл — от идеи»; мануальная форма живёт за вторым табом.
    fireEvent.click(screen.getByRole('tab', { name: 'Мануал — руками' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Название проекта' }), {
      target: { value: 'Тихий город' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Теги' }), {
      target: { value: 'slice' },
    });

    const presetGroup = screen.getByRole('radiogroup', { name: 'Жанровый пресет' });

    expect(within(presetGroup).getByRole('radio', { name: 'Без пресета' })).toBeChecked();
    expect(within(presetGroup).getByRole('radio', { name: 'Детектив' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Модели ИИ наследуются из настроек приложения. Поменять их можно в настройках проекта.',
      ),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        'Модели по умолчанию не настроены — задай их в настройках приложения, иначе ходы истории не запустятся.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Завязка' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Тон' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Роль игрока' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Память включена' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Файлы включены' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Создать историю' }));

    await waitFor(() => {
      expect(createStory).toHaveBeenCalledTimes(1);
    });
    expect(createStory).toHaveBeenCalledWith({
      language: 'ru',
      nsfw: false,
      tags: ['slice'],
      title: 'Тихий город',
    });
    expect(updateStoryParameters).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/story-project-1');
    });
  });

  it('applies the selected genre preset after creating a story project', async () => {
    const createStory = vi.fn().mockResolvedValue(createdStoryProject());
    const updateStoryParameters = vi.fn().mockResolvedValue(createdStoryProject().project);
    mockInfinity({ createStory, updateStoryParameters });
    const router = renderNewProjectRoute();

    const typeGroup = await screen.findByRole('radiogroup', { name: 'Тип проекта' });
    fireEvent.click(within(typeGroup).getByRole('radio', { name: 'Story' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    // Ф8: мануальная форма — за табом (дефолт «Симпл — от идеи»).
    fireEvent.click(screen.getByRole('tab', { name: 'Мануал — руками' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Название проекта' }), {
      target: { value: 'Тихий город' },
    });

    const presetGroup = screen.getByRole('radiogroup', { name: 'Жанровый пресет' });
    fireEvent.click(within(presetGroup).getByRole('radio', { name: 'Детектив' }));
    fireEvent.click(screen.getByRole('button', { name: 'Создать историю' }));

    await waitFor(() => {
      expect(createStory).toHaveBeenCalledTimes(1);
    });
    const detectivePreset = storyParameterPresets.find((preset) => preset.id === 'detective');
    expect(detectivePreset).toBeDefined();
    await waitFor(() => {
      expect(updateStoryParameters).toHaveBeenCalledWith({
        projectId: 'story-project-1',
        parameters: detectivePreset!.parameters,
      });
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/story-project-1');
    });
  });

  it('opens the story project even when preset application fails', async () => {
    const createStory = vi.fn().mockResolvedValue(createdStoryProject());
    const updateStoryParameters = vi.fn().mockRejectedValue(new Error('preset failed'));
    mockInfinity({ createStory, updateStoryParameters });
    const router = renderNewProjectRoute();

    const typeGroup = await screen.findByRole('radiogroup', { name: 'Тип проекта' });
    fireEvent.click(within(typeGroup).getByRole('radio', { name: 'Story' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    // Ф8: мануальная форма — за табом (дефолт «Симпл — от идеи»).
    fireEvent.click(screen.getByRole('tab', { name: 'Мануал — руками' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Название проекта' }), {
      target: { value: 'Тихий город' },
    });
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Жанровый пресет' })).getByRole('radio', {
        name: 'Хоррор',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Создать историю' }));

    await waitFor(() => {
      expect(updateStoryParameters).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/projects/story-project-1');
    });
  });

  it('validates the story title on the details step before creating', async () => {
    const createStory = vi.fn().mockResolvedValue(createdStoryProject());
    mockInfinity({ createStory });
    renderNewProjectRoute();

    const typeGroup = await screen.findByRole('radiogroup', { name: 'Тип проекта' });
    fireEvent.click(within(typeGroup).getByRole('radio', { name: 'Story' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    // Ф8: мануальная форма — за табом (дефолт «Симпл — от идеи»).
    fireEvent.click(screen.getByRole('tab', { name: 'Мануал — руками' }));
    fireEvent.click(screen.getByRole('button', { name: 'Создать историю' }));

    expect(screen.getByText('Название обязательно')).toBeInTheDocument();
    expect(createStory).not.toHaveBeenCalled();
  });

  it('ignores stale model responses after switching providers', async () => {
    let resolveFirstSelection!: (selection: IpcResponse<'models:getProviderSelections'>) => void;
    let resolveSecondSelection!: (selection: IpcResponse<'models:getProviderSelections'>) => void;
    const firstSelectionPromise = new Promise<IpcResponse<'models:getProviderSelections'>>(
      (resolve) => {
        resolveFirstSelection = resolve;
      },
    );
    const secondSelectionPromise = new Promise<IpcResponse<'models:getProviderSelections'>>(
      (resolve) => {
        resolveSecondSelection = resolve;
      },
    );
    const createChat = vi.fn().mockResolvedValue(createdProject());
    const getProviderSelections = vi.fn((input: IpcRequest<'models:getProviderSelections'>) => {
      if (input.providerId === 'provider-1') {
        return firstSelectionPromise;
      }

      return secondSelectionPromise;
    });
    mockInfinity({
      createChat,
      getProviderSelections,
      providersList: vi.fn().mockResolvedValue([enabledProvider, secondProvider]),
    });
    renderNewProjectRoute();

    await moveToProviderStep();

    const providerGroup = await screen.findByRole('radiogroup', { name: 'Провайдер' });
    fireEvent.click(within(providerGroup).getByRole('radio', { name: 'Provider One' }));
    fireEvent.click(within(providerGroup).getByRole('radio', { name: 'Provider Two' }));

    await act(async () => {
      resolveFirstSelection({
        providerId: 'provider-1',
        selectedModels: [chatModel],
        defaultChatModelId: 'chat-model-1',
        defaultEmbeddingModelId: null,
        defaultRerankerModelId: null,
      });
      await firstSelectionPromise;
    });

    expect(screen.queryByRole('option', { name: 'Chat Model' })).not.toBeInTheDocument();

    await act(async () => {
      resolveSecondSelection({
        providerId: 'provider-2',
        selectedModels: [secondChatModel],
        defaultChatModelId: 'chat-model-2',
        defaultEmbeddingModelId: null,
        defaultRerankerModelId: null,
      });
      await secondSelectionPromise;
    });

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    expect(await screen.findByRole('heading', { name: 'Модель' })).toBeInTheDocument();
    expect(await screen.findByRole('combobox', { name: 'Модель чата' })).toHaveValue(
      'chat-model-2',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Создать проект' }));

    await waitFor(() => {
      expect(createChat).toHaveBeenCalledTimes(1);
    });
    expect(createChat).toHaveBeenCalledWith(
      expect.objectContaining({
        chatModelId: 'chat-model-2',
        embeddingModelId: null,
        providerId: 'provider-2',
      }),
    );
  });

  it('preselects provider and chat model from app defaults for chat projects', async () => {
    const createChat = vi.fn().mockResolvedValue(createdProject());
    const getProviderSelections = vi.fn(
      async (input: IpcRequest<'models:getProviderSelections'>) => ({
        providerId: input.providerId,
        selectedModels: input.providerId === 'provider-2' ? [secondChatModel] : [chatModel],
        defaultChatModelId: input.providerId === 'provider-2' ? 'chat-model-2' : 'chat-model-1',
        defaultEmbeddingModelId: null,
        defaultRerankerModelId: null,
      }),
    );
    mockInfinity({
      createChat,
      defaultSelection: {
        providerId: 'provider-2',
        chatModelId: 'chat-model-2',
        embeddingModelId: null,
      },
      getProviderSelections,
      providersList: vi.fn().mockResolvedValue([enabledProvider, secondProvider]),
    });
    renderNewProjectRoute();

    await moveToProviderStep('Чат с default');

    const providerGroup = await screen.findByRole('radiogroup', { name: 'Провайдер' });
    await waitFor(() => {
      expect(within(providerGroup).getByRole('radio', { name: 'Provider Two' })).toBeChecked();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    await waitFor(() => {
      expect(getProviderSelections).toHaveBeenCalledWith({ providerId: 'provider-2' });
    });
    expect(await screen.findByRole('combobox', { name: 'Модель чата' })).toHaveValue(
      'chat-model-2',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Создать проект' }));

    await waitFor(() => {
      expect(createChat).toHaveBeenCalledWith(
        expect.objectContaining({
          providerId: 'provider-2',
          chatModelId: 'chat-model-2',
        }),
      );
    });
  });

  it('preselects the default provider and its curated default chat model', async () => {
    const getProviderSelections = vi.fn(
      async (input: IpcRequest<'models:getProviderSelections'>) => ({
        providerId: input.providerId,
        selectedModels: input.providerId === 'provider-2' ? [secondChatModel] : [],
        defaultChatModelId: input.providerId === 'provider-2' ? 'chat-model-2' : null,
        defaultEmbeddingModelId: null,
        defaultRerankerModelId: null,
      }),
    );
    const listModels = vi.fn(async (input: IpcRequest<'providers:listModels'>) =>
      input.providerId === 'provider-2'
        ? [secondChatModel, secondEmbeddingModel]
        : [chatModel, embeddingModel],
    );
    mockInfinity({
      defaultSelection: {
        providerId: 'provider-2',
        chatModelId: null,
        embeddingModelId: null,
      },
      getProviderSelections,
      listModels,
      providersList: vi.fn().mockResolvedValue([enabledProvider, secondProvider]),
    });
    renderNewProjectRoute();

    await moveToProviderStep('Чат с curated default');

    const providerGroup = await screen.findByRole('radiogroup', { name: 'Провайдер' });
    await waitFor(() => {
      expect(within(providerGroup).getByRole('radio', { name: 'Provider Two' })).toBeChecked();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    await waitFor(() => {
      expect(getProviderSelections).toHaveBeenCalledWith({ providerId: 'provider-2' });
    });
    expect(await screen.findByRole('combobox', { name: 'Модель чата' })).toHaveValue(
      'chat-model-2',
    );
  });

  it('does not auto-pick synced models that are not selected for the default provider', async () => {
    const createChat = vi.fn().mockResolvedValue(createdProject());
    const getProviderSelections = vi.fn(
      async (input: IpcRequest<'models:getProviderSelections'>) => ({
        providerId: input.providerId,
        selectedModels: [],
        defaultChatModelId: null,
        defaultEmbeddingModelId: null,
        defaultRerankerModelId: null,
      }),
    );
    const listModels = vi.fn().mockResolvedValue([chatModel]);
    mockInfinity({
      createChat,
      defaultSelection: {
        providerId: 'provider-1',
        chatModelId: null,
        embeddingModelId: null,
      },
      getProviderSelections,
      listModels,
      providersList: vi.fn().mockResolvedValue([enabledProvider]),
    });
    renderNewProjectRoute();

    await moveToProviderStep('Чат без curated модели');

    const providerGroup = await screen.findByRole('radiogroup', { name: 'Провайдер' });
    await waitFor(() => {
      expect(within(providerGroup).getByRole('radio', { name: 'Provider One' })).toBeChecked();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    await waitFor(() => {
      expect(getProviderSelections).toHaveBeenCalledWith({ providerId: 'provider-1' });
    });
    expect(screen.queryByRole('combobox', { name: 'Модель чата' })).not.toBeInTheDocument();
    expect(
      screen.getByText('У выбранного провайдера нет доступных chat-моделей.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    expect(
      await screen.findByText('Для выбранного провайдера нужна готовая модель чата.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Модель' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Память включена' })).not.toBeInTheDocument();
    expect(createChat).not.toHaveBeenCalled();
    expect(listModels).not.toHaveBeenCalled();
  });

  it('keeps selected providers without a ready chat model on the model step', async () => {
    const createChat = vi.fn().mockResolvedValue(createdProject());
    mockInfinity({
      createChat,
      getProviderSelections: vi.fn(async (input: IpcRequest<'models:getProviderSelections'>) => ({
        providerId: input.providerId,
        selectedModels: [embeddingOnlyModel],
        defaultChatModelId: null,
        defaultEmbeddingModelId: null,
        defaultRerankerModelId: null,
      })),
      providersList: vi.fn().mockResolvedValue([enabledProvider]),
    });
    renderNewProjectRoute();

    await moveToProviderStep();

    const providerGroup = await screen.findByRole('radiogroup', { name: 'Провайдер' });
    fireEvent.click(within(providerGroup).getByRole('radio', { name: 'Provider One' }));

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    expect(await screen.findByRole('heading', { name: 'Модель' })).toBeInTheDocument();
    expect(screen.queryByText(/embeddings/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    expect(
      await screen.findByText('Для выбранного провайдера нужна готовая модель чата.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Модель' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Память включена' })).not.toBeInTheDocument();
    expect(createChat).not.toHaveBeenCalled();
  });

  it('does not require external acknowledgement for a local OpenAI-compatible provider', async () => {
    mockInfinity({
      listModels: vi.fn().mockResolvedValue([chatModel]),
      providersList: vi.fn().mockResolvedValue([localOpenAiProvider]),
    });
    renderNewProjectRoute();

    await moveToProviderStep('Локальный чат');

    const providerGroup = await screen.findByRole('radiogroup', { name: 'Провайдер' });
    fireEvent.click(within(providerGroup).getByRole('radio', { name: 'LMStudio' }));

    expect(screen.getAllByText('Локальный').length).toBeGreaterThan(0);
    expect(screen.queryByText(/данные могут отправляться наружу/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Продолжить' })).toBeEnabled();
  });

  it('requires explicit acknowledgement before selecting an external provider', async () => {
    mockInfinity({
      listModels: vi.fn().mockResolvedValue([chatModel]),
      providersList: vi.fn().mockResolvedValue([externalProvider]),
    });
    renderNewProjectRoute();

    await moveToProviderStep('Внешний чат');

    const providerGroup = await screen.findByRole('radiogroup', { name: 'Провайдер' });
    fireEvent.click(within(providerGroup).getByRole('radio', { name: 'OpenAI' }));

    expect(await screen.findByText(/данные могут отправляться наружу/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Продолжить' })).toBeDisabled();

    fireEvent.click(
      screen.getByLabelText('Я понимаю, что данные могут отправляться внешнему провайдеру'),
    );

    expect(screen.getByRole('button', { name: 'Продолжить' })).toBeEnabled();
  });

  it('renders the empty tags summary through i18n', async () => {
    renderNewProjectRoute();

    await moveToProviderStep();
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    expect(screen.getByText('Теги: Нет тегов')).toBeInTheDocument();
  });

  it('shows a provider loading error', async () => {
    mockInfinity({ providersList: vi.fn().mockRejectedValue(new Error('provider load failed')) });
    renderNewProjectRoute();

    fireEvent.click(await screen.findByRole('button', { name: 'Продолжить' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Название проекта' }), {
      target: { value: 'Новый чат' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    expect(await screen.findByText('Не удалось загрузить провайдеры.')).toBeInTheDocument();
  });
});

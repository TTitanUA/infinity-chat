import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { useUiStore } from '@app/state';
import { ChatScreen } from '@features/chat';
import { chatQueryKeys } from '@features/chat/chat-query-keys';
import { seedMessageWindow, type MessagePagesData } from '@features/chat/chat-message-pages';
import { useChatUiStore } from '@features/chat/state';
import type { ChatStreamEvent, IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

const chatScreenCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/chat/ChatScreen.module.css'),
  'utf8',
);

type ChatMessage = IpcResponse<'messages:listRecent'>[number];
type ChatMessagePage = IpcResponse<'messages:listPage'>;
type ChatSearchResult = IpcResponse<'messages:search'>[number];
type MessageTrace = NonNullable<IpcResponse<'messageTraces:get'>>;
type SendResult = IpcResponse<'chatRuntime:sendMessage'>;
type Provider = IpcResponse<'providers:list'>[number];
type ProviderModel = IpcResponse<'providers:listModels'>[number];
type Project = NonNullable<IpcResponse<'projects:get'>>;
type Session = NonNullable<IpcResponse<'sessions:get'>>;
type ChatContextState = IpcResponse<'chatRuntime:getContextState'>;

type ProjectConfiguration = IpcResponse<'projects:getConfiguration'>;

const listeners = new Set<(event: ChatStreamEvent) => void>();

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    orderIndex: 0,
    role: 'user',
    status: 'complete',
    content: 'Привет',
    metadata: {},
    tokenCount: null,
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function messageTrace(overrides: Partial<MessageTrace> = {}): MessageTrace {
  const assistantMessageId = overrides.assistantMessageId ?? 'message-assistant-1';
  const runId = overrides.runId ?? 'run-trace-1';
  const createdAt = overrides.createdAt ?? '2026-05-18T07:05:00.000Z';

  return {
    id: 'trace-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    assistantMessageId,
    runId,
    createdAt,
    graph: {
      version: 1,
      runId,
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId,
      createdAt,
      nodes: [
        {
          id: 'trace-node-input',
          kind: 'userInput',
          title: 'Запрос пользователя',
          status: 'success',
          details: {
            tokens: 12,
            source: 'message',
          },
        },
        {
          id: 'trace-node-provider',
          kind: 'providerResponse',
          title: 'Ответ провайдера',
          status: 'success',
          details: {
            answerLength: 128,
            finishReason: 'stop',
          },
        },
      ],
      edges: [{ from: 'trace-node-input', to: 'trace-node-provider' }],
    },
    ...overrides,
  };
}

function emit(event: ChatStreamEvent): void {
  for (const listener of listeners) {
    listener(event);
  }
}

const providerOne = {
  baseUrl: 'http://127.0.0.1:1234/v1',
  createdAt: '2026-05-18T07:20:00.000Z',
  enabled: true,
  id: 'provider-1',
  kind: 'openai-compatible',
  name: 'LM Studio',
  settings: {
    providerLocation: 'local',
  },
  updatedAt: '2026-05-18T07:20:00.000Z',
} satisfies Provider;

const disabledProvider = {
  ...providerOne,
  enabled: false,
  id: 'provider-disabled',
  name: 'Disabled Provider',
} satisfies Provider;

const chatModel = {
  contextWindow: 128000,
  createdAt: '2026-05-18T07:20:00.000Z',
  displayName: 'Local Chat',
  id: 'chat-model-1',
  modelType: 'chat',
  name: 'Local Chat',
  providerId: 'provider-1',
  providerModelId: 'local-chat',
  supportsEmbeddings: false,
  supportsStreaming: true,
  supportsVision: false,
  updatedAt: '2026-05-18T07:20:00.000Z',
} satisfies ProviderModel;

const embeddingModel = {
  ...chatModel,
  displayName: 'Local Embedding',
  id: 'embedding-model-1',
  modelType: 'embedding',
  name: 'Local Embedding',
  providerModelId: 'local-embedding',
  supportsEmbeddings: true,
  supportsStreaming: false,
} satisfies ProviderModel;

const rerankerModel = {
  ...chatModel,
  displayName: 'Local Reranker',
  id: 'reranker-model-1',
  modelType: 'reranker',
  name: 'Local Reranker',
  providerModelId: 'local-reranker',
  supportsStreaming: false,
} satisfies ProviderModel;

function projectConfiguration(overrides: Partial<ProjectConfiguration> = {}): ProjectConfiguration {
  return {
    chatModelId: 'chat-model-1',
    embeddingModelId: null,
    memory: {
      enabled: true,
      scopes: ['project'],
      selectedMemoryIds: ['memory-1'],
      types: ['fact'],
    },
    projectId: 'project-1',
    prompts: {
      systemPrompt: 'Ты полезный ассистент проекта.',
    },
    providerId: 'provider-1',
    rerankerModelId: null,
    ...overrides,
  };
}

function chatContextState(overrides: Partial<ChatContextState> = {}): ChatContextState {
  return {
    model: {
      id: 'chat-model-1',
      displayName: 'Local Chat',
      providerModelId: 'local-chat',
      source: 'project',
      contextWindow: 128000,
    },
    budget: {
      contextWindow: 128000,
      contextWindowSource: 'model',
      inputBudget: 108800,
      outputHeadroom: 19200,
    },
    usage: {
      estimatedInputTokens: 2048,
      ratio: 0.0188,
    },
    tokenizer: {
      source: 'estimatedFallback',
      profile: {
        kind: 'estimated',
      },
      tokenizer: {
        id: 'estimated',
        family: 'heuristic',
        version: 1,
      },
    },
    segments: [
      {
        id: 'recentMessages',
        label: 'Сообщения',
        tokenEstimate: 1200,
        budget: 54400,
        source: 'estimated',
      },
    ],
    preview: {
      totalInputTokens: 1200,
      source: 'estimatedFallback',
      segments: [
        {
          id: 'recentMessages',
          label: 'Сообщения',
          tokenCountBefore: 1200,
          tokenCountAfter: 1200,
          budget: 54400,
          source: 'estimatedFallback',
          included: true,
        },
      ],
      decisions: [],
    },
    lastRun: null,
    ...overrides,
  };
}

function project(overrides: Partial<Project> = {}): Project {
  return {
    chatModelId: 'chat-model-1',
    createdAt: '2026-05-18T07:20:00.000Z',
    embeddingModelId: null,
    id: 'project-1',
    language: 'ru',
    lastOpenedAt: '2026-05-18T07:22:00.000Z',
    nsfw: false,
    providerId: 'provider-1',
    status: 'active',
    tags: [],
    title: 'Личный ассистент',
    type: 'chat',
    updatedAt: '2026-05-18T07:22:00.000Z',
    ...overrides,
  };
}

function chatSession(overrides: Partial<Session> = {}): Session {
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

function renderChat(): ReturnType<typeof render> & {
  readonly queryClient: ReturnType<typeof createInfinityQueryClient>;
} {
  const queryClient = createInfinityQueryClient();

  return {
    ...render(
      <QueryClientProvider client={queryClient}>
        <ChatScreen projectId="project-1" sessionId="session-1" />
      </QueryClientProvider>,
    ),
    queryClient,
  };
}

function renderChatWithClient(
  queryClient: ReturnType<typeof createInfinityQueryClient>,
): ReturnType<typeof render> {
  return render(
    <QueryClientProvider client={queryClient}>
      <ChatScreen projectId="project-1" sessionId="session-1" />
    </QueryClientProvider>,
  );
}

function renderChatWithClientAndScope({
  projectId = 'project-1',
  queryClient,
  sessionId = 'session-1',
}: {
  readonly projectId?: string;
  readonly queryClient: ReturnType<typeof createInfinityQueryClient>;
  readonly sessionId?: string;
}): ReturnType<typeof render> {
  return render(
    <QueryClientProvider client={queryClient}>
      <ChatScreen projectId={projectId} sessionId={sessionId} />
    </QueryClientProvider>,
  );
}

function renderChatWithProjectDeleted(
  onProjectDeleted: () => Promise<void> | void,
): ReturnType<typeof render> {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <ChatScreen onProjectDeleted={onProjectDeleted} projectId="project-1" sessionId="session-1" />
    </QueryClientProvider>,
  );
}

function renderChatWithProjectBack(
  onBackToProject: () => Promise<void> | void,
): ReturnType<typeof render> {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <ChatScreen onBackToProject={onBackToProject} projectId="project-1" sessionId="session-1" />
    </QueryClientProvider>,
  );
}

function renderChatWithSessionNavigation(
  navigateToSessionMessage: (messageId: string, sessionId: string) => Promise<void> | void,
): ReturnType<typeof render> {
  const queryClient = createInfinityQueryClient();
  const props = {
    navigateToSessionMessage,
    projectId: 'project-1',
    sessionId: 'session-1',
  };

  return render(
    <QueryClientProvider client={queryClient}>
      <ChatScreen {...props} />
    </QueryClientProvider>,
  );
}

function installInfinityMock(options: {
  readonly aroundMessages?: readonly ChatMessage[];
  readonly configuration?: ProjectConfiguration;
  readonly contextState?: ChatContextState;
  readonly messageTrace?: MessageTrace | null;
  readonly messages?: readonly ChatMessage[];
  readonly project?: Project;
  readonly projectMemory?: IpcResponse<'memory:listProjectMemory'>;
  readonly providers?: readonly Provider[];
  readonly providerModels?: readonly ProviderModel[];
  readonly searchResults?: readonly ChatSearchResult[];
  readonly session?: Session;
  readonly sendMessage?: () => Promise<SendResult>;
  readonly pageInfo?: Partial<ChatMessagePage['pageInfo']>;
}): void {
  listeners.clear();
  let currentSession = options.session ?? chatSession();
  const page = (messages = options.messages ?? []): ChatMessagePage => ({
    messages: [...messages],
    pageInfo: {
      oldestOrderIndex: messages[0]?.orderIndex ?? null,
      newestOrderIndex: messages.at(-1)?.orderIndex ?? null,
      hasMoreBefore: false,
      hasMoreAfter: false,
      ...options.pageInfo,
    },
  });

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      messages: {
        listRecent: vi.fn(async () => options.messages ?? []),
        listPage: vi.fn(async () => page()),
        getAround: vi.fn(async () => page(options.aroundMessages ?? options.messages)),
        search: vi.fn(async () => options.searchResults ?? []),
        append: vi.fn(),
        update: vi.fn(async (input: IpcRequest<'messages:update'>) => ({
          ...(options.messages?.find((candidate) => candidate.id === input.id) ??
            message({ id: input.id, sessionId: input.sessionId })),
          content: input.content,
          updatedAt: '2026-05-18T08:00:00.000Z',
        })),
        delete: vi.fn(async (input: IpcRequest<'messages:delete'>) => input),
        deleteAfter: vi.fn(),
      },
      messageTraces: {
        get: vi.fn(async () => options.messageTrace ?? null),
      },
      chatRuntime: {
        getContextState: vi.fn(async () => options.contextState ?? chatContextState()),
        onStreamEvent: vi.fn((listener: (event: ChatStreamEvent) => void) => {
          listeners.add(listener);

          return () => listeners.delete(listener);
        }),
        regenerateAssistantMessage: vi.fn(async () => defaultSendResult()),
        rollbackToMessage: vi.fn(async () => defaultSendResult()),
        sendMessage: vi.fn(options.sendMessage ?? (async () => defaultSendResult())),
      },
      files: {
        listProjectFiles: vi.fn(async () => []),
        selectAndRegister: vi.fn(async () => ({ cancelled: false, files: [], rejected: [] })),
      },
      memory: {
        listProjectMemory: vi.fn(async () => options.projectMemory ?? []),
        listCandidates: vi.fn(async () => []),
        listEvents: vi.fn(async () => []),
        createManual: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
        approveCandidate: vi.fn(),
        rejectCandidate: vi.fn(),
        extractCandidates: vi.fn(),
      },
      jobs: {
        create: vi.fn(),
        update: vi.fn(),
        listActive: vi.fn(async () => []),
      },
      models: {
        getProviderSelections: vi.fn(async (input: { readonly providerId: string }) => ({
          defaultChatModelId: chatModel.id,
          defaultEmbeddingModelId: embeddingModel.id,
          defaultRerankerModelId: rerankerModel.id,
          providerId: input.providerId,
          selectedModels: [
            ...(options.providerModels ?? [chatModel, embeddingModel, rerankerModel]),
          ],
        })),
      },
      // ProjectSettingsOverlay безусловно грузит модели соавтора (copilotRowsQuery) — заглушка
      // нужна, даже если этот экран не открывает вкладку «Модель» соавтора.
      projectAiChats: {
        listSettings: vi.fn(async () => []),
      },
      projects: {
        delete: vi.fn(async (input: IpcRequest<'projects:delete'>) => ({ id: input.id })),
        get: vi.fn(async () => options.project ?? project()),
        getConfiguration: vi.fn(async () => options.configuration ?? projectConfiguration()),
        updateDetails: vi.fn(async (input: IpcRequest<'projects:updateDetails'>) => ({
          ...(options.project ?? project()),
          ...input,
          updatedAt: '2026-05-18T08:00:00.000Z',
        })),
        updateConfiguration: vi.fn(
          async (input: IpcRequest<'projects:updateConfiguration'>) => input,
        ),
      },
      sessions: {
        create: vi.fn(),
        delete: vi.fn(),
        get: vi.fn(async () => currentSession),
        list: vi.fn(async () => [currentSession]),
        update: vi.fn(async (input: IpcRequest<'sessions:update'>) => {
          currentSession = {
            ...currentSession,
            ...(input.settings === undefined
              ? {}
              : {
                  settings: {
                    ...(isJsonObject(currentSession.settings) ? currentSession.settings : {}),
                    ...input.settings,
                  },
                }),
            ...(input.status === undefined ? {} : { status: input.status }),
            ...(input.title === undefined ? {} : { title: input.title }),
            updatedAt: '2026-05-18T08:00:00.000Z',
          };

          return currentSession;
        }),
      },
      providers: {
        list: vi.fn(async () => [...(options.providers ?? [providerOne, disabledProvider])]),
        listModels: vi.fn(async () => [
          ...(options.providerModels ?? [chatModel, embeddingModel, rerankerModel]),
        ]),
      },
    } satisfies Partial<ElectronBridge>,
  });
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function defaultSendResult(): SendResult {
  return {
    runId: 'run-1',
    userMessage: message({
      id: 'message-user-new',
      role: 'user',
      content: 'Новый вопрос',
      orderIndex: 1,
    }),
    assistantMessage: message({
      id: 'message-assistant-new',
      role: 'assistant',
      status: 'complete',
      content: 'Готовый ответ',
      orderIndex: 2,
    }),
  };
}

describe('ChatScreen', () => {
  beforeEach(() => {
    useUiStore.getState().resetUiState();
    useChatUiStore.getState().resetChatUiState();
    installInfinityMock({ messages: [] });
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn(),
      },
    });
  });

  it('loads persisted messages on mount and renders them', async () => {
    installInfinityMock({
      messages: [
        message({ id: 'message-1', role: 'user', content: 'Сохраненный вопрос', orderIndex: 1 }),
        message({
          id: 'message-2',
          role: 'assistant',
          content: 'Сохраненный ответ',
          orderIndex: 2,
        }),
      ],
    });

    renderChat();

    expect(await screen.findByText('Сохраненный вопрос')).toBeInTheDocument();
    expect(screen.getByText('Сохраненный ответ')).toBeInTheDocument();
    expect(window.infinity.messages.listPage).toHaveBeenCalledWith({
      sessionId: 'session-1',
      limit: 50,
    });
  });

  it('treats refetched backend history as canonical and removes stale cached rows', async () => {
    let backendMessages: readonly ChatMessage[] = [
      message({
        id: 'message-stale',
        role: 'user',
        content: 'Устаревший локальный ряд',
        orderIndex: 1,
      }),
      message({
        id: 'message-keep',
        role: 'assistant',
        content: 'Актуальный ответ',
        orderIndex: 2,
      }),
    ];
    installInfinityMock({ messages: [] });
    vi.mocked(window.infinity.messages.listPage).mockImplementation(async () => ({
      messages: [...backendMessages],
      pageInfo: {
        oldestOrderIndex: backendMessages[0]?.orderIndex ?? null,
        newestOrderIndex: backendMessages.at(-1)?.orderIndex ?? null,
        hasMoreBefore: false,
        hasMoreAfter: false,
      },
    }));
    const queryClient = createInfinityQueryClient();

    renderChatWithClient(queryClient);

    expect(await screen.findByText('Устаревший локальный ряд')).toBeInTheDocument();
    expect(screen.getByText('Актуальный ответ')).toBeInTheDocument();

    backendMessages = [
      message({
        id: 'message-keep',
        role: 'assistant',
        content: 'Актуальный ответ обновлен',
        orderIndex: 1,
      }),
    ];

    await queryClient.refetchQueries({
      queryKey: chatQueryKeys.sessionMessagePages('session-1'),
    });

    await waitFor(() => {
      expect(screen.queryByText('Устаревший локальный ряд')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Актуальный ответ обновлен')).toBeInTheDocument();
  });

  it('lets canonical backend history replace a stale active streaming row with the same id', async () => {
    const queryClient = createInfinityQueryClient();
    const queryKey = chatQueryKeys.sessionMessagePages('session-1');
    installInfinityMock({
      messages: [
        message({
          id: 'message-x',
          role: 'assistant',
          status: 'complete',
          content: 'Канонический ответ',
          orderIndex: 1,
        }),
      ],
    });
    queryClient.setQueryData<MessagePagesData>(
      queryKey,
      seedMessageWindow({
        messages: [
          message({
            id: 'message-x',
            role: 'assistant',
            status: 'streaming',
            content: 'Устаревший streaming ответ',
            orderIndex: 1,
          }),
        ],
        pageInfo: {
          oldestOrderIndex: 1,
          newestOrderIndex: 1,
          hasMoreBefore: false,
          hasMoreAfter: false,
        },
      }),
    );
    useChatUiStore.getState().markMessageStreaming('session-1', 'message-x');

    renderChatWithClient(queryClient);

    expect(await screen.findByText('Устаревший streaming ответ')).toBeInTheDocument();

    await queryClient.refetchQueries({ queryKey });

    expect(await screen.findByText('Канонический ответ')).toBeInTheDocument();
    expect(screen.queryByText('Устаревший streaming ответ')).not.toBeInTheDocument();
    expect(screen.queryByText('AI пишет...')).not.toBeInTheDocument();
  });

  it('clears runtime errors when the active project or session scope changes', async () => {
    installInfinityMock({ messages: [] });
    const queryClient = createInfinityQueryClient();
    const view = renderChatWithClientAndScope({ queryClient });

    emit({
      type: 'failed',
      runId: 'run-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: null,
      error: {
        code: 'internal',
        message: 'Текущая сессия упала',
      },
    });

    expect(await screen.findByText('Текущая сессия упала')).toBeInTheDocument();

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <ChatScreen projectId="project-1" sessionId="session-2" />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Начните разговор')).toBeInTheDocument();
    expect(screen.queryByText('Текущая сессия упала')).not.toBeInTheDocument();
  });

  it('refetches context after normal send provider failure mutates history', async () => {
    installInfinityMock({
      sendMessage: async () => {
        emit({
          type: 'started',
          runId: 'run-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          userMessage: message({
            id: 'message-user-new',
            role: 'user',
            content: 'Новый вопрос',
            orderIndex: 1,
          }),
          assistantMessage: message({
            id: 'message-assistant-new',
            role: 'assistant',
            status: 'streaming',
            content: '',
            orderIndex: 2,
          }),
        });
        emit({
          type: 'failed',
          runId: 'run-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          assistantMessageId: 'message-assistant-new',
          error: {
            code: 'provider_error',
            message: 'Провайдер не ответил',
          },
        });

        throw new Error('provider failed');
      },
    });

    renderChat();

    const composer = screen.getByLabelText('Напишите сообщение...');
    await screen.findByRole('button', { name: /Контекст сессии:/i });
    vi.mocked(window.infinity.chatRuntime.getContextState).mockClear();

    fireEvent.change(composer, { target: { value: 'Новый вопрос' } });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    expect(await screen.findByText('Новый вопрос')).toBeInTheDocument();
    await waitFor(() => {
      expect(window.infinity.chatRuntime.sendMessage).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
        content: 'Новый вопрос',
      });
    });
    await waitFor(() => {
      expect(window.infinity.chatRuntime.getContextState).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
      });
    });
  });

  it('sends composer draft, merges stream events, clears draft, and ignores other scopes', async () => {
    installInfinityMock({
      sendMessage: async () => {
        emit({
          type: 'started',
          runId: 'run-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          userMessage: message({
            id: 'message-user-new',
            role: 'user',
            content: 'Новый вопрос',
            orderIndex: 1,
          }),
          assistantMessage: message({
            id: 'message-assistant-new',
            role: 'assistant',
            status: 'streaming',
            content: '',
            orderIndex: 2,
          }),
        });
        emit({
          type: 'delta',
          runId: 'run-other',
          projectId: 'project-other',
          sessionId: 'session-1',
          assistantMessageId: 'message-other',
          delta: 'Чужой ответ',
          content: 'Чужой ответ',
        });
        emit({
          type: 'delta',
          runId: 'run-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          assistantMessageId: 'message-assistant-new',
          delta: 'Почти',
          content: 'Почти',
        });
        emit({
          type: 'completed',
          runId: 'run-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          assistantMessage: message({
            id: 'message-assistant-new',
            role: 'assistant',
            status: 'complete',
            content: 'Полный ответ',
            orderIndex: 2,
          }),
        });

        return {
          runId: 'run-1',
          userMessage: message({
            id: 'message-user-new',
            role: 'user',
            content: 'Новый вопрос',
            orderIndex: 1,
          }),
          assistantMessage: message({
            id: 'message-assistant-new',
            role: 'assistant',
            status: 'complete',
            content: 'Полный ответ',
            orderIndex: 2,
          }),
        };
      },
    });

    renderChat();

    const composer = screen.getByLabelText('Напишите сообщение...');
    await screen.findByRole('button', { name: /Контекст сессии:/i });
    vi.mocked(window.infinity.chatRuntime.getContextState).mockClear();

    fireEvent.change(composer, { target: { value: '  Новый вопрос  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(window.infinity.chatRuntime.sendMessage).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
        content: 'Новый вопрос',
      });
    });

    expect(composer).toHaveValue('');
    expect(await screen.findByText('Новый вопрос')).toBeInTheDocument();
    expect(await screen.findByText('Полный ответ')).toBeInTheDocument();
    expect(screen.getAllByText('Новый вопрос')).toHaveLength(1);
    expect(screen.getAllByText('Полный ответ')).toHaveLength(1);
    expect(screen.queryByText('Чужой ответ')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(window.infinity.chatRuntime.getContextState).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
      });
    });
  });

  it('shows the effective model near send and saves session model selection only to the session', async () => {
    installInfinityMock({
      providerModels: [
        chatModel,
        {
          ...chatModel,
          id: 'chat-model-2',
          displayName: 'Second Chat',
          providerModelId: 'second-chat',
        },
      ],
    });

    renderChat();

    expect(
      await screen.findByRole('button', { name: /Текущая модель: Local Chat/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Текущая модель: Local Chat/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Модель сессии' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Second Chat' }));

    await waitFor(() => {
      expect(window.infinity.sessions.update).toHaveBeenCalledWith({
        id: 'session-1',
        settings: {
          model: { chatModelId: 'chat-model-2' },
        },
      });
    });
    expect(window.infinity.projects.updateConfiguration).not.toHaveBeenCalled();
  });

  it('opens context usage with tokenizer and preview debug details', async () => {
    installInfinityMock({
      contextState: chatContextState({
        tokenizer: {
          source: 'exact',
          profile: {
            kind: 'hf',
            tokenizerId: 'Qwen/Qwen3-8B',
            localOnly: true,
            trustRemoteCode: false,
            chatTemplate: 'auto',
          },
          tokenizer: {
            id: 'Qwen/Qwen3-8B',
            family: 'hf',
            version: 'main',
          },
        },
        preview: {
          totalInputTokens: 250,
          source: 'exact',
          segments: [
            {
              id: 'recentMessages',
              label: 'Сообщения',
              tokenCountBefore: 300,
              tokenCountAfter: 250,
              budget: 54400,
              source: 'exact',
              included: true,
            },
          ],
          decisions: [
            {
              segmentId: 'recentMessages',
              action: 'trim',
              reason: 'reservation budget',
            },
          ],
        },
        lastRun: null,
      }),
    });

    renderChat();

    fireEvent.click(await screen.findByRole('button', { name: /Контекст сессии:/i }));

    const dialog = await screen.findByRole('dialog', { name: 'Контекст сессии' });

    expect(within(dialog).getByText('Local Chat')).toBeInTheDocument();
    expect(within(dialog).getByText('Токенайзер')).toBeInTheDocument();
    expect(within(dialog).getByText('Qwen/Qwen3-8B')).toBeInTheDocument();
    expect(within(dialog).getAllByText('exact')).not.toHaveLength(0);
    expect(within(dialog).getAllByText('Сообщения')).not.toHaveLength(0);
    expect(within(dialog).getByText('До: 300')).toBeInTheDocument();
    expect(within(dialog).getByText('После: 250')).toBeInTheDocument();
    expect(within(dialog).getByText('reservation budget')).toBeInTheDocument();
    expect(within(dialog).queryByText('Последний run')).not.toBeInTheDocument();
  });

  it('shows the last context run section only when it is available', async () => {
    installInfinityMock({
      contextState: chatContextState({
        lastRun: {
          totalInputTokens: 400,
          source: 'estimatedFallback',
          segments: [
            {
              id: 'summary',
              label: 'Summary',
              tokenCountBefore: 420,
              tokenCountAfter: 400,
              budget: 1000,
              source: 'estimatedFallback',
              included: true,
            },
          ],
          decisions: [
            {
              segmentId: 'summary',
              action: 'include',
              reason: 'last run replay',
            },
          ],
        },
      }),
    });

    renderChat();

    fireEvent.click(await screen.findByRole('button', { name: /Контекст сессии:/i }));

    const dialog = await screen.findByRole('dialog', { name: 'Контекст сессии' });

    expect(within(dialog).getByText('Последний run')).toBeInTheDocument();
    expect(within(dialog).getByText('last run replay')).toBeInTheDocument();
  });

  it('keeps repeated report segment ids stable and localizes missing token counts', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    installInfinityMock({
      contextState: chatContextState({
        preview: {
          totalInputTokens: 250,
          source: 'exact',
          segments: [
            {
              id: 'recentMessages',
              label: 'Сообщения до подсчета',
              budget: 54400,
              source: 'exact',
              included: true,
            },
            {
              id: 'recentMessages',
              label: 'Сообщения после trim',
              tokenCountBefore: 300,
              tokenCountAfter: 250,
              budget: 54400,
              source: 'exact',
              included: true,
            },
          ],
          decisions: [
            {
              segmentId: 'recentMessages',
              action: 'trim',
              reason: 'duplicate segment ids are expected',
            },
          ],
        },
      }),
    });

    try {
      renderChat();

      fireEvent.click(await screen.findByRole('button', { name: /Контекст сессии:/i }));

      const dialog = await screen.findByRole('dialog', { name: 'Контекст сессии' });

      expect(within(dialog).getByText('До: Нет данных')).toBeInTheDocument();
      expect(within(dialog).getByText('После: Нет данных')).toBeInTheDocument();
      expect(within(dialog).queryByText(/n\/a/i)).not.toBeInTheDocument();
      expect(
        consoleError.mock.calls.some((call) =>
          call.some((part) => String(part).includes('Encountered two children with the same key')),
        ),
      ).toBe(false);
    } finally {
      consoleError.mockRestore();
    }
  });

  it('renders composer affordances and opens the files overlay', async () => {
    renderChat();

    expect(screen.getByRole('button', { name: 'Прикрепить' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Макросы' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Подсказки' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Отправить' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Прикрепить' }));

    expect(await screen.findByRole('dialog', { name: 'Файлы проекта' })).toBeInTheDocument();
    expect(window.infinity.files.listProjectFiles).toHaveBeenCalledWith({
      projectId: 'project-1',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Макросы' }));
    fireEvent.click(screen.getByRole('button', { name: 'Подсказки' }));

    expect(screen.getByText('Макросы появятся в расширенном режиме.')).toBeInTheDocument();
    expect(screen.getByText('Подсказки появятся после настройки сценариев.')).toBeInTheDocument();
  });

  it('shows a project return button when project navigation is available', () => {
    const onBackToProject = vi.fn();

    renderChatWithProjectBack(onBackToProject);

    fireEvent.click(screen.getByRole('button', { name: 'Вернуться к проекту' }));

    expect(onBackToProject).toHaveBeenCalledTimes(1);
  });

  it('edits the current session system prompt from the chat screen', async () => {
    installInfinityMock({
      session: chatSession({
        settings: {
          prompts: {
            systemPrompt: 'Старый промпт сессии.',
          },
        },
      }),
    });

    renderChat();

    fireEvent.click(screen.getByRole('button', { name: 'Редактировать промпт сессии' }));

    const dialog = await screen.findByRole('dialog', { name: 'Системный промпт сессии' });
    const editor = await within(dialog).findByRole('textbox', {
      name: 'Markdown системного промпта сессии',
    });

    expect(editor).toHaveValue('Старый промпт сессии.');

    vi.mocked(window.infinity.chatRuntime.getContextState).mockClear();
    fireEvent.change(editor, { target: { value: '# Новый промпт\nОтвечай в рамках сессии.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Применить' }));

    await waitFor(() => {
      expect(window.infinity.sessions.update).toHaveBeenCalledWith({
        id: 'session-1',
        settings: {
          prompts: {
            systemPrompt: '# Новый промпт\nОтвечай в рамках сессии.',
          },
        },
      });
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Системный промпт сессии' }),
      ).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(window.infinity.chatRuntime.getContextState).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
      });
    });
  });

  it('opens global memory overlay state from the compact toolbar button without local rendering', async () => {
    renderChat();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть память' }));

    expect(useUiStore.getState().activeOverlay).toBe('memory');
    expect(screen.queryByRole('complementary', { name: 'Память проекта' })).not.toBeInTheDocument();
    expect(window.infinity.memory.listProjectMemory).not.toHaveBeenCalled();
  });

  it('opens project settings from the compact toolbar and loads project configuration basics', async () => {
    renderChat();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть настройки проекта' }));

    expect(await screen.findByRole('dialog', { name: 'Настройки проекта' })).toBeInTheDocument();
    expect(window.infinity.projects.getConfiguration).toHaveBeenCalledWith({
      projectId: 'project-1',
    });
    expect(window.infinity.projects.get).toHaveBeenCalledWith({ id: 'project-1' });
    expect(screen.getByRole('tab', { name: 'Общее' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('textbox', { name: 'Название проекта' })).toHaveValue(
      'Личный ассистент',
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Провайдер' }));

    expect(await screen.findByRole('combobox', { name: 'Провайдер проекта' })).toHaveValue(
      'provider-1',
    );
    expect(screen.getByRole('option', { name: 'LM Studio' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Disabled Provider' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Память' }));

    expect(window.infinity.memory.listProjectMemory).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: 'Память включена' })).toBeChecked();
    expect(
      screen.getByText(
        'Настройка определяет, какие типы памяти проект добавляет в контекст ответа. Сами записи создаются и редактируются в панели памяти.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('group', { name: 'Типы памяти, используемые проектом' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Факт' })).toBeChecked();
    expect(screen.queryByText('Записи памяти')).not.toBeInTheDocument();
  });

  it('deletes the current project from chat settings through the route-level navigation callback', async () => {
    const onProjectDeleted = vi.fn();

    renderChatWithProjectDeleted(onProjectDeleted);

    fireEvent.click(screen.getByRole('button', { name: 'Открыть настройки проекта' }));

    const settingsDialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });
    fireEvent.click(await within(settingsDialog).findByRole('button', { name: 'Удалить проект' }));

    const confirmDialog = await screen.findByRole('dialog', { name: 'Удалить проект?' });

    expect(screen.getAllByRole('dialog')).toHaveLength(1);

    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(window.infinity.projects.delete).toHaveBeenCalledWith({ id: 'project-1' });
    });
    await waitFor(() => {
      expect(onProjectDeleted).toHaveBeenCalledTimes(1);
    });
    expect(useUiStore.getState().activeOverlay).toBeNull();
  });

  it('saves project memory type filters without discarding selected memory records', async () => {
    renderChat();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть настройки проекта' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Память' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Факт' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Правило' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить настройки проекта' }));

    await waitFor(() => {
      expect(window.infinity.projects.updateConfiguration).toHaveBeenCalledWith(
        expect.objectContaining({
          memory: {
            enabled: true,
            scopes: ['user', 'project', 'session', 'file'],
            selectedMemoryIds: ['memory-1'],
            types: ['rule'],
          },
        }),
      );
    });
  });

  it('does not expose project prompt editing from the chat settings shortcut', async () => {
    renderChat();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть настройки проекта' }));

    const dialog = await screen.findByRole('dialog', { name: 'Настройки проекта' });

    expect(within(dialog).queryByRole('tab', { name: 'Промпты' })).not.toBeInTheDocument();
  });

  it('saves project model selections from already added provider models only', async () => {
    renderChat();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть настройки проекта' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Модель' }));

    expect(await screen.findByRole('combobox', { name: 'Chat-модель проекта' })).toHaveValue(
      'chat-model-1',
    );
    expect(screen.getByRole('combobox', { name: 'Embedding-модель проекта' })).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Reranker-модель проекта' })).toHaveValue('');
    fireEvent.change(screen.getByRole('combobox', { name: 'Embedding-модель проекта' }), {
      target: { value: 'embedding-model-1' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Reranker-модель проекта' }), {
      target: { value: 'reranker-model-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить настройки проекта' }));

    await waitFor(() => {
      expect(window.infinity.projects.updateConfiguration).toHaveBeenCalledWith(
        expect.objectContaining({
          chatModelId: 'chat-model-1',
          embeddingModelId: 'embedding-model-1',
          rerankerModelId: 'reranker-model-1',
        }),
      );
    });
    expect(screen.queryByRole('button', { name: 'Добавить модель' })).not.toBeInTheDocument();
  });

  it('keeps composer input full-width above the action row', () => {
    expect(chatScreenCss).toMatch(
      /grid-template-areas:\s*["']input input["']\s*["']actions send["'];/,
    );
    expect(chatScreenCss).toMatch(/\.composerInput\s*{[^}]*grid-area:\s*input;/s);
    expect(chatScreenCss).toMatch(/\.composerLeadingActions\s*{[^}]*grid-area:\s*actions;/s);
    expect(chatScreenCss).toMatch(/\.composerTrailingActions\s*{[^}]*grid-area:\s*send;/s);
  });

  it('keeps long message history scrollable without pushing composer off-screen', () => {
    const screenRule = chatScreenCss.match(/\.screen\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const messageListRule =
      chatScreenCss.match(/\.messageList\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const messageStackRule =
      chatScreenCss.match(/\.virtualMessageStack\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const composerFormRule =
      chatScreenCss.match(/\.composerForm\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';

    expect(screenRule).toMatch(/(?:^|\n)\s*height:\s*100%;/);
    expect(screenRule).toMatch(/(?:^|\n)\s*width:\s*100%;/);
    expect(screenRule).toMatch(/(?:^|\n)\s*min-height:\s*0;/);
    expect(screenRule).toMatch(/(?:^|\n)\s*overflow:\s*hidden;/);
    expect(screenRule).toMatch(/(?:^|\n)\s*padding:\s*0;/);
    expect(messageListRule).toMatch(/(?:^|\n)\s*display:\s*flex;/);
    expect(messageListRule).toMatch(/(?:^|\n)\s*flex-direction:\s*column;/);
    expect(messageListRule).toMatch(/(?:^|\n)\s*align-items:\s*center;/);
    expect(messageListRule).toMatch(/(?:^|\n)\s*width:\s*100%;/);
    expect(messageListRule).toMatch(/(?:^|\n)\s*min-height:\s*0;/);
    expect(messageListRule).toMatch(/(?:^|\n)\s*overflow-y:\s*auto;/);
    expect(messageListRule).toMatch(
      /(?:^|\n)\s*padding:\s*78px 0 calc\(var\(--composer-underlap\) \+ 30px\);/,
    );
    expect(messageStackRule).toMatch(/(?:^|\n)\s*display:\s*grid;/);
    expect(messageStackRule).toMatch(/(?:^|\n)\s*width:\s*var\(--chat-surface-width\);/);
    expect(messageStackRule).toMatch(/(?:^|\n)\s*margin-top:\s*auto;/);
    expect(chatScreenCss).toMatch(
      /\.virtualMessageStack\s*>\s*\.virtualMessageRow:last-child\s*{[^}]*padding-bottom:\s*100px;/s,
    );
    expect(composerFormRule).toMatch(/(?:^|\n)\s*align-self:\s*end;/);
  });

  it('uses the same half-width chat surface rule for history and composer', () => {
    const chatSurfaceWidthRule =
      chatScreenCss.match(/--chat-surface-width:\s*(?<value>[^;]+);/)?.groups?.value.trim() ?? '';
    const messageListRule =
      chatScreenCss.match(/\.messageList\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const messageStackRule =
      chatScreenCss.match(/\.messageStack\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const virtualMessageStackRule =
      chatScreenCss.match(/\.virtualMessageStack\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const inlineMessageStatusRule =
      chatScreenCss.match(/\.inlineMessageStatus\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const emptyStateRule =
      chatScreenCss.match(/\.emptyState,\s*\.quietState\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const composerFormRule =
      chatScreenCss.match(/\.composerForm\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';

    expect(chatSurfaceWidthRule).toContain('50%');
    expect(messageListRule).toMatch(
      /(?:^|\n)\s*padding:\s*78px 0 calc\(var\(--composer-underlap\) \+ 30px\);/,
    );
    expect(messageListRule).not.toMatch(/padding(?:-left|-right)?:\s*24px;/);
    for (const rule of [
      messageStackRule,
      virtualMessageStackRule,
      inlineMessageStatusRule,
      emptyStateRule,
      composerFormRule,
    ]) {
      expect(rule).toMatch(/(?:^|\n)\s*width:\s*var\(--chat-surface-width\);/);
    }
  });

  it('lets the message history tuck under the composer by a composer underlap token', () => {
    const messageListRule =
      chatScreenCss.match(/\.messageList\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const composerFormRule =
      chatScreenCss.match(/\.composerForm\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';

    expect(chatScreenCss).toMatch(/--composer-underlap:\s*[^;]+;/);
    expect(messageListRule).toMatch(/padding:[^;]*var\(--composer-underlap\)/);
    expect(composerFormRule).toMatch(/(?:^|\n)\s*z-index:\s*[1-9]\d*;/);
    expect(composerFormRule).toMatch(
      /(?:^|\n)\s*margin-top:\s*calc\(var\(--composer-underlap\)\s*\*\s*-1\);/,
    );
    expect(composerFormRule).toMatch(/(?:^|\n)\s*margin-left:\s*-5px;/);
  });

  it('keeps the composer surface opaque while history tucks underneath', () => {
    const composerSurfaceRule =
      chatScreenCss.match(/\.composerSurface\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';

    expect(composerSurfaceRule).toMatch(/(?:^|\n)\s*background:\s*var\(--color-surface\);/);
  });

  it('right-aligns user messages and uses a distinct non-blue user dot color', async () => {
    installInfinityMock({
      messages: [
        message({ id: 'message-1', role: 'user', content: 'Справа', orderIndex: 1 }),
        message({
          id: 'message-2',
          role: 'assistant',
          content: 'Слева',
          orderIndex: 2,
        }),
      ],
    });
    const messageUserRule =
      chatScreenCss.match(/\.messageUser\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const userHeaderRule =
      chatScreenCss.match(/\.messageUser\s+\.messageHeader\s*{(?<body>[^}]*)}/s)?.groups?.body ??
      '';
    const userContentRule =
      chatScreenCss.match(/\.messageUser\s+\.messageContent\s*{(?<body>[^}]*)}/s)?.groups?.body ??
      '';
    const messageAssistantRule =
      chatScreenCss.match(/\.messageAssistant\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const userDotRule = chatScreenCss.match(/\.userDot\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const assistantDotRule =
      chatScreenCss.match(/\.assistantDot\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';

    renderChat();

    const rows = await screen.findAllByRole('article');
    expect(rows[0]?.className).toContain('messageUser');
    expect(rows[1]?.className).toContain('messageAssistant');
    expect(messageUserRule).toMatch(/(?:^|\n)\s*justify-items:\s*end;/);
    expect(userHeaderRule).toMatch(/(?:^|\n)\s*justify-self:\s*end;/);
    expect(userHeaderRule).toMatch(/(?:^|\n)\s*text-align:\s*right;/);
    expect(userContentRule).toMatch(/(?:^|\n)\s*text-align:\s*right;/);
    expect(messageAssistantRule).toMatch(/(?:^|\n)\s*justify-items:\s*start;/);
    expect(userDotRule).toMatch(/background:\s*var\(--color-warning\);/);
    expect(userDotRule).not.toEqual(assistantDotRule);
  });

  it('renders a virtualized history viewport', async () => {
    installInfinityMock({
      messages: Array.from({ length: 100 }, (_, index) =>
        message({
          id: `message-${index}`,
          orderIndex: index,
          content: `Сообщение ${index}`,
        }),
      ),
    });

    renderChat();

    expect(await screen.findByTestId('virtualized-message-list')).toBeInTheDocument();
    expect(screen.getByTestId('virtualized-message-spacer')).toBeInTheDocument();
  });

  it('keeps the history pinned to the bottom when a new stream message arrives', async () => {
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: scrollTo,
    });
    installInfinityMock({
      messages: Array.from({ length: 12 }, (_, index) =>
        message({
          id: `message-${index}`,
          orderIndex: index,
          content: `Сообщение ${index}`,
        }),
      ),
    });

    renderChat();

    await waitFor(() => {
      expect(getMaxScrollTop(scrollTo)).toBeGreaterThan(0);
    });
    scrollTo.mockClear();

    emit({
      type: 'started',
      runId: 'run-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      userMessage: message({
        id: 'message-user-new',
        role: 'user',
        content: 'Новый вопрос',
        orderIndex: 12,
      }),
      assistantMessage: message({
        id: 'message-assistant-new',
        role: 'assistant',
        status: 'streaming',
        content: '',
        orderIndex: 13,
      }),
    });

    await waitFor(() => {
      expect(scrollTo).toHaveBeenCalled();
    });
  });

  it('opens message search with Ctrl+F and jumps to a result window', async () => {
    const targetMessage = message({
      id: 'message-target',
      role: 'assistant',
      content: 'Лунный ответ',
      orderIndex: 42,
    });
    installInfinityMock({
      aroundMessages: [
        message({ id: 'message-before', content: 'До результата', orderIndex: 41 }),
        targetMessage,
      ],
      searchResults: [
        {
          message: targetMessage,
          rank: -1,
          snippet: 'Нашли \u0002лунный\u0003 ответ',
          contextBefore: [],
          contextAfter: [],
        },
      ],
    });

    renderChat();

    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    fireEvent.change(await screen.findByLabelText('Поисковый запрос'), {
      target: { value: 'лунный' },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Перейти к сообщению/i }));

    await waitFor(() => {
      expect(window.infinity.messages.getAround).toHaveBeenCalledWith({
        messageId: 'message-target',
        beforeLimit: 40,
        afterLimit: 20,
      });
    });

    expect(await screen.findByText('Лунный ответ')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Поиск по сообщениям' })).not.toBeInTheDocument();
  });

  it('does not seed the current chat cache from a routed message window in another session', async () => {
    const queryClient = createInfinityQueryClient();
    queryClient.setQueryData<MessagePagesData>(
      chatQueryKeys.sessionMessagePages('session-1'),
      seedMessageWindow({
        messages: [
          message({
            id: 'message-current',
            content: 'Сообщение текущей сессии',
          }),
        ],
        pageInfo: {
          oldestOrderIndex: 0,
          newestOrderIndex: 0,
          hasMoreBefore: false,
          hasMoreAfter: false,
        },
      }),
    );
    installInfinityMock({
      aroundMessages: [
        message({
          id: 'message-stale',
          projectId: 'project-1',
          sessionId: 'session-other',
          content: 'Сообщение из другой сессии',
        }),
      ],
      messages: [
        message({
          id: 'message-current',
          content: 'Сообщение текущей сессии',
        }),
      ],
    });

    render(
      <QueryClientProvider client={queryClient}>
        <ChatScreen
          highlightedMessageId="message-stale"
          projectId="project-1"
          sessionId="session-1"
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(window.infinity.messages.getAround).toHaveBeenCalledWith({
        messageId: 'message-stale',
        beforeLimit: 40,
        afterLimit: 20,
      });
    });

    expect(await screen.findByText('Сообщение текущей сессии')).toBeInTheDocument();
    expect(screen.queryByText('Сообщение из другой сессии')).not.toBeInTheDocument();
  });

  it('navigates to another session for project-scope search results outside the current session', async () => {
    const navigateToSessionMessage = vi.fn();
    const targetMessage = message({
      id: 'message-other-session',
      role: 'assistant',
      sessionId: 'session-2',
      content: 'Ответ из другой сессии',
      orderIndex: 7,
    });
    installInfinityMock({
      searchResults: [
        {
          message: targetMessage,
          rank: -1,
          snippet: 'Нашли \u0002ответ\u0003 в другой сессии',
          contextBefore: [],
          contextAfter: [],
        },
      ],
    });

    renderChatWithSessionNavigation(navigateToSessionMessage);

    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    fireEvent.click(await screen.findByRole('tab', { name: 'Проект' }));
    fireEvent.change(screen.getByLabelText('Поисковый запрос'), {
      target: { value: 'ответ' },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Перейти к сообщению/i }));

    await waitFor(() => {
      expect(navigateToSessionMessage).toHaveBeenCalledWith('message-other-session', 'session-2');
    });
    expect(window.infinity.messages.getAround).not.toHaveBeenCalled();
  });

  it('uses a subtle transparent scrollbar for the chat history viewport', () => {
    const messageListRule =
      chatScreenCss.match(/\.messageList\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const scrollbarThumbRule =
      chatScreenCss.match(/\.messageList::-webkit-scrollbar-thumb\s*{(?<body>[^}]*)}/s)?.groups
        ?.body ?? '';

    expect(messageListRule).toMatch(/(?:^|\n)\s*scrollbar-width:\s*thin;/);
    expect(messageListRule).toMatch(/(?:^|\n)\s*scrollbar-color:[^;]*transparent;/);
    expect(chatScreenCss).toMatch(/\.messageList::-webkit-scrollbar\s*{[^}]*width:\s*12px;/s);
    expect(chatScreenCss).toMatch(
      /\.messageList::-webkit-scrollbar-track\s*{[^}]*background:\s*transparent;/s,
    );
    expect(scrollbarThumbRule).toMatch(/(?:^|\n)\s*background-color:\s*color-mix\(/);
    expect(scrollbarThumbRule).toMatch(/transparent\);/);
    expect(scrollbarThumbRule).toMatch(/(?:^|\n)\s*background-clip:\s*content-box;/);
  });

  it('renders focusable message rows with copy action and no feedback actions', async () => {
    installInfinityMock({
      messages: [
        message({ id: 'message-1', role: 'user', content: 'Скопируй меня', orderIndex: 1 }),
        message({
          id: 'message-2',
          role: 'assistant',
          content: 'Ответ с фидбеком',
          orderIndex: 2,
        }),
      ],
    });

    renderChat();

    const rows = await screen.findAllByRole('article');
    expect(rows[0]).toHaveAttribute('tabindex', '0');
    const copyButton = within(rows[0] as HTMLElement).getByRole('button', {
      name: 'Скопировать сообщение',
    });

    expect(copyButton).toBeInTheDocument();
    fireEvent.click(copyButton);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Скопируй меня');

    expect(
      within(rows[1] as HTMLElement).getByRole('button', { name: 'Скопировать сообщение' }),
    ).toBeInTheDocument();
    expect(
      within(rows[1] as HTMLElement).queryByRole('button', { name: 'Ответ помог' }),
    ).not.toBeInTheDocument();
    expect(
      within(rows[1] as HTMLElement).queryByRole('button', { name: 'Ответ не помог' }),
    ).not.toBeInTheDocument();
  });

  it('shows the dev trace action before copy for assistant messages', async () => {
    installInfinityMock({
      messages: [
        message({ id: 'message-user-1', role: 'user', content: 'Вопрос', orderIndex: 1 }),
        message({
          id: 'message-assistant-1',
          role: 'assistant',
          content: 'Ответ',
          orderIndex: 2,
        }),
      ],
    });

    renderChat();

    const rows = await screen.findAllByRole('article');
    const assistantButtons = within(rows[1] as HTMLElement)
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));

    expect(assistantButtons.slice(0, 2)).toEqual(['Открыть трейс ответа', 'Скопировать сообщение']);
  });

  it('does not show the trace action for user messages', async () => {
    installInfinityMock({
      messages: [message({ id: 'message-user-1', role: 'user', content: 'Вопрос' })],
    });

    renderChat();

    const userRow = (await screen.findAllByRole('article'))[0] as HTMLElement;

    expect(
      within(userRow).queryByRole('button', { name: 'Открыть трейс ответа' }),
    ).not.toBeInTheDocument();
  });

  it('opens the trace modal and shows empty state when trace data is absent', async () => {
    installInfinityMock({
      messageTrace: null,
      messages: [
        message({
          id: 'message-assistant-empty-trace',
          role: 'assistant',
          content: 'Ответ без трейса',
        }),
      ],
    });

    renderChat();

    const row = (await screen.findAllByRole('article'))[0] as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Открыть трейс ответа' }));

    const dialog = await screen.findByRole('dialog', { name: 'Трейс ответа' });

    expect(await within(dialog).findByText('Данных нет')).toBeInTheDocument();
    expect(window.infinity.messageTraces.get).toHaveBeenCalledWith({
      assistantMessageId: 'message-assistant-empty-trace',
      sessionId: 'session-1',
    });
  });

  it('renders populated trace nodes, details, and requests the selected assistant/session ids', async () => {
    const trace = messageTrace({
      assistantMessageId: 'message-assistant-with-trace',
      runId: 'run-trace-42',
    });
    installInfinityMock({
      messageTrace: trace,
      messages: [
        message({
          id: 'message-assistant-with-trace',
          role: 'assistant',
          content: 'Ответ с трейсом',
        }),
      ],
    });

    renderChat();

    const row = (await screen.findAllByRole('article'))[0] as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Открыть трейс ответа' }));

    const dialog = await screen.findByRole('dialog', { name: 'Трейс ответа' });

    expect(await within(dialog).findByText('Запрос пользователя')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Ответ провайдера')).toHaveLength(2);
    expect(within(dialog).getByText(/run-trace-42/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Узлов: 2/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Связей: 1/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Детали узла')).toHaveTextContent('"tokens": 12');

    fireEvent.click(within(dialog).getByRole('button', { name: /Ответ провайдера/ }));

    expect(within(dialog).getByLabelText('Детали узла')).toHaveTextContent('"answerLength": 128');
    expect(window.infinity.messageTraces.get).toHaveBeenCalledWith({
      assistantMessageId: 'message-assistant-with-trace',
      sessionId: 'session-1',
    });
  });

  it('disables destructive actions for backend streaming messages without local markers', async () => {
    installInfinityMock({
      messages: [
        message({
          id: 'message-user-streaming',
          role: 'user',
          status: 'streaming',
          content: 'Потоковый вопрос',
          orderIndex: 1,
        }),
        message({
          id: 'message-assistant-streaming',
          role: 'assistant',
          status: 'streaming',
          content: 'Потоковый ответ',
          orderIndex: 2,
        }),
      ],
    });

    renderChat();

    const rows = await screen.findAllByRole('article');
    const userRow = rows[0] as HTMLElement;
    const assistantRow = rows[1] as HTMLElement;

    expect(within(userRow).getByRole('button', { name: 'Скопировать сообщение' })).toBeEnabled();
    expect(within(userRow).getByRole('button', { name: 'Редактировать сообщение' })).toBeDisabled();
    expect(within(userRow).getByRole('button', { name: 'Откатиться к сообщению' })).toBeDisabled();

    expect(
      within(assistantRow).getByRole('button', { name: 'Скопировать сообщение' }),
    ).toBeEnabled();
    expect(
      within(assistantRow).getByRole('button', { name: 'Открыть трейс ответа' }),
    ).toBeDisabled();
    expect(within(assistantRow).getByRole('button', { name: 'Удалить ответ' })).toBeDisabled();
    expect(
      within(assistantRow).getByRole('button', { name: 'Перегенерировать ответ' }),
    ).toBeDisabled();
    expect(
      within(assistantRow).getByRole('button', { name: 'Редактировать сообщение' }),
    ).toBeDisabled();
  });

  it('edits a user message from the message action row', async () => {
    installInfinityMock({
      messages: [message({ id: 'message-user-1', role: 'user', content: 'Исходный текст' })],
    });
    renderChat();

    const row = (await screen.findAllByRole('article'))[0] as HTMLElement;
    await screen.findByRole('button', { name: /Контекст сессии:/i });
    vi.mocked(window.infinity.chatRuntime.getContextState).mockClear();

    fireEvent.click(within(row).getByRole('button', { name: 'Редактировать сообщение' }));
    const dialog = await screen.findByRole('dialog', { name: 'Редактировать сообщение' });
    const editorTextbox = within(dialog).getByRole('textbox', { name: 'Текст сообщения' });
    const editorField = editorTextbox.closest('label');

    expect(editorField).not.toBeNull();
    expect(editorField?.className).toContain('messageEditorField');

    fireEvent.change(editorTextbox, {
      target: { value: 'Новый текст' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(window.infinity.messages.update).toHaveBeenCalledWith({
        id: 'message-user-1',
        sessionId: 'session-1',
        content: 'Новый текст',
      });
    });
    await waitFor(() => {
      expect(window.infinity.chatRuntime.getContextState).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
      });
    });
  });

  it('refetches messages and context after rollback generation fails', async () => {
    let backendMessages: readonly ChatMessage[] = [
      message({ id: 'message-user-1', role: 'user', content: 'Старый вопрос', orderIndex: 1 }),
      message({
        id: 'message-assistant-1',
        role: 'assistant',
        content: 'Старый ответ',
        orderIndex: 2,
      }),
      message({
        id: 'message-user-stale',
        role: 'user',
        content: 'Удаленная ветка',
        orderIndex: 3,
      }),
    ];
    installInfinityMock({ messages: [] });
    vi.mocked(window.infinity.messages.listPage).mockImplementation(async () => ({
      messages: [...backendMessages],
      pageInfo: {
        oldestOrderIndex: backendMessages[0]?.orderIndex ?? null,
        newestOrderIndex: backendMessages.at(-1)?.orderIndex ?? null,
        hasMoreBefore: false,
        hasMoreAfter: false,
      },
    }));
    vi.mocked(window.infinity.chatRuntime.rollbackToMessage).mockRejectedValueOnce(
      new Error('provider failed'),
    );
    renderChat();

    const row = (await screen.findAllByRole('article'))[0] as HTMLElement;
    expect(screen.getByText('Удаленная ветка')).toBeInTheDocument();
    await screen.findByRole('button', { name: /Контекст сессии:/i });
    vi.mocked(window.infinity.messages.listPage).mockClear();
    vi.mocked(window.infinity.chatRuntime.getContextState).mockClear();
    backendMessages = [
      message({ id: 'message-user-1', role: 'user', content: 'Старый вопрос', orderIndex: 1 }),
    ];

    fireEvent.click(within(row).getByRole('button', { name: 'Откатиться к сообщению' }));
    fireEvent.change(screen.getByLabelText('Напишите сообщение...'), {
      target: { value: 'Новый вопрос' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(window.infinity.chatRuntime.rollbackToMessage).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
        targetUserMessageId: 'message-user-1',
        content: 'Новый вопрос',
      });
    });
    await waitFor(() => {
      expect(window.infinity.messages.listPage).toHaveBeenCalledWith({
        sessionId: 'session-1',
        limit: 50,
      });
    });
    await waitFor(() => {
      expect(screen.queryByText('Удаленная ветка')).not.toBeInTheDocument();
    });
    expect(window.infinity.chatRuntime.getContextState).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-1',
    });
  });

  it('arms rollback from a user message and sends through rollback runtime', async () => {
    installInfinityMock({
      messages: [
        message({ id: 'message-user-1', role: 'user', content: 'Старый вопрос', orderIndex: 1 }),
        message({
          id: 'message-assistant-1',
          role: 'assistant',
          content: 'Старый ответ',
          orderIndex: 2,
        }),
      ],
    });
    renderChat();

    const row = (await screen.findAllByRole('article'))[0] as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Откатиться к сообщению' }));

    expect(screen.getByText(/Все следующие сообщения будут потеряны/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Напишите сообщение...')).toHaveValue('Старый вопрос');

    fireEvent.change(screen.getByLabelText('Напишите сообщение...'), {
      target: { value: 'Новый вопрос' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(window.infinity.chatRuntime.rollbackToMessage).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
        targetUserMessageId: 'message-user-1',
        content: 'Новый вопрос',
      });
    });
  });

  it('removes the later branch from the chat as soon as rollback generation is submitted', async () => {
    let backendMessages: readonly ChatMessage[] = [
      message({ id: 'message-user-1', role: 'user', content: 'Старый вопрос', orderIndex: 1 }),
      message({
        id: 'message-assistant-1',
        role: 'assistant',
        content: 'Старый ответ',
        orderIndex: 2,
      }),
      message({
        id: 'message-user-stale',
        role: 'user',
        content: 'Удаленная ветка',
        orderIndex: 3,
      }),
    ];
    const page = (): ChatMessagePage => ({
      messages: [...backendMessages],
      pageInfo: {
        oldestOrderIndex: backendMessages[0]?.orderIndex ?? null,
        newestOrderIndex: backendMessages.at(-1)?.orderIndex ?? null,
        hasMoreBefore: false,
        hasMoreAfter: false,
      },
    });
    let resolveRollback: (result: SendResult) => void = () => {};
    installInfinityMock({ messages: [] });
    vi.mocked(window.infinity.messages.listPage).mockImplementation(async () => page());
    vi.mocked(window.infinity.chatRuntime.rollbackToMessage).mockImplementationOnce(
      () =>
        new Promise<SendResult>((resolve) => {
          resolveRollback = resolve;
        }),
    );
    renderChat();

    const row = (await screen.findAllByRole('article'))[0] as HTMLElement;
    expect(screen.getByText('Старый ответ')).toBeInTheDocument();
    expect(screen.getByText('Удаленная ветка')).toBeInTheDocument();

    fireEvent.click(within(row).getByRole('button', { name: 'Откатиться к сообщению' }));
    fireEvent.change(screen.getByLabelText('Напишите сообщение...'), {
      target: { value: 'Новый вопрос' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(window.infinity.chatRuntime.rollbackToMessage).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
        targetUserMessageId: 'message-user-1',
        content: 'Новый вопрос',
      });
    });
    expect(window.infinity.chatRuntime.sendMessage).not.toHaveBeenCalled();
    await waitFor(() => {
      const rows = screen.getAllByRole('article');

      expect(rows).toHaveLength(1);
      expect(within(rows[0] as HTMLElement).getByText('Новый вопрос')).toBeInTheDocument();
      expect(screen.queryByText('Старый вопрос')).not.toBeInTheDocument();
      expect(screen.queryByText('Старый ответ')).not.toBeInTheDocument();
      expect(screen.queryByText('Удаленная ветка')).not.toBeInTheDocument();
    });

    backendMessages = [
      message({ id: 'message-user-1', role: 'user', content: 'Новый вопрос', orderIndex: 1 }),
      message({
        id: 'message-assistant-new',
        role: 'assistant',
        content: 'Новый ответ',
        orderIndex: 2,
      }),
    ];
    resolveRollback({
      runId: 'run-rollback',
      userMessage: backendMessages[0] as ChatMessage,
      assistantMessage: backendMessages[1] as ChatMessage,
    });

    expect(await screen.findByText('Новый ответ')).toBeInTheDocument();
    expect(screen.queryByText('Старый ответ')).not.toBeInTheDocument();
    expect(screen.queryByText('Удаленная ветка')).not.toBeInTheDocument();
  });

  it('deletes, edits, and regenerates assistant messages', async () => {
    installInfinityMock({
      messages: [
        message({ id: 'message-user-1', role: 'user', content: 'Вопрос', orderIndex: 1 }),
        message({ id: 'message-assistant-1', role: 'assistant', content: 'Ответ', orderIndex: 2 }),
      ],
    });
    renderChat();

    const assistantRow = (await screen.findAllByRole('article'))[1] as HTMLElement;
    await screen.findByRole('button', { name: /Контекст сессии:/i });
    vi.mocked(window.infinity.chatRuntime.getContextState).mockClear();

    expect(
      within(assistantRow)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual([
      'Открыть трейс ответа',
      'Скопировать сообщение',
      'Перегенерировать ответ',
      'Редактировать сообщение',
      'Удалить ответ',
    ]);

    fireEvent.click(within(assistantRow).getByRole('button', { name: 'Удалить ответ' }));

    expect(window.infinity.messages.delete).not.toHaveBeenCalled();
    const deleteDialog = await screen.findByRole('dialog', { name: 'Удалить ответ?' });
    fireEvent.click(within(deleteDialog).getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(window.infinity.messages.delete).toHaveBeenCalledWith({
        id: 'message-assistant-1',
        sessionId: 'session-1',
      });
    });
    await waitFor(() => {
      expect(window.infinity.chatRuntime.getContextState).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
      });
    });

    vi.mocked(window.infinity.chatRuntime.getContextState).mockClear();
    fireEvent.click(within(assistantRow).getByRole('button', { name: 'Редактировать сообщение' }));
    const editDialog = await screen.findByRole('dialog', { name: 'Редактировать сообщение' });
    fireEvent.change(within(editDialog).getByRole('textbox', { name: 'Текст сообщения' }), {
      target: { value: 'Исправленный ответ' },
    });
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(window.infinity.messages.update).toHaveBeenCalledWith({
        id: 'message-assistant-1',
        sessionId: 'session-1',
        content: 'Исправленный ответ',
      });
    });
    await waitFor(() => {
      expect(window.infinity.chatRuntime.getContextState).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
      });
    });

    vi.mocked(window.infinity.chatRuntime.getContextState).mockClear();
    fireEvent.click(within(assistantRow).getByRole('button', { name: 'Перегенерировать ответ' }));
    const regenerateDialog = await screen.findByRole('dialog', { name: 'Перегенерировать ответ' });
    fireEvent.change(within(regenerateDialog).getByRole('textbox', { name: 'Инструкции' }), {
      target: { value: 'Сделай мягче' },
    });
    fireEvent.click(within(regenerateDialog).getByRole('button', { name: 'Перегенерировать' }));

    await waitFor(() => {
      expect(window.infinity.chatRuntime.regenerateAssistantMessage).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'message-assistant-1',
        instructions: 'Сделай мягче',
      });
    });
    await waitFor(() => {
      expect(window.infinity.chatRuntime.getContextState).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
      });
    });
  });
});

function getMaxScrollTop(scrollTo: ReturnType<typeof vi.fn>): number {
  return scrollTo.mock.calls.reduce((maxScrollTop, call) => {
    const [options] = call;

    if (typeof options === 'object' && options !== null && 'top' in options) {
      const top = options.top;

      if (typeof top === 'number') {
        return Math.max(maxScrollTop, top);
      }
    }

    return maxScrollTop;
  }, 0);
}

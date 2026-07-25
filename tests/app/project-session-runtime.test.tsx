import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { useChatUiStore } from '@features/chat/state';
import { ProjectSessionScreen } from '@features/projects/ProjectSessionScreen';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type ChatMessage = IpcResponse<'messages:listRecent'>[number];
type ChatMessagePage = IpcResponse<'messages:listPage'>;
type Project = NonNullable<IpcResponse<'projects:get'>>;
type Session = NonNullable<IpcResponse<'sessions:get'>>;
type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];

function project(overrides: Partial<Project> = {}): Project {
  return {
    chatModelId: 'model-chat',
    createdAt: '2026-05-18T07:00:00.000Z',
    embeddingModelId: null,
    id: 'project-1',
    language: 'ru',
    lastOpenedAt: null,
    nsfw: false,
    providerId: 'provider-local',
    status: 'active',
    tags: [],
    title: 'Тестовый проект',
    type: 'chat',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    orderIndex: 0,
    role: 'user',
    status: 'complete',
    content: 'Сохраненное сообщение',
    metadata: {},
    tokenCount: null,
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function session(overrides: Partial<Session> = {}): Session {
  return {
    createdAt: '2026-05-18T07:00:00.000Z',
    id: 'session-1',
    lastMessageAt: null,
    projectId: 'project-1',
    settings: {},
    status: 'active',
    title: 'Сцена 1',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function draftStorySceneSession(overrides: Partial<Session> = {}): Session {
  return session({
    settings: {
      story: {
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
      },
    },
    ...overrides,
  });
}

function storyEntity(overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity {
  return {
    attributes: {},
    createdAt: '2026-05-18T07:00:00.000Z',
    id: 'player',
    kindId: 'character',
    label: 'Игрок',
    projectId: 'project-1',
    refSlug: 'CH_PLAYER_1',
    status: 'active',
    summary: 'Главный участник сцены.',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function renderSession({
  highlightedMessageId = null,
  onOpenScene,
  onBackToProject,
}: {
  readonly highlightedMessageId?: string | null;
  readonly onBackToProject?: (() => Promise<void> | void) | undefined;
  readonly onOpenScene?: ((sceneId: string) => Promise<void> | void) | undefined;
} = {}): ReturnType<typeof render> {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <ProjectSessionScreen
        highlightedMessageId={highlightedMessageId}
        onBackToProject={onBackToProject}
        onOpenScene={onOpenScene}
        projectId="project-1"
        sessionId="session-1"
      />
    </QueryClientProvider>,
  );
}

describe('ProjectSessionScreen runtime proof', () => {
  beforeEach(() => {
    useChatUiStore.getState().resetChatUiState();
    const messages = [
      message({ id: 'message-1', role: 'user', content: 'Сохраненный вопрос' }),
      message({
        id: 'message-2',
        role: 'assistant',
        content: 'Сохраненный ответ',
        orderIndex: 1,
      }),
    ];
    const page: ChatMessagePage = {
      messages,
      pageInfo: {
        oldestOrderIndex: 0,
        newestOrderIndex: 1,
        hasMoreBefore: false,
        hasMoreAfter: false,
      },
    };
    const highlightedPage: ChatMessagePage = {
      messages: [
        message({
          id: 'message-before',
          content: 'Контекст перед найденным сообщением',
          orderIndex: 40,
        }),
        message({
          id: 'message-target',
          role: 'assistant',
          content: 'Найденное сообщение из маршрута',
          orderIndex: 41,
        }),
      ],
      pageInfo: {
        oldestOrderIndex: 40,
        newestOrderIndex: 41,
        hasMoreBefore: true,
        hasMoreAfter: false,
      },
    };

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        messages: {
          listRecent: vi.fn(async () => messages),
          listPage: vi.fn(async () => page),
          getAround: vi.fn(async () => highlightedPage),
        },
        chatRuntime: {
          onStreamEvent: vi.fn(() => () => undefined),
          sendMessage: vi.fn(),
        },
        storyRuntime: {
          applySubjectiveProposal: vi.fn(),
          approveSubjectiveProposal: vi.fn(),
          generateChoices: vi.fn(),
          getContextState: vi.fn(),
          onStreamEvent: vi.fn(() => () => undefined),
          rejectSubjectiveProposal: vi.fn(),
          regenerateAssistantMessage: vi.fn(),
          rollbackToMessage: vi.fn(),
          sendTurn: vi.fn(),
        },
        files: {
          listProjectFiles: vi.fn(async () => []),
        },
        projects: {
          get: vi.fn(async () => project()),
        },
        sessions: {
          get: vi.fn(async () => session()),
          update: vi.fn(async (input: IpcRequest<'sessions:update'>) =>
            session({
              id: input.id,
              settings: input.settings ?? {},
              title: input.title ?? 'Сцена 1',
            }),
          ),
        },
        storyScenes: {
          create: vi.fn(),
          resetGenerated: vi.fn(),
          updatePreparation: vi.fn(),
          confirmPreparation: vi.fn(),
        },
        storyCodex: {
          listEntities: vi.fn(async (input: IpcRequest<'storyCodex:listEntities'>) =>
            input.kindId === 'location'
              ? [
                  storyEntity({
                    id: 'kitchen',
                    kindId: 'location',
                    label: 'Кухня',
                    refSlug: 'LC_KITCHEN_1',
                  }),
                ]
              : [storyEntity()],
          ),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('wraps the chat screen and loads persisted session messages', async () => {
    renderSession();

    expect(await screen.findByText('Сохраненный вопрос')).toBeInTheDocument();
    expect(screen.getByText('Сохраненный ответ')).toBeInTheDocument();
    expect(window.infinity.messages.listPage).toHaveBeenCalledWith({
      sessionId: 'session-1',
      limit: 50,
    });
  });

  it('loads and highlights a routed target message window', async () => {
    renderSession({ highlightedMessageId: 'message-target' });

    await waitFor(() => {
      expect(window.infinity.messages.getAround).toHaveBeenCalledWith({
        messageId: 'message-target',
        beforeLimit: 40,
        afterLimit: 20,
      });
    });

    const target = await screen.findByText('Найденное сообщение из маршрута');

    expect(target.closest('article')?.className).toContain('messageHighlighted');
  });

  it('allows the same routed highlight id to jump again after the prop is cleared', async () => {
    const queryClient = createInfinityQueryClient();
    const view = render(
      <QueryClientProvider client={queryClient}>
        <ProjectSessionScreen
          highlightedMessageId="message-target"
          projectId="project-1"
          sessionId="session-1"
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(window.infinity.messages.getAround).toHaveBeenCalledTimes(1);
    });

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <ProjectSessionScreen
          highlightedMessageId={null}
          projectId="project-1"
          sessionId="session-1"
        />
      </QueryClientProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <ProjectSessionScreen
          highlightedMessageId="message-target"
          projectId="project-1"
          sessionId="session-1"
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(window.infinity.messages.getAround).toHaveBeenCalledTimes(2);
    });
  });

  it('routes draft story sessions to the preparation form without loading chat runtime data', async () => {
    vi.mocked(window.infinity.projects.get).mockResolvedValue(
      project({
        title: 'Тихий двор',
        type: 'interactive-story',
      }),
    );
    vi.mocked(window.infinity.sessions.get).mockResolvedValue(draftStorySceneSession());

    renderSession();

    expect(await screen.findByRole('heading', { name: 'Сцена 1' })).toBeInTheDocument();
    expect(screen.getByLabelText('Место сцены')).toBeInTheDocument();
    expect(screen.getByLabelText('Участники сцены')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Запустить сцену' })).toBeInTheDocument();
    expect(window.infinity.storyCodex.listEntities).toHaveBeenCalledWith({
      projectId: 'project-1',
      kindId: 'character',
    });
    expect(window.infinity.storyCodex.listEntities).toHaveBeenCalledWith({
      projectId: 'project-1',
      kindId: 'location',
    });
    expect(window.infinity.messages.listPage).not.toHaveBeenCalled();
    expect(window.infinity.messages.listRecent).not.toHaveBeenCalled();
    expect(window.infinity.messages.getAround).not.toHaveBeenCalled();
    expect(window.infinity.chatRuntime.onStreamEvent).not.toHaveBeenCalled();
    expect(window.infinity.chatRuntime.sendMessage).not.toHaveBeenCalled();
    expect(window.infinity.storyRuntime.onStreamEvent).not.toHaveBeenCalled();
  });

  it('routes ready story sessions to the story play surface without loading chat runtime data', async () => {
    vi.mocked(window.infinity.projects.get).mockResolvedValueOnce(
      project({
        title: 'Тихий двор',
        type: 'interactive-story',
      }),
    );
    vi.mocked(window.infinity.sessions.get).mockResolvedValueOnce(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'ready',
            preparationRequired: false,
            sceneSetup: {
              confirmed: true,
              confirmedAt: '2026-05-25T10:00:00.000Z',
              location: 'Кухня',
              participants: ['hero'],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              softLengthTarget: {
                unit: 'turns',
                value: 2,
                note: '',
              },
              references: {
                fileIds: [],
                memoryItemIds: [],
                storyEntityIds: [],
                storyEventIds: [],
              },
            },
          },
        },
      }),
    );

    renderSession();

    expect(await screen.findByRole('heading', { name: 'Сцена 1' })).toBeInTheDocument();
    expect(await screen.findByText('Сохраненный вопрос')).toBeInTheDocument();
    expect(screen.getByText('Сохраненный ответ')).toBeInTheDocument();
    // Стори-сессия грузит страницу глубже чата (StorySessionScreen.tsx, limit: 100).
    expect(window.infinity.messages.listPage).toHaveBeenCalledWith({
      sessionId: 'session-1',
      limit: 100,
    });
    expect(window.infinity.chatRuntime.onStreamEvent).not.toHaveBeenCalled();
    expect(window.infinity.chatRuntime.sendMessage).not.toHaveBeenCalled();
    expect(window.infinity.storyRuntime.onStreamEvent).toHaveBeenCalledTimes(1);
  });

  it('routes completing story sessions (posectional completion gathering) to the story play surface, not the preparation screen', async () => {
    // Регрессия, найденная живым прогоном: StoryProjectSessionGate раньше проверял только
    // isPlayable/isReadOnly, поэтому фаза 'completing' (00plans/story-completion-gathering-plan.md)
    // молча откатывала экран на StorySceneScreen (превью подготовки) вместо транскрипта сессии с
    // замороженным композером.
    vi.mocked(window.infinity.projects.get).mockResolvedValueOnce(
      project({
        title: 'Тихий двор',
        type: 'interactive-story',
      }),
    );
    vi.mocked(window.infinity.sessions.get).mockResolvedValueOnce(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completing',
            preparationRequired: false,
            sceneSetup: {
              confirmed: true,
              confirmedAt: '2026-05-25T10:00:00.000Z',
              location: 'Кухня',
              participants: ['hero'],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              softLengthTarget: {
                unit: 'turns',
                value: 2,
                note: '',
              },
              references: {
                fileIds: [],
                memoryItemIds: [],
                storyEntityIds: [],
                storyEventIds: [],
              },
            },
          },
        },
      }),
    );

    renderSession();

    expect(await screen.findByRole('heading', { name: 'Сцена 1' })).toBeInTheDocument();
    expect(await screen.findByText('Сохраненный вопрос')).toBeInTheDocument();
    // Композер задизейблен и показывает баннер сбора вместо обычного плейсхолдера/кнопки отправки.
    expect(screen.getByText('Идёт сбор итогов сцены')).toBeInTheDocument();
    expect(screen.getByLabelText('Действие игрока')).toBeDisabled();
    expect(screen.queryByLabelText('Место сцены')).not.toBeInTheDocument();
  });

  it('confirms a draft story scene and asks the parent route to open it', async () => {
    const onOpenScene = vi.fn();

    vi.mocked(window.infinity.projects.get).mockResolvedValue(
      project({
        title: 'Тихий двор',
        type: 'interactive-story',
      }),
    );
    vi.mocked(window.infinity.sessions.get).mockResolvedValue(draftStorySceneSession());
    vi.mocked(window.infinity.storyScenes.updatePreparation).mockResolvedValueOnce(
      draftStorySceneSession({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    );
    vi.mocked(window.infinity.storyScenes.confirmPreparation).mockResolvedValueOnce(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'ready',
            preparationRequired: false,
          },
        },
      }),
    );

    renderSession({ onOpenScene });

    fireEvent.change(await screen.findByLabelText('Место сцены'), { target: { value: 'kitchen' } });
    fireEvent.click(screen.getByLabelText('Участник Игрок (CH_PLAYER_1)'));
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Запустить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          location: 'Кухня',
          participants: ['player'],
          openingSituation: 'Чайник свистит.',
        }),
      });
    });
    expect(window.infinity.storyScenes.confirmPreparation).toHaveBeenCalledWith({
      sessionId: 'session-1',
    });
    expect(onOpenScene).toHaveBeenCalledWith('session-1');
    // confirmPreparation переводит сцену в 'ready' — интерстишл подготовки различает фазы и для
    // ещё не начатой сцены пишет про готовность, а не «уже запущена».
    expect(await screen.findByText('Сцена готова к игре')).toBeInTheDocument();
    expect(window.infinity.storyRuntime.onStreamEvent).not.toHaveBeenCalled();
  });

  it('routes roleplay sessions to an unsupported placeholder instead of chat runtime', async () => {
    const onBackToProject = vi.fn();

    vi.mocked(window.infinity.projects.get).mockResolvedValueOnce(
      project({
        title: 'Ролевая зона',
        type: 'roleplay',
      }),
    );

    renderSession({ onBackToProject });

    expect(
      await screen.findByRole('heading', { name: 'Формат проекта пока не поддерживается' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Roleplay')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Вернуться к проекту' }));
    expect(onBackToProject).toHaveBeenCalledTimes(1);
    expect(window.infinity.messages.listPage).not.toHaveBeenCalled();
    expect(window.infinity.chatRuntime.onStreamEvent).not.toHaveBeenCalled();
  });
});

import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { StorySceneScreen } from '@features/story/StorySceneScreen';
import { StoryScenePreparationScreen } from '@features/projects/StoryScenePreparationScreen';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type FileDto = IpcResponse<'files:listProjectFiles'>[number];
type Project = NonNullable<IpcResponse<'projects:get'>>;
type Session = NonNullable<IpcResponse<'sessions:get'>>;
type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type Deferred<T> = {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
};

function session(overrides: Partial<Session> = {}): Session {
  return {
    createdAt: '2026-05-18T07:00:00.000Z',
    id: 'session-1',
    lastMessageAt: null,
    projectId: 'project-1',
    settings: {
      story: {
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
      },
    },
    status: 'active',
    title: 'Сцена 1',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function project(overrides: Partial<Project> = {}): Project {
  return {
    chatModelId: 'model-chat',
    createdAt: '2026-05-18T07:00:00.000Z',
    embeddingModelId: null,
    id: 'project-1',
    language: 'ru',
    lastOpenedAt: '2026-05-18T07:00:00.000Z',
    nsfw: false,
    providerId: 'provider-local',
    status: 'active',
    tags: [],
    title: 'История',
    type: 'interactive-story',
    updatedAt: '2026-05-18T07:00:00.000Z',
    storySetup: {
      setupPhase: 'drafting',
      templateId: 'slice-of-life',
      draftMarkdown: '',
    },
    ...overrides,
  };
}

function file(overrides: Partial<FileDto> = {}): FileDto {
  return {
    id: 'file-1',
    projectId: 'project-1',
    sessionId: null,
    originalName: 'notes.md',
    mimeType: 'text/markdown',
    kind: 'rag-text',
    sha256: 'a'.repeat(64),
    sizeBytes: 2048,
    status: 'indexed',
    metadata: {},
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function characterAgent(overrides: Partial<CharacterAgent> = {}): CharacterAgent {
  return {
    id: 'agent-mila',
    projectId: 'project-1',
    entityId: 'mila',
    refSlug: 'CH_MILA_1',
    characterName: 'Мила',
    characterSummary: 'Соседка с утренним кофе.',
    enabled: true,
    displayName: 'Мила',
    publicPersona: 'Теплая и немного неловкая.',
    goals: ['поддержать разговор'],
    boundaries: ['не давить на игрока'],
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function storyEntity(overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity {
  return {
    id: 'mila',
    projectId: 'project-1',
    kindId: 'character',
    refSlug: 'CH_MILA_1',
    label: 'Мила',
    summary: 'Соседка с утренним кофе.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function renderPreparation(
  props: Partial<React.ComponentProps<typeof StoryScenePreparationScreen>> = {},
): ReturnType<typeof render> & { readonly queryClient: QueryClient } {
  const queryClient = createInfinityQueryClient();

  const view = render(
    <QueryClientProvider client={queryClient}>
      <StoryScenePreparationScreen projectId="project-1" sessionId="session-1" {...props} />
    </QueryClientProvider>,
  );

  return { ...view, queryClient };
}

function renderStoryScene(
  props: Partial<React.ComponentProps<typeof StorySceneScreen>> = {},
): ReturnType<typeof render> {
  return render(
    <StorySceneScreen
      onBackToProject={vi.fn()}
      projectId="project-1"
      sceneId="session-1"
      {...props}
    />,
  );
}

async function waitForPreparationReady(): Promise<void> {
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Начать сцену' })).toBeEnabled();
  });
}

function deferred<T>(): Deferred<T> {
  let resolve: ((value: T) => void) | undefined;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });

  return {
    promise,
    resolve: (value: T) => resolve?.(value),
  };
}

function mockBridge({
  characterAgents = [],
  characterEntities = [storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' })],
  files = [],
  loadedSession = session(),
  locationEntities = [
    storyEntity({
      id: 'location-kitchen',
      kindId: 'location',
      label: 'Кухня',
      refSlug: 'LC_KITCHEN_1',
    }),
  ],
}: {
  readonly characterAgents?: CharacterAgent[];
  readonly characterEntities?: StoryCodexEntity[];
  readonly files?: FileDto[];
  readonly loadedSession?: Session;
  readonly locationEntities?: StoryCodexEntity[];
} = {}): void {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      projects: {
        get: vi.fn(async () => project()),
      },
      projectAiChats: {
        getSettings: vi.fn(async () => ({
          chatKey: 'story-scene-session-1',
          chatModelId: 'model-chat',
          createdAt: '2026-05-18T07:00:00.000Z',
          id: 'project-ai-chat-settings-1',
          projectId: 'project-1',
          providerId: 'provider-local',
          settings: {},
          temperature: 0.7,
          topP: 1,
          updatedAt: '2026-05-18T07:00:00.000Z',
        })),
        updateSettings: vi.fn(),
      },
      providers: {
        list: vi.fn(async () => [
          {
            baseUrl: 'http://127.0.0.1:1234/v1',
            createdAt: '2026-05-18T07:00:00.000Z',
            enabled: true,
            id: 'provider-local',
            kind: 'openai-compatible',
            name: 'Local Provider',
            settings: {},
            updatedAt: '2026-05-18T07:00:00.000Z',
          },
        ]),
      },
      models: {
        getProviderSelections: vi.fn(async () => ({
          providerId: 'provider-local',
          selectedModels: [
            {
              contextWindow: 8192,
              createdAt: '2026-05-18T07:00:00.000Z',
              displayName: 'Local Chat',
              id: 'model-chat',
              modelType: 'chat',
              name: 'Local Chat',
              providerId: 'provider-local',
              providerModelId: 'local-chat',
              supportsEmbeddings: false,
              supportsStreaming: true,
              supportsVision: false,
              tokenizerProfile: { kind: 'estimated' },
              updatedAt: '2026-05-18T07:00:00.000Z',
            },
          ],
        })),
      },
      chatRuntime: {
        onStreamEvent: vi.fn(() => vi.fn()),
        regenerateAssistantMessage: vi.fn(),
        sendMessage: vi.fn(),
      },
      files: {
        listProjectFiles: vi.fn(async () => files),
      },
      messages: {
        listRecent: vi.fn(),
        listPage: vi.fn(),
        getAround: vi.fn(),
      },
      sessions: {
        create: vi.fn(async (input: IpcRequest<'sessions:create'>) =>
          session({
            id: 'scene-assistant-session',
            title: input.title,
            settings: input.settings,
          }),
        ),
        delete: vi.fn(),
        get: vi.fn(async () => loadedSession),
        list: vi.fn(async () => []),
        update: vi.fn(async (input: IpcRequest<'sessions:update'>) =>
          session({
            id: input.id,
            settings: input.settings ?? loadedSession.settings,
            title: input.title ?? loadedSession.title,
          }),
        ),
      },
      storyScenes: {
        create: vi.fn(),
        updatePreparation: vi.fn(
          async ({ preparation }: IpcRequest<'storyScenes:updatePreparation'>) =>
            session({
              settings: {
                story: {
                  sessionKind: 'scene',
                  phase: 'draft',
                  preparationRequired: true,
                  sceneSetup: {
                    ...preparation,
                    confirmed: false,
                    confirmedAt: null,
                  },
                },
              },
            }),
        ),
        confirmPreparation: vi.fn(async () =>
          session({
            settings: {
              story: {
                sessionKind: 'scene',
                phase: 'ready',
                preparationRequired: false,
                readyAt: '2026-05-18T08:00:00.000Z',
              },
            },
          }),
        ),
      },
      storyCharacterAgents: {
        list: vi.fn(async () => characterAgents),
        update: vi.fn(),
      },
      storyCodex: {
        listEntities: vi.fn(async (input: IpcRequest<'storyCodex:listEntities'>) =>
          input.kindId === 'location' ? locationEntities : characterEntities,
        ),
      },
    } satisfies Partial<ElectronBridge>,
  });
}

describe('StoryScenePreparationScreen', () => {
  beforeEach(() => {
    mockBridge();
  });

  it('shows validation and does not persist when required fields are missing', async () => {
    renderPreparation();

    await waitForPreparationReady();
    fireEvent.click(await screen.findByRole('button', { name: 'Начать сцену' }));

    expect(await screen.findByText('Укажите локацию сцены.')).toBeInTheDocument();
    expect(screen.getByText('Добавьте хотя бы одного участника.')).toBeInTheDocument();
    expect(screen.getByText('Опишите стартовую ситуацию.')).toBeInTheDocument();
    expect(window.infinity.storyScenes.updatePreparation).not.toHaveBeenCalled();
    expect(window.infinity.storyScenes.confirmPreparation).not.toHaveBeenCalled();
  });

  it('clears stale validation errors when edited fields change', async () => {
    renderPreparation();

    await waitForPreparationReady();
    fireEvent.click(await screen.findByRole('button', { name: 'Начать сцену' }));

    expect(await screen.findByText('Укажите локацию сцены.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Локация'), { target: { value: 'Кухня' } });

    expect(screen.queryByText('Укажите локацию сцены.')).not.toBeInTheDocument();
    expect(screen.getByText('Добавьте хотя бы одного участника.')).toBeInTheDocument();
    expect(screen.getByText('Опишите стартовую ситуацию.')).toBeInTheDocument();
  });

  it('opens a confirmation modal and cancel does not call story scene persistence', async () => {
    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), { target: { value: 'CH_PLAYER_1' } });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));

    const dialog = await screen.findByRole('dialog', { name: 'Начать сцену?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Начать сцену?' })).not.toBeInTheDocument();
    });
    expect(window.infinity.storyScenes.updatePreparation).not.toHaveBeenCalled();
    expect(window.infinity.storyScenes.confirmPreparation).not.toHaveBeenCalled();
  });

  it('shows confirmation mutation errors inside the open modal', async () => {
    mockBridge();
    vi.mocked(window.infinity.storyScenes.updatePreparation).mockRejectedValueOnce(
      new Error('service unavailable'),
    );

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), { target: { value: 'CH_PLAYER_1' } });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));

    const dialog = await screen.findByRole('dialog', { name: 'Начать сцену?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Подтвердить' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Не удалось подготовить сцену.',
    );
    expect(screen.getByRole('dialog', { name: 'Начать сцену?' })).toBeInTheDocument();
  });

  it('resets modal, validation, and mutation error state when navigating to another session', async () => {
    mockBridge({
      loadedSession: session({
        id: 'session-a',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });
    vi.mocked(window.infinity.sessions.get).mockImplementation(async ({ id }) =>
      session({
        id,
        title: id === 'session-b' ? 'Сцена B' : 'Сцена A',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup:
              id === 'session-b'
                ? {
                    confirmed: false,
                    confirmedAt: null,
                    location: 'Комната B',
                    participants: ['guest'],
                    npcAgents: [],
                    openingSituation: 'Новая сцена начинается.',
                    possibleDevelopments: [],
                    softLengthTarget: { unit: 'turns', value: null, note: '' },
                    references: {
                      fileIds: [],
                      memoryItemIds: [],
                      storyEntityIds: [],
                      storyEventIds: [],
                    },
                  }
                : undefined,
          },
        },
      }),
    );
    vi.mocked(window.infinity.storyScenes.updatePreparation).mockRejectedValueOnce(
      new Error('service unavailable'),
    );

    const queryClient = createInfinityQueryClient();
    const view = render(
      <QueryClientProvider client={queryClient}>
        <StoryScenePreparationScreen projectId="project-1" sessionId="session-a" />
      </QueryClientProvider>,
    );

    await waitForPreparationReady();
    fireEvent.click(await screen.findByRole('button', { name: 'Начать сцену' }));
    expect(await screen.findByText('Укажите локацию сцены.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Локация'), { target: { value: 'Кухня A' } });
    fireEvent.change(screen.getByLabelText('Участники'), { target: { value: 'CH_PLAYER_1' } });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Сцена A начинается.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось подготовить сцену.');

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <StoryScenePreparationScreen projectId="project-1" sessionId="session-b" />
      </QueryClientProvider>,
    );

    expect(await screen.findByDisplayValue('Комната B')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Начать сцену?' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Укажите локацию сцены.')).not.toBeInTheDocument();
  });

  it('uses the preparation snapshot that opened the confirmation modal', async () => {
    mockBridge();

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), { target: { value: 'CH_PLAYER_1' } });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));

    fireEvent.change(screen.getByLabelText('Локация'), { target: { value: 'Коридор' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({ location: 'Кухня' }),
      });
    });
  });

  it('confirms preparation, persists selected file references, and renders ready placeholder', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      files: [
        file({ id: 'file-1', originalName: 'notes.md' }),
        file({ id: 'file-2', originalName: 'photo.png' }),
      ],
    });

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), {
      target: { value: 'CH_PLAYER_1, CH_MILA_1' },
    });
    fireEvent.change(screen.getByLabelText('Агенты персонажей'), {
      target: { value: 'CH_MILA_1' },
    });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.change(screen.getByLabelText('Возможные развития'), {
      target: { value: 'звонок\nразговор' },
    });
    fireEvent.change(screen.getByLabelText('Мягкая длина сцены'), { target: { value: '8' } });
    fireEvent.click(await screen.findByLabelText('Использовать файл notes.md'));
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          location: 'Кухня',
          participants: ['player', 'mila'],
          npcAgents: [{ entityId: 'mila', enabled: true, agentMode: 'manual' }],
          openingSituation: 'Чайник свистит.',
          possibleDevelopments: ['звонок', 'разговор'],
          softLengthTarget: { unit: 'turns', value: 8, note: '' },
          references: expect.objectContaining({ fileIds: ['file-1'] }),
        }),
      });
    });
    expect(window.infinity.storyScenes.confirmPreparation).toHaveBeenCalledWith({
      sessionId: 'session-1',
    });
    expect(await screen.findByText('Сцена готова')).toBeInTheDocument();
  });

  it('persists internal ids when scene text fields contain ref slugs', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
    });

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), {
      target: { value: 'CH_PLAYER_1\nCH_MILA_1' },
    });
    fireEvent.change(screen.getByLabelText('Агенты персонажей'), {
      target: { value: 'CH_MILA_1' },
    });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          participants: ['player', 'mila'],
          npcAgents: [{ entityId: 'mila', enabled: true, agentMode: 'manual' }],
        }),
      });
    });
  });

  it('does not render raw internal ids and blocks start before entity references load', async () => {
    const pendingEntities = deferred<StoryCodexEntity[]>();

    mockBridge({
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['player', 'mila'],
              npcAgents: [{ entityId: 'mila', enabled: true, agentMode: 'manual' }],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              softLengthTarget: { unit: 'turns', value: null, note: '' },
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
    });
    vi.mocked(window.infinity.storyCodex.listEntities).mockImplementationOnce(
      async () => pendingEntities.promise,
    );

    renderPreparation();

    const participants = await screen.findByLabelText('Участники');
    const npcAgents = screen.getByRole('textbox', { name: 'Агенты персонажей' });

    expect(
      await screen.findByText('Справочник сущностей истории еще загружается.'),
    ).toBeInTheDocument();
    expect(participants).toBeDisabled();
    expect(participants).not.toHaveValue(expect.stringContaining('mila'));
    expect(npcAgents).toBeDisabled();
    expect(npcAgents).not.toHaveValue(expect.stringContaining('mila'));
    expect(screen.getByRole('button', { name: 'Начать сцену' })).toBeDisabled();
    expect(screen.queryByRole('dialog', { name: 'Начать сцену?' })).not.toBeInTheDocument();
    expect(window.infinity.storyScenes.updatePreparation).not.toHaveBeenCalled();

    await act(async () => {
      pendingEntities.resolve([
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ]);
      await pendingEntities.promise;
    });

    await waitFor(() => {
      expect(screen.getByLabelText('Участники')).toHaveValue('CH_PLAYER_1\nCH_MILA_1');
    });
    expect(screen.getByRole('button', { name: 'Начать сцену' })).toBeEnabled();
  });

  it('shows a specific directory unavailable message when entity references fail to load', async () => {
    mockBridge();
    vi.mocked(window.infinity.storyCodex.listEntities).mockRejectedValue(
      new Error('directory unavailable'),
    );

    renderPreparation();

    expect(
      await screen.findByText('Справочник сущностей истории недоступен.', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Участники')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Начать сцену' })).toBeDisabled();
    expect(screen.queryByText('Неизвестная ссылка на сущность истории.')).not.toBeInTheDocument();
  });

  it('shows validation and does not persist unknown participant ref slugs', async () => {
    mockBridge({
      characterEntities: [storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' })],
    });

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), {
      target: { value: 'CH_UNKNOWN_1' },
    });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));

    expect(await screen.findByText('Неизвестная ссылка на сущность истории.')).toBeInTheDocument();
    expect(window.infinity.storyScenes.updatePreparation).not.toHaveBeenCalled();
    expect(window.infinity.storyScenes.confirmPreparation).not.toHaveBeenCalled();
  });

  it('shows visible validation for persisted unknown NPC references on the story scene edit screen', async () => {
    mockBridge({
      characterEntities: [storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' })],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['mila'],
              npcAgents: [{ entityId: 'stale-internal-agent', enabled: true, agentMode: 'manual' }],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              softLengthTarget: { unit: 'turns', value: null, note: '' },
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
    });

    renderStoryScene();

    fireEvent.click(await screen.findByRole('button', { name: 'Запустить сцену' }));

    expect(await screen.findByText('Неизвестная ссылка на сущность истории.')).toBeInTheDocument();
    expect(window.infinity.storyScenes.updatePreparation).not.toHaveBeenCalled();
  });

  it('starts a scene after selecting an internal player character id', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      locationEntities: [
        storyEntity({
          id: 'location-kitchen',
          kindId: 'location',
          label: 'Кухня',
          refSlug: 'LC_KITCHEN_1',
        }),
      ],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });

    renderStoryScene();

    fireEvent.change(await screen.findByRole('combobox', { name: 'Место сцены' }), {
      target: { value: 'Кухня' },
    });
    expect(screen.queryByRole('textbox', { name: 'Участники сцены' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Участник Игрок (CH_PLAYER_1)'));
    fireEvent.click(screen.getByLabelText('Участник Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByLabelText('AI-агент Мила (CH_MILA_1)'));
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.change(screen.getByLabelText('Режим роли игрока'), {
      target: { value: 'character' },
    });
    fireEvent.change(screen.getByLabelText('Персонаж игрока'), {
      target: { value: 'mila' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Запустить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          location: 'Кухня',
          npcAgents: [{ entityId: 'mila', enabled: true, agentMode: 'manual' }],
          participants: ['player', 'mila'],
          actors: [
            { controller: 'ai-personal', entityId: 'player', instructions: '', roleLabel: '' },
            {
              controller: 'player',
              entityId: 'mila',
              instructions: 'Игрок действует через выбранного персонажа сцены.',
              roleLabel: 'Мила',
            },
          ],
          playerRoleEntityId: 'mila',
          playerRoleLabel: 'Мила',
          playerRoleMode: 'character',
        }),
      });
    });
    expect(window.infinity.storyScenes.confirmPreparation).toHaveBeenCalledWith({
      sessionId: 'session-1',
    });
  });

  it('shows explicit actor controller controls and saves player assignment from them', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });

    renderStoryScene();

    fireEvent.click(await screen.findByLabelText('Участник Игрок (CH_PLAYER_1)'));
    fireEvent.click(screen.getByLabelText('Участник Мила (CH_MILA_1)'));
    expect(screen.getByLabelText('AI управляет Игрок (CH_PLAYER_1)')).toBeChecked();
    fireEvent.click(screen.getByLabelText('Игрок управляет Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenLastCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          participants: ['player', 'mila'],
          actors: [
            { controller: 'ai-personal', entityId: 'player', instructions: '', roleLabel: '' },
            {
              controller: 'player',
              entityId: 'mila',
              instructions: 'Игрок действует через выбранного персонажа сцены.',
              roleLabel: 'Мила',
            },
          ],
          playerRoleEntityId: 'mila',
          playerRoleInstructions: 'Игрок действует через выбранного персонажа сцены.',
          playerRoleLabel: 'Мила',
          playerRoleMode: 'character',
        }),
      });
    });

    vi.mocked(window.infinity.storyScenes.updatePreparation).mockClear();
    fireEvent.click(screen.getByLabelText('AI управляет Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenLastCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          actors: [
            { controller: 'ai-personal', entityId: 'player', instructions: '', roleLabel: '' },
            { controller: 'ai-personal', entityId: 'mila', instructions: '', roleLabel: '' },
          ],
          playerRoleEntityId: null,
          playerRoleInstructions:
            'Игрок направляет решения и внимание сцены, но не получает автоматический контроль над телом конкретного персонажа.',
          playerRoleLabel: 'Наблюдатель сцены',
          playerRoleMode: 'observer',
        }),
      });
    });
  });

  it('starts a scene after enabling agents for ai-personal actors from controller assignments', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      characterAgents: [
        characterAgent({
          id: null,
          entityId: 'player',
          refSlug: 'CH_PLAYER_1',
          characterName: 'Игрок',
          displayName: 'Игрок',
          enabled: false,
        }),
        characterAgent({
          id: null,
          entityId: 'mila',
          refSlug: 'CH_MILA_1',
          characterName: 'Мила',
          displayName: 'Мила',
          enabled: false,
        }),
      ],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });

    renderStoryScene();

    fireEvent.change(await screen.findByRole('combobox', { name: 'Место сцены' }), {
      target: { value: 'Кухня' },
    });
    fireEvent.click(screen.getByLabelText('Участник Игрок (CH_PLAYER_1)'));
    fireEvent.click(screen.getByLabelText('Участник Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByLabelText('Игрок управляет Мила (CH_MILA_1)'));
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Запустить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          actors: [
            { controller: 'ai-personal', entityId: 'player', instructions: '', roleLabel: '' },
            {
              controller: 'player',
              entityId: 'mila',
              instructions: 'Игрок действует через выбранного персонажа сцены.',
              roleLabel: 'Мила',
            },
          ],
          npcAgents: [],
          playerRoleEntityId: 'mila',
          playerRoleMode: 'character',
        }),
      });
    });
    expect(window.infinity.storyCharacterAgents.update).toHaveBeenCalledWith({
      projectId: 'project-1',
      entityId: 'player',
      config: expect.objectContaining({ enabled: true, displayName: 'Игрок' }),
    });
    expect(window.infinity.storyCharacterAgents.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        entityId: 'mila',
      }),
    );
    expect(window.infinity.storyScenes.confirmPreparation).toHaveBeenCalledWith({
      sessionId: 'session-1',
    });
  });

  it('clears the player controller when removing that participant', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });

    renderStoryScene();

    fireEvent.click(await screen.findByLabelText('Участник Игрок (CH_PLAYER_1)'));
    fireEvent.click(screen.getByLabelText('Участник Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByLabelText('Игрок управляет Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByLabelText('Участник Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenLastCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          actors: [
            { controller: 'ai-personal', entityId: 'player', instructions: '', roleLabel: '' },
          ],
          participants: ['player'],
          playerRoleEntityId: null,
          playerRoleMode: 'observer',
        }),
      });
    });
  });

  it('saves unchanged persisted internal player role ids', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['player', 'mila'],
              npcAgents: [],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              playerRoleEntityId: 'mila',
              playerRoleInstructions: 'Игрок действует через Милу.',
              playerRoleLabel: 'Мила',
              playerRoleMode: 'character',
              softLengthTarget: { unit: 'turns', value: null, note: '' },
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
    });

    renderStoryScene();

    fireEvent.click(await screen.findByRole('button', { name: 'Сохранить сцену' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          playerRoleEntityId: 'mila',
          playerRoleLabel: 'Мила',
          playerRoleMode: 'character',
        }),
      });
    });
  });

  it('renders story scene participant summary with ref slugs and without raw unknown ids', async () => {
    mockBridge({
      characterEntities: [storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' })],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['mila', 'legacy-internal-participant'],
              npcAgents: [],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              softLengthTarget: { unit: 'turns', value: null, note: '' },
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
    });

    renderStoryScene();

    expect(await screen.findByLabelText('Участники сцены')).toBeInTheDocument();
    const summary = screen.getByRole('complementary', { name: 'Сводка сцены' });

    expect(
      await within(summary).findByText('Мила (CH_MILA_1), Неизвестная сущность'),
    ).toBeInTheDocument();
    expect(within(summary).queryByText(/legacy-internal-participant/)).not.toBeInTheDocument();
  });

  it('deletes a draft story scene after confirmation and returns to the project hub', async () => {
    const onBackToProject = vi.fn();

    mockBridge({
      loadedSession: session({
        title: 'Сцена у реки',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });
    vi.mocked(window.infinity.sessions.delete).mockResolvedValueOnce({
      id: 'session-1',
      projectId: 'project-1',
    });

    renderStoryScene({ onBackToProject });

    expect(await screen.findByRole('heading', { name: 'Сцена у реки' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить сцену' }));

    const dialog = await screen.findByRole('dialog', { name: 'Удалить сцену?' });

    expect(within(dialog).getByText(/Сцена у реки/u)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(window.infinity.sessions.delete).toHaveBeenCalledWith({ id: 'session-1' });
    });
    expect(onBackToProject).toHaveBeenCalledTimes(1);
  });

  it('renders participant selectors without exposing slug text entry on the story scene edit screen', async () => {
    mockBridge({
      characterEntities: [],
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
          },
        },
      }),
    });

    renderStoryScene();

    expect(await screen.findByLabelText('Участники сцены')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Участники сцены' })).not.toBeInTheDocument();
    expect(screen.getAllByText('Сначала добавьте персонажей в проект.').length).toBeGreaterThan(0);
  });

  it('renders configured character agents as manual scene agent selectors', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
        storyEntity({ id: 'guest', label: 'Гость', refSlug: 'CH_GUEST_1' }),
      ],
      characterAgents: [
        characterAgent({ entityId: 'mila', characterName: 'Мила', displayName: 'Мила' }),
        characterAgent({
          id: null,
          entityId: 'guest',
          refSlug: 'CH_GUEST_1',
          characterName: 'Гость',
          displayName: 'Гость',
          enabled: false,
        }),
      ],
    });

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), {
      target: { value: 'CH_PLAYER_1, CH_MILA_1, CH_GUEST_1' },
    });
    expect(await screen.findByLabelText('Подключить агента Мила (CH_MILA_1)')).toBeVisible();
    fireEvent.click(screen.getByLabelText('Подключить агента Мила (CH_MILA_1)'));
    fireEvent.click(screen.getByLabelText('Подключить агента Гость (CH_GUEST_1)'));
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          npcAgents: [
            { entityId: 'mila', enabled: true, agentMode: 'manual' },
            { entityId: 'guest', enabled: true, agentMode: 'manual' },
          ],
        }),
      });
    });
    expect(window.infinity.storyCharacterAgents.update).toHaveBeenCalledWith({
      projectId: 'project-1',
      entityId: 'guest',
      config: {
        enabled: true,
        displayName: 'Гость',
        publicPersona: 'Теплая и немного неловкая.',
        privateNotes: '',
        goals: ['поддержать разговор'],
        boundaries: ['не давить на игрока'],
      },
    });
    expect(window.infinity.storyCharacterAgents.list).toHaveBeenCalledWith({
      projectId: 'project-1',
    });
  });

  it('enables character agents for ai-personal actors derived from participants', async () => {
    mockBridge({
      characterEntities: [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      characterAgents: [
        characterAgent({
          id: null,
          entityId: 'player',
          refSlug: 'CH_PLAYER_1',
          characterName: 'Игрок',
          displayName: 'Игрок',
          enabled: false,
        }),
        characterAgent({
          id: null,
          entityId: 'mila',
          refSlug: 'CH_MILA_1',
          characterName: 'Мила',
          displayName: 'Мила',
          enabled: false,
        }),
      ],
    });

    renderPreparation();

    await waitForPreparationReady();
    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), {
      target: { value: 'CH_PLAYER_1, CH_MILA_1' },
    });
    fireEvent.change(screen.getByLabelText('Стартовая ситуация'), {
      target: { value: 'Чайник свистит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Начать сцену' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.updatePreparation).toHaveBeenCalledWith({
        sessionId: 'session-1',
        preparation: expect.objectContaining({
          actors: [
            { controller: 'ai-personal', entityId: 'player', instructions: '', roleLabel: '' },
            { controller: 'ai-personal', entityId: 'mila', instructions: '', roleLabel: '' },
          ],
          npcAgents: [],
        }),
      });
    });
    expect(window.infinity.storyCharacterAgents.update).toHaveBeenCalledWith({
      projectId: 'project-1',
      entityId: 'player',
      config: expect.objectContaining({ enabled: true, displayName: 'Игрок' }),
    });
    expect(window.infinity.storyCharacterAgents.update).toHaveBeenCalledWith({
      projectId: 'project-1',
      entityId: 'mila',
      config: expect.objectContaining({ enabled: true, displayName: 'Мила' }),
    });
  });

  it('keeps dirty draft edits and file selections when the session query refetches old data', async () => {
    const oldServerSession = session({
      settings: {
        story: {
          sessionKind: 'scene',
          phase: 'draft',
          preparationRequired: true,
          sceneSetup: {
            confirmed: false,
            confirmedAt: null,
            location: 'Серверная кухня',
            participants: ['player'],
            npcAgents: [],
            openingSituation: 'Старое начало.',
            possibleDevelopments: [],
            softLengthTarget: { unit: 'turns', value: null, note: '' },
            references: {
              fileIds: ['file-1'],
              memoryItemIds: [],
              storyEntityIds: [],
              storyEventIds: [],
            },
          },
        },
      },
    });
    mockBridge({
      files: [
        file({ id: 'file-1', originalName: 'notes.md' }),
        file({ id: 'file-2', originalName: 'map.md' }),
      ],
      loadedSession: oldServerSession,
    });
    const { queryClient } = renderPreparation();

    expect(await screen.findByDisplayValue('Серверная кухня')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Локация'), {
      target: { value: 'Моя новая кухня' },
    });
    fireEvent.click(await screen.findByLabelText('Использовать файл map.md'));

    await act(async () => {
      queryClient.setQueryData(
        ['story-scene-preparation-session', 'session-1'],
        session({
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'draft',
              preparationRequired: true,
              sceneSetup: {
                confirmed: false,
                confirmedAt: null,
                location: 'Серверная столовая',
                participants: ['player'],
                npcAgents: [],
                openingSituation: 'Старое начало.',
                possibleDevelopments: [],
                softLengthTarget: { unit: 'turns', value: null, note: '' },
                references: {
                  fileIds: ['file-1'],
                  memoryItemIds: [],
                  storyEntityIds: [],
                  storyEventIds: [],
                },
              },
            },
          },
          updatedAt: '2026-05-18T09:00:00.000Z',
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByLabelText('Локация')).toHaveValue('Моя новая кухня');
    expect(screen.getByLabelText('Использовать файл notes.md')).toBeChecked();
    expect(screen.getByLabelText('Использовать файл map.md')).toBeChecked();
  });

  it('renders ready placeholder immediately for ready scenes', async () => {
    mockBridge({
      loadedSession: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'ready',
            preparationRequired: false,
            readyAt: '2026-05-18T08:00:00.000Z',
          },
        },
      }),
    });

    renderPreparation();

    expect(await screen.findByText('Сцена готова')).toBeInTheDocument();
    expect(screen.queryByLabelText('Локация')).not.toBeInTheDocument();
    expect(window.infinity.messages.listPage).not.toHaveBeenCalled();
    expect(window.infinity.storyCharacterAgents.list).not.toHaveBeenCalled();
  });

  it('renders non-editable placeholder for playing and completed scenes', async () => {
    for (const phase of ['playing', 'completed'] as const) {
      mockBridge({
        loadedSession: session({
          id: `session-${phase}`,
          settings: {
            story: {
              sessionKind: 'scene',
              phase,
              preparationRequired: false,
            },
          },
        }),
      });

      const view = renderPreparation({ sessionId: `session-${phase}` });

      expect(await screen.findByText('Сцена готова')).toBeInTheDocument();
      expect(screen.queryByLabelText('Локация')).not.toBeInTheDocument();

      view.unmount();
    }
  });

  it('uses the provided back callback for the top back button', async () => {
    const onBackToProject = vi.fn();

    renderPreparation({ onBackToProject });

    fireEvent.click(await screen.findByRole('button', { name: 'Вернуться к проекту' }));

    expect(onBackToProject).toHaveBeenCalledTimes(1);
  });
});

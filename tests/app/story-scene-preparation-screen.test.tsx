import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import {
  buildStoryScenePreparationPayload,
  deriveStoryScenePreparationDraft,
  parseStorySceneTextList,
  validateStoryScenePreparationDraft,
} from '@features/projects/story-scene-preparation-model';
import { StoryScenePreparationScreen } from '@features/projects/StoryScenePreparationScreen';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { defaultStoryScenePlayerRole } from '@shared/story-settings';

type FileDto = IpcResponse<'files:listProjectFiles'>[number];
type Session = NonNullable<IpcResponse<'sessions:get'>>;
type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];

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

function mockBridge({
  characterAgents = [],
  files = [],
  loadedSession = session(),
}: {
  readonly characterAgents?: CharacterAgent[];
  readonly files?: FileDto[];
  readonly loadedSession?: Session;
} = {}): void {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      files: {
        listProjectFiles: vi.fn(async () => files),
      },
      messages: {
        listRecent: vi.fn(),
        listPage: vi.fn(),
        getAround: vi.fn(),
      },
      sessions: {
        get: vi.fn(async () => loadedSession),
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
    } satisfies Partial<ElectronBridge>,
  });
}

describe('story scene preparation model', () => {
  it('derives editable draft values from persisted scene setup', () => {
    const draft = deriveStoryScenePreparationDraft(
      session({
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
              openingSituation: 'Утренний чай уже остыл.',
              possibleDevelopments: ['звонок', 'гость'],
              softLengthTarget: { unit: 'turns', value: 6, note: 'спокойный темп' },
              references: {
                fileIds: ['file-1'],
                memoryItemIds: [],
                storyEntityIds: [],
                storyEventIds: [],
              },
            },
          },
        },
      }),
    );

    expect(draft).toMatchObject({
      location: 'Кухня',
      participantsText: 'player\nmila',
      npcAgentsText: 'mila',
      openingSituation: 'Утренний чай уже остыл.',
      possibleDevelopmentsText: 'звонок\nгость',
      softLengthValue: '6',
      softLengthNote: 'спокойный темп',
      referenceFileIds: ['file-1'],
    });
  });

  it('parses comma and newline separated lists and builds an update payload', () => {
    expect(parseStorySceneTextList('player, mila\nmila\n guest ')).toEqual([
      'player',
      'mila',
      'guest',
    ]);

    const payload = buildStoryScenePreparationPayload({
      location: ' Кухня ',
      participantsText: 'player, mila',
      npcAgentsText: 'mila\nnpc-cook',
      openingSituation: ' Чайник свистит. ',
      possibleDevelopmentsText: 'разговор, звонок',
      softLengthValue: '8',
      softLengthNote: 'коротко',
      referenceFileIds: ['file-1'],
    });

    expect(payload).toEqual({
      location: 'Кухня',
      participants: ['player', 'mila'],
      npcAgents: [
        { entityId: 'mila', enabled: true, agentMode: 'manual' },
        { entityId: 'npc-cook', enabled: true, agentMode: 'manual' },
      ],
      openingSituation: 'Чайник свистит.',
      possibleDevelopments: ['разговор', 'звонок'],
      softLengthTarget: { unit: 'turns', value: 8, note: 'коротко' },
      ...defaultStoryScenePlayerRole,
      references: {
        fileIds: ['file-1'],
        memoryItemIds: [],
        storyEntityIds: [],
        storyEventIds: [],
      },
    });
    expect(payload).not.toHaveProperty('confirmed');
    expect(payload).not.toHaveProperty('confirmedAt');
  });

  it('only accepts whole-number soft length targets', () => {
    for (const softLengthValue of ['8abc', '2.5', '1e3', '-1', '']) {
      expect(
        buildStoryScenePreparationPayload({
          location: 'Кухня',
          participantsText: 'player',
          npcAgentsText: '',
          openingSituation: 'Чайник свистит.',
          possibleDevelopmentsText: '',
          softLengthValue,
          softLengthNote: '',
          referenceFileIds: [],
        }).softLengthTarget.value,
      ).toBeNull();
    }

    expect(
      buildStoryScenePreparationPayload({
        location: 'Кухня',
        participantsText: 'player',
        npcAgentsText: '',
        openingSituation: 'Чайник свистит.',
        possibleDevelopmentsText: '',
        softLengthValue: '12',
        softLengthNote: '',
        referenceFileIds: [],
      }).softLengthTarget.value,
    ).toBe(12);
  });

  it('validates required slice of life preparation fields', () => {
    expect(
      validateStoryScenePreparationDraft({
        location: '',
        participantsText: '',
        npcAgentsText: '',
        openingSituation: '',
        possibleDevelopmentsText: '',
        softLengthValue: '',
        softLengthNote: '',
        referenceFileIds: [],
      }),
    ).toEqual({
      location: 'locationRequired',
      participantsText: 'participantsRequired',
      openingSituation: 'openingSituationRequired',
    });
  });
});

describe('StoryScenePreparationScreen', () => {
  beforeEach(() => {
    mockBridge();
  });

  it('shows validation and does not persist when required fields are missing', async () => {
    renderPreparation();

    fireEvent.click(await screen.findByRole('button', { name: 'Начать сцену' }));

    expect(await screen.findByText('Укажите локацию сцены.')).toBeInTheDocument();
    expect(screen.getByText('Добавьте хотя бы одного участника.')).toBeInTheDocument();
    expect(screen.getByText('Опишите стартовую ситуацию.')).toBeInTheDocument();
    expect(window.infinity.storyScenes.updatePreparation).not.toHaveBeenCalled();
    expect(window.infinity.storyScenes.confirmPreparation).not.toHaveBeenCalled();
  });

  it('clears stale validation errors when edited fields change', async () => {
    renderPreparation();

    fireEvent.click(await screen.findByRole('button', { name: 'Начать сцену' }));

    expect(await screen.findByText('Укажите локацию сцены.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Локация'), { target: { value: 'Кухня' } });

    expect(screen.queryByText('Укажите локацию сцены.')).not.toBeInTheDocument();
    expect(screen.getByText('Добавьте хотя бы одного участника.')).toBeInTheDocument();
    expect(screen.getByText('Опишите стартовую ситуацию.')).toBeInTheDocument();
  });

  it('opens a confirmation modal and cancel does not call story scene persistence', async () => {
    renderPreparation();

    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), { target: { value: 'player' } });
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

    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), { target: { value: 'player' } });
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

    fireEvent.click(await screen.findByRole('button', { name: 'Начать сцену' }));
    expect(await screen.findByText('Укажите локацию сцены.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Локация'), { target: { value: 'Кухня A' } });
    fireEvent.change(screen.getByLabelText('Участники'), { target: { value: 'player' } });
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

    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), { target: { value: 'player' } });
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
      files: [
        file({ id: 'file-1', originalName: 'notes.md' }),
        file({ id: 'file-2', originalName: 'photo.png' }),
      ],
    });

    renderPreparation();

    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), {
      target: { value: 'player, mila' },
    });
    fireEvent.change(screen.getByLabelText('Агенты персонажей'), { target: { value: 'mila' } });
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

  it('renders configured character agents as manual scene agent selectors', async () => {
    mockBridge({
      characterAgents: [
        characterAgent({ entityId: 'mila', characterName: 'Мила', displayName: 'Мила' }),
        characterAgent({
          id: null,
          entityId: 'guest',
          characterName: 'Гость',
          displayName: 'Гость',
          enabled: false,
        }),
      ],
    });

    renderPreparation();

    fireEvent.change(await screen.findByLabelText('Локация'), { target: { value: 'Кухня' } });
    fireEvent.change(screen.getByLabelText('Участники'), {
      target: { value: 'player, mila, guest' },
    });
    fireEvent.click(await screen.findByLabelText('Подключить агента Мила'));
    fireEvent.click(screen.getByLabelText('Подключить агента Гость'));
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

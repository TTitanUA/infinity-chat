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
import {
  buildSceneAssistantPrompt,
  type StorySceneAssistantProfile,
} from '@features/story/story-scene-assistant-prompt';
import {
  applySceneProposalChange,
  createSceneProfileProposal,
} from '@features/story/story-scene-proposals';
import { StorySceneScreen } from '@features/story/StorySceneScreen';
import {
  parseSceneProfilePatchToolCall,
  SCENE_PROFILE_PATCH_TOOL_NAME,
} from '@features/story/story-scene-assistant-tools';
import { StoryScenePreparationScreen } from '@features/projects/StoryScenePreparationScreen';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { defaultStoryScenePlayerRole } from '@shared/story-settings';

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
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
    );

    expect(draft).toMatchObject({
      location: 'Кухня',
      participantsText: 'CH_PLAYER_1\nCH_MILA_1',
      npcAgentsText: 'CH_MILA_1',
      openingSituation: 'Утренний чай уже остыл.',
      possibleDevelopmentsText: 'звонок\nгость',
      softLengthValue: '6',
      softLengthNote: 'спокойный темп',
      referenceFileIds: ['file-1'],
    });
  });

  it('derives non-id placeholders for missing persisted story entity references', () => {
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
              participants: ['player', 'stale-internal-participant'],
              npcAgents: [{ entityId: 'stale-internal-agent', enabled: true, agentMode: 'manual' }],
              openingSituation: 'Утренний чай уже остыл.',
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
      [storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' })],
    );

    expect(draft.participantsText).toBe('CH_PLAYER_1\nНеизвестная сущность');
    expect(draft.npcAgentsText).toBe('Неизвестная сущность');
    expect(draft.participantsText).not.toContain('stale-internal-participant');
    expect(draft.npcAgentsText).not.toContain('stale-internal-agent');
  });

  it('parses comma and newline separated lists and builds an update payload', () => {
    expect(parseStorySceneTextList('player, mila\nmila\n guest ')).toEqual([
      'player',
      'mila',
      'guest',
    ]);

    const payload = buildStoryScenePreparationPayload(
      {
        ...deriveStoryScenePreparationDraft(null),
        location: ' Кухня ',
        participantsText: 'CH_PLAYER_1, CH_MILA_1',
        npcAgentsText: 'CH_MILA_1\nCH_COOK_1',
        openingSituation: ' Чайник свистит. ',
        possibleDevelopmentsText: 'разговор, звонок',
        softLengthValue: '8',
        softLengthNote: 'коротко',
        referenceFileIds: ['file-1'],
      },
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
        storyEntity({ id: 'npc-cook', label: 'Повар', refSlug: 'CH_COOK_1' }),
      ],
    );

    expect(payload).toEqual({
      location: 'Кухня',
      participants: ['player', 'mila'],
      npcAgents: [
        { entityId: 'mila', enabled: true, agentMode: 'manual' },
        { entityId: 'npc-cook', enabled: true, agentMode: 'manual' },
      ],
      actors: [
        { controller: 'ai-personal', entityId: 'player', instructions: '', roleLabel: '' },
        { controller: 'ai-personal', entityId: 'mila', instructions: '', roleLabel: '' },
        { controller: 'ai-personal', entityId: 'npc-cook', instructions: '', roleLabel: '' },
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

  it('builds agentic actors while preserving legacy participants and npc agents', () => {
    const payload = buildStoryScenePreparationPayload(
      {
        ...deriveStoryScenePreparationDraft(null),
        location: 'Кухня',
        participantsText: 'CH_PLAYER_1, CH_MILA_1, CH_COOK_1',
        npcAgentsText: 'CH_MILA_1, CH_PLAYER_1',
        openingSituation: 'Чайник свистит.',
        playerRoleEntityId: 'CH_PLAYER_1',
        playerRoleInstructions: '  Игрок действует через персонажа.  ',
        playerRoleLabel: '  Игрок  ',
        playerRoleMode: 'character',
      },
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
        storyEntity({ id: 'npc-cook', label: 'Повар', refSlug: 'CH_COOK_1' }),
      ],
    );

    expect(payload.participants).toEqual(['player', 'mila', 'npc-cook']);
    expect(payload.npcAgents).toEqual([
      { entityId: 'mila', enabled: true, agentMode: 'manual' },
      { entityId: 'player', enabled: true, agentMode: 'manual' },
    ]);
    expect(payload.actors).toEqual([
      {
        controller: 'player',
        entityId: 'player',
        instructions: 'Игрок действует через персонажа.',
        roleLabel: 'Игрок',
      },
      { controller: 'ai-personal', entityId: 'mila', instructions: '', roleLabel: '' },
      { controller: 'ai-personal', entityId: 'npc-cook', instructions: '', roleLabel: '' },
    ]);
  });

  it('appends npc-only agentic actors without duplicating participant actors', () => {
    const payload = buildStoryScenePreparationPayload(
      {
        ...deriveStoryScenePreparationDraft(null),
        location: 'Кухня',
        participantsText: 'CH_PLAYER_1, CH_MILA_1',
        npcAgentsText: 'CH_MILA_1\nCH_COOK_1\nCH_COOK_1',
        openingSituation: 'Чайник свистит.',
      },
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
        storyEntity({ id: 'npc-cook', label: 'Повар', refSlug: 'CH_COOK_1' }),
      ],
    );

    expect(payload.participants).toEqual(['player', 'mila']);
    expect(payload.npcAgents).toEqual([
      { entityId: 'mila', enabled: true, agentMode: 'manual' },
      { entityId: 'npc-cook', enabled: true, agentMode: 'manual' },
    ]);
    expect(payload.actors).toEqual([
      { controller: 'ai-personal', entityId: 'player', instructions: '', roleLabel: '' },
      { controller: 'ai-personal', entityId: 'mila', instructions: '', roleLabel: '' },
      { controller: 'ai-personal', entityId: 'npc-cook', instructions: '', roleLabel: '' },
    ]);
  });

  it('derives legacy draft lists from persisted actors when old fields are absent', () => {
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
              participants: [],
              actors: [
                {
                  controller: 'player',
                  entityId: 'player',
                  instructions: '',
                  roleLabel: 'Игрок',
                },
                {
                  controller: 'ai-personal',
                  entityId: 'mila',
                  instructions: '',
                  roleLabel: '',
                },
              ],
              npcAgents: [],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              playerRoleEntityId: 'player',
              playerRoleLabel: 'Игрок',
              playerRoleMode: 'character',
              playerRoleInstructions: 'Игрок действует через персонажа.',
              softLengthTarget: { unit: 'turns', value: null, note: '' },
              references: { fileIds: [], memoryItemIds: [], storyEntityIds: [], storyEventIds: [] },
            },
          },
        },
      }),
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
    );

    expect(draft.participantsText).toBe('CH_PLAYER_1\nCH_MILA_1');
    expect(draft.npcAgentsText).toBe('CH_MILA_1');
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

  it('reports unresolved story entity references before building a payload', () => {
    expect(
      validateStoryScenePreparationDraft(
        {
          location: 'Кухня',
          participantsText: 'CH_UNKNOWN_1',
          npcAgentsText: 'CH_MILA_1',
          openingSituation: 'Чайник свистит.',
          possibleDevelopmentsText: '',
          softLengthValue: '',
          softLengthNote: '',
          referenceFileIds: [],
        },
        [storyEntity()],
      ),
    ).toEqual({
      participantsText: 'participantsUnknownReference',
    });
  });

  it('reports slug references as unresolved when the entity reference directory is unavailable', () => {
    expect(
      validateStoryScenePreparationDraft({
        location: 'Кухня',
        participantsText: 'CH_MILA_1',
        npcAgentsText: 'CH_UNKNOWN_1',
        openingSituation: 'Чайник свистит.',
        possibleDevelopmentsText: '',
        softLengthValue: '',
        softLengthNote: '',
        referenceFileIds: [],
      }),
    ).toEqual({
      participantsText: 'storyEntityReferencesUnavailable',
      npcAgentsText: 'storyEntityReferencesUnavailable',
    });

    expect(() =>
      buildStoryScenePreparationPayload({
        location: 'Кухня',
        participantsText: 'CH_MILA_1',
        npcAgentsText: '',
        openingSituation: 'Чайник свистит.',
        possibleDevelopmentsText: '',
        softLengthValue: '',
        softLengthNote: '',
        referenceFileIds: [],
      }),
    ).toThrow('Story entity references are required');
  });

  it('rejects slug-like player role ids unless they resolve through the entity directory', () => {
    const draft = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      participantsText: 'CH_MILA_1',
      npcAgentsText: '',
      openingSituation: 'Чайник свистит.',
      playerRoleEntityId: 'CH_MILA_1',
    };

    expect(() => buildStoryScenePreparationPayload(draft)).toThrow(
      'Story entity references are required',
    );

    expect(buildStoryScenePreparationPayload(draft, [storyEntity()]).playerRoleEntityId).toBe(
      'mila',
    );

    expect(() =>
      buildStoryScenePreparationPayload(
        {
          ...draft,
          playerRoleEntityId: 'CH_UNKNOWN_1',
        },
        [storyEntity()],
      ),
    ).toThrow('Unknown story entity reference');
  });

  it('keeps known internal player role ids while resolving typed role references', () => {
    const baseDraft = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      participantsText: 'CH_MILA_1',
      npcAgentsText: '',
      openingSituation: 'Чайник свистит.',
      playerRoleMode: 'character' as const,
    };
    const entities = [storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' })];

    expect(
      buildStoryScenePreparationPayload(
        {
          ...baseDraft,
          playerRoleEntityId: 'mila',
        },
        entities,
      ).playerRoleEntityId,
    ).toBe('mila');
    expect(
      buildStoryScenePreparationPayload(
        {
          ...baseDraft,
          playerRoleEntityId: 'Мила',
        },
        entities,
      ).playerRoleEntityId,
    ).toBe('mila');
    expect(
      buildStoryScenePreparationPayload(
        {
          ...baseDraft,
          playerRoleEntityId: 'CH_MILA_1',
        },
        entities,
      ).playerRoleEntityId,
    ).toBe('mila');
  });
});

describe('story scene assistant tools', () => {
  it('parses playerRoleRefSlug and keeps legacy playerRoleEntityId as a fallback alias', () => {
    const parsed = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Меняем сцену.',
        locationRefSlug: 'LC_TRAIN_1',
        participantRefSlugs: ['CH_PLAYER_1', 'CH_MILA_1'],
        npcAgentRefSlugs: ['CH_MILA_1'],
        playerRoleRefSlug: 'CH_MILA_1',
      }),
    );

    expect(parsed?.patch).toMatchObject({
      locationRefSlug: 'LC_TRAIN_1',
      npcAgentRefSlugs: ['CH_MILA_1'],
      participantRefSlugs: ['CH_PLAYER_1', 'CH_MILA_1'],
      playerRoleRefSlug: 'CH_MILA_1',
    });

    expect(
      parseSceneProfilePatchToolCall(
        JSON.stringify({
          tool: SCENE_PROFILE_PATCH_TOOL_NAME,
          playerRoleEntityId: 'legacy-character-id',
        }),
      )?.patch.playerRoleRefSlug,
    ).toBe('legacy-character-id');
  });

  it('parses playerActorRefSlug and aiActorRefSlugs compatibility aliases', () => {
    const parsed = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Контроллеры сцены.',
        playerActorRefSlug: ' CH_MAKSIM_1 ',
        aiActorRefSlugs: ['CH_ALINA_1', ' CH_ALINA_1 ', 42, true, 'CH_GUEST_1', ''],
      }),
    );

    expect(parsed?.patch).toMatchObject({
      playerActorRefSlug: 'CH_MAKSIM_1',
      playerRoleMode: 'character',
      playerRoleRefSlug: 'CH_MAKSIM_1',
      aiActorRefSlugs: ['CH_ALINA_1', 'CH_GUEST_1'],
    });
  });

  it('parses actorControllers aliases', () => {
    const parsed = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Контроллеры сцены.',
        actorControllers: [
          { refSlug: ' CH_MAKSIM_1 ', controller: 'player' },
          { refSlug: 'CH_ALINA_1', controller: 'ai-personal' },
          { refSlug: 'CH_ALINA_1', controller: 'player' },
          { refSlug: '', controller: 'ai-personal' },
          { refSlug: 'CH_BAD_1', controller: 'director' },
        ],
      }),
    );

    expect(parsed?.patch).toMatchObject({
      playerRoleMode: 'character',
      playerRoleRefSlug: 'CH_MAKSIM_1',
      actorControllers: [
        { refSlug: 'CH_MAKSIM_1', controller: 'player' },
        { refSlug: 'CH_ALINA_1', controller: 'ai-personal' },
      ],
    });
  });

  it('prompts the Scene assistant with actor controller aliases and slug-only examples', () => {
    const prompt = buildSceneAssistantPrompt(
      {
        id: 'project-1',
        title: 'История',
        type: 'interactive-story',
        createdAt: '2026-05-18T07:00:00.000Z',
        updatedAt: '2026-05-18T07:00:00.000Z',
        settings: {},
        storySetup: null,
      },
      {
        entityReferenceDirectory: 'Мила (CH_MILA_1) - character',
        location: 'Кухня',
        availableLocations: [
          {
            label: 'Поезд',
            refSlug: 'LC_TRAIN_1',
            summary: 'Вагон по пути в деревню.',
          },
        ],
        npcAgentsText: 'CH_MILA_1',
        openingSituation: 'Чайник свистит.',
        participantsText: 'CH_PLAYER_1\nCH_MILA_1',
        playerRoleInstructions: 'Игрок действует через Милу.',
        playerRoleLabel: 'Мила',
        playerRoleMode: 'character',
        playerRoleRefSlug: 'CH_MILA_1',
        possibleDevelopmentsText: '',
        projectTitle: 'История',
        sceneId: 'scene-1',
        softLengthNote: '',
        softLengthValue: '',
        title: 'Сцена 1',
      } satisfies StorySceneAssistantProfile,
    );

    expect(prompt).toContain('Мила (CH_MILA_1) - character');
    expect(prompt).toContain('"locationRefSlug":"LC_POEZD_1"');
    expect(prompt).toContain('"participantRefSlugs":["CH_MAKSIM_1","CH_ALINA_1"]');
    expect(prompt).toContain('"npcAgentRefSlugs":["CH_ALINA_1"]');
    expect(prompt).toContain('"playerActorRefSlug":"CH_MAKSIM_1"');
    expect(prompt).toContain('"aiActorRefSlugs":["CH_ALINA_1"]');
    expect(prompt).toContain('"actorControllers"');
    expect(prompt).toContain('"controller":"player"');
    expect(prompt).toContain('"controller":"ai-personal"');
    expect(prompt).toContain('заполни все поля карточки сцены');
    expect(prompt).toContain('"playerRoleRefSlug":"CH_MAKSIM_1"');
    expect(prompt).toContain('Не используй UUID');
    expect(prompt).toContain('внутренние id');
    expect(prompt).not.toContain('playerRoleEntityId');
    expect(prompt).not.toContain('id-1');
  });

  it('applies playerRoleRefSlug proposals as internal player role ids with friendly diff labels', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Меняем роль.',
        playerRoleMode: 'character',
        playerRoleRefSlug: 'CH_MILA_1',
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_MILA_1',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [storyEntity()]);

    expect(proposal?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: 'playerRoleEntityId',
          nextValue: 'mila',
          displayNextValue: 'Мила (CH_MILA_1)',
        }),
      ]),
    );

    const roleChange = proposal?.changes.find((change) => change.field === 'playerRoleEntityId');

    expect(roleChange).toBeDefined();
    expect(applySceneProposalChange(form, roleChange!)).toMatchObject({
      playerRoleEntityId: 'mila',
    });
  });

  it('applies actorControllers proposals through participant and player role fields', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Назначаем контроллеров.',
        actorControllers: [
          { refSlug: 'CH_MAKSIM_1', controller: 'player' },
          { refSlug: 'CH_ALINA_1', controller: 'ai-personal' },
        ],
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [
      storyEntity({ id: 'maksim', label: 'Максим', refSlug: 'CH_MAKSIM_1' }),
      storyEntity({ id: 'alina', label: 'Алина', refSlug: 'CH_ALINA_1' }),
    ]);

    expect(proposal?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          displayNextValue: 'Максим (CH_MAKSIM_1)\nАлина (CH_ALINA_1)',
          field: 'participantsText',
          nextValue: 'CH_MAKSIM_1\nCH_ALINA_1',
        }),
        expect.objectContaining({
          field: 'playerRoleMode',
          nextValue: 'character',
        }),
        expect.objectContaining({
          displayNextValue: 'Максим (CH_MAKSIM_1)',
          field: 'playerRoleEntityId',
          nextValue: 'maksim',
        }),
        expect.objectContaining({
          field: 'playerRoleLabel',
          nextValue: 'Максим',
        }),
        expect.objectContaining({
          field: 'playerRoleInstructions',
          nextValue: 'Игрок действует через выбранного персонажа сцены.',
        }),
      ]),
    );

    const nextForm = proposal!.changes.reduce(applySceneProposalChange, form);

    expect(nextForm).toMatchObject({
      participantsText: 'CH_MAKSIM_1\nCH_ALINA_1',
      playerRoleMode: 'character',
      playerRoleEntityId: 'maksim',
      playerRoleLabel: 'Максим',
      playerRoleInstructions: 'Игрок действует через выбранного персонажа сцены.',
    });
    expect(nextForm.npcAgentsText).toBe('');
  });

  it('applies playerActorRefSlug and aiActorRefSlugs through scene form fields', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Назначаем роли.',
        playerActorRefSlug: 'CH_MAKSIM_1',
        aiActorRefSlugs: ['CH_ALINA_1', 'CH_MAKSIM_1'],
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [
      storyEntity({ id: 'maksim', label: 'Максим', refSlug: 'CH_MAKSIM_1' }),
      storyEntity({ id: 'alina', label: 'Алина', refSlug: 'CH_ALINA_1' }),
    ]);
    const nextForm = proposal!.changes.reduce(applySceneProposalChange, form);

    expect(nextForm).toMatchObject({
      participantsText: 'CH_MAKSIM_1\nCH_ALINA_1',
      playerRoleMode: 'character',
      playerRoleEntityId: 'maksim',
      playerRoleLabel: 'Максим',
    });
    expect(nextForm.npcAgentsText).toBe('');
  });

  it('unions actorControllers refs with current participants unless participants are explicit', () => {
    const characters = [
      storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      storyEntity({ id: 'maksim', label: 'Максим', refSlug: 'CH_MAKSIM_1' }),
      storyEntity({ id: 'alina', label: 'Алина', refSlug: 'CH_ALINA_1' }),
    ];
    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_MILA_1',
      title: 'Сцена 1',
    };
    const aliasToolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Добавляем контроллера.',
        actorControllers: [{ refSlug: 'CH_MAKSIM_1', controller: 'player' }],
      }),
    );
    const explicitToolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Явный список участников.',
        participantRefSlugs: ['CH_ALINA_1'],
        actorControllers: [{ refSlug: 'CH_MAKSIM_1', controller: 'player' }],
      }),
    );

    expect(aliasToolCall).not.toBeNull();
    expect(explicitToolCall).not.toBeNull();

    const aliasNextForm = createSceneProfileProposal(
      aliasToolCall!,
      form,
      characters,
    )!.changes.reduce(applySceneProposalChange, form);
    const explicitNextForm = createSceneProfileProposal(
      explicitToolCall!,
      form,
      characters,
    )!.changes.reduce(applySceneProposalChange, form);

    expect(aliasNextForm.participantsText).toBe('CH_MILA_1\nCH_MAKSIM_1');
    expect(explicitNextForm.participantsText).toBe('CH_ALINA_1');
  });

  it('treats actorControllers as authoritative over compatibility actor aliases', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Контроллеры сцены.',
        actorControllers: [{ refSlug: 'CH_ALINA_1', controller: 'ai-personal' }],
        playerActorRefSlug: 'CH_MAKSIM_1',
        playerRoleRefSlug: 'CH_MAKSIM_1',
        aiActorRefSlugs: ['CH_MILA_1'],
      }),
    );

    expect(toolCall?.patch).toMatchObject({
      actorControllers: [{ refSlug: 'CH_ALINA_1', controller: 'ai-personal' }],
    });
    expect(toolCall?.patch.playerActorRefSlug).toBeUndefined();
    expect(toolCall?.patch.playerRoleRefSlug).toBeUndefined();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [
      storyEntity({ id: 'maksim', label: 'Максим', refSlug: 'CH_MAKSIM_1' }),
      storyEntity({ id: 'alina', label: 'Алина', refSlug: 'CH_ALINA_1' }),
      storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
    ]);
    const nextForm = proposal!.changes.reduce(applySceneProposalChange, form);

    expect(nextForm.participantsText).toBe('CH_ALINA_1');
    expect(nextForm.playerRoleEntityId).toBeNull();
    expect(nextForm.playerRoleMode).toBe('observer');
  });

  it('applies location and participant ref slug proposals with friendly diff labels', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Создаем сцену.',
        locationRefSlug: 'LC_TRAIN_1',
        participantRefSlugs: ['CH_PLAYER_1', 'CH_MILA_1'],
        npcAgentRefSlugs: ['CH_MILA_1'],
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: '',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_PLAYER_1',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(
      toolCall!,
      form,
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
      [
        storyEntity({
          id: 'location-train',
          kindId: 'location',
          label: 'Поезд',
          refSlug: 'LC_TRAIN_1',
        }),
      ],
    );

    expect(proposal?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          displayNextValue: 'Поезд (LC_TRAIN_1)',
          field: 'location',
          nextValue: 'Поезд',
        }),
        expect.objectContaining({
          displayNextValue: 'Игрок (CH_PLAYER_1)\nМила (CH_MILA_1)',
          field: 'participantsText',
          nextValue: 'CH_PLAYER_1\nCH_MILA_1',
        }),
        expect.objectContaining({
          displayNextValue: 'Мила (CH_MILA_1)',
          field: 'npcAgentsText',
          nextValue: 'CH_MILA_1',
        }),
      ]),
    );
  });

  it('keeps unknown playerRoleRefSlug proposals visible and invalid', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Меняем роль.',
        playerRoleMode: 'character',
        playerRoleRefSlug: 'CH_UNKNOWN_1',
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_MILA_1',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [storyEntity()]);
    const roleChange = proposal?.changes.find((change) => change.field === 'playerRoleEntityId');

    expect(roleChange).toMatchObject({
      displayNextValue: 'Неизвестная сущность',
      validationError: 'Неизвестная ссылка на сущность истории.',
    });
    expect(applySceneProposalChange(form, roleChange!)).toMatchObject({
      playerRoleEntityId: null,
    });
  });

  it('keeps unknown playerActorRefSlug and aiActorRefSlugs visible and invalid', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Назначаем неизвестного.',
        playerActorRefSlug: 'CH_UNKNOWN_1',
        aiActorRefSlugs: ['CH_MILA_1'],
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_MILA_1',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [storyEntity()]);
    const participantsChange = proposal?.changes.find(
      (change) => change.field === 'participantsText',
    );
    const roleChange = proposal?.changes.find((change) => change.field === 'playerRoleEntityId');

    expect(participantsChange).toMatchObject({
      displayNextValue: 'Мила (CH_MILA_1)\nНеизвестная сущность',
      nextValue: 'CH_MILA_1\nCH_UNKNOWN_1',
      validationError: 'Неизвестная ссылка на сущность истории.',
    });
    expect(roleChange).toMatchObject({
      displayNextValue: 'Неизвестная сущность',
      validationError: 'Неизвестная ссылка на сущность истории.',
    });
    expect(applySceneProposalChange(form, participantsChange!)).toMatchObject({
      participantsText: 'CH_MILA_1',
    });
    expect(applySceneProposalChange(form, roleChange!)).toMatchObject({
      playerRoleEntityId: null,
    });
  });

  it('keeps unknown participant and NPC ref slug proposals visible and invalid', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Меняем участников.',
        participantsText: 'CH_MILA_1\nCH_UNKNOWN_1',
        npcAgentsText: 'CH_GHOST_1',
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_MILA_1',
      npcAgentsText: '',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [storyEntity()]);
    const participantsChange = proposal?.changes.find(
      (change) => change.field === 'participantsText',
    );
    const npcAgentsChange = proposal?.changes.find((change) => change.field === 'npcAgentsText');

    expect(participantsChange).toMatchObject({
      displayNextValue: 'Мила (CH_MILA_1)\nНеизвестная сущность',
      nextValue: 'CH_MILA_1\nCH_UNKNOWN_1',
      validationError: 'Неизвестная ссылка на сущность истории.',
    });
    expect(npcAgentsChange).toMatchObject({
      displayNextValue: 'Неизвестная сущность',
      nextValue: 'CH_GHOST_1',
      validationError: 'Неизвестная ссылка на сущность истории.',
    });
    expect(applySceneProposalChange(form, participantsChange!)).toMatchObject({
      participantsText: 'CH_MILA_1',
    });
    expect(applySceneProposalChange(form, npcAgentsChange!)).toMatchObject({
      npcAgentsText: '',
    });
  });

  it('sanitizes unresolved internal ids in scene proposal diff display values', () => {
    const toolCall = parseSceneProfilePatchToolCall(
      JSON.stringify({
        tool: SCENE_PROFILE_PATCH_TOOL_NAME,
        summary: 'Меняем участников.',
        participantsText: 'CH_MILA_1\nlegacy-internal-participant',
        npcAgentsText: 'legacy-internal-agent',
        playerRoleEntityId: 'legacy-character-id',
      }),
    );

    expect(toolCall).not.toBeNull();

    const form = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      openingSituation: 'Чайник свистит.',
      participantsText: 'CH_MILA_1',
      npcAgentsText: '',
      playerRoleEntityId: 'stale-player-role-id',
      title: 'Сцена 1',
    };
    const proposal = createSceneProfileProposal(toolCall!, form, [storyEntity()]);
    const visibleValues = proposal?.changes.flatMap((change) => [
      change.displayPreviousValue ?? '',
      change.displayNextValue ?? '',
    ]);

    expect(visibleValues).toEqual(
      expect.arrayContaining(['Мила (CH_MILA_1)\nНеизвестная сущность', 'Неизвестная сущность']),
    );
    expect(visibleValues?.join('\n')).not.toContain('legacy-internal-participant');
    expect(visibleValues?.join('\n')).not.toContain('legacy-internal-agent');
    expect(visibleValues?.join('\n')).not.toContain('legacy-character-id');
    expect(visibleValues?.join('\n')).not.toContain('stale-player-role-id');
  });
});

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

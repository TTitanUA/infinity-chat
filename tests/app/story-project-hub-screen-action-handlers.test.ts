import { describe, expect, it, vi } from 'vitest';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  createStoryProjectHubScreenActionHandlers,
  type StoryProjectHubScreenActionHandlersInput,
} from '@features/story/story-project-hub-screen-action-handlers';
import type {
  StoryCodexEntity,
  StoryCodexRelation,
  StoryHubSession,
  StorySetup,
} from '@features/story/story-project-hub-map-model';
import type { StoryMapLoadState } from '@features/story/story-project-hub-map-state';

type Session = IpcResponse<'sessions:list'>[number];
type AssistantSettings = IpcResponse<'projectAiChats:getSettings'>;

const storySetup = (overrides: Partial<StorySetup> = {}): StorySetup => ({
  draftMarkdown: 'Ника приезжает в дом у реки.',
  setupPhase: 'template-selected',
  templateId: 'slice-of-life',
  ...overrides,
});

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-06-09T10:00:00.000Z',
  id: 'character-nika',
  kindId: 'character',
  label: 'Ника',
  projectId: 'project-1',
  refSlug: 'CH_NIKA_1',
  status: 'active',
  summary: 'Ищет тайный ход.',
  updatedAt: '2026-06-09T10:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storyRelation = (overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation => ({
  attributes: {},
  createdAt: '2026-06-09T10:05:00.000Z',
  id: 'relation-delete',
  projectId: 'project-1',
  relationType: 'знает',
  sourceEntityId: 'character-nika',
  status: 'active',
  strength: 30,
  targetEntityId: 'location-house',
  updatedAt: '2026-06-09T10:05:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storySession = (overrides: Partial<StoryHubSession> = {}): StoryHubSession => ({
  archivedAt: null,
  createdAt: '2026-06-09T10:10:00.000Z',
  id: 'scene-1',
  projectId: 'project-1',
  settings: {
    story: {
      sessionKind: 'scene',
    },
  },
  summary: null,
  title: 'Сцена 1',
  updatedAt: '2026-06-09T10:10:00.000Z',
  ...overrides,
});

const assistantSettings = (overrides: Partial<AssistantSettings> = {}): AssistantSettings => ({
  chatKey: 'story-readiness-audit',
  chatModelId: 'model-chat',
  createdAt: '2026-06-09T10:20:00.000Z',
  id: 'settings-readiness',
  projectId: 'project-1',
  providerId: 'provider-local',
  settings: {},
  temperature: 0.7,
  topP: 1,
  updatedAt: '2026-06-09T10:20:00.000Z',
  ...overrides,
});

const mapLoadState = (overrides: Partial<StoryMapLoadState> = {}): StoryMapLoadState => ({
  entities: [storyEntity()],
  relations: [storyRelation({ id: 'relation-keep' }), storyRelation()],
  sessions: [storySession()],
  status: 'loaded',
  ...overrides,
});

describe('createStoryProjectHubScreenActionHandlers', () => {
  it('selects the default Story template and respects the busy guard', async () => {
    const selectStoryTemplate = vi.fn(async () => undefined);
    const onProjectChanged = vi.fn(async () => undefined);
    const setIsSelectingTemplate = vi.fn();
    const setSelectionError = vi.fn();
    const handlers = createStoryProjectHubScreenActionHandlers(
      createHandlersInput({
        onProjectChanged,
        selectStoryTemplate,
        setIsSelectingTemplate,
        setSelectionError,
      }),
    );

    await handlers.handleSelectTemplate();

    expect(selectStoryTemplate).toHaveBeenCalledWith({
      projectId: 'project-1',
      templateId: 'slice-of-life',
    });
    expect(onProjectChanged).toHaveBeenCalledTimes(1);
    expect(setIsSelectingTemplate.mock.calls).toEqual([[true], [false]]);
    expect(setSelectionError).toHaveBeenCalledWith(null);

    await createStoryProjectHubScreenActionHandlers(
      createHandlersInput({
        isSelectingTemplate: true,
        selectStoryTemplate,
      }),
    ).handleSelectTemplate();

    expect(selectStoryTemplate).toHaveBeenCalledTimes(1);
  });

  it('binds relation delete and manual create callbacks to current Hub snapshots', async () => {
    const currentMapState = mapLoadState();
    const archivedRelation = storyRelation({ id: 'relation-delete', status: 'archived' });
    const createdScene = storySession({ id: 'scene-created', title: 'Сцена 2' });
    let nextMapState: StoryMapLoadState | null = null;
    const archiveRelation = vi.fn(async () => archivedRelation);
    const createScene = vi.fn(async () => createdScene);
    const setMapLoadState = vi.fn((updater: (current: StoryMapLoadState) => StoryMapLoadState) => {
      nextMapState = updater(currentMapState);
    });
    const setRelationDeleteTargetId = vi.fn();
    const setRelationDeleteStatus = vi.fn();
    const setRelationDeleteErrorMessage = vi.fn();
    const setRelationActionStatus = vi.fn();
    const openCreatedScene = vi.fn();
    const handlers = createStoryProjectHubScreenActionHandlers(
      createHandlersInput({
        archiveRelation,
        createScene,
        mapLoadState: currentMapState,
        openCreatedScene,
        relationDeleteTarget: { id: 'relation-delete' },
        setMapLoadState,
        setRelationActionStatus,
        setRelationDeleteErrorMessage,
        setRelationDeleteStatus,
        setRelationDeleteTargetId,
      }),
    );

    handlers.handleRelationDeleteRequest('relation-delete');

    expect(setRelationDeleteTargetId).toHaveBeenCalledWith('relation-delete');
    expect(setRelationDeleteStatus).toHaveBeenCalledWith('idle');
    expect(setRelationDeleteErrorMessage).toHaveBeenCalledWith('');

    await handlers.handleRelationDeleteConfirm();

    expect(archiveRelation).toHaveBeenCalledWith({
      id: 'relation-delete',
      projectId: 'project-1',
    });
    expect(nextMapState?.relations.map((relation) => relation.id)).toEqual(['relation-keep']);
    expect(setRelationActionStatus).toHaveBeenCalledWith({
      message: 'Связь удалена.',
      tone: 'success',
    });

    await handlers.handleCreateEntity('scenes');

    expect(createScene).toHaveBeenCalledWith({
      projectId: 'project-1',
      title: 'Сцена 2',
    });
    expect(openCreatedScene).toHaveBeenCalledWith('scene-created');
  });

  it('binds readiness audit callbacks with injected assistant dependencies', async () => {
    const currentMapState = mapLoadState({
      entities: [
        storyEntity(),
        storyEntity({
          id: 'location-house',
          kindId: 'location',
          label: 'Дом',
          refSlug: 'LOC_HOUSE_1',
          summary: 'Дом у реки.',
        }),
      ],
    });
    const listSessions = vi.fn(async () => [
      storySession({
        id: 'session-readiness',
        settings: {
          storyReadinessAudit: {
            kind: 'story-readiness-audit',
            version: 1,
          },
        },
        title: 'AI аудит: готовность к сценам',
      }),
    ]);
    const sendToolMessage = vi.fn(async (input) => {
      expect(input.content).toContain('Ника приезжает в дом у реки.');

      return {
        assistantMessage: {
          content: '  Готовность: можно начинать.  ',
        },
      };
    });
    const setReadinessAuditState = vi.fn();
    const handlers = createStoryProjectHubScreenActionHandlers(
      createHandlersInput({
        getAssistantSettings: vi.fn(async () => assistantSettings()),
        listEntities: vi.fn(async () => currentMapState.entities),
        listSessions,
        mapLoadState: currentMapState,
        sendToolMessage,
        setReadinessAuditState,
      }),
    );

    await handlers.handleRunStoryReadinessAudit();

    expect(listSessions).toHaveBeenCalledWith({ projectId: 'project-1' });
    expect(sendToolMessage).toHaveBeenCalledWith({
      content: expect.stringContaining('Проверь, готова ли эта интерактивная история'),
      projectId: 'project-1',
      runtimeSettings: expect.objectContaining({
        chatModelId: 'model-chat',
        providerId: 'provider-local',
      }),
      sessionId: 'session-readiness',
    });
    expect(setReadinessAuditState).toHaveBeenLastCalledWith({
      content: 'Готовность: можно начинать.',
      stage: 'done',
    });
  });
});

function createHandlersInput(
  overrides: Partial<StoryProjectHubScreenActionHandlersInput<Session>> = {},
): StoryProjectHubScreenActionHandlersInput<Session> {
  return {
    archiveRelation: vi.fn(async () => storyRelation({ status: 'archived' })),
    createEntity: vi.fn(async () => storyEntity()),
    createLowPrecisionRuntimeSettings: (settings) => settings,
    createScene: vi.fn(async () => storySession({ id: 'scene-created', title: 'Сцена 2' })),
    createSession: vi.fn(async (input: IpcRequest<'sessions:create'>) =>
      storySession({
        id: 'session-created',
        settings: input.settings,
        title: input.title,
      }),
    ),
    getAssistantSettings: vi.fn(async () => assistantSettings()),
    isCreatingEntity: false,
    isRunningReadinessAudit: false,
    isSelectingTemplate: false,
    listEntities: vi.fn(async () => mapLoadState().entities),
    listSessions: vi.fn(async () => []),
    mapLoadState: mapLoadState(),
    onProjectChanged: vi.fn(async () => undefined),
    openCreatedScene: vi.fn(),
    project: {
      id: 'project-1',
      title: 'Лето у реки',
    },
    relationDeleteStatus: 'idle',
    relationDeleteTarget: null,
    selectStoryTemplate: vi.fn(async () => undefined),
    sendToolMessage: vi.fn(async () => ({
      assistantMessage: {
        content: 'Готово.',
      },
    })),
    setIsCreatingEntity: vi.fn(),
    setIsRunningReadinessAudit: vi.fn(),
    setIsSelectingTemplate: vi.fn(),
    setLayerActionStatus: vi.fn(),
    setMapLoadState: vi.fn(),
    setReadinessAuditState: vi.fn(),
    setRelationActionStatus: vi.fn(),
    setRelationDeleteErrorMessage: vi.fn(),
    setRelationDeleteStatus: vi.fn(),
    setRelationDeleteTargetId: vi.fn(),
    setSelectedNodeId: vi.fn(),
    setSelectionError: vi.fn(),
    storySetup: storySetup(),
    updateSessionPrompt: vi.fn(async () => undefined),
    ...overrides,
  };
}

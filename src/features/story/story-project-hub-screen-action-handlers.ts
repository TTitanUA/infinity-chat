import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { runStoryHubManualCreateFlow } from './story-project-hub-manual-create-actions';
import type {
  StoryCodexEntity,
  StoryHubLayerId,
  StoryHubSession,
  StorySetup,
} from './story-project-hub-map-model';
import type { StoryMapLoadState } from './story-project-hub-map-state';
import { runStoryHubReadinessAuditFlow } from './story-project-hub-readiness-audit-actions';
import {
  cancelStoryHubRelationDelete,
  confirmStoryHubRelationDelete,
  requestStoryHubRelationDelete,
  type StoryHubRelationDeleteStatus,
} from './story-project-hub-relation-delete-actions';
import type {
  ReadinessAuditState,
  RelationDeleteTarget,
  StoryLayerActionStatus,
} from './story-project-hub-ui';

type StoryProjectHubSetter<T> = (value: T) => void;
type StoryProjectHubMapStateSetter = (
  updater: (current: StoryMapLoadState) => StoryMapLoadState,
) => void;
type StoryProjectHubProject = {
  readonly id: string;
  readonly title: string;
};
type StoryAssistantSettings = IpcResponse<'projectAiChats:getSettings'>;
type StoryAssistantRuntimeSettings = IpcRequest<'chatRuntime:sendMessage'>['runtimeSettings'];

export type StoryProjectHubScreenActionHandlersInput<TSession extends StoryHubSession> = {
  readonly archiveRelation: (input: IpcRequest<'storyCodex:archiveRelation'>) => Promise<unknown>;
  readonly createEntity: (
    input: IpcRequest<'storyCodex:createEntity'>,
  ) => Promise<IpcResponse<'storyCodex:createEntity'>>;
  readonly createLowPrecisionRuntimeSettings: (
    settings: StoryAssistantRuntimeSettings,
  ) => StoryAssistantRuntimeSettings;
  readonly createScene: (
    input: IpcRequest<'storyScenes:create'>,
  ) => Promise<IpcResponse<'storyScenes:create'>>;
  readonly createSession: (input: IpcRequest<'sessions:create'>) => Promise<TSession>;
  readonly getAssistantSettings: (input: {
    readonly chatKey: string;
    readonly projectId: string;
  }) => Promise<StoryAssistantSettings>;
  readonly isCreatingEntity: boolean;
  readonly isRunningReadinessAudit: boolean;
  readonly isSelectingTemplate: boolean;
  readonly listEntities: (input: {
    readonly projectId: string;
  }) => Promise<readonly StoryCodexEntity[]>;
  readonly listSessions: (input: { readonly projectId: string }) => Promise<readonly TSession[]>;
  readonly mapLoadState: StoryMapLoadState;
  readonly onProjectChanged: () => Promise<void> | void;
  readonly openCreatedScene: (sceneId: string) => void;
  readonly project: StoryProjectHubProject;
  readonly relationDeleteStatus: StoryHubRelationDeleteStatus;
  readonly relationDeleteTarget: RelationDeleteTarget | null;
  readonly selectStoryTemplate: (input: {
    readonly projectId: string;
    readonly templateId: 'slice-of-life';
  }) => Promise<unknown>;
  readonly sendToolMessage: (input: {
    readonly content: string;
    readonly projectId: string;
    readonly runtimeSettings: StoryAssistantRuntimeSettings;
    readonly sessionId: string;
  }) => Promise<Pick<IpcResponse<'chatRuntime:sendMessage'>, 'assistantMessage'>>;
  readonly setIsCreatingEntity: StoryProjectHubSetter<boolean>;
  readonly setIsRunningReadinessAudit: StoryProjectHubSetter<boolean>;
  readonly setIsSelectingTemplate: StoryProjectHubSetter<boolean>;
  readonly setLayerActionStatus: StoryProjectHubSetter<StoryLayerActionStatus | null>;
  readonly setMapLoadState: StoryProjectHubMapStateSetter;
  readonly setReadinessAuditState: StoryProjectHubSetter<ReadinessAuditState>;
  readonly setRelationActionStatus: StoryProjectHubSetter<StoryLayerActionStatus | null>;
  readonly setRelationDeleteErrorMessage: StoryProjectHubSetter<string>;
  readonly setRelationDeleteStatus: StoryProjectHubSetter<StoryHubRelationDeleteStatus>;
  readonly setRelationDeleteTargetId: StoryProjectHubSetter<string | null>;
  readonly setSelectedNodeId: StoryProjectHubSetter<string>;
  readonly setSelectionError: StoryProjectHubSetter<string | null>;
  readonly storySetup: StorySetup;
  readonly updateSessionPrompt: (input: {
    readonly sessionId: string;
    readonly systemPrompt: string;
  }) => Promise<void>;
};

export type StoryProjectHubScreenActionHandlers = {
  readonly handleCreateEntity: (layerId: StoryHubLayerId) => Promise<void>;
  readonly handleRelationDeleteCancel: () => void;
  readonly handleRelationDeleteConfirm: () => Promise<void>;
  readonly handleRelationDeleteRequest: (relationId: string) => void;
  readonly handleRunStoryReadinessAudit: () => Promise<void>;
  readonly handleSelectTemplate: () => Promise<void>;
};

export function createStoryProjectHubScreenActionHandlers<TSession extends StoryHubSession>({
  archiveRelation,
  createEntity,
  createLowPrecisionRuntimeSettings,
  createScene,
  createSession,
  getAssistantSettings,
  isCreatingEntity,
  isRunningReadinessAudit,
  isSelectingTemplate,
  listEntities,
  listSessions,
  mapLoadState,
  onProjectChanged,
  openCreatedScene,
  project,
  relationDeleteStatus,
  relationDeleteTarget,
  selectStoryTemplate,
  sendToolMessage,
  setIsCreatingEntity,
  setIsRunningReadinessAudit,
  setIsSelectingTemplate,
  setLayerActionStatus,
  setMapLoadState,
  setReadinessAuditState,
  setRelationActionStatus,
  setRelationDeleteErrorMessage,
  setRelationDeleteStatus,
  setRelationDeleteTargetId,
  setSelectedNodeId,
  setSelectionError,
  storySetup,
  updateSessionPrompt,
}: StoryProjectHubScreenActionHandlersInput<TSession>): StoryProjectHubScreenActionHandlers {
  return {
    handleCreateEntity: async (layerId) => {
      await runStoryHubManualCreateFlow({
        createEntity,
        createScene,
        entities: mapLoadState.entities,
        isCreatingEntity,
        layerId,
        openCreatedScene,
        projectId: project.id,
        sessions: mapLoadState.sessions,
        setActionStatus: setLayerActionStatus,
        setIsCreatingEntity,
        setMapLoadState,
        setSelectedNodeId,
      });
    },
    handleRelationDeleteCancel: () => {
      cancelStoryHubRelationDelete({
        relationDeleteStatus,
        setRelationDeleteErrorMessage,
        setRelationDeleteStatus,
        setRelationDeleteTargetId,
      });
    },
    handleRelationDeleteConfirm: async () => {
      await confirmStoryHubRelationDelete({
        archiveRelation,
        projectId: project.id,
        relationDeleteStatus,
        relationDeleteTarget,
        setActionStatus: setRelationActionStatus,
        setMapLoadState,
        setRelationDeleteErrorMessage,
        setRelationDeleteStatus,
        setRelationDeleteTargetId,
      });
    },
    handleRelationDeleteRequest: (relationId) => {
      requestStoryHubRelationDelete({
        relationId,
        setRelationDeleteErrorMessage,
        setRelationDeleteStatus,
        setRelationDeleteTargetId,
      });
    },
    handleRunStoryReadinessAudit: async () => {
      await runStoryHubReadinessAuditFlow({
        createLowPrecisionRuntimeSettings,
        createSession,
        getAssistantSettings,
        isBusy: isRunningReadinessAudit,
        listEntities,
        listSessions,
        project,
        projectId: project.id,
        relations: mapLoadState.relations,
        sendToolMessage,
        setActionStatus: setLayerActionStatus,
        setIsBusy: setIsRunningReadinessAudit,
        setReadinessAuditState,
        storySetup,
        updateSessionPrompt,
      });
    },
    handleSelectTemplate: async () => {
      if (isSelectingTemplate) {
        return;
      }

      setIsSelectingTemplate(true);
      setSelectionError(null);

      try {
        await selectStoryTemplate({
          projectId: project.id,
          templateId: 'slice-of-life',
        });
        await onProjectChanged();
      } catch {
        setSelectionError('Не удалось выбрать шаблон истории.');
      } finally {
        setIsSelectingTemplate(false);
      }
    },
  };
}

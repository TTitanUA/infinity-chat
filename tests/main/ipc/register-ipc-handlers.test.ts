// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { FileVaultError } from '@main/files/file-vault-client';
import { registerIpcHandlers } from '@main/ipc/register-ipc-handlers';
import type { Repositories } from '@main/db/repositories';
import type { BackendServices } from '@main/services';
import { createMemoryService } from '@main/services/memory-service';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  defaultStoryParameterGenreDynamics,
  defaultStoryScenePlayerRole,
} from '@shared/story-settings';

type CreateChatMock = ReturnType<
  typeof vi.fn<
    (input: IpcRequest<'projects:createChat'>) => Promise<IpcResponse<'projects:createChat'>>
  >
>;
type GetProjectConfigurationMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'projects:getConfiguration'>,
    ) => Promise<IpcResponse<'projects:getConfiguration'>>
  >
>;
type UpdateProjectConfigurationMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'projects:updateConfiguration'>,
    ) => Promise<IpcResponse<'projects:updateConfiguration'>>
  >
>;
type UpdateProjectDetailsMock = ReturnType<
  typeof vi.fn<
    (input: IpcRequest<'projects:updateDetails'>) => Promise<IpcResponse<'projects:updateDetails'>>
  >
>;
type DeleteProjectMock = ReturnType<
  typeof vi.fn<(input: IpcRequest<'projects:delete'>) => Promise<IpcResponse<'projects:delete'>>>
>;
type SelectStoryTemplateMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'projects:selectStoryTemplate'>,
    ) => Promise<IpcResponse<'projects:selectStoryTemplate'>>
  >
>;
type UpdateStoryDraftMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'projects:updateStoryDraft'>,
    ) => Promise<IpcResponse<'projects:updateStoryDraft'>>
  >
>;
type UpdateStoryParametersMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'projects:updateStoryParameters'>,
    ) => Promise<IpcResponse<'projects:updateStoryParameters'>>
  >
>;
type UpdateStoryCanvasLayoutMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'projects:updateStoryCanvasLayout'>,
    ) => Promise<IpcResponse<'projects:updateStoryCanvasLayout'>>
  >
>;
type UpdateSessionMock = ReturnType<
  typeof vi.fn<(input: IpcRequest<'sessions:update'>) => Promise<IpcResponse<'sessions:update'>>>
>;
type DeleteSessionMock = ReturnType<
  typeof vi.fn<(input: IpcRequest<'sessions:delete'>) => Promise<IpcResponse<'sessions:delete'>>>
>;
type CreateStorySceneMock = ReturnType<
  typeof vi.fn<
    (input: IpcRequest<'storyScenes:create'>) => Promise<IpcResponse<'storyScenes:create'>>
  >
>;
type UpdateStoryScenePreparationMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyScenes:updatePreparation'>,
    ) => Promise<IpcResponse<'storyScenes:updatePreparation'>>
  >
>;
type UpdateStoryScenePlayerRoleMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyScenes:updatePlayerRole'>,
    ) => Promise<IpcResponse<'storyScenes:updatePlayerRole'>>
  >
>;
type UpdateStorySceneDirectionMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyScenes:updateSceneDirection'>,
    ) => Promise<IpcResponse<'storyScenes:updateSceneDirection'>>
  >
>;
type ConfirmStoryScenePreparationMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyScenes:confirmPreparation'>,
    ) => Promise<IpcResponse<'storyScenes:confirmPreparation'>>
  >
>;
type ResetStorySceneGeneratedMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyScenes:resetGenerated'>,
    ) => Promise<IpcResponse<'storyScenes:resetGenerated'>>
  >
>;
type CompleteStorySceneMock = ReturnType<
  typeof vi.fn<
    (input: IpcRequest<'storyScenes:complete'>) => Promise<IpcResponse<'storyScenes:complete'>>
  >
>;
type GetStorySceneCompletionReviewMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyScenes:getCompletionReview'>,
    ) => Promise<IpcResponse<'storyScenes:getCompletionReview'>>
  >
>;
type ApplyStorySceneCompletionReviewMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyScenes:applyCompletionReview'>,
    ) => Promise<IpcResponse<'storyScenes:applyCompletionReview'>>
  >
>;
type ListStoryCharacterAgentsMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyCharacterAgents:list'>,
    ) => Promise<IpcResponse<'storyCharacterAgents:list'>>
  >
>;
type UpdateStoryCharacterAgentMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyCharacterAgents:update'>,
    ) => Promise<IpcResponse<'storyCharacterAgents:update'>>
  >
>;
type SaveOpenAiCompatibleMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'providers:saveOpenAiCompatible'>,
    ) => Promise<IpcResponse<'providers:saveOpenAiCompatible'>>
  >
>;
type UpdateOpenAiCompatibleMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'providers:updateOpenAiCompatible'>,
    ) => Promise<IpcResponse<'providers:updateOpenAiCompatible'>>
  >
>;
type SetProviderEnabledMock = ReturnType<
  typeof vi.fn<
    (input: IpcRequest<'providers:setEnabled'>) => Promise<IpcResponse<'providers:setEnabled'>>
  >
>;
type ProbeOpenAiCompatibleMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'providers:probeOpenAiCompatible'>,
    ) => Promise<IpcResponse<'providers:probeOpenAiCompatible'>>
  >
>;
type SyncModelsMock = ReturnType<
  typeof vi.fn<
    (input: IpcRequest<'providers:syncModels'>) => Promise<IpcResponse<'providers:syncModels'>>
  >
>;
type SendRuntimeMessageMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'chatRuntime:sendMessage'>,
      emit: (event: unknown) => void,
    ) => Promise<IpcResponse<'chatRuntime:sendMessage'>>
  >
>;
type RollbackRuntimeMessageMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'chatRuntime:rollbackToMessage'>,
      emit: (event: unknown) => void,
    ) => Promise<IpcResponse<'chatRuntime:rollbackToMessage'>>
  >
>;
type RegenerateRuntimeMessageMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'chatRuntime:regenerateAssistantMessage'>,
      emit: (event: unknown) => void,
    ) => Promise<IpcResponse<'chatRuntime:regenerateAssistantMessage'>>
  >
>;
type GetRuntimeContextStateMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'chatRuntime:getContextState'>,
    ) => Promise<IpcResponse<'chatRuntime:getContextState'>>
  >
>;
type SendStoryRuntimeTurnMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyRuntime:sendTurn'>,
      emit: (event: unknown) => void,
    ) => Promise<IpcResponse<'storyRuntime:sendTurn'>>
  >
>;
type PlayStoryRuntimeTurnSyncMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyRuntime:playTurnSync'>,
    ) => Promise<IpcResponse<'storyRuntime:sendTurn'>>
  >
>;
type AdvanceStorySceneMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyRuntime:advanceScene'>,
    ) => Promise<IpcResponse<'storyRuntime:sendTurn'>>
  >
>;
type GenerateStoryRuntimeChoicesMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyRuntime:generateChoices'>,
    ) => Promise<IpcResponse<'storyRuntime:generateChoices'>>
  >
>;
type RollbackStoryRuntimeMessageMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyRuntime:rollbackToMessage'>,
      emit: (event: unknown) => void,
    ) => Promise<IpcResponse<'storyRuntime:rollbackToMessage'>>
  >
>;
type RegenerateStoryRuntimeMessageMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyRuntime:regenerateAssistantMessage'>,
      emit: (event: unknown) => void,
    ) => Promise<IpcResponse<'storyRuntime:regenerateAssistantMessage'>>
  >
>;
type GetStoryRuntimeContextStateMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyRuntime:getContextState'>,
    ) => Promise<IpcResponse<'storyRuntime:getContextState'>>
  >
>;
type ListPendingStorySubjectiveProposalsMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyRuntime:listPendingSubjectiveProposals'>,
    ) => Promise<IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>>
  >
>;
type ApproveStorySubjectiveProposalMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyRuntime:approveSubjectiveProposal'>,
    ) => Promise<IpcResponse<'storyRuntime:approveSubjectiveProposal'>>
  >
>;
type RejectStorySubjectiveProposalMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyRuntime:rejectSubjectiveProposal'>,
    ) => Promise<IpcResponse<'storyRuntime:rejectSubjectiveProposal'>>
  >
>;
type ApplyStorySubjectiveProposalMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'storyRuntime:applySubjectiveProposal'>,
    ) => Promise<IpcResponse<'storyRuntime:applySubjectiveProposal'>>
  >
>;
type GetMessageTraceMock = ReturnType<
  typeof vi.fn<
    (input: IpcRequest<'messageTraces:get'>) => Promise<IpcResponse<'messageTraces:get'>>
  >
>;
type GetProjectAiChatSettingsMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'projectAiChats:getSettings'>,
    ) => Promise<IpcResponse<'projectAiChats:getSettings'>>
  >
>;
type UpdateProjectAiChatSettingsMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'projectAiChats:updateSettings'>,
    ) => Promise<IpcResponse<'projectAiChats:updateSettings'>>
  >
>;
type GetDefaultModelSelectionMock = ReturnType<
  typeof vi.fn<() => Promise<IpcResponse<'models:getDefaultSelection'>>>
>;
type SetDefaultModelSelectionMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'models:setDefaultSelection'>,
    ) => Promise<IpcResponse<'models:setDefaultSelection'>>
  >
>;
type SetDefaultProviderMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'models:setDefaultProvider'>,
    ) => Promise<IpcResponse<'models:setDefaultProvider'>>
  >
>;
type GetProviderSelectionsMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'models:getProviderSelections'>,
    ) => Promise<IpcResponse<'models:getProviderSelections'>>
  >
>;
type AddProviderModelMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'models:addProviderModel'>,
    ) => Promise<IpcResponse<'models:addProviderModel'>>
  >
>;
type UpdateProviderModelMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'models:updateProviderModel'>,
    ) => Promise<IpcResponse<'models:updateProviderModel'>>
  >
>;
type RemoveProviderModelSelectionMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'models:removeProviderModelSelection'>,
    ) => Promise<IpcResponse<'models:removeProviderModelSelection'>>
  >
>;
type SetDefaultProviderModelMock = ReturnType<
  typeof vi.fn<
    (
      input: IpcRequest<'models:setDefaultProviderModel'>,
    ) => Promise<IpcResponse<'models:setDefaultProviderModel'>>
  >
>;
type MemoryMock = BackendServices['memory'] & {
  listProjectMemory: ReturnType<
    typeof vi.fn<
      (
        input: IpcRequest<'memory:listProjectMemory'>,
      ) => Promise<IpcResponse<'memory:listProjectMemory'>>
    >
  >;
  update: ReturnType<
    typeof vi.fn<(input: IpcRequest<'memory:update'>) => Promise<IpcResponse<'memory:update'>>>
  >;
  delete: ReturnType<
    typeof vi.fn<(input: IpcRequest<'memory:delete'>) => Promise<IpcResponse<'memory:delete'>>>
  >;
  listCandidates: ReturnType<
    typeof vi.fn<
      (input: IpcRequest<'memory:listCandidates'>) => Promise<IpcResponse<'memory:listCandidates'>>
    >
  >;
  approveCandidate: ReturnType<
    typeof vi.fn<
      (
        input: IpcRequest<'memory:approveCandidate'>,
      ) => Promise<IpcResponse<'memory:approveCandidate'>>
    >
  >;
  rejectCandidate: ReturnType<
    typeof vi.fn<
      (
        input: IpcRequest<'memory:rejectCandidate'>,
      ) => Promise<IpcResponse<'memory:rejectCandidate'>>
    >
  >;
  extractCandidates: ReturnType<
    typeof vi.fn<
      (
        input: IpcRequest<'memory:extractCandidates'>,
      ) => Promise<IpcResponse<'memory:extractCandidates'>>
    >
  >;
  refreshSummary: ReturnType<
    typeof vi.fn<
      (input: IpcRequest<'memory:refreshSummary'>) => Promise<IpcResponse<'memory:refreshSummary'>>
    >
  >;
  reindex: ReturnType<typeof vi.fn<() => Promise<IpcResponse<'memory:reindex'>>>>;
  listEvents: ReturnType<
    typeof vi.fn<
      (input: IpcRequest<'memory:listEvents'>) => Promise<IpcResponse<'memory:listEvents'>>
    >
  >;
};
type ServicesMock = Omit<
  BackendServices,
  | 'chatRuntime'
  | 'memory'
  | 'projects'
  | 'providers'
  | 'storyCharacterAgents'
  | 'storyCodex'
  | 'storyRuntime'
> & {
  chatRuntime: {
    getContextState: GetRuntimeContextStateMock;
    regenerateAssistantMessage: RegenerateRuntimeMessageMock;
    rollbackToMessage: RollbackRuntimeMessageMock;
    sendMessage: SendRuntimeMessageMock;
  };
  messageTraces: {
    get: GetMessageTraceMock;
  };
  projectAiChats: {
    getSettings: GetProjectAiChatSettingsMock;
    updateSettings: UpdateProjectAiChatSettingsMock;
  };
  memory: MemoryMock;
  projects: BackendServices['projects'] & {
    createChat: CreateChatMock;
    delete: DeleteProjectMock;
    getConfiguration: GetProjectConfigurationMock;
    selectStoryTemplate: SelectStoryTemplateMock;
    updateStoryCanvasLayout: UpdateStoryCanvasLayoutMock;
    updateStoryDraft: UpdateStoryDraftMock;
    updateStoryParameters: UpdateStoryParametersMock;
    updateDetails: UpdateProjectDetailsMock;
    updateConfiguration: UpdateProjectConfigurationMock;
  };
  models: {
    addProviderModel: AddProviderModelMock;
    getDefaultSelection: GetDefaultModelSelectionMock;
    getProviderSelections: GetProviderSelectionsMock;
    removeProviderModelSelection: RemoveProviderModelSelectionMock;
    setDefaultProvider: SetDefaultProviderMock;
    setDefaultProviderModel: SetDefaultProviderModelMock;
    setDefaultSelection: SetDefaultModelSelectionMock;
    updateProviderModel: UpdateProviderModelMock;
  };
  providers: BackendServices['providers'] & {
    probeOpenAiCompatible: ProbeOpenAiCompatibleMock;
    saveOpenAiCompatible: SaveOpenAiCompatibleMock;
    setEnabled: SetProviderEnabledMock;
    syncModels: SyncModelsMock;
    updateOpenAiCompatible: UpdateOpenAiCompatibleMock;
  };
  sessions: BackendServices['sessions'] & {
    delete: DeleteSessionMock;
    update: UpdateSessionMock;
  };
  storyScenes: {
    applyCompletionReview: ApplyStorySceneCompletionReviewMock;
    confirmPreparation: ConfirmStoryScenePreparationMock;
    complete: CompleteStorySceneMock;
    create: CreateStorySceneMock;
    getCompletionReview: GetStorySceneCompletionReviewMock;
    resetGenerated: ResetStorySceneGeneratedMock;
    updatePreparation: UpdateStoryScenePreparationMock;
    updatePlayerRole: UpdateStoryScenePlayerRoleMock;
    updateSceneDirection: UpdateStorySceneDirectionMock;
  };
  storyCharacterAgents: {
    listCharacterAgents: ListStoryCharacterAgentsMock;
    updateCharacterAgent: UpdateStoryCharacterAgentMock;
  };
  storyAttributeLibrary: BackendServices['storyAttributeLibrary'];
  storyCodex: BackendServices['storyCodex'];
  storyRuntime: {
    approveSubjectiveProposal: ApproveStorySubjectiveProposalMock;
    applySubjectiveProposal: ApplyStorySubjectiveProposalMock;
    generateChoices: GenerateStoryRuntimeChoicesMock;
    getContextState: GetStoryRuntimeContextStateMock;
    listPendingSubjectiveProposals: ListPendingStorySubjectiveProposalsMock;
    rejectSubjectiveProposal: RejectStorySubjectiveProposalMock;
    regenerateAssistantMessage: RegenerateStoryRuntimeMessageMock;
    rollbackToMessage: RollbackStoryRuntimeMessageMock;
    sendTurn: SendStoryRuntimeTurnMock;
    playTurnSync: PlayStoryRuntimeTurnSyncMock;
    advanceScene: AdvanceStorySceneMock;
  };
};

function createIpcMainMock() {
  const handlers = new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>();

  return {
    handlers,
    ipcMain: {
      handle: vi.fn(
        (channel: string, handler: (event: unknown, payload: unknown) => Promise<unknown>) => {
          handlers.set(channel, handler);
        },
      ),
      removeHandler: vi.fn((channel: string) => {
        handlers.delete(channel);
      }),
    },
  };
}

describe('registerIpcHandlers', () => {
  it('exposes real memory service methods required by typed IPC handlers', async () => {
    const service = createMemoryService({ memory: {} } as Repositories);

    expect(typeof service.listProjectMemory).toBe('function');
    expect(typeof service.update).toBe('function');
    expect(typeof service.delete).toBe('function');
    expect(typeof service.listCandidates).toBe('function');
    expect(typeof service.approveCandidate).toBe('function');
    expect(typeof service.rejectCandidate).toBe('function');
    expect(typeof service.extractCandidates).toBe('function');
    expect(typeof service.refreshSummary).toBe('function');
    expect(typeof service.reindex).toBe('function');
    expect(typeof service.listEvents).toBe('function');
  });

  it('registers domain handlers and disposes them', () => {
    const mock = createIpcMainMock();
    const dispose = registerIpcHandlers(mock.ipcMain, createServicesMock());

    expect(mock.ipcMain.handle).toHaveBeenCalledWith('setup:getStatus', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('setup:complete', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('health:get', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'providers:saveOpenAiCompatible',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'providers:updateOpenAiCompatible',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('providers:setEnabled', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'providers:probeOpenAiCompatible',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('providers:syncModels', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'models:getDefaultSelection',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'models:setDefaultSelection',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'models:setDefaultProvider',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'models:getProviderSelections',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'models:addProviderModel',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'models:updateProviderModel',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'models:removeProviderModelSelection',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'models:setDefaultProviderModel',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('projects:createChat', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('projects:createStory', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'projects:selectStoryTemplate',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'projects:updateStoryDraft',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'projects:updateStoryParameters',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'projectAiChats:getSettings',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'projectAiChats:updateSettings',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'projects:getConfiguration',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'projects:updateConfiguration',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'projects:updateDetails',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('projects:delete', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('sessions:update', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('sessions:delete', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('storyScenes:create', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyScenes:updatePreparation',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyScenes:updatePlayerRole',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyScenes:updateSceneDirection',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyScenes:confirmPreparation',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyScenes:resetGenerated',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('storyScenes:complete', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyScenes:getCompletionReview',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyScenes:applyCompletionReview',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCharacterAgents:list',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCharacterAgents:update',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:listEntityKinds',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:listEntities',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:createEntity',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:updateEntity',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:archiveEntity',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:listProfileFields',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:updateProfileField',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:listProfileFieldGroups',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:createProfileFieldGroup',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:renameProfileFieldGroup',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:deleteProfileFieldGroup',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:reorderProfileFieldGroups',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('storyCodex:listEvents', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:createEvent',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:updateEvent',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:archiveEvent',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:listRelations',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:createRelation',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:updateRelation',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:archiveRelation',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:updateEntityPerspective',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyCodex:deleteEntityPerspective',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'chatRuntime:sendMessage',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'chatRuntime:rollbackToMessage',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'chatRuntime:regenerateAssistantMessage',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'chatRuntime:getContextState',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('storyRuntime:sendTurn', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyRuntime:playTurnSync',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyRuntime:generateChoices',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyRuntime:rollbackToMessage',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyRuntime:regenerateAssistantMessage',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyRuntime:getContextState',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyRuntime:listPendingSubjectiveProposals',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyRuntime:approveSubjectiveProposal',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyRuntime:rejectSubjectiveProposal',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'storyRuntime:applySubjectiveProposal',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('messages:listPage', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('messages:getAround', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('messages:search', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('messages:update', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('messages:delete', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('messages:deleteAfter', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('messageTraces:get', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('journal:list', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('journal:clear', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'files:listProjectFiles',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'files:selectAndRegister',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('memory:listActive', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('memory:createManual', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'memory:listProjectMemory',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('memory:update', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('memory:delete', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('memory:listCandidates', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'memory:approveCandidate',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'memory:rejectCandidate',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith(
      'memory:extractCandidates',
      expect.any(Function),
    );
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('memory:refreshSummary', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('memory:reindex', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('memory:listEvents', expect.any(Function));
    expect(mock.ipcMain.handle).toHaveBeenCalledWith('jobs:create', expect.any(Function));

    dispose();

    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('setup:getStatus');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('setup:complete');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('health:get');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('providers:saveOpenAiCompatible');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('providers:updateOpenAiCompatible');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('providers:setEnabled');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('providers:probeOpenAiCompatible');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('providers:syncModels');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('models:getDefaultSelection');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('models:setDefaultSelection');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('models:setDefaultProvider');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('models:getProviderSelections');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('models:addProviderModel');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('models:updateProviderModel');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('models:removeProviderModelSelection');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('models:setDefaultProviderModel');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('projects:createChat');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('projects:createStory');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('projects:selectStoryTemplate');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('projects:updateStoryDraft');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('projects:updateStoryParameters');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('projectAiChats:getSettings');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('projectAiChats:updateSettings');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('projects:getConfiguration');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('projects:updateConfiguration');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('projects:updateDetails');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('projects:delete');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('sessions:update');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('sessions:delete');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyScenes:create');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyScenes:updatePreparation');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyScenes:updatePlayerRole');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyScenes:updateSceneDirection');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyScenes:confirmPreparation');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyScenes:resetGenerated');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyScenes:complete');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyScenes:getCompletionReview');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyScenes:applyCompletionReview');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCharacterAgents:list');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCharacterAgents:update');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:listEntityKinds');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:listEntities');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:createEntity');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:updateEntity');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:archiveEntity');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:listProfileFields');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:updateProfileField');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:listProfileFieldGroups');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:createProfileFieldGroup');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:renameProfileFieldGroup');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:deleteProfileFieldGroup');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:reorderProfileFieldGroups');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:listEvents');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:createEvent');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:updateEvent');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:archiveEvent');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:listRelations');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:createRelation');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:updateRelation');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:archiveRelation');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:updateEntityPerspective');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyCodex:deleteEntityPerspective');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('chatRuntime:sendMessage');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('chatRuntime:rollbackToMessage');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith(
      'chatRuntime:regenerateAssistantMessage',
    );
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('chatRuntime:getContextState');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyRuntime:sendTurn');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyRuntime:playTurnSync');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyRuntime:generateChoices');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyRuntime:rollbackToMessage');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith(
      'storyRuntime:regenerateAssistantMessage',
    );
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyRuntime:getContextState');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith(
      'storyRuntime:listPendingSubjectiveProposals',
    );
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith(
      'storyRuntime:approveSubjectiveProposal',
    );
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith(
      'storyRuntime:rejectSubjectiveProposal',
    );
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('storyRuntime:applySubjectiveProposal');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('messages:listPage');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('messages:getAround');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('messages:search');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('messages:update');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('messages:delete');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('messages:deleteAfter');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('messageTraces:get');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('journal:list');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('journal:clear');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('files:listProjectFiles');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('files:selectAndRegister');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('memory:listActive');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('memory:createManual');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('memory:listProjectMemory');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('memory:update');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('memory:delete');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('memory:listCandidates');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('memory:approveCandidate');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('memory:rejectCandidate');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('memory:extractCandidates');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('memory:refreshSummary');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('memory:reindex');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('memory:listEvents');
    expect(mock.ipcMain.removeHandler).toHaveBeenCalledWith('jobs:create');
  });

  it('validates payload before calling a service', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const handler = mock.handlers.get('jobs:update');
    expect(handler).toBeDefined();

    const envelope = await handler?.({}, { id: 'job-1', progress: 2 });

    expect(envelope).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: 'validation',
        fieldErrors: expect.arrayContaining([expect.objectContaining({ path: 'progress' })]),
      }),
    });
    expect(services.jobs.update).not.toHaveBeenCalled();
  });

  it('validates setup completion before calling the setup service', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const handler = mock.handlers.get('setup:complete');
    const envelope = await handler?.(
      {},
      {
        dataDirectoryConfirmed: false,
        locale: 'ru',
        providerMode: 'skip',
      },
    );

    expect(envelope).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: 'validation',
        fieldErrors: expect.arrayContaining([
          expect.objectContaining({ path: 'dataDirectoryConfirmed' }),
        ]),
      }),
    });
    expect(services.setup.complete).not.toHaveBeenCalled();
  });

  it('validates chat project creation before calling the projects service', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const handler = mock.handlers.get('projects:createChat');
    const envelope = await handler?.({}, { title: '' });

    expect(envelope).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: 'validation',
        fieldErrors: expect.arrayContaining([expect.objectContaining({ path: 'title' })]),
      }),
    });
    expect(services.projects.createChat).not.toHaveBeenCalled();
  });

  it('returns created chat project data in an ok envelope', async () => {
    const mock = createIpcMainMock();
    registerIpcHandlers(mock.ipcMain, createServicesMock());

    const handler = mock.handlers.get('projects:createChat');
    const envelope = await handler?.({}, { title: 'Личный ассистент' });

    expect(envelope).toEqual({
      ok: true,
      data: {
        project: expect.objectContaining({
          id: 'project-1',
          type: 'chat',
        }),
        defaultSession: expect.objectContaining({
          id: 'session-1',
          projectId: 'project-1',
        }),
      },
    });
  });

  it('returns created story project data in an ok envelope', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    const createStory = vi.fn().mockResolvedValue({
      project: {
        id: 'story-project-1',
        type: 'interactive-story',
        title: 'Тихий город',
        language: 'ru',
        nsfw: false,
        tags: ['slice'],
        status: 'active',
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
        lastOpenedAt: null,
        storySetup: {
          draftMarkdown: '',
          setupPhase: 'template-pending',
          templateId: null,
        },
      },
    });
    (services.projects as unknown as { createStory: typeof createStory }).createStory = createStory;
    registerIpcHandlers(mock.ipcMain, services);

    const handler = mock.handlers.get('projects:createStory');
    const envelope = await handler?.(
      {},
      {
        title: 'Тихий город',
        tags: ['slice'],
      },
    );

    expect(createStory).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Тихий город',
      }),
    );
    expect(envelope).toEqual({
      ok: true,
      data: {
        project: expect.objectContaining({
          id: 'story-project-1',
          storySetup: {
            draftMarkdown: '',
            setupPhase: 'template-pending',
            templateId: null,
          },
          type: 'interactive-story',
        }),
      },
    });
  });

  it('routes Story Hub template selection through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const payload = {
      projectId: 'story-project-1',
      templateId: 'slice-of-life',
    } satisfies IpcRequest<'projects:selectStoryTemplate'>;
    const envelope = await mock.handlers.get('projects:selectStoryTemplate')?.({}, payload);

    expect(services.projects.selectStoryTemplate).toHaveBeenCalledWith(payload);
    expect(envelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        id: 'story-project-1',
        storySetup: {
          draftMarkdown: '',
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
        },
        type: 'interactive-story',
      }),
    });
  });

  it('routes Story draft updates through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const payload = {
      projectId: 'story-project-1',
      draftMarkdown: '# Завязка',
    } satisfies IpcRequest<'projects:updateStoryDraft'>;
    const envelope = await mock.handlers.get('projects:updateStoryDraft')?.({}, payload);

    expect(services.projects.updateStoryDraft).toHaveBeenCalledWith(payload);
    expect(envelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        id: 'story-project-1',
        storySetup: expect.objectContaining({
          draftMarkdown: '# Завязка',
        }),
      }),
    });
  });

  it('routes Story parameter updates through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const payload = {
      projectId: 'story-project-1',
      parameters: {
        agencyMode: 'hybrid',
        detailLevel: 'balanced',
        genres: ['Слайс-оф-лайф', 'Драма'],
        notes: '',
        pace: 'Размеренный',
        perspective: 'third-person-limited',
        rating: 'teen',
        toneTags: ['Тёплый', 'Уютный'],
      },
    } satisfies IpcRequest<'projects:updateStoryParameters'>;
    const envelope = await mock.handlers.get('projects:updateStoryParameters')?.({}, payload);

    expect(services.projects.updateStoryParameters).toHaveBeenCalledWith({
      ...payload,
      parameters: {
        ...payload.parameters,
        genreDynamics: defaultStoryParameterGenreDynamics,
      },
    });
    expect(envelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        id: 'story-project-1',
        storySetup: expect.objectContaining({
          parameters: {
            ...payload.parameters,
            genreDynamics: defaultStoryParameterGenreDynamics,
          },
        }),
      }),
    });
  });

  it('routes Story Hub canvas layout updates through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const payload = {
      projectId: 'story-project-1',
      canvasLayout: {
        version: 1,
        groups: [
          {
            id: 'characters-zone',
            position: { x: 420, y: 640 },
            size: { width: 860, height: 620 },
          },
        ],
        nodes: [
          {
            id: 'character-nika',
            position: { x: 180, y: 140 },
          },
        ],
      },
    } satisfies IpcRequest<'projects:updateStoryCanvasLayout'>;
    const envelope = await mock.handlers.get('projects:updateStoryCanvasLayout')?.({}, payload);

    expect(services.projects.updateStoryCanvasLayout).toHaveBeenCalledWith(payload);
    expect(envelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        id: 'story-project-1',
        storySetup: expect.objectContaining({
          canvasLayout: payload.canvasLayout,
        }),
      }),
    });
  });

  it('routes project AI chat settings through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const getPayload = {
      projectId: 'story-project-1',
      chatKey: 'story-draft',
    } satisfies IpcRequest<'projectAiChats:getSettings'>;
    const updatePayload = {
      projectId: 'story-project-1',
      chatKey: 'story-draft',
      providerId: 'provider-1',
      chatModelId: 'model-1',
      temperature: 0.35,
      topP: 0.82,
      settings: {},
    } satisfies IpcRequest<'projectAiChats:updateSettings'>;

    const getEnvelope = await mock.handlers.get('projectAiChats:getSettings')?.({}, getPayload);
    const updateEnvelope = await mock.handlers.get('projectAiChats:updateSettings')?.(
      {},
      updatePayload,
    );

    expect(services.projectAiChats.getSettings).toHaveBeenCalledWith(getPayload);
    expect(services.projectAiChats.updateSettings).toHaveBeenCalledWith(updatePayload);
    expect(getEnvelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        projectId: 'story-project-1',
        chatKey: 'story-draft',
      }),
    });
    expect(updateEnvelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        projectId: 'story-project-1',
        chatKey: 'story-draft',
        temperature: 0.35,
        topP: 0.82,
      }),
    });
  });

  it('routes project configuration requests through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const getEnvelope = await mock.handlers.get('projects:getConfiguration')?.(
      {},
      { projectId: 'project-1' },
    );
    const updatePayload = {
      projectId: 'project-1',
      providerId: null,
      chatModelId: null,
      embeddingModelId: null,
      rerankerModelId: null,
      prompts: {
        systemPrompt: 'Отвечай кратко.',
      },
      memory: {
        enabled: true,
        scopes: ['project', 'session'],
        types: ['fact', 'rule'],
        selectedMemoryIds: [],
      },
    } satisfies IpcRequest<'projects:updateConfiguration'>;
    const updateEnvelope = await mock.handlers.get('projects:updateConfiguration')?.(
      {},
      updatePayload,
    );

    expect(getEnvelope).toEqual({
      ok: true,
      data: expect.objectContaining({ projectId: 'project-1' }),
    });
    expect(updateEnvelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        projectId: 'project-1',
        prompts: { systemPrompt: 'Отвечай кратко.' },
      }),
    });
    expect(services.projects.getConfiguration).toHaveBeenCalledWith({ projectId: 'project-1' });
    expect(services.projects.updateConfiguration).toHaveBeenCalledWith(updatePayload);
  });

  it('routes project and session lifecycle requests through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const projectUpdatePayload = {
      id: 'project-1',
      title: 'Renamed Project',
      nsfw: true,
      status: 'archived',
    } satisfies IpcRequest<'projects:updateDetails'>;
    const sessionUpdatePayload = {
      id: 'session-1',
      title: 'Renamed Session',
      status: 'archived',
    } satisfies IpcRequest<'sessions:update'>;

    const projectUpdateEnvelope = await mock.handlers.get('projects:updateDetails')?.(
      {},
      projectUpdatePayload,
    );
    const projectDeleteEnvelope = await mock.handlers.get('projects:delete')?.(
      {},
      { id: 'project-1' },
    );
    const sessionUpdateEnvelope = await mock.handlers.get('sessions:update')?.(
      {},
      sessionUpdatePayload,
    );
    const sessionDeleteEnvelope = await mock.handlers.get('sessions:delete')?.(
      {},
      { id: 'session-1' },
    );

    expect(projectUpdateEnvelope).toEqual({
      ok: true,
      data: expect.objectContaining({ id: 'project-1', status: 'archived' }),
    });
    expect(projectDeleteEnvelope).toEqual({ ok: true, data: { id: 'project-1' } });
    expect(sessionUpdateEnvelope).toEqual({
      ok: true,
      data: expect.objectContaining({ id: 'session-1', status: 'archived' }),
    });
    expect(sessionDeleteEnvelope).toEqual({
      ok: true,
      data: { id: 'session-1', projectId: 'project-1' },
    });
    expect(services.projects.updateDetails).toHaveBeenCalledWith(projectUpdatePayload);
    expect(services.projects.delete).toHaveBeenCalledWith({ id: 'project-1' });
    expect(services.sessions.update).toHaveBeenCalledWith(sessionUpdatePayload);
    expect(services.sessions.delete).toHaveBeenCalledWith({ id: 'session-1' });
  });

  it('routes story scene requests through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const createPayload = {
      projectId: 'story-project-1',
      title: 'Завтрак',
    } satisfies IpcRequest<'storyScenes:create'>;
    const updatePayload = {
      sessionId: 'scene-1',
      preparation: {
        location: 'Кухня',
        participants: ['hero'],
        openingSituation: 'Чайник свистит.',
      },
    } satisfies IpcRequest<'storyScenes:updatePreparation'>;
    const confirmPayload = {
      sessionId: 'scene-1',
    } satisfies IpcRequest<'storyScenes:confirmPreparation'>;
    const resetPayload = {
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    } satisfies IpcRequest<'storyScenes:resetGenerated'>;
    const completePayload = {
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    } satisfies IpcRequest<'storyScenes:complete'>;
    const applyPayload = {
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      sceneSummary: {
        text: 'Анна и герой договорились поговорить позже.',
        decision: 'approved',
      },
      memoryPromotions: [
        {
          id: 'memory-proposal-1',
          decision: 'approved',
          content: 'Анна доверяет герою чуть больше.',
          type: 'project-state',
        },
      ],
    } satisfies IpcRequest<'storyScenes:applyCompletionReview'>;

    const createEnvelope = await mock.handlers.get('storyScenes:create')?.({}, createPayload);
    const updateEnvelope = await mock.handlers.get('storyScenes:updatePreparation')?.(
      {},
      updatePayload,
    );
    const confirmEnvelope = await mock.handlers.get('storyScenes:confirmPreparation')?.(
      {},
      confirmPayload,
    );
    const resetEnvelope = await mock.handlers.get('storyScenes:resetGenerated')?.(
      {},
      resetPayload,
    );
    const completeEnvelope = await mock.handlers.get('storyScenes:complete')?.({}, completePayload);
    const getReviewEnvelope = await mock.handlers.get('storyScenes:getCompletionReview')?.(
      {},
      completePayload,
    );
    const applyEnvelope = await mock.handlers.get('storyScenes:applyCompletionReview')?.(
      {},
      applyPayload,
    );

    expect(createEnvelope).toMatchObject({ ok: true, data: { id: 'scene-1' } });
    expect(updateEnvelope).toMatchObject({
      ok: true,
      data: { settings: { story: { phase: 'draft' } } },
    });
    expect(confirmEnvelope).toMatchObject({
      ok: true,
      data: { settings: { story: { phase: 'ready' } } },
    });
    expect(resetEnvelope).toMatchObject({
      ok: true,
      data: { settings: { story: { phase: 'draft' } } },
    });
    expect(completeEnvelope).toMatchObject({
      ok: true,
      data: { review: { id: 'review-1', status: 'pending' } },
    });
    expect(getReviewEnvelope).toMatchObject({
      ok: true,
      data: { id: 'review-1', status: 'pending' },
    });
    expect(applyEnvelope).toMatchObject({
      ok: true,
      data: { review: { id: 'review-1', status: 'applied' } },
    });
    expect(services.storyScenes.create).toHaveBeenCalledWith(createPayload);
    expect(services.storyScenes.updatePreparation).toHaveBeenCalledWith({
      sessionId: 'scene-1',
      preparation: {
        confirmed: false,
        confirmedAt: null,
        location: 'Кухня',
        // Привязка сцены к сущности-локации (577dfd55): нормализация дописывает null-дефолт.
        locationEntityId: null,
        participants: ['hero'],
        actors: [],
        openingSituation: 'Чайник свистит.',
        possibleDevelopments: [],
        sceneDirection: {
          tempo: 'auto',
          toneTags: [],
          notes: '',
          maxReactors: 3,
        },
        softLengthTarget: {
          unit: 'turns',
          value: null,
          note: '',
        },
        ...defaultStoryScenePlayerRole,
        references: {
          fileIds: [],
          memoryItemIds: [],
          storyEntityIds: [],
          storyEventIds: [],
        },
      },
    });
    expect(services.storyScenes.confirmPreparation).toHaveBeenCalledWith(confirmPayload);
    expect(services.storyScenes.resetGenerated).toHaveBeenCalledWith(resetPayload);
    expect(services.storyScenes.complete).toHaveBeenCalledWith(completePayload);
    expect(services.storyScenes.getCompletionReview).toHaveBeenCalledWith(completePayload);
    expect(services.storyScenes.applyCompletionReview).toHaveBeenCalledWith({
      ...applyPayload,
      canonEvents: [],
      canonFacts: [],
      memoryReflections: [],
      patchNotes: [],
      storylineUpdates: [],
      relationChanges: [],
      attributeChanges: [],
      beliefChanges: [],
      phantomChanges: [],
    });
  });

  it('routes story character agent requests through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const listPayload = {
      projectId: 'story-project-1',
    } satisfies IpcRequest<'storyCharacterAgents:list'>;
    const updatePayload = {
      projectId: 'story-project-1',
      entityId: 'character-anna',
      config: {
        enabled: true,
        displayName: 'Анна',
        goals: ['понять игрока'],
        boundaries: ['не раскрывать секрет'],
      },
    } satisfies IpcRequest<'storyCharacterAgents:update'>;

    const listEnvelope = await mock.handlers.get('storyCharacterAgents:list')?.({}, listPayload);
    const updateEnvelope = await mock.handlers.get('storyCharacterAgents:update')?.(
      {},
      updatePayload,
    );

    expect(listEnvelope).toMatchObject({
      ok: true,
      data: [expect.objectContaining({ entityId: 'character-anna' })],
    });
    expect(updateEnvelope).toMatchObject({
      ok: true,
      data: expect.objectContaining({ entityId: 'character-anna', enabled: true }),
    });
    expect(services.storyCharacterAgents.listCharacterAgents).toHaveBeenCalledWith(listPayload);
    expect(services.storyCharacterAgents.updateCharacterAgent).toHaveBeenCalledWith({
      ...updatePayload,
      config: { ...updatePayload.config, initiative: 'med', voice: 'natural' },
    });
  });

  it('routes story codex requests through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const entityPayload = {
      projectId: 'story-project-1',
      kindId: 'character',
      label: 'Анна',
      summary: 'Соседка из квартиры напротив.',
    } satisfies IpcRequest<'storyCodex:createEntity'>;
    const profileFieldsPayload = {
      projectId: 'story-project-1',
      kindId: 'character',
    } satisfies IpcRequest<'storyCodex:listProfileFields'>;
    const profileFieldPatchPayload = {
      projectId: 'story-project-1',
      fieldId: 'field-name',
      label: 'Имя',
    } satisfies IpcRequest<'storyCodex:updateProfileField'>;
    const profileFieldGroupsPayload = {
      projectId: 'story-project-1',
      kindId: 'character',
    } satisfies IpcRequest<'storyCodex:listProfileFieldGroups'>;
    const createProfileFieldGroupPayload = {
      projectId: 'story-project-1',
      kindId: 'character',
      label: 'Снаряжение',
    } satisfies IpcRequest<'storyCodex:createProfileFieldGroup'>;
    const renameProfileFieldGroupPayload = {
      projectId: 'story-project-1',
      groupId: 'group-gear',
      label: 'Инвентарь',
    } satisfies IpcRequest<'storyCodex:renameProfileFieldGroup'>;
    const deleteProfileFieldGroupPayload = {
      projectId: 'story-project-1',
      groupId: 'group-gear',
    } satisfies IpcRequest<'storyCodex:deleteProfileFieldGroup'>;
    const reorderProfileFieldGroupsPayload = {
      projectId: 'story-project-1',
      kindId: 'character',
      orderedGroupIds: ['group-gear', 'group-appearance'],
    } satisfies IpcRequest<'storyCodex:reorderProfileFieldGroups'>;
    const eventPayload = {
      projectId: 'story-project-1',
      summary: 'Анна поставила чай на стол.',
      entityLinks: [{ entityId: 'character-anna', role: 'participant' }],
    } satisfies IpcRequest<'storyCodex:createEvent'>;
    const relationPayload = {
      projectId: 'story-project-1',
      sourceEntityId: 'character-anna',
      targetEntityId: 'character-player',
      relationType: 'neighbor',
    } satisfies IpcRequest<'storyCodex:createRelation'>;
    const updatePerspectivePayload = {
      projectId: 'story-project-1',
      stateId: 'perspective-1',
      summary: 'Начинает уставать опекать младшего брата.',
      band: -3,
    } satisfies IpcRequest<'storyCodex:updateEntityPerspective'>;
    const deletePerspectivePayload = {
      projectId: 'story-project-1',
      stateId: 'perspective-1',
    } satisfies IpcRequest<'storyCodex:deleteEntityPerspective'>;

    const kindsEnvelope = await mock.handlers.get('storyCodex:listEntityKinds')?.({}, undefined);
    const entityEnvelope = await mock.handlers.get('storyCodex:createEntity')?.({}, entityPayload);
    const profileFieldsEnvelope = await mock.handlers.get('storyCodex:listProfileFields')?.(
      {},
      profileFieldsPayload,
    );
    const profileFieldEnvelope = await mock.handlers.get('storyCodex:updateProfileField')?.(
      {},
      profileFieldPatchPayload,
    );
    const profileFieldGroupsEnvelope = await mock.handlers.get(
      'storyCodex:listProfileFieldGroups',
    )?.({}, profileFieldGroupsPayload);
    const createProfileFieldGroupEnvelope = await mock.handlers.get(
      'storyCodex:createProfileFieldGroup',
    )?.({}, createProfileFieldGroupPayload);
    const renameProfileFieldGroupEnvelope = await mock.handlers.get(
      'storyCodex:renameProfileFieldGroup',
    )?.({}, renameProfileFieldGroupPayload);
    const deleteProfileFieldGroupEnvelope = await mock.handlers.get(
      'storyCodex:deleteProfileFieldGroup',
    )?.({}, deleteProfileFieldGroupPayload);
    const reorderProfileFieldGroupsEnvelope = await mock.handlers.get(
      'storyCodex:reorderProfileFieldGroups',
    )?.({}, reorderProfileFieldGroupsPayload);
    const eventEnvelope = await mock.handlers.get('storyCodex:createEvent')?.({}, eventPayload);
    const relationEnvelope = await mock.handlers.get('storyCodex:createRelation')?.(
      {},
      relationPayload,
    );
    const updatePerspectiveEnvelope = await mock.handlers.get(
      'storyCodex:updateEntityPerspective',
    )?.({}, updatePerspectivePayload);
    const deletePerspectiveEnvelope = await mock.handlers.get(
      'storyCodex:deleteEntityPerspective',
    )?.({}, deletePerspectivePayload);

    expect(kindsEnvelope).toMatchObject({
      ok: true,
      data: [expect.objectContaining({ id: 'character' })],
    });
    expect(entityEnvelope).toMatchObject({
      ok: true,
      data: expect.objectContaining({ id: 'character-anna', label: 'Анна' }),
    });
    expect(profileFieldsEnvelope).toMatchObject({
      ok: true,
      data: [expect.objectContaining({ id: 'field-name', key: 'name' })],
    });
    expect(profileFieldEnvelope).toMatchObject({
      ok: true,
      data: expect.objectContaining({ id: 'field-name', label: 'Имя' }),
    });
    expect(profileFieldGroupsEnvelope).toMatchObject({
      ok: true,
      data: [expect.objectContaining({ id: 'group-appearance', key: 'appearance' })],
    });
    expect(createProfileFieldGroupEnvelope).toMatchObject({
      ok: true,
      data: expect.objectContaining({ id: 'group-gear', label: 'Снаряжение' }),
    });
    expect(renameProfileFieldGroupEnvelope).toMatchObject({
      ok: true,
      data: expect.objectContaining({ id: 'group-gear', label: 'Инвентарь' }),
    });
    expect(deleteProfileFieldGroupEnvelope).toMatchObject({
      ok: true,
      data: { id: 'group-gear', movedFieldCount: 2 },
    });
    expect(reorderProfileFieldGroupsEnvelope).toMatchObject({
      ok: true,
      data: [expect.objectContaining({ id: 'group-gear' }), expect.objectContaining({ id: 'group-appearance' })],
    });
    expect(eventEnvelope).toMatchObject({
      ok: true,
      data: expect.objectContaining({ id: 'event-1' }),
    });
    expect(relationEnvelope).toMatchObject({
      ok: true,
      data: expect.objectContaining({ id: 'relation-1' }),
    });
    expect(updatePerspectiveEnvelope).toMatchObject({
      ok: true,
      data: expect.objectContaining({
        id: 'perspective-1',
        value: expect.objectContaining({ band: -3 }),
      }),
    });
    expect(deletePerspectiveEnvelope).toMatchObject({
      ok: true,
      data: { id: 'perspective-1' },
    });
    expect(services.storyCodex.listEntityKinds).toHaveBeenCalledWith();
    expect(services.storyCodex.createEntity).toHaveBeenCalledWith({
      ...entityPayload,
      attributes: {},
      attributeVisibility: {},
    });
    expect(services.storyCodex.listProfileFields).toHaveBeenCalledWith({
      ...profileFieldsPayload,
      includeDisabled: false,
    });
    expect(services.storyCodex.updateProfileField).toHaveBeenCalledWith(profileFieldPatchPayload);
    expect(services.storyCodex.listProfileFieldGroups).toHaveBeenCalledWith(
      profileFieldGroupsPayload,
    );
    expect(services.storyCodex.createProfileFieldGroup).toHaveBeenCalledWith(
      createProfileFieldGroupPayload,
    );
    expect(services.storyCodex.renameProfileFieldGroup).toHaveBeenCalledWith(
      renameProfileFieldGroupPayload,
    );
    expect(services.storyCodex.deleteProfileFieldGroup).toHaveBeenCalledWith(
      deleteProfileFieldGroupPayload,
    );
    expect(services.storyCodex.reorderProfileFieldGroups).toHaveBeenCalledWith(
      reorderProfileFieldGroupsPayload,
    );
    expect(services.storyCodex.createEvent).toHaveBeenCalledWith({
      ...eventPayload,
      attributes: {},
      status: 'canon',
    });
    expect(services.storyCodex.createRelation).toHaveBeenCalledWith({
      ...relationPayload,
      attributes: {},
      reachJson: { all: true, holders: [] },
    });
    expect(services.storyCodex.updateEntityPerspective).toHaveBeenCalledWith(
      updatePerspectivePayload,
    );
    expect(services.storyCodex.deleteEntityPerspective).toHaveBeenCalledWith(
      deletePerspectivePayload,
    );
  });

  // Слепая зона (ТЗ библиотечных категорий): storyLibrary:* каналы вообще не были покрыты этим
  // файлом раньше (createServicesMock не мокал storyAttributeLibrary) — этот тест закрывает
  // маршрутизацию 5 НОВЫХ каналов storyLibrary:*Groups (симметрично storyCodex:*ProfileFieldGroup*
  // выше). Существующие 5 storyLibrary:*Template*/assist каналов сознательно не в скоупе этого ТЗ.
  it('routes story attribute library group requests through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const listGroupsPayload = {
      kindId: 'character',
    } satisfies IpcRequest<'storyLibrary:listGroups'>;
    const createGroupPayload = {
      kindId: 'character',
      label: 'Снаряжение',
    } satisfies IpcRequest<'storyLibrary:createGroup'>;
    const renameGroupPayload = {
      groupId: 'library-group-gear',
      label: 'Инвентарь',
    } satisfies IpcRequest<'storyLibrary:renameGroup'>;
    const deleteGroupPayload = {
      groupId: 'library-group-gear',
    } satisfies IpcRequest<'storyLibrary:deleteGroup'>;
    const reorderGroupsPayload = {
      kindId: 'character',
      orderedGroupIds: ['library-group-gear', 'library-group-appearance'],
    } satisfies IpcRequest<'storyLibrary:reorderGroups'>;

    const listGroupsEnvelope = await mock.handlers.get('storyLibrary:listGroups')?.(
      {},
      listGroupsPayload,
    );
    const createGroupEnvelope = await mock.handlers.get('storyLibrary:createGroup')?.(
      {},
      createGroupPayload,
    );
    const renameGroupEnvelope = await mock.handlers.get('storyLibrary:renameGroup')?.(
      {},
      renameGroupPayload,
    );
    const deleteGroupEnvelope = await mock.handlers.get('storyLibrary:deleteGroup')?.(
      {},
      deleteGroupPayload,
    );
    const reorderGroupsEnvelope = await mock.handlers.get('storyLibrary:reorderGroups')?.(
      {},
      reorderGroupsPayload,
    );

    expect(listGroupsEnvelope).toMatchObject({
      ok: true,
      data: [expect.objectContaining({ key: 'appearance', isSystem: true })],
    });
    expect(createGroupEnvelope).toMatchObject({
      ok: true,
      data: expect.objectContaining({ key: 'g_gear', label: 'Снаряжение', isSystem: false }),
    });
    expect(renameGroupEnvelope).toMatchObject({
      ok: true,
      data: expect.objectContaining({ id: 'library-group-gear', label: 'Инвентарь' }),
    });
    expect(deleteGroupEnvelope).toMatchObject({
      ok: true,
      data: { id: 'library-group-gear', movedTemplateCount: 3 },
    });
    expect(reorderGroupsEnvelope).toMatchObject({
      ok: true,
      data: [
        expect.objectContaining({ id: 'library-group-gear', sortOrder: 10 }),
        expect.objectContaining({ id: 'library-group-appearance', sortOrder: 20 }),
      ],
    });
    expect(services.storyAttributeLibrary.listGroups).toHaveBeenCalledWith(listGroupsPayload);
    expect(services.storyAttributeLibrary.createGroup).toHaveBeenCalledWith(createGroupPayload);
    expect(services.storyAttributeLibrary.renameGroup).toHaveBeenCalledWith(renameGroupPayload);
    expect(services.storyAttributeLibrary.deleteGroup).toHaveBeenCalledWith(deleteGroupPayload);
    expect(services.storyAttributeLibrary.reorderGroups).toHaveBeenCalledWith(
      reorderGroupsPayload,
    );
  });

  it('routes copilot:ensureLibraryScope (no payload) through the typed service', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const envelope = await mock.handlers.get('copilot:ensureLibraryScope')?.({}, undefined);

    expect(envelope).toMatchObject({ ok: true, data: { projectId: 'copilot-library-project-1' } });
    expect(services.copilot.ensureLibraryScope).toHaveBeenCalledTimes(1);
    expect(services.copilot.ensureLibraryScope).toHaveBeenCalledWith();
  });

  it('requires external provider notice before saving an OpenAI-compatible provider', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const handler = mock.handlers.get('providers:saveOpenAiCompatible');
    const envelope = await handler?.(
      {},
      {
        apiKey: 'secret-key',
        baseUrl: 'https://api.openai.com/v1',
        externalDataNoticeAccepted: false,
        name: 'OpenAI',
        providerLocation: 'external',
      },
    );

    expect(envelope).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'validation' }),
    });
    expect(services.providers.saveOpenAiCompatible).not.toHaveBeenCalled();
  });

  it('validates OpenAI-compatible provider updates before calling the service', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const handler = mock.handlers.get('providers:updateOpenAiCompatible');
    const envelope = await handler?.(
      {},
      {
        apiKey: '',
        baseUrl: 'https://api.openai.com/v1',
        externalDataNoticeAccepted: false,
        name: 'OpenAI',
        providerId: 'provider-1',
        providerLocation: 'external',
      },
    );

    expect(envelope).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'validation' }),
    });
    expect(services.providers.updateOpenAiCompatible).not.toHaveBeenCalled();
  });

  it('routes provider update and enabled toggles through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const updateEnvelope = await mock.handlers.get('providers:updateOpenAiCompatible')?.(
      {},
      {
        apiKey: '__keep_existing__',
        baseUrl: 'https://api.openai.com/v1',
        enabled: true,
        externalDataNoticeAccepted: true,
        name: 'OpenAI',
        providerId: 'provider-1',
        providerLocation: 'external',
      },
    );
    const enabledEnvelope = await mock.handlers.get('providers:setEnabled')?.(
      {},
      { enabled: false, providerId: 'provider-1' },
    );

    expect(updateEnvelope).toEqual({
      ok: true,
      data: expect.objectContaining({ id: 'provider-1', name: 'OpenAI' }),
    });
    expect(enabledEnvelope).toEqual({
      ok: true,
      data: expect.objectContaining({ enabled: false, id: 'provider-1' }),
    });
    expect(services.providers.updateOpenAiCompatible).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: '__keep_existing__',
        providerId: 'provider-1',
      }),
    );
    expect(services.providers.setEnabled).toHaveBeenCalledWith({
      enabled: false,
      providerId: 'provider-1',
    });
  });

  it('probes OpenAI-compatible provider payloads before calling the service', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const handler = mock.handlers.get('providers:probeOpenAiCompatible');
    const envelope = await handler?.(
      {},
      {
        apiKey: '',
        baseUrl: '  http://127.0.0.1:1234/v1///  ',
        externalDataNoticeAccepted: false,
        name: 'LM Studio',
        providerLocation: 'local',
      },
    );

    expect(envelope).toEqual({
      ok: true,
      data: {
        chatModelCount: 1,
        modelCount: 2,
      },
    });
    expect(services.providers.probeOpenAiCompatible).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: '',
        baseUrl: 'http://127.0.0.1:1234/v1',
        providerLocation: 'local',
      }),
    );
  });

  it('passes a typed sender into chat runtime handlers', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const sender = { send: vi.fn() };
    const handler = mock.handlers.get('chatRuntime:sendMessage');
    await handler?.(
      { sender },
      { projectId: 'project-1', sessionId: 'session-1', content: 'Привет' },
    );

    expect(services.chatRuntime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Привет' }),
      expect.any(Function),
    );

    const emit = services.chatRuntime.sendMessage.mock.calls[0]?.[1];
    emit?.({
      type: 'delta',
      runId: 'run-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-2',
      delta: 'При',
      content: 'При',
    });

    expect(sender.send).toHaveBeenCalledWith(
      'chatRuntime:streamEvent',
      expect.objectContaining({ type: 'delta', delta: 'При' }),
    );
  });

  it('routes rollback and regenerate runtime handlers with stream events', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const sender = { send: vi.fn() };

    await mock.handlers.get('chatRuntime:rollbackToMessage')?.(
      { sender },
      {
        projectId: 'project-1',
        sessionId: 'session-1',
        targetUserMessageId: 'message-user-1',
        content: 'Новый вопрос',
      },
    );
    await mock.handlers.get('chatRuntime:regenerateAssistantMessage')?.(
      { sender },
      {
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'message-assistant-1',
        instructions: 'Сделай мягче',
      },
    );

    expect(services.chatRuntime.rollbackToMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        targetUserMessageId: 'message-user-1',
        content: 'Новый вопрос',
      }),
      expect.any(Function),
    );
    expect(services.chatRuntime.regenerateAssistantMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        assistantMessageId: 'message-assistant-1',
        instructions: 'Сделай мягче',
      }),
      expect.any(Function),
    );

    const rollbackEmit = services.chatRuntime.rollbackToMessage.mock.calls[0]?.[1];
    const regenerateEmit = services.chatRuntime.regenerateAssistantMessage.mock.calls[0]?.[1];

    rollbackEmit?.({
      type: 'delta',
      runId: 'run-rollback',
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-3',
      delta: 'О',
      content: 'О',
    });
    regenerateEmit?.({
      type: 'delta',
      runId: 'run-regenerate',
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-4',
      delta: 'Р',
      content: 'Р',
    });

    expect(sender.send).toHaveBeenCalledWith(
      'chatRuntime:streamEvent',
      expect.objectContaining({ runId: 'run-rollback', delta: 'О' }),
    );
    expect(sender.send).toHaveBeenCalledWith(
      'chatRuntime:streamEvent',
      expect.objectContaining({ runId: 'run-regenerate', delta: 'Р' }),
    );
  });

  it('routes context state runtime handler without stream events', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    const sender = { send: vi.fn() };
    registerIpcHandlers(mock.ipcMain, services);

    const envelope = await mock.handlers.get('chatRuntime:getContextState')?.(
      { sender },
      { projectId: 'project-1', sessionId: 'session-1' },
    );

    expect(services.chatRuntime.getContextState).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-1',
    });
    expect(sender.send).not.toHaveBeenCalled();
    expect(envelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        model: expect.objectContaining({ displayName: 'Local Chat' }),
        segments: expect.arrayContaining([
          expect.objectContaining({ id: 'recentMessages' }),
          expect.objectContaining({ id: 'reservedMemory' }),
        ]),
      }),
    });
  });

  it('passes a typed sender into story runtime sendTurn handlers', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const sender = { send: vi.fn() };
    const handler = mock.handlers.get('storyRuntime:sendTurn');
    const envelope = await handler?.(
      { sender },
      {
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        content: 'Открываю окно на кухне.',
        selectedChoiceId: 'choice-1',
      },
    );

    expect(services.storyRuntime.sendTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'Открываю окно на кухне.',
        selectedChoiceId: 'choice-1',
      }),
      expect.any(Function),
    );

    const emit = services.storyRuntime.sendTurn.mock.calls[0]?.[1];
    emit?.({
      type: 'delta',
      runId: 'story-run-1',
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      assistantMessageId: 'story-message-2',
      delta: 'Ш',
      content: 'Ш',
    });

    expect(sender.send).toHaveBeenCalledWith(
      'storyRuntime:streamEvent',
      expect.objectContaining({ type: 'delta', delta: 'Ш' }),
    );
    expect(envelope).toEqual({
      ok: true,
      data: expect.objectContaining({ runId: 'story-run-1' }),
    });
  });

  it('runs playTurnSync (no sender/emit) and composes the result with the persisted trace', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const handler = mock.handlers.get('storyRuntime:playTurnSync');
    const envelope = await handler?.(
      {},
      {
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        content: 'Открываю окно на кухне.',
      },
    );

    expect(services.storyRuntime.playTurnSync).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      content: 'Открываю окно на кухне.',
    });
    expect(services.messageTraces.get).toHaveBeenCalledWith({
      sessionId: 'scene-1',
      assistantMessageId: 'story-message-2',
    });
    expect(envelope).toEqual({
      ok: true,
      data: {
        result: expect.objectContaining({
          runId: 'story-run-1',
          assistantMessage: expect.objectContaining({ id: 'story-message-2' }),
        }),
        trace: messageTraceDto,
      },
    });
  });

  it('routes story choice generation without stream events', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    const sender = { send: vi.fn() };
    registerIpcHandlers(mock.ipcMain, services);

    const envelope = await mock.handlers.get('storyRuntime:generateChoices')?.(
      { sender },
      {
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        assistantMessageId: 'story-message-2',
      },
    );

    expect(services.storyRuntime.generateChoices).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      assistantMessageId: 'story-message-2',
    });
    expect(sender.send).not.toHaveBeenCalled();
    expect(envelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        assistantMessage: expect.objectContaining({ id: 'story-message-2' }),
        choices: [expect.objectContaining({ actionText: 'Я осторожно открываю окно.' })],
      }),
    });
  });

  it('maps missing story runtime stream sender to the same error envelope style', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const envelope = await mock.handlers.get('storyRuntime:sendTurn')?.(
      {},
      {
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        content: 'Осматриваюсь.',
      },
    );

    expect(services.storyRuntime.sendTurn).not.toHaveBeenCalled();
    expect(envelope).toEqual({
      ok: false,
      error: {
        code: 'internal',
        message: 'Не удалось выполнить действие. Попробуйте еще раз.',
      },
    });
  });

  it('routes story rollback and regenerate handlers with story stream events', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const sender = { send: vi.fn() };

    await mock.handlers.get('storyRuntime:rollbackToMessage')?.(
      { sender },
      {
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        targetUserMessageId: 'story-message-user-1',
        content: 'Иду к двери.',
      },
    );
    await mock.handlers.get('storyRuntime:regenerateAssistantMessage')?.(
      { sender },
      {
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        assistantMessageId: 'story-message-assistant-1',
        instructions: 'Сделай сцену спокойнее',
      },
    );

    expect(services.storyRuntime.rollbackToMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        targetUserMessageId: 'story-message-user-1',
        content: 'Иду к двери.',
      }),
      expect.any(Function),
    );
    expect(services.storyRuntime.regenerateAssistantMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        assistantMessageId: 'story-message-assistant-1',
        instructions: 'Сделай сцену спокойнее',
      }),
      expect.any(Function),
    );

    const rollbackEmit = services.storyRuntime.rollbackToMessage.mock.calls[0]?.[1];
    const regenerateEmit = services.storyRuntime.regenerateAssistantMessage.mock.calls[0]?.[1];

    rollbackEmit?.({
      type: 'delta',
      runId: 'story-run-rollback',
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      assistantMessageId: 'story-message-3',
      delta: 'Д',
      content: 'Д',
    });
    regenerateEmit?.({
      type: 'delta',
      runId: 'story-run-regenerate',
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      assistantMessageId: 'story-message-4',
      delta: 'С',
      content: 'С',
    });

    expect(sender.send).toHaveBeenCalledWith(
      'storyRuntime:streamEvent',
      expect.objectContaining({ runId: 'story-run-rollback', delta: 'Д' }),
    );
    expect(sender.send).toHaveBeenCalledWith(
      'storyRuntime:streamEvent',
      expect.objectContaining({ runId: 'story-run-regenerate', delta: 'С' }),
    );
  });

  it('routes story context state handler without stream events', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    const sender = { send: vi.fn() };
    registerIpcHandlers(mock.ipcMain, services);

    const envelope = await mock.handlers.get('storyRuntime:getContextState')?.(
      { sender },
      { projectId: 'story-project-1', sessionId: 'scene-1' },
    );

    expect(services.storyRuntime.getContextState).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    expect(sender.send).not.toHaveBeenCalled();
    expect(envelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        model: expect.objectContaining({ displayName: 'Story Narrator' }),
        segments: expect.arrayContaining([expect.objectContaining({ id: 'recentMessages' })]),
      }),
    });
  });

  it('routes subjective proposal review handlers without stream events', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    const sender = { send: vi.fn() };
    registerIpcHandlers(mock.ipcMain, services);

    const approveEnvelope = await mock.handlers.get('storyRuntime:approveSubjectiveProposal')?.(
      { sender },
      {
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        proposalId: 'proposal-1',
      },
    );
    const rejectEnvelope = await mock.handlers.get('storyRuntime:rejectSubjectiveProposal')?.(
      { sender },
      {
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        proposalId: 'proposal-2',
      },
    );
    const applyEnvelope = await mock.handlers.get('storyRuntime:applySubjectiveProposal')?.(
      { sender },
      {
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        proposalId: 'proposal-3',
      },
    );
    const listEnvelope = await mock.handlers.get('storyRuntime:listPendingSubjectiveProposals')?.(
      { sender },
      {
        projectId: ' story-project-1 ',
        sessionId: ' scene-1 ',
      },
    );

    expect(services.storyRuntime.approveSubjectiveProposal).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      proposalId: 'proposal-1',
    });
    expect(services.storyRuntime.rejectSubjectiveProposal).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      proposalId: 'proposal-2',
    });
    expect(services.storyRuntime.applySubjectiveProposal).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      proposalId: 'proposal-3',
    });
    expect(services.storyRuntime.listPendingSubjectiveProposals).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    expect(sender.send).not.toHaveBeenCalled();
    expect(approveEnvelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        proposal: expect.objectContaining({ id: 'proposal-1', status: 'approved' }),
        state: null,
      }),
    });
    expect(rejectEnvelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        proposal: expect.objectContaining({ id: 'proposal-2', status: 'rejected' }),
        state: null,
      }),
    });
    expect(applyEnvelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        proposal: expect.objectContaining({ id: 'proposal-3', status: 'applied' }),
        state: expect.objectContaining({ id: 'state-1' }),
      }),
    });
    expect(listEnvelope).toEqual({
      ok: true,
      data: [expect.objectContaining({ id: 'proposal-pending-1', status: 'pending' })],
    });
  });

  it('routes app-level default model selection through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const initialEnvelope = await mock.handlers.get('models:getDefaultSelection')?.({}, undefined);
    const savedEnvelope = await mock.handlers.get('models:setDefaultSelection')?.(
      {},
      {
        providerId: 'provider-1',
        chatModelId: 'chat-1',
        embeddingModelId: null,
      },
    );

    expect(initialEnvelope).toEqual({
      ok: true,
      data: {
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
        rerankerModelId: null,
      },
    });
    expect(savedEnvelope).toEqual({
      ok: true,
      data: {
        providerId: 'provider-1',
        chatModelId: 'chat-1',
        embeddingModelId: null,
        rerankerModelId: null,
      },
    });
    expect(services.models.getDefaultSelection).toHaveBeenCalled();
    expect(services.models.setDefaultSelection).toHaveBeenCalledWith({
      providerId: 'provider-1',
      chatModelId: 'chat-1',
      embeddingModelId: null,
      rerankerModelId: null,
    });
  });

  it('routes provider model selection management through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    await mock.handlers.get('models:setDefaultProvider')?.({}, { providerId: 'provider-1' });
    await mock.handlers.get('models:getProviderSelections')?.({}, { providerId: 'provider-1' });
    await mock.handlers.get('models:addProviderModel')?.(
      {},
      {
        providerId: 'provider-1',
        providerModelId: '  real-chat  ',
        displayName: '  Real Chat  ',
        modelType: 'chat',
      },
    );
    await mock.handlers.get('models:addProviderModel')?.(
      {},
      {
        providerId: 'provider-1',
        providerModelId: 'real-chat',
        displayName: 'Real Chat',
        modelType: 'chat',
        tokenizerProfile: { kind: 'estimated' },
      },
    );
    await mock.handlers.get('models:updateProviderModel')?.(
      {},
      {
        modelId: 'model-1',
        displayName: 'Updated Chat',
        tokenLimit: 16384,
      },
    );
    await mock.handlers.get('models:removeProviderModelSelection')?.(
      {},
      { providerId: 'provider-1', modelId: 'model-1' },
    );
    await mock.handlers.get('models:setDefaultProviderModel')?.(
      {},
      { providerId: 'provider-1', modelType: 'chat', modelId: 'model-1' },
    );

    expect(services.models.setDefaultProvider).toHaveBeenCalledWith({
      providerId: 'provider-1',
    });
    expect(services.models.getProviderSelections).toHaveBeenCalledWith({
      providerId: 'provider-1',
    });
    expect(services.models.addProviderModel).toHaveBeenNthCalledWith(1, {
      providerId: 'provider-1',
      providerModelId: 'real-chat',
      displayName: 'Real Chat',
      modelType: 'chat',
      tokenLimit: 8096,
    });
    expect(services.models.addProviderModel).toHaveBeenNthCalledWith(2, {
      providerId: 'provider-1',
      providerModelId: 'real-chat',
      displayName: 'Real Chat',
      modelType: 'chat',
      tokenLimit: 8096,
      tokenizerProfile: { kind: 'estimated' },
    });
    expect(services.models.updateProviderModel).toHaveBeenCalledWith({
      modelId: 'model-1',
      displayName: 'Updated Chat',
      tokenLimit: 16384,
    });
    expect(services.models.removeProviderModelSelection).toHaveBeenCalledWith({
      providerId: 'provider-1',
      modelId: 'model-1',
    });
    expect(services.models.setDefaultProviderModel).toHaveBeenCalledWith({
      providerId: 'provider-1',
      modelType: 'chat',
      modelId: 'model-1',
    });
  });

  it('returns service data in an ok envelope', async () => {
    const mock = createIpcMainMock();
    registerIpcHandlers(mock.ipcMain, createServicesMock());

    const handler = mock.handlers.get('health:get');
    const envelope = await handler?.({}, undefined);

    expect(envelope).toEqual({
      ok: true,
      data: expect.objectContaining({
        overall: 'ok',
        database: { status: 'ok' },
        qdrant: { status: 'ok' },
        fileVault: { status: 'ok' },
      }),
    });
    expect(JSON.stringify(envelope)).not.toContain('postgres://');
    expect(JSON.stringify(envelope)).not.toContain('token');
  });

  it('routes message paging and search through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const listPage = await mock.handlers.get('messages:listPage')?.(
      {},
      { sessionId: 'session-1', limit: 25 },
    );
    const search = await mock.handlers.get('messages:search')?.(
      {},
      {
        query: 'луна',
        projectId: 'project-1',
        sessionId: 'session-1',
      },
    );
    const around = await mock.handlers.get('messages:getAround')?.({}, { messageId: 'message-1' });

    expect(listPage).toEqual({
      ok: true,
      data: expect.objectContaining({
        messages: [expect.objectContaining({ id: 'message-1' })],
      }),
    });
    expect(search).toEqual({
      ok: true,
      data: [expect.objectContaining({ message: expect.objectContaining({ id: 'message-1' }) })],
    });
    expect(around).toEqual({
      ok: true,
      data: expect.objectContaining({
        pageInfo: expect.objectContaining({ targetMessageId: 'message-1' }),
      }),
    });
    expect(services.messages.listPage).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 'session-1', limit: 25 }),
    );
  });

  it('routes message mutation requests through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const update = await mock.handlers.get('messages:update')?.(
      {},
      { id: 'message-1', sessionId: 'session-1', content: 'Edited' },
    );
    const deleted = await mock.handlers.get('messages:delete')?.(
      {},
      { id: 'message-1', sessionId: 'session-1' },
    );
    const deleteAfter = await mock.handlers.get('messages:deleteAfter')?.(
      {},
      { messageId: 'message-1', sessionId: 'session-1' },
    );

    expect(update).toEqual({
      ok: true,
      data: expect.objectContaining({ id: 'message-1', content: 'Edited' }),
    });
    expect(deleted).toEqual({
      ok: true,
      data: { id: 'message-1', sessionId: 'session-1' },
    });
    expect(deleteAfter).toEqual({
      ok: true,
      data: { sessionId: 'session-1', deletedCount: 2 },
    });
    expect(services.messages.update).toHaveBeenCalledWith({
      id: 'message-1',
      sessionId: 'session-1',
      content: 'Edited',
    });
    expect(services.messages.delete).toHaveBeenCalledWith({
      id: 'message-1',
      sessionId: 'session-1',
    });
    expect(services.messages.deleteAfter).toHaveBeenCalledWith({
      messageId: 'message-1',
      sessionId: 'session-1',
    });
  });

  it('routes message trace requests through the typed service', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const envelope = await mock.handlers.get('messageTraces:get')?.(
      {},
      { assistantMessageId: 'message-2', sessionId: 'session-1' },
    );

    expect(services.messageTraces.get).toHaveBeenCalledWith({
      assistantMessageId: 'message-2',
      sessionId: 'session-1',
    });
    expect(envelope).toEqual({
      ok: true,
      data: messageTraceDto,
    });
  });

  it('routes files and memory requests through typed services', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    await mock.handlers.get('files:listProjectFiles')?.({}, { projectId: 'project-1' });
    await mock.handlers.get('memory:listActive')?.(
      {},
      { scopeType: 'project', projectId: 'project-1' },
    );
    await mock.handlers.get('memory:createManual')?.(
      {},
      {
        scopeType: 'project',
        projectId: 'project-1',
        type: 'note',
        content: 'Remember this.',
      },
    );
    await mock.handlers.get('memory:listProjectMemory')?.(
      {},
      { projectId: 'project-1', sessionId: 'session-1', includeArchived: true },
    );
    await mock.handlers.get('memory:update')?.(
      {},
      { id: 'memory-1', content: 'Updated memory.', pinned: true },
    );
    await mock.handlers.get('memory:delete')?.({}, { id: 'memory-1' });
    await mock.handlers.get('memory:listCandidates')?.(
      {},
      { projectId: 'project-1', sessionId: 'session-1', status: 'pending' },
    );
    await mock.handlers.get('memory:approveCandidate')?.(
      {},
      {
        candidateId: 'candidate-1',
        content: 'Approved memory.',
        type: 'fact',
        priority: 3,
        pinned: true,
      },
    );
    await mock.handlers.get('memory:rejectCandidate')?.(
      {},
      { candidateId: 'candidate-2', reason: 'Not useful.' },
    );
    await mock.handlers.get('memory:extractCandidates')?.(
      {},
      { projectId: 'project-1', sessionId: 'session-1', limit: 10 },
    );
    await mock.handlers.get('memory:refreshSummary')?.(
      {},
      { projectId: 'project-1', sessionId: 'session-1', recentWindow: 12, limit: 80 },
    );
    await mock.handlers.get('memory:reindex')?.({}, undefined);
    await mock.handlers.get('memory:listEvents')?.({}, { projectId: 'project-1', limit: 20 });

    expect(services.files.listProjectFiles).toHaveBeenCalledWith({ projectId: 'project-1' });
    expect(services.memory.listActive).toHaveBeenCalledWith({
      scopeType: 'project',
      projectId: 'project-1',
    });
    expect(services.memory.createManual).toHaveBeenCalledWith({
      scopeType: 'project',
      projectId: 'project-1',
      type: 'note',
      content: 'Remember this.',
      priority: 0,
      pinned: false,
    });
    expect(services.memory.listProjectMemory).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-1',
      includeArchived: true,
    });
    expect(services.memory.update).toHaveBeenCalledWith({
      id: 'memory-1',
      content: 'Updated memory.',
      pinned: true,
    });
    expect(services.memory.delete).toHaveBeenCalledWith({ id: 'memory-1' });
    expect(services.memory.listCandidates).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-1',
      status: 'pending',
    });
    expect(services.memory.approveCandidate).toHaveBeenCalledWith({
      candidateId: 'candidate-1',
      content: 'Approved memory.',
      type: 'fact',
      priority: 3,
      pinned: true,
    });
    expect(services.memory.rejectCandidate).toHaveBeenCalledWith({
      candidateId: 'candidate-2',
      reason: 'Not useful.',
    });
    expect(services.memory.extractCandidates).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-1',
      limit: 10,
    });
    expect(services.memory.refreshSummary).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-1',
      recentWindow: 12,
      limit: 80,
    });
    expect(services.memory.reindex).toHaveBeenCalledWith();
    expect(services.memory.listEvents).toHaveBeenCalledWith({
      projectId: 'project-1',
      limit: 20,
    });
  });

  it('routes journal requests through typed services and redacts renderer DTOs', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    registerIpcHandlers(mock.ipcMain, services);

    const listEnvelope = await mock.handlers.get('journal:list')?.(
      {},
      { levels: ['error'], query: 'sk-secret-abcdef123456' },
    );
    const clearEnvelope = await mock.handlers.get('journal:clear')?.({}, {});

    expect(services.journal.list).toHaveBeenCalledWith({
      levels: ['error'],
      query: 'sk-secret-abcdef123456',
      limit: 100,
    });
    expect(listEnvelope).toEqual({
      ok: true,
      data: {
        entries: [
          expect.objectContaining({
            message: 'Provider failed with [redacted]',
            payload: {
              messages: [{ role: 'user', content: 'Почему модель молчит?' }],
            },
          }),
        ],
        nextCursor: null,
      },
    });
    expect(clearEnvelope).toEqual({
      ok: true,
      data: { deletedCount: 1 },
    });
  });

  it('opens native file dialog before registering local files', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    const nativeFiles = {
      showOpenFileDialog: vi.fn(async () => ({
        canceled: false,
        filePaths: ['F:\\notes.md'],
      })),
    };

    registerIpcHandlers(mock.ipcMain, services, { nativeFiles });

    const envelope = await mock.handlers.get('files:selectAndRegister')?.(
      { sender: { id: 1 } },
      { projectId: 'project-1', sessionId: 'session-1' },
    );

    expect(nativeFiles.showOpenFileDialog).toHaveBeenCalled();
    expect(services.files.registerLocalFiles).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-1',
      localPaths: ['F:\\notes.md'],
    });
    expect(envelope).toEqual({
      ok: true,
      data: expect.objectContaining({ cancelled: false }),
    });
  });

  it('maps file-vault failures to a user-facing unavailable error', async () => {
    const mock = createIpcMainMock();
    const services = createServicesMock();
    const nativeFiles = {
      showOpenFileDialog: vi.fn(async () => ({
        canceled: false,
        filePaths: ['F:\\notes.md'],
      })),
    };
    services.files.registerLocalFiles.mockRejectedValueOnce(
      new FileVaultError('file-vault request failed: network', 0),
    );

    registerIpcHandlers(mock.ipcMain, services, { nativeFiles });

    const envelope = await mock.handlers.get('files:selectAndRegister')?.(
      { sender: { id: 1 } },
      { projectId: 'project-1', sessionId: 'session-1' },
    );

    expect(envelope).toEqual({
      ok: false,
      error: {
        code: 'unavailable',
        message: 'Хранилище файлов недоступно.',
      },
    });
  });
});

const messageDto = {
  id: 'message-1',
  projectId: 'project-1',
  sessionId: 'session-1',
  orderIndex: 0,
  role: 'user',
  status: 'complete',
  content: 'Привет',
  metadata: {},
  tokenCount: null,
  createdAt: '2026-05-18T10:00:00.000Z',
  updatedAt: '2026-05-18T10:00:00.000Z',
} satisfies IpcResponse<'messages:listRecent'>[number];

const messageTraceDto = {
  id: 'trace-1',
  projectId: 'project-1',
  sessionId: 'session-1',
  assistantMessageId: 'message-2',
  runId: 'run-1',
  createdAt: '2026-05-18T10:00:00.000Z',
  graph: {
    version: 1,
    runId: 'run-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    assistantMessageId: 'message-2',
    createdAt: '2026-05-18T10:00:00.000Z',
    nodes: [
      {
        id: 'node-1',
        kind: 'providerResponse',
        title: 'Provider response',
        status: 'success',
        details: {},
      },
    ],
    edges: [],
  },
} satisfies NonNullable<IpcResponse<'messageTraces:get'>>;

const projectAiChatSettingsDto = {
  id: 'project-ai-chat-settings-1',
  projectId: 'story-project-1',
  chatKey: 'story-draft',
  providerId: 'provider-1',
  chatModelId: 'model-1',
  temperature: 0.7,
  topP: 1,
  settings: {},
  createdAt: '2026-05-18T10:00:00.000Z',
  updatedAt: '2026-05-18T10:00:00.000Z',
} satisfies IpcResponse<'projectAiChats:getSettings'>;

const subjectiveProposalValue = {
  summary: 'Анна считает, что герой держит слово.',
  evidence: ['Герой вернул ключ до финальной реплики.'],
  confidence: 0.74,
  polarity: 0.6,
  band: 2,
  details: {
    cue: 'спокойная реакция',
  },
} as const;

const subjectiveAssistantMessage = {
  id: 'story-message-2',
  projectId: 'story-project-1',
  sessionId: 'scene-1',
  orderIndex: 1,
  role: 'assistant',
  status: 'complete',
  content: 'Шторы шевельнулись от прохладного воздуха.',
  metadata: {
    story: {
      subjectiveProposals: {
        status: 'ok',
        items: [
          {
            id: 'proposal-1',
            holderEntityId: 'character-anna',
            targetEntityId: 'character-player',
            kind: 'belief',
            stateKey: 'hero-keeps-promises',
            summary: subjectiveProposalValue.summary,
            confidence: subjectiveProposalValue.confidence,
            status: 'approved',
          },
        ],
      },
    },
  },
  tokenCount: null,
  createdAt: '2026-05-18T10:00:00.000Z',
  updatedAt: '2026-05-18T10:00:00.000Z',
} as const;

const approvedSubjectiveProposalResult = {
  assistantMessage: subjectiveAssistantMessage,
  proposal: {
    id: 'proposal-1',
    projectId: 'story-project-1',
    sessionId: 'scene-1',
    holderEntityId: 'character-anna',
    targetEntityId: 'character-player',
    kind: 'belief',
    stateKey: 'hero-keeps-promises',
    proposedValue: subjectiveProposalValue,
    sourceMessageId: null,
    turnRunId: 'story-run-1',
    userMessageId: 'story-message-1',
    assistantMessageId: 'story-message-2',
    source: 'extractor',
    rationale: 'Нарратор подтвердил возвращение ключа.',
    status: 'approved',
    createdAt: '2026-05-18T10:00:00.000Z',
    resolvedAt: '2026-05-18T10:01:00.000Z',
  },
  state: null,
} satisfies IpcResponse<'storyRuntime:approveSubjectiveProposal'>;

const rejectedSubjectiveProposalResult = {
  ...approvedSubjectiveProposalResult,
  proposal: {
    ...approvedSubjectiveProposalResult.proposal,
    id: 'proposal-2',
    status: 'rejected',
  },
  state: null,
} satisfies IpcResponse<'storyRuntime:rejectSubjectiveProposal'>;

const appliedSubjectiveProposalResult = {
  ...approvedSubjectiveProposalResult,
  proposal: {
    ...approvedSubjectiveProposalResult.proposal,
    id: 'proposal-3',
    status: 'applied',
  },
  state: {
    id: 'state-1',
    projectId: 'story-project-1',
    sessionId: 'scene-1',
    holderEntityId: 'character-anna',
    targetEntityId: 'character-player',
    kind: 'belief',
    stateKey: 'hero-keeps-promises',
    value: subjectiveProposalValue,
    sourceMessageId: 'story-message-2',
    source: 'extractor',
    createdAt: '2026-05-18T10:01:00.000Z',
    updatedAt: '2026-05-18T10:01:00.000Z',
  },
} satisfies IpcResponse<'storyRuntime:applySubjectiveProposal'>;

const pendingSubjectiveProposalResult = [
  {
    ...approvedSubjectiveProposalResult.proposal,
    id: 'proposal-pending-1',
    status: 'pending',
    resolvedAt: null,
  },
] satisfies IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>;

function createServicesMock(): ServicesMock {
  return {
    appSettings: {
      get: vi.fn(),
      set: vi.fn(),
    },
    // Снос пикера проектов на /library*: ensureLibraryScope — единственный copilot-метод, который
    // этот файл маршрутизирует/тестирует (остальные CopilotService-методы не мокаются нигде в этом
    // файле вообще — не проверялись здесь и до этого изменения, см. copilot-service.test.ts).
    copilot: {
      ensureLibraryScope: vi.fn().mockResolvedValue({ projectId: 'copilot-library-project-1' }),
    } as unknown as BackendServices['copilot'],
    chatRuntime: {
      getContextState: vi.fn().mockResolvedValue({
        model: {
          id: 'model-1',
          displayName: 'Local Chat',
          providerModelId: 'local-chat',
          source: 'project',
          contextWindow: 8192,
        },
        budget: {
          contextWindow: 8192,
          contextWindowSource: 'model',
          inputBudget: 6963,
          outputHeadroom: 1228,
        },
        usage: {
          estimatedInputTokens: 128,
          ratio: 0.018,
        },
        tokenizer: {
          source: 'estimatedFallback',
          profile: { kind: 'estimated' },
          tokenizer: {
            id: 'estimateMessageTokens',
            family: 'rough-char-div-4-plus-role-overhead',
            version: 1,
          },
        },
        segments: [
          {
            id: 'recentMessages',
            label: 'Сообщения',
            tokenEstimate: 64,
            budget: 1950,
            source: 'estimated',
          },
          {
            id: 'reservedMemory',
            label: 'Память',
            tokenEstimate: 0,
            budget: 1950,
            source: 'reserved',
          },
        ],
        preview: {
          totalInputTokens: 128,
          source: 'estimatedFallback',
          segments: [
            {
              id: 'recentMessages',
              label: 'Сообщения',
              tokenEstimate: 64,
              tokenCountBefore: 64,
              tokenCountAfter: 64,
              budget: 1950,
              source: 'estimatedFallback',
              included: true,
            },
          ],
          decisions: [
            {
              segmentId: 'recentMessages',
              action: 'include',
              reason: 'within budget',
            },
          ],
        },
        lastRun: null,
      }),
      regenerateAssistantMessage: vi.fn().mockResolvedValue({
        runId: 'run-regenerate',
        userMessage: {
          id: 'message-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          orderIndex: 0,
          role: 'user',
          status: 'complete',
          content: 'Привет',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
        assistantMessage: {
          id: 'message-4',
          projectId: 'project-1',
          sessionId: 'session-1',
          orderIndex: 1,
          role: 'assistant',
          status: 'complete',
          content: 'Mock ответ: Привет',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      }),
      rollbackToMessage: vi.fn().mockResolvedValue({
        runId: 'run-rollback',
        userMessage: {
          id: 'message-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          orderIndex: 0,
          role: 'user',
          status: 'complete',
          content: 'Новый вопрос',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
        assistantMessage: {
          id: 'message-3',
          projectId: 'project-1',
          sessionId: 'session-1',
          orderIndex: 1,
          role: 'assistant',
          status: 'complete',
          content: 'Mock ответ: Новый вопрос',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      }),
      sendMessage: vi.fn().mockResolvedValue({
        runId: 'run-1',
        userMessage: {
          id: 'message-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          orderIndex: 0,
          role: 'user',
          status: 'complete',
          content: 'Привет',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
        assistantMessage: {
          id: 'message-2',
          projectId: 'project-1',
          sessionId: 'session-1',
          orderIndex: 1,
          role: 'assistant',
          status: 'complete',
          content: 'Mock ответ: Привет',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      }),
    },
    storyRuntime: {
      approveSubjectiveProposal: vi.fn().mockResolvedValue(approvedSubjectiveProposalResult),
      applySubjectiveProposal: vi.fn().mockResolvedValue(appliedSubjectiveProposalResult),
      generateChoices: vi.fn().mockResolvedValue({
        assistantMessage: {
          id: 'story-message-2',
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          orderIndex: 1,
          role: 'assistant',
          status: 'complete',
          content: 'Шторы шевельнулись от прохладного воздуха.',
          metadata: {
            story: {
              choices: {
                sourceAssistantMessageId: 'story-message-2',
                stateSnapshotId: null,
                generatedAt: '2026-05-18T10:00:00.000Z',
                rawText: '{"choices":[]}',
                choices: [
                  {
                    id: 'choice-1',
                    label: 'Открыть шире',
                    actionText: 'Я осторожно открываю окно.',
                    tags: ['quiet'],
                    risk: null,
                    tone: 'calm',
                    mechanicHooks: {},
                    rationale: null,
                    createdAt: '2026-05-18T10:00:00.000Z',
                  },
                ],
              },
            },
          },
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
        choices: [
          {
            id: 'choice-1',
            label: 'Открыть шире',
            actionText: 'Я осторожно открываю окно.',
            tags: ['quiet'],
            risk: null,
            tone: 'calm',
            mechanicHooks: {},
            rationale: null,
            createdAt: '2026-05-18T10:00:00.000Z',
          },
        ],
      }),
      getContextState: vi.fn().mockResolvedValue({
        model: {
          id: 'story-model-1',
          displayName: 'Story Narrator',
          providerModelId: 'story-narrator',
          source: 'project',
          contextWindow: 8192,
        },
        budget: {
          contextWindow: 8192,
          contextWindowSource: 'model',
          inputBudget: 6963,
          outputHeadroom: 1228,
        },
        usage: {
          estimatedInputTokens: 96,
          ratio: 0.014,
        },
        tokenizer: {
          source: 'estimatedFallback',
          profile: { kind: 'estimated' },
          tokenizer: {
            id: 'estimateMessageTokens',
            family: 'rough-char-div-4-plus-role-overhead',
            version: 1,
          },
        },
        segments: [
          {
            id: 'recentMessages',
            label: 'Сообщения',
            tokenEstimate: 48,
            budget: 1950,
            source: 'estimated',
          },
        ],
        preview: {
          totalInputTokens: 96,
          source: 'estimatedFallback',
          segments: [
            {
              id: 'recentMessages',
              label: 'Сообщения',
              tokenEstimate: 48,
              tokenCountBefore: 48,
              tokenCountAfter: 48,
              budget: 1950,
              source: 'estimatedFallback',
              included: true,
            },
          ],
          decisions: [
            {
              segmentId: 'recentMessages',
              action: 'include',
              reason: 'within budget',
            },
          ],
        },
        lastRun: null,
      }),
      listPendingSubjectiveProposals: vi.fn().mockResolvedValue(pendingSubjectiveProposalResult),
      regenerateAssistantMessage: vi.fn().mockResolvedValue({
        runId: 'story-run-regenerate',
        userMessage: {
          id: 'story-message-1',
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          orderIndex: 0,
          role: 'user',
          status: 'complete',
          content: 'Осматриваюсь.',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
        assistantMessage: {
          id: 'story-message-4',
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          orderIndex: 1,
          role: 'assistant',
          status: 'complete',
          content: 'Новая версия сцены.',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      }),
      rollbackToMessage: vi.fn().mockResolvedValue({
        runId: 'story-run-rollback',
        userMessage: {
          id: 'story-message-1',
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          orderIndex: 0,
          role: 'user',
          status: 'complete',
          content: 'Иду к двери.',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
        assistantMessage: {
          id: 'story-message-3',
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          orderIndex: 1,
          role: 'assistant',
          status: 'complete',
          content: 'Дверь тихо открывается.',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      }),
      rejectSubjectiveProposal: vi.fn().mockResolvedValue(rejectedSubjectiveProposalResult),
      sendTurn: vi.fn().mockResolvedValue({
        runId: 'story-run-1',
        userMessage: {
          id: 'story-message-1',
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          orderIndex: 0,
          role: 'user',
          status: 'complete',
          content: 'Открываю окно на кухне.',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
        assistantMessage: {
          id: 'story-message-2',
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          orderIndex: 1,
          role: 'assistant',
          status: 'complete',
          content: 'Шторы шевельнулись от прохладного воздуха.',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      }),
      playTurnSync: vi.fn().mockResolvedValue({
        runId: 'story-run-1',
        userMessage: {
          id: 'story-message-1',
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          orderIndex: 0,
          role: 'user',
          status: 'complete',
          content: 'Открываю окно на кухне.',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
        assistantMessage: {
          id: 'story-message-2',
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          orderIndex: 1,
          role: 'assistant',
          status: 'complete',
          content: 'Шторы шевельнулись от прохладного воздуха.',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      }),
      advanceScene: vi.fn().mockResolvedValue({
        runId: 'story-run-2',
        userMessage: {
          id: 'story-message-3',
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          orderIndex: 2,
          role: 'user',
          status: 'complete',
          content: '',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
        assistantMessage: {
          id: 'story-message-4',
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          orderIndex: 3,
          role: 'assistant',
          status: 'complete',
          content: 'Дорн нервно пересчитывает монеты у стойки.',
          metadata: {},
          tokenCount: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      }),
    },
    files: {
      listProjectFiles: vi.fn(),
      registerLocalFiles: vi.fn().mockResolvedValue({
        cancelled: false,
        files: [],
        rejected: [],
      }),
    },
    health: {
      get: vi.fn().mockResolvedValue({
        overall: 'ok',
        database: { status: 'ok' },
        qdrant: { status: 'ok' },
        fileVault: { status: 'ok' },
        providers: { configured: true, count: 1, enabledCount: 1 },
        models: { chatConfigured: true, chatCount: 1 },
        embeddings: { configured: true, count: 1 },
        vision: { available: true, count: 1 },
        backgroundJobs: { active: 0 },
      }),
    },
    journal: {
      clear: vi.fn().mockResolvedValue(1),
      dispose: vi.fn(),
      flush: vi.fn(),
      level: 'debug',
      list: vi.fn().mockResolvedValue([
        {
          id: 'entry-1',
          createdAt: '2026-05-20T10:00:00.000Z',
          level: 'error',
          source: 'provider',
          area: 'chat',
          event: 'provider.chat.failed',
          message: 'Provider failed with sk-secret-abcdef123456',
          projectId: null,
          sessionId: null,
          fileId: null,
          jobId: null,
          providerId: null,
          runId: 'run-1',
          correlationId: null,
          durationMs: 42,
          details: {},
          payload: {
            messages: [{ role: 'user', content: 'Почему модель молчит?' }],
          },
          error: null,
        },
      ]),
      record: vi.fn().mockResolvedValue(null),
    },
    jobs: {
      create: vi.fn(),
      update: vi.fn(),
      listActive: vi.fn(),
    },
    memory: {
      createManual: vi.fn(),
      listActive: vi.fn(),
      listProjectMemory: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({
        id: 'memory-1',
        scopeType: 'project',
        projectId: 'project-1',
        sessionId: 'session-1',
        type: 'note',
        status: 'active',
        priority: 0,
        content: 'Updated memory.',
        sourceType: 'manual',
        sourceMessageId: null,
        sourceFileId: null,
        pinned: true,
        confidence: null,
        metadata: {},
        createdAt: '2026-05-20T10:00:00.000Z',
        updatedAt: '2026-05-20T10:00:00.000Z',
      }),
      delete: vi.fn().mockResolvedValue({
        id: 'memory-1',
        scopeType: 'project',
        projectId: 'project-1',
        sessionId: 'session-1',
        type: 'note',
        status: 'deleted',
        priority: 0,
        content: 'Updated memory.',
        sourceType: 'manual',
        sourceMessageId: null,
        sourceFileId: null,
        pinned: true,
        confidence: null,
        metadata: {},
        createdAt: '2026-05-20T10:00:00.000Z',
        updatedAt: '2026-05-20T10:00:00.000Z',
      }),
      listCandidates: vi.fn().mockResolvedValue([]),
      approveCandidate: vi.fn().mockResolvedValue({
        id: 'memory-2',
        scopeType: 'project',
        projectId: 'project-1',
        sessionId: 'session-1',
        type: 'fact',
        status: 'active',
        priority: 3,
        content: 'Approved memory.',
        sourceType: 'message',
        sourceMessageId: 'message-1',
        sourceFileId: null,
        pinned: true,
        confidence: 0.8,
        metadata: {},
        createdAt: '2026-05-20T10:00:00.000Z',
        updatedAt: '2026-05-20T10:00:00.000Z',
      }),
      rejectCandidate: vi.fn().mockResolvedValue({
        id: 'candidate-2',
        scopeType: 'session',
        projectId: 'project-1',
        sessionId: 'session-1',
        type: 'note',
        content: 'Not useful.',
        confidence: 0.5,
        sourceType: 'message',
        sourceMessageId: 'message-1',
        sourceFileId: null,
        status: 'rejected',
        metadata: {},
        createdAt: '2026-05-20T10:00:00.000Z',
        updatedAt: '2026-05-20T10:00:00.000Z',
      }),
      extractCandidates: vi.fn().mockResolvedValue({
        id: 'job-1',
        type: 'memory.extractCandidates',
        status: 'queued',
        scopeType: 'session',
        projectId: 'project-1',
        sessionId: 'session-1',
        fileId: null,
        progress: 0,
        userStatus: 'Queued',
        details: {},
        error: null,
        createdAt: '2026-05-20T10:00:00.000Z',
        updatedAt: '2026-05-20T10:00:00.000Z',
        startedAt: null,
        finishedAt: null,
      }),
      refreshSummary: vi.fn().mockResolvedValue({
        id: 'job-2',
        type: 'summary.refresh',
        status: 'queued',
        scopeType: 'session',
        projectId: 'project-1',
        sessionId: 'session-1',
        fileId: null,
        progress: 0,
        userStatus: 'Обновляем summary сессии',
        details: { trigger: 'manual', recentWindow: 12, limit: 80 },
        error: null,
        createdAt: '2026-05-20T10:00:00.000Z',
        updatedAt: '2026-05-20T10:00:00.000Z',
        startedAt: null,
        finishedAt: null,
      }),
      reindex: vi.fn().mockResolvedValue({
        id: 'job-3',
        type: 'memory.reindex',
        status: 'queued',
        scopeType: 'app',
        projectId: null,
        sessionId: null,
        fileId: null,
        progress: 0,
        userStatus: 'Переиндексируем память',
        details: { trigger: 'settings' },
        error: null,
        createdAt: '2026-05-20T10:00:00.000Z',
        updatedAt: '2026-05-20T10:00:00.000Z',
        startedAt: null,
        finishedAt: null,
      }),
      listEvents: vi.fn().mockResolvedValue([]),
    },
    messages: {
      append: vi.fn(),
      listRecent: vi.fn(),
      listPage: vi.fn().mockResolvedValue({
        messages: [messageDto],
        pageInfo: {
          oldestOrderIndex: 0,
          newestOrderIndex: 0,
          hasMoreBefore: false,
          hasMoreAfter: false,
        },
      }),
      getAround: vi.fn().mockResolvedValue({
        messages: [messageDto],
        pageInfo: {
          oldestOrderIndex: 0,
          newestOrderIndex: 0,
          hasMoreBefore: false,
          hasMoreAfter: false,
          targetMessageId: 'message-1',
        },
      }),
      search: vi.fn().mockResolvedValue([
        {
          message: messageDto,
          rank: -1,
          snippet: 'Привет',
          contextBefore: [],
          contextAfter: [],
        },
      ]),
      update: vi.fn().mockResolvedValue({
        ...messageDto,
        content: 'Edited',
      }),
      delete: vi.fn().mockResolvedValue({
        id: 'message-1',
        sessionId: 'session-1',
      }),
      deleteAfter: vi.fn().mockResolvedValue({
        sessionId: 'session-1',
        deletedCount: 2,
      }),
    },
    messageTraces: {
      get: vi.fn().mockResolvedValue(messageTraceDto),
    },
    projectAiChats: {
      getSettings: vi.fn().mockResolvedValue(projectAiChatSettingsDto),
      updateSettings: vi
        .fn()
        .mockImplementation(async (input: IpcRequest<'projectAiChats:updateSettings'>) => ({
          ...projectAiChatSettingsDto,
          ...input,
          updatedAt: '2026-05-18T11:00:00.000Z',
        })),
    },
    models: {
      addProviderModel: vi.fn().mockResolvedValue({
        id: 'model-1',
        providerId: 'provider-1',
        providerModelId: 'real-chat',
        displayName: 'Real Chat',
        name: 'Real Chat',
        modelType: 'chat',
        contextWindow: 8096,
        supportsStreaming: true,
        supportsVision: false,
        supportsEmbeddings: false,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      getDefaultSelection: vi.fn().mockResolvedValue({
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
      }),
      getProviderSelections: vi.fn().mockResolvedValue({
        providerId: 'provider-1',
        selectedModels: [],
        defaultChatModelId: null,
        defaultEmbeddingModelId: null,
        defaultRerankerModelId: null,
      }),
      removeProviderModelSelection: vi.fn().mockResolvedValue({ providerId: 'provider-1' }),
      setDefaultProvider: vi.fn().mockResolvedValue({
        providerId: 'provider-1',
        chatModelId: null,
        embeddingModelId: null,
      }),
      setDefaultProviderModel: vi.fn().mockResolvedValue({
        providerId: 'provider-1',
        chatModelId: 'model-1',
        embeddingModelId: null,
      }),
      setDefaultSelection: vi.fn().mockResolvedValue({
        providerId: 'provider-1',
        chatModelId: 'chat-1',
        embeddingModelId: null,
      }),
      updateProviderModel: vi.fn().mockResolvedValue({
        id: 'model-1',
        providerId: 'provider-1',
        providerModelId: 'real-chat',
        displayName: 'Updated Chat',
        name: 'Updated Chat',
        modelType: 'chat',
        contextWindow: 16384,
        supportsStreaming: true,
        supportsVision: false,
        supportsEmbeddings: false,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
    },
    projects: {
      create: vi.fn(),
      createChat: vi.fn().mockResolvedValue({
        project: {
          id: 'project-1',
          type: 'chat',
          title: 'Личный ассистент',
          language: 'ru',
          nsfw: false,
          tags: ['работа'],
          status: 'active',
          providerId: null,
          chatModelId: null,
          embeddingModelId: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
          lastOpenedAt: null,
        },
        defaultSession: {
          id: 'session-1',
          projectId: 'project-1',
          title: 'Новый чат',
          status: 'active',
          settings: {},
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
          lastMessageAt: null,
        },
      }),
      createStory: vi.fn().mockResolvedValue({
        project: {
          id: 'story-project-1',
          type: 'interactive-story',
          title: 'Тихий город',
          language: 'ru',
          nsfw: false,
          tags: ['slice'],
          status: 'active',
          providerId: null,
          chatModelId: null,
          embeddingModelId: null,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
          lastOpenedAt: null,
          storySetup: {
            draftMarkdown: '',
            setupPhase: 'template-pending',
            templateId: null,
          },
        },
      }),
      selectStoryTemplate: vi.fn().mockResolvedValue({
        id: 'story-project-1',
        type: 'interactive-story',
        title: 'Тихий город',
        language: 'ru',
        nsfw: false,
        tags: ['slice'],
        status: 'active',
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
        lastOpenedAt: null,
        storySetup: {
          draftMarkdown: '',
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
        },
      }),
      updateStoryDraft: vi.fn().mockResolvedValue({
        id: 'story-project-1',
        type: 'interactive-story',
        title: 'Тихий город',
        language: 'ru',
        nsfw: false,
        tags: ['slice'],
        status: 'active',
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
        lastOpenedAt: null,
        storySetup: {
          draftMarkdown: '# Завязка',
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
        },
      }),
      updateStoryParameters: vi.fn().mockResolvedValue({
        id: 'story-project-1',
        type: 'interactive-story',
        title: 'Тихий город',
        language: 'ru',
        nsfw: false,
        tags: ['slice'],
        status: 'active',
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
        lastOpenedAt: null,
        storySetup: {
          draftMarkdown: '# Завязка',
          parameters: {
            agencyMode: 'hybrid',
            detailLevel: 'balanced',
            genres: ['Слайс-оф-лайф', 'Драма'],
            notes: '',
            pace: 'Размеренный',
            perspective: 'third-person-limited',
            rating: 'teen',
            toneTags: ['Тёплый', 'Уютный'],
          },
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
        },
      }),
      updateStoryCanvasLayout: vi.fn().mockResolvedValue({
        id: 'story-project-1',
        type: 'interactive-story',
        title: 'Тихий город',
        language: 'ru',
        nsfw: false,
        tags: ['slice'],
        status: 'active',
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
        lastOpenedAt: null,
        storySetup: {
          draftMarkdown: '# Завязка',
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          canvasLayout: {
            version: 1,
            groups: [
              {
                id: 'characters-zone',
                position: { x: 420, y: 640 },
                size: { width: 860, height: 620 },
              },
            ],
            nodes: [
              {
                id: 'character-nika',
                position: { x: 180, y: 140 },
              },
            ],
          },
        },
      }),
      getConfiguration: vi.fn().mockResolvedValue({
        projectId: 'project-1',
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
        rerankerModelId: null,
        prompts: {
          systemPrompt: '',
        },
        memory: {
          enabled: true,
          scopes: ['user', 'project', 'session', 'file'],
          types: ['fact', 'preference', 'rule', 'note', 'project-state', 'session-state'],
          selectedMemoryIds: [],
        },
      }),
      get: vi.fn(),
      list: vi.fn(),
      updateDetails: vi.fn().mockResolvedValue({
        id: 'project-1',
        type: 'chat',
        title: 'Renamed Project',
        language: 'ru',
        nsfw: true,
        tags: ['работа'],
        status: 'archived',
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-21T10:00:00.000Z',
        lastOpenedAt: null,
      }),
      delete: vi.fn().mockResolvedValue({ id: 'project-1' }),
      updateConfiguration: vi.fn(
        async (input: IpcRequest<'projects:updateConfiguration'>) => input,
      ),
    },
    providers: {
      list: vi.fn(),
      listModels: vi.fn(),
      probeOpenAiCompatible: vi.fn().mockResolvedValue({
        chatModelCount: 1,
        modelCount: 2,
      }),
      saveOpenAiCompatible: vi.fn().mockResolvedValue({
        id: 'provider-1',
        name: 'OpenAI',
        kind: 'openai-compatible',
        baseUrl: 'https://api.openai.com/v1',
        enabled: true,
        settings: {
          hasApiKey: true,
        },
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      setEnabled: vi.fn().mockResolvedValue({
        id: 'provider-1',
        name: 'OpenAI',
        kind: 'openai-compatible',
        baseUrl: 'https://api.openai.com/v1',
        enabled: false,
        settings: {
          hasApiKey: true,
        },
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      syncModels: vi.fn().mockResolvedValue([]),
      updateOpenAiCompatible: vi.fn().mockResolvedValue({
        id: 'provider-1',
        name: 'OpenAI',
        kind: 'openai-compatible',
        baseUrl: 'https://api.openai.com/v1',
        enabled: true,
        settings: {
          hasApiKey: true,
        },
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
    },
    setup: {
      complete: vi.fn(),
      getStatus: vi.fn().mockResolvedValue({
        configured: false,
        locale: 'ru',
        dataDirectory: 'F:\\mock\\data',
        databasePath: 'postgres://127.0.0.1:17001/infinity_chat',
        providers: { configured: false, count: 0, enabledCount: 0 },
        models: { chatConfigured: false, chatCount: 0 },
        embeddings: { configured: false, count: 0 },
        vision: { available: false, count: 0 },
      }),
    },
    sessions: {
      create: vi.fn(),
      get: vi.fn(),
      list: vi.fn(),
      update: vi.fn().mockResolvedValue({
        id: 'session-1',
        projectId: 'project-1',
        title: 'Renamed Session',
        status: 'archived',
        settings: {},
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-21T10:00:00.000Z',
        lastMessageAt: null,
      }),
      delete: vi.fn().mockResolvedValue({ id: 'session-1', projectId: 'project-1' }),
    },
    storyScenes: {
      applyCompletionReview: vi.fn().mockResolvedValue({
        session: {
          id: 'scene-1',
          projectId: 'story-project-1',
          title: 'Завтрак',
          status: 'active',
          settings: {
            story: {
              phase: 'completed',
              preparationRequired: false,
              sessionKind: 'scene',
            },
          },
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
          lastMessageAt: null,
        },
        review: {
          version: 1,
          id: 'review-1',
          status: 'applied',
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
          completedAt: '2026-05-18T10:00:00.000Z',
          appliedAt: '2026-05-18T10:00:00.000Z',
          source: { lastMessageId: null, stateSnapshotId: null, summaryId: null },
          sceneSummary: {
            text: 'Анна и герой договорились поговорить позже.',
            decision: 'approved',
          },
          memoryPromotions: [],
          canonEvents: [],
          patchNotes: [],
          applied: { memoryItemIds: ['memory-created-1'], storyEventIds: ['event-created-1'] },
        },
        promotedMemory: [],
        approvedCanonEvents: [],
      }),
      complete: vi.fn().mockResolvedValue({
        session: {
          id: 'scene-1',
          projectId: 'story-project-1',
          title: 'Завтрак',
          status: 'active',
          settings: {
            story: {
              phase: 'completed',
              preparationRequired: false,
              sessionKind: 'scene',
            },
          },
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
          lastMessageAt: null,
        },
        review: {
          version: 1,
          id: 'review-1',
          status: 'pending',
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
          completedAt: '2026-05-18T10:00:00.000Z',
          source: { lastMessageId: null, stateSnapshotId: null, summaryId: null },
          sceneSummary: {
            text: 'Анна и герой договорились поговорить позже.',
            decision: 'approved',
          },
          memoryPromotions: [],
          canonEvents: [],
          patchNotes: [],
          applied: { memoryItemIds: [], storyEventIds: [] },
        },
      }),
      create: vi.fn().mockResolvedValue({
        id: 'scene-1',
        projectId: 'story-project-1',
        title: 'Завтрак',
        status: 'active',
        settings: {
          story: {
            phase: 'draft',
            preparationRequired: true,
            sessionKind: 'scene',
          },
        },
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
        lastMessageAt: null,
      }),
      resetGenerated: vi.fn().mockResolvedValue({
        id: 'scene-1',
        projectId: 'story-project-1',
        title: 'Завтрак',
        status: 'active',
        settings: {
          story: {
            phase: 'draft',
            preparationRequired: true,
            sessionKind: 'scene',
          },
        },
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
        lastMessageAt: null,
      }),
      updatePreparation: vi.fn().mockResolvedValue({
        id: 'scene-1',
        projectId: 'story-project-1',
        title: 'Завтрак',
        status: 'active',
        settings: {
          story: {
            phase: 'draft',
            preparationRequired: true,
            sessionKind: 'scene',
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['hero'],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              softLengthTarget: {
                unit: 'turns',
                value: null,
                note: '',
              },
              ...defaultStoryScenePlayerRole,
              references: {
                fileIds: [],
                memoryItemIds: [],
                storyEntityIds: [],
                storyEventIds: [],
              },
            },
          },
        },
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
        lastMessageAt: null,
      }),
      updatePlayerRole: vi.fn().mockResolvedValue({
        id: 'scene-1',
        projectId: 'story-project-1',
        title: 'Завтрак',
        status: 'active',
        settings: {
          story: {
            phase: 'draft',
            preparationRequired: true,
            sessionKind: 'scene',
            sceneSetup: {
              ...defaultStoryScenePlayerRole,
            },
          },
        },
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
        lastMessageAt: null,
      }),
      updateSceneDirection: vi.fn().mockResolvedValue({
        id: 'scene-1',
        projectId: 'story-project-1',
        title: 'Завтрак',
        status: 'active',
        settings: {
          story: {
            phase: 'playing',
            preparationRequired: false,
            sessionKind: 'scene',
          },
        },
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
        lastMessageAt: null,
      }),
      confirmPreparation: vi.fn().mockResolvedValue({
        id: 'scene-1',
        projectId: 'story-project-1',
        title: 'Завтрак',
        status: 'active',
        settings: {
          story: {
            phase: 'ready',
            preparationRequired: false,
            sessionKind: 'scene',
            readyAt: '2026-05-18T10:00:00.000Z',
          },
        },
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
        lastMessageAt: null,
      }),
      getCompletionReview: vi.fn().mockResolvedValue({
        version: 1,
        id: 'review-1',
        status: 'pending',
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
        completedAt: '2026-05-18T10:00:00.000Z',
        source: { lastMessageId: null, stateSnapshotId: null, summaryId: null },
        sceneSummary: { text: 'Анна и герой договорились поговорить позже.', decision: 'approved' },
        memoryPromotions: [],
        canonEvents: [],
        patchNotes: [],
        applied: { memoryItemIds: [], storyEventIds: [] },
      }),
    },
    storyCharacterAgents: {
      listCharacterAgents: vi.fn().mockResolvedValue([
        {
          id: 'agent-anna',
          projectId: 'story-project-1',
          entityId: 'character-anna',
          refSlug: 'CH_ANNA_1',
          characterName: 'Анна',
          characterSummary: 'Соседка из квартиры напротив.',
          enabled: true,
          displayName: 'Анна',
          goals: ['понять игрока'],
          boundaries: ['не раскрывать секрет'],
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      ]),
      updateCharacterAgent: vi.fn().mockResolvedValue({
        id: 'agent-anna',
        projectId: 'story-project-1',
        entityId: 'character-anna',
        refSlug: 'CH_ANNA_1',
        characterName: 'Анна',
        characterSummary: 'Соседка из квартиры напротив.',
        enabled: true,
        displayName: 'Анна',
        goals: ['понять игрока'],
        boundaries: ['не раскрывать секрет'],
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
    },
    storyAttributeLibrary: {
      listTemplates: vi.fn().mockResolvedValue([]),
      createTemplate: vi.fn().mockResolvedValue({
        id: 'template-fighting-style',
        kindId: 'character',
        key: 'fighting_style',
        label: 'Боевой стиль',
        description: '',
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        genderScope: 'all',
        defaultVisibility: 'private',
        includeInContext: true,
        isRequired: false,
        isNsfw: false,
        promptHint: '',
        settings: {},
        sortOrder: 100,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      updateTemplate: vi.fn().mockResolvedValue({
        id: 'template-fighting-style',
        kindId: 'character',
        key: 'fighting_style',
        label: 'Боевой стиль',
        description: '',
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        genderScope: 'all',
        defaultVisibility: 'private',
        includeInContext: true,
        isRequired: false,
        isNsfw: false,
        promptHint: '',
        settings: {},
        sortOrder: 100,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      deleteTemplate: vi.fn().mockResolvedValue({ id: 'template-fighting-style' }),
      assist: vi.fn().mockResolvedValue({ content: 'ответ ассистента' }),
      listGroups: vi.fn().mockResolvedValue([
        {
          id: 'library-group-appearance',
          kindId: 'character',
          key: 'appearance',
          label: 'Облик',
          sortOrder: 10,
          isSystem: true,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      ]),
      createGroup: vi.fn().mockResolvedValue({
        id: 'library-group-gear',
        kindId: 'character',
        key: 'g_gear',
        label: 'Снаряжение',
        sortOrder: 1000,
        isSystem: false,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      renameGroup: vi.fn().mockResolvedValue({
        id: 'library-group-gear',
        kindId: 'character',
        key: 'g_gear',
        label: 'Инвентарь',
        sortOrder: 1000,
        isSystem: false,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      deleteGroup: vi.fn().mockResolvedValue({ id: 'library-group-gear', movedTemplateCount: 3 }),
      reorderGroups: vi.fn().mockResolvedValue([
        {
          id: 'library-group-gear',
          kindId: 'character',
          key: 'g_gear',
          label: 'Снаряжение',
          sortOrder: 10,
          isSystem: false,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
        {
          id: 'library-group-appearance',
          kindId: 'character',
          key: 'appearance',
          label: 'Облик',
          sortOrder: 20,
          isSystem: true,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      ]),
    },
    storyCodex: {
      archiveEntity: vi.fn().mockResolvedValue({
        id: 'character-anna',
        projectId: 'story-project-1',
        kindId: 'character',
        refSlug: 'CH_ANNA_1',
        label: 'Анна',
        summary: 'Соседка из квартиры напротив.',
        status: 'archived',
        attributes: {},
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      archiveEvent: vi.fn().mockResolvedValue({
        id: 'event-1',
        projectId: 'story-project-1',
        sessionId: null,
        sceneKey: null,
        storyTime: null,
        status: 'archived',
        summary: 'Анна поставила чай на стол.',
        sourceMessageId: null,
        attributes: {},
        entityLinks: [],
        createdAt: '2026-05-18T10:00:00.000Z',
      }),
      archiveRelation: vi.fn().mockResolvedValue({
        id: 'relation-1',
        projectId: 'story-project-1',
        sourceEntityId: 'character-anna',
        targetEntityId: 'character-player',
        relationType: 'neighbor',
        status: 'archived',
        reachJson: { all: true, holders: [] },
        attributes: {},
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      createEntity: vi.fn().mockResolvedValue({
        id: 'character-anna',
        projectId: 'story-project-1',
        kindId: 'character',
        refSlug: 'CH_ANNA_1',
        label: 'Анна',
        summary: 'Соседка из квартиры напротив.',
        status: 'active',
        attributes: {},
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      createEvent: vi.fn().mockResolvedValue({
        id: 'event-1',
        projectId: 'story-project-1',
        sessionId: null,
        sceneKey: null,
        storyTime: null,
        status: 'canon',
        summary: 'Анна поставила чай на стол.',
        sourceMessageId: null,
        attributes: {},
        entityLinks: [{ eventId: 'event-1', entityId: 'character-anna', role: 'participant' }],
        createdAt: '2026-05-18T10:00:00.000Z',
      }),
      createRelation: vi.fn().mockResolvedValue({
        id: 'relation-1',
        projectId: 'story-project-1',
        sourceEntityId: 'character-anna',
        targetEntityId: 'character-player',
        relationType: 'neighbor',
        status: 'active',
        reachJson: { all: true, holders: [] },
        attributes: {},
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      listEntities: vi.fn().mockResolvedValue([]),
      listEntityKinds: vi
        .fn()
        .mockResolvedValue([
          { id: 'character', label: 'Character', createdAt: '2026-05-18T10:00:00.000Z' },
        ]),
      listProfileFields: vi.fn().mockResolvedValue([
        {
          id: 'field-name',
          projectId: 'story-project-1',
          kindId: 'character',
          key: 'name',
          label: 'Имя',
          description: 'Нарративное имя.',
          fieldType: 'short_text',
          valueFormat: 'free_text',
          storagePath: 'attributes.name',
          isSystem: true,
          isEnabled: true,
          isRequired: true,
          includeInContext: true,
          sortOrder: 20,
          promptHint: '',
          settings: {},
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      ]),
      listProfileFieldGroups: vi.fn().mockResolvedValue([
        {
          id: 'group-appearance',
          projectId: 'story-project-1',
          kindId: 'character',
          key: 'appearance',
          label: 'Облик',
          sortOrder: 10,
          isSystem: true,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      ]),
      createProfileFieldGroup: vi.fn().mockResolvedValue({
        id: 'group-gear',
        projectId: 'story-project-1',
        kindId: 'character',
        key: 'g_gear',
        label: 'Снаряжение',
        sortOrder: 1000,
        isSystem: false,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      renameProfileFieldGroup: vi.fn().mockResolvedValue({
        id: 'group-gear',
        projectId: 'story-project-1',
        kindId: 'character',
        key: 'g_gear',
        label: 'Инвентарь',
        sortOrder: 1000,
        isSystem: false,
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      deleteProfileFieldGroup: vi.fn().mockResolvedValue({ id: 'group-gear', movedFieldCount: 2 }),
      reorderProfileFieldGroups: vi.fn().mockResolvedValue([
        {
          id: 'group-gear',
          projectId: 'story-project-1',
          kindId: 'character',
          key: 'g_gear',
          label: 'Снаряжение',
          sortOrder: 10,
          isSystem: false,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
        {
          id: 'group-appearance',
          projectId: 'story-project-1',
          kindId: 'character',
          key: 'appearance',
          label: 'Облик',
          sortOrder: 20,
          isSystem: true,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      ]),
      listEvents: vi.fn().mockResolvedValue([]),
      listRelations: vi.fn().mockResolvedValue([]),
      updateEntity: vi.fn().mockResolvedValue({
        id: 'character-anna',
        projectId: 'story-project-1',
        kindId: 'character',
        refSlug: 'CH_ANNA_1',
        label: 'Анна',
        summary: 'Соседка, которая замечает детали.',
        status: 'active',
        attributes: {},
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      updateEvent: vi.fn().mockResolvedValue({
        id: 'event-1',
        projectId: 'story-project-1',
        sessionId: null,
        sceneKey: null,
        storyTime: 'утро',
        status: 'canon',
        summary: 'Анна поставила чай на стол.',
        sourceMessageId: null,
        attributes: {},
        entityLinks: [],
        createdAt: '2026-05-18T10:00:00.000Z',
      }),
      updateProfileField: vi.fn().mockResolvedValue({
        id: 'field-name',
        projectId: 'story-project-1',
        kindId: 'character',
        key: 'name',
        label: 'Имя',
        description: 'Нарративное имя.',
        fieldType: 'short_text',
        valueFormat: 'free_text',
        storagePath: 'attributes.name',
        isSystem: true,
        isEnabled: true,
        isRequired: true,
        includeInContext: true,
        sortOrder: 20,
        promptHint: '',
        settings: {},
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      updateRelation: vi.fn().mockResolvedValue({
        id: 'relation-1',
        projectId: 'story-project-1',
        sourceEntityId: 'character-anna',
        targetEntityId: 'character-player',
        relationType: 'neighbor',
        status: 'active',
        reachJson: { all: false, holders: [] },
        attributes: {},
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      updateEntityPerspective: vi.fn().mockResolvedValue({
        id: 'perspective-1',
        projectId: 'story-project-1',
        sessionId: 'session-1',
        holderEntityId: 'character-anna',
        targetEntityId: 'character-player',
        kind: 'sentiment',
        stateKey: 'baseline',
        value: {
          summary: 'Начинает уставать опекать младшего брата.',
          evidence: ['Задано автором', 'Изменено автором'],
          confidence: 0.9,
          polarity: -1,
          band: -3,
          details: {},
          aboutAttribute: null,
        },
        sourceMessageId: null,
        source: 'manual',
        createdAt: '2026-05-18T10:00:00.000Z',
        updatedAt: '2026-05-18T10:00:00.000Z',
      }),
      deleteEntityPerspective: vi.fn().mockResolvedValue({ id: 'perspective-1' }),
    },
  };
}

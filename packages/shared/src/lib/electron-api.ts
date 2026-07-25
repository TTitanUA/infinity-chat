/// <reference lib="dom" />
import type { ChatStreamEvent, CopilotStreamEvent, IpcRequest, IpcResponse, StoryStreamEvent } from '@shared/ipc';

export type AppInfo = {
  readonly name: string;
  readonly version: string;
  readonly platform: string;
};

export type WindowState = {
  readonly isMaximized: boolean;
};

export type WindowControlsBridge = {
  readonly minimize: () => Promise<void>;
  readonly toggleMaximize: () => Promise<WindowState>;
  readonly close: () => Promise<void>;
  readonly getState: () => Promise<WindowState>;
};

/**
 * Native shell capabilities exposed by the thin Electron preload as
 * `window.shellNative`. Absent in the plain browser (the SPA feature-detects).
 * The domain API (`window.infinity`) is transport-only and carries no native
 * concerns.
 */
export type ShellNativeBridge = {
  readonly getAppInfo: () => Promise<AppInfo>;
  readonly windowControls: WindowControlsBridge;
};

export type SetupBridge = {
  readonly getStatus: () => Promise<IpcResponse<'setup:getStatus'>>;
  readonly complete: (
    input: IpcRequest<'setup:complete'>,
  ) => Promise<IpcResponse<'setup:complete'>>;
};

export type AppSettingsBridge = {
  readonly get: (input: IpcRequest<'settings:get'>) => Promise<IpcResponse<'settings:get'>>;
  readonly set: (input: IpcRequest<'settings:set'>) => Promise<IpcResponse<'settings:set'>>;
};

export type ProjectsBridge = {
  readonly list: (input?: IpcRequest<'projects:list'>) => Promise<IpcResponse<'projects:list'>>;
  readonly get: (input: IpcRequest<'projects:get'>) => Promise<IpcResponse<'projects:get'>>;
  readonly create: (
    input: IpcRequest<'projects:create'>,
  ) => Promise<IpcResponse<'projects:create'>>;
  readonly createChat: (
    input: IpcRequest<'projects:createChat'>,
  ) => Promise<IpcResponse<'projects:createChat'>>;
  readonly createStory: (
    input: IpcRequest<'projects:createStory'>,
  ) => Promise<IpcResponse<'projects:createStory'>>;
  readonly selectStoryTemplate: (
    input: IpcRequest<'projects:selectStoryTemplate'>,
  ) => Promise<IpcResponse<'projects:selectStoryTemplate'>>;
  readonly updateStoryDraft: (
    input: IpcRequest<'projects:updateStoryDraft'>,
  ) => Promise<IpcResponse<'projects:updateStoryDraft'>>;
  readonly updateStoryParameters: (
    input: IpcRequest<'projects:updateStoryParameters'>,
  ) => Promise<IpcResponse<'projects:updateStoryParameters'>>;
  readonly updateStoryCanvasLayout: (
    input: IpcRequest<'projects:updateStoryCanvasLayout'>,
  ) => Promise<IpcResponse<'projects:updateStoryCanvasLayout'>>;
  readonly updateDetails: (
    input: IpcRequest<'projects:updateDetails'>,
  ) => Promise<IpcResponse<'projects:updateDetails'>>;
  readonly delete: (
    input: IpcRequest<'projects:delete'>,
  ) => Promise<IpcResponse<'projects:delete'>>;
  readonly getConfiguration: (
    input: IpcRequest<'projects:getConfiguration'>,
  ) => Promise<IpcResponse<'projects:getConfiguration'>>;
  readonly updateConfiguration: (
    input: IpcRequest<'projects:updateConfiguration'>,
  ) => Promise<IpcResponse<'projects:updateConfiguration'>>;
};

export type ProjectAiChatsBridge = {
  readonly getSettings: (
    input: IpcRequest<'projectAiChats:getSettings'>,
  ) => Promise<IpcResponse<'projectAiChats:getSettings'>>;
  readonly updateSettings: (
    input: IpcRequest<'projectAiChats:updateSettings'>,
  ) => Promise<IpcResponse<'projectAiChats:updateSettings'>>;
  readonly listSettings: (
    input: IpcRequest<'projectAiChats:listSettings'>,
  ) => Promise<IpcResponse<'projectAiChats:listSettings'>>;
  readonly deleteSettings: (
    input: IpcRequest<'projectAiChats:deleteSettings'>,
  ) => Promise<IpcResponse<'projectAiChats:deleteSettings'>>;
};

export type SessionsBridge = {
  readonly list: (input: IpcRequest<'sessions:list'>) => Promise<IpcResponse<'sessions:list'>>;
  readonly get: (input: IpcRequest<'sessions:get'>) => Promise<IpcResponse<'sessions:get'>>;
  readonly create: (
    input: IpcRequest<'sessions:create'>,
  ) => Promise<IpcResponse<'sessions:create'>>;
  readonly update: (
    input: IpcRequest<'sessions:update'>,
  ) => Promise<IpcResponse<'sessions:update'>>;
  readonly delete: (
    input: IpcRequest<'sessions:delete'>,
  ) => Promise<IpcResponse<'sessions:delete'>>;
};

export type StoryScenesBridge = {
  readonly applyCompletionReview: (
    input: IpcRequest<'storyScenes:applyCompletionReview'>,
  ) => Promise<IpcResponse<'storyScenes:applyCompletionReview'>>;
  readonly applyCompletionReviewStep: (
    input: IpcRequest<'storyScenes:applyCompletionReviewStep'>,
  ) => Promise<IpcResponse<'storyScenes:applyCompletionReviewStep'>>;
  readonly complete: (
    input: IpcRequest<'storyScenes:complete'>,
  ) => Promise<IpcResponse<'storyScenes:complete'>>;
  readonly finalizeCompletionReview: (
    input: IpcRequest<'storyScenes:finalizeCompletionReview'>,
  ) => Promise<IpcResponse<'storyScenes:finalizeCompletionReview'>>;
  readonly create: (
    input: IpcRequest<'storyScenes:create'>,
  ) => Promise<IpcResponse<'storyScenes:create'>>;
  readonly getCompletionReview: (
    input: IpcRequest<'storyScenes:getCompletionReview'>,
  ) => Promise<IpcResponse<'storyScenes:getCompletionReview'>>;
  readonly regenerateCompletionSummary: (
    input: IpcRequest<'storyScenes:regenerateCompletionSummary'>,
  ) => Promise<IpcResponse<'storyScenes:regenerateCompletionSummary'>>;
  readonly regenerateCompletionMemoryReflection: (
    input: IpcRequest<'storyScenes:regenerateCompletionMemoryReflection'>,
  ) => Promise<IpcResponse<'storyScenes:regenerateCompletionMemoryReflection'>>;
  readonly regenerateCompletionCanonFact: (
    input: IpcRequest<'storyScenes:regenerateCompletionCanonFact'>,
  ) => Promise<IpcResponse<'storyScenes:regenerateCompletionCanonFact'>>;
  readonly regenerateCompletionStoryline: (
    input: IpcRequest<'storyScenes:regenerateCompletionStoryline'>,
  ) => Promise<IpcResponse<'storyScenes:regenerateCompletionStoryline'>>;
  readonly regenerateCompletionRelationChange: (
    input: IpcRequest<'storyScenes:regenerateCompletionRelationChange'>,
  ) => Promise<IpcResponse<'storyScenes:regenerateCompletionRelationChange'>>;
  readonly regenerateCompletionAttributeChange: (
    input: IpcRequest<'storyScenes:regenerateCompletionAttributeChange'>,
  ) => Promise<IpcResponse<'storyScenes:regenerateCompletionAttributeChange'>>;
  readonly regenerateCompletionBeliefChange: (
    input: IpcRequest<'storyScenes:regenerateCompletionBeliefChange'>,
  ) => Promise<IpcResponse<'storyScenes:regenerateCompletionBeliefChange'>>;
  readonly regenerateCompletionPhantomChange: (
    input: IpcRequest<'storyScenes:regenerateCompletionPhantomChange'>,
  ) => Promise<IpcResponse<'storyScenes:regenerateCompletionPhantomChange'>>;
  readonly resetGenerated: (
    input: IpcRequest<'storyScenes:resetGenerated'>,
  ) => Promise<IpcResponse<'storyScenes:resetGenerated'>>;
  readonly updatePreparation: (
    input: IpcRequest<'storyScenes:updatePreparation'>,
  ) => Promise<IpcResponse<'storyScenes:updatePreparation'>>;
  readonly draftInitialGoals: (
    input: IpcRequest<'storyScenes:draftInitialGoals'>,
  ) => Promise<IpcResponse<'storyScenes:draftInitialGoals'>>;
  readonly getLiveSceneState: (
    input: IpcRequest<'storyScenes:getLiveSceneState'>,
  ) => Promise<IpcResponse<'storyScenes:getLiveSceneState'>>;
  readonly applyGmStateEdit: (
    input: IpcRequest<'storyScenes:applyGmStateEdit'>,
  ) => Promise<IpcResponse<'storyScenes:applyGmStateEdit'>>;
  readonly changeSceneLocation: (
    input: IpcRequest<'storyScenes:changeSceneLocation'>,
  ) => Promise<IpcResponse<'storyScenes:changeSceneLocation'>>;
  readonly addSceneCharacter: (
    input: IpcRequest<'storyScenes:addSceneCharacter'>,
  ) => Promise<IpcResponse<'storyScenes:addSceneCharacter'>>;
  readonly listSceneRevisions: (
    input: IpcRequest<'storyScenes:listSceneRevisions'>,
  ) => Promise<IpcResponse<'storyScenes:listSceneRevisions'>>;
  readonly revertScene: (
    input: IpcRequest<'storyScenes:revertScene'>,
  ) => Promise<IpcResponse<'storyScenes:revertScene'>>;
  readonly updatePlayerRole: (
    input: IpcRequest<'storyScenes:updatePlayerRole'>,
  ) => Promise<IpcResponse<'storyScenes:updatePlayerRole'>>;
  readonly updateSceneDirection: (
    input: IpcRequest<'storyScenes:updateSceneDirection'>,
  ) => Promise<IpcResponse<'storyScenes:updateSceneDirection'>>;
  readonly updateSceneActorTuning: (
    input: IpcRequest<'storyScenes:updateSceneActorTuning'>,
  ) => Promise<IpcResponse<'storyScenes:updateSceneActorTuning'>>;
  readonly confirmPreparation: (
    input: IpcRequest<'storyScenes:confirmPreparation'>,
  ) => Promise<IpcResponse<'storyScenes:confirmPreparation'>>;
  // Посекционный сбор завершения (00plans/story-completion-gathering-plan.md): экран завершения
  // гоняет секции по одной с клиента вместо одного монолитного `complete()`.
  readonly startCompletionGathering: (
    input: IpcRequest<'storyScenes:startCompletionGathering'>,
  ) => Promise<IpcResponse<'storyScenes:startCompletionGathering'>>;
  readonly runCompletionSection: (
    input: IpcRequest<'storyScenes:runCompletionSection'>,
  ) => Promise<IpcResponse<'storyScenes:runCompletionSection'>>;
  readonly cancelCompletionGathering: (
    input: IpcRequest<'storyScenes:cancelCompletionGathering'>,
  ) => Promise<IpcResponse<'storyScenes:cancelCompletionGathering'>>;
  readonly finalizeCompletionGathering: (
    input: IpcRequest<'storyScenes:finalizeCompletionGathering'>,
  ) => Promise<IpcResponse<'storyScenes:finalizeCompletionGathering'>>;
};

export type StorySceneCheckpointsBridge = {
  readonly list: (
    input: IpcRequest<'storySceneCheckpoints:list'>,
  ) => Promise<IpcResponse<'storySceneCheckpoints:list'>>;
  readonly update: (
    input: IpcRequest<'storySceneCheckpoints:update'>,
  ) => Promise<IpcResponse<'storySceneCheckpoints:update'>>;
  readonly approve: (
    input: IpcRequest<'storySceneCheckpoints:approve'>,
  ) => Promise<IpcResponse<'storySceneCheckpoints:approve'>>;
  readonly exclude: (
    input: IpcRequest<'storySceneCheckpoints:exclude'>,
  ) => Promise<IpcResponse<'storySceneCheckpoints:exclude'>>;
  readonly regenerate: (
    input: IpcRequest<'storySceneCheckpoints:regenerate'>,
  ) => Promise<IpcResponse<'storySceneCheckpoints:regenerate'>>;
};

export type StoryReadinessBridge = {
  readonly getChecklist: (
    input: IpcRequest<'storyReadiness:getChecklist'>,
  ) => Promise<IpcResponse<'storyReadiness:getChecklist'>>;
};

export type CopilotBridge = {
  readonly ensureLibraryScope: () => Promise<IpcResponse<'copilot:ensureLibraryScope'>>;
  readonly createThread: (
    input: IpcRequest<'copilot:createThread'>,
  ) => Promise<IpcResponse<'copilot:createThread'>>;
  readonly listThreads: (
    input: IpcRequest<'copilot:listThreads'>,
  ) => Promise<IpcResponse<'copilot:listThreads'>>;
  readonly closeThread: (
    input: IpcRequest<'copilot:closeThread'>,
  ) => Promise<IpcResponse<'copilot:closeThread'>>;
  readonly deleteThread: (
    input: IpcRequest<'copilot:deleteThread'>,
  ) => Promise<IpcResponse<'copilot:deleteThread'>>;
  readonly createProposal: (
    input: IpcRequest<'copilot:createProposal'>,
  ) => Promise<IpcResponse<'copilot:createProposal'>>;
  readonly listProposals: (
    input: IpcRequest<'copilot:listProposals'>,
  ) => Promise<IpcResponse<'copilot:listProposals'>>;
  readonly applyProposal: (
    input: IpcRequest<'copilot:applyProposal'>,
  ) => Promise<IpcResponse<'copilot:applyProposal'>>;
  readonly rejectProposal: (
    input: IpcRequest<'copilot:rejectProposal'>,
  ) => Promise<IpcResponse<'copilot:rejectProposal'>>;
  readonly sendTurn: (
    input: IpcRequest<'copilot:sendTurn'>,
  ) => Promise<IpcResponse<'copilot:sendTurn'>>;
  readonly cancelTurn: (
    input: IpcRequest<'copilot:cancelTurn'>,
  ) => Promise<IpcResponse<'copilot:cancelTurn'>>;
  readonly regenerateTurn: (
    input: IpcRequest<'copilot:regenerateTurn'>,
  ) => Promise<IpcResponse<'copilot:regenerateTurn'>>;
  readonly onStreamEvent: (listener: (event: CopilotStreamEvent) => void) => () => void;
};

export type StoryCodexBridge = {
  readonly archiveEntity: (
    input: IpcRequest<'storyCodex:archiveEntity'>,
  ) => Promise<IpcResponse<'storyCodex:archiveEntity'>>;
  readonly archiveEvent: (
    input: IpcRequest<'storyCodex:archiveEvent'>,
  ) => Promise<IpcResponse<'storyCodex:archiveEvent'>>;
  readonly archiveRelation: (
    input: IpcRequest<'storyCodex:archiveRelation'>,
  ) => Promise<IpcResponse<'storyCodex:archiveRelation'>>;
  readonly createEntity: (
    input: IpcRequest<'storyCodex:createEntity'>,
  ) => Promise<IpcResponse<'storyCodex:createEntity'>>;
  readonly createEvent: (
    input: IpcRequest<'storyCodex:createEvent'>,
  ) => Promise<IpcResponse<'storyCodex:createEvent'>>;
  readonly createRelation: (
    input: IpcRequest<'storyCodex:createRelation'>,
  ) => Promise<IpcResponse<'storyCodex:createRelation'>>;
  readonly listEntities: (
    input: IpcRequest<'storyCodex:listEntities'>,
  ) => Promise<IpcResponse<'storyCodex:listEntities'>>;
  readonly listEntityKinds: () => Promise<IpcResponse<'storyCodex:listEntityKinds'>>;
  readonly listEntityPerspectives: (
    input: IpcRequest<'storyCodex:listEntityPerspectives'>,
  ) => Promise<IpcResponse<'storyCodex:listEntityPerspectives'>>;
  readonly revealAttribute: (
    input: IpcRequest<'storyCodex:revealAttribute'>,
  ) => Promise<IpcResponse<'storyCodex:revealAttribute'>>;
  readonly authorRelationPerspective: (
    input: IpcRequest<'storyCodex:authorRelationPerspective'>,
  ) => Promise<IpcResponse<'storyCodex:authorRelationPerspective'>>;
  readonly authorCharacterBelief: (
    input: IpcRequest<'storyCodex:authorCharacterBelief'>,
  ) => Promise<IpcResponse<'storyCodex:authorCharacterBelief'>>;
  readonly updateEntityPerspective: (
    input: IpcRequest<'storyCodex:updateEntityPerspective'>,
  ) => Promise<IpcResponse<'storyCodex:updateEntityPerspective'>>;
  readonly deleteEntityPerspective: (
    input: IpcRequest<'storyCodex:deleteEntityPerspective'>,
  ) => Promise<IpcResponse<'storyCodex:deleteEntityPerspective'>>;
  readonly listEvents: (
    input: IpcRequest<'storyCodex:listEvents'>,
  ) => Promise<IpcResponse<'storyCodex:listEvents'>>;
  readonly listProfileFields: (
    input: IpcRequest<'storyCodex:listProfileFields'>,
  ) => Promise<IpcResponse<'storyCodex:listProfileFields'>>;
  readonly createProfileField: (
    input: IpcRequest<'storyCodex:createProfileField'>,
  ) => Promise<IpcResponse<'storyCodex:createProfileField'>>;
  readonly listProfileFieldGroups: (
    input: IpcRequest<'storyCodex:listProfileFieldGroups'>,
  ) => Promise<IpcResponse<'storyCodex:listProfileFieldGroups'>>;
  readonly createProfileFieldGroup: (
    input: IpcRequest<'storyCodex:createProfileFieldGroup'>,
  ) => Promise<IpcResponse<'storyCodex:createProfileFieldGroup'>>;
  readonly renameProfileFieldGroup: (
    input: IpcRequest<'storyCodex:renameProfileFieldGroup'>,
  ) => Promise<IpcResponse<'storyCodex:renameProfileFieldGroup'>>;
  readonly deleteProfileFieldGroup: (
    input: IpcRequest<'storyCodex:deleteProfileFieldGroup'>,
  ) => Promise<IpcResponse<'storyCodex:deleteProfileFieldGroup'>>;
  readonly reorderProfileFieldGroups: (
    input: IpcRequest<'storyCodex:reorderProfileFieldGroups'>,
  ) => Promise<IpcResponse<'storyCodex:reorderProfileFieldGroups'>>;
  readonly listRelations: (
    input: IpcRequest<'storyCodex:listRelations'>,
  ) => Promise<IpcResponse<'storyCodex:listRelations'>>;
  readonly listRelationHistory: (
    input: IpcRequest<'storyCodex:listRelationHistory'>,
  ) => Promise<IpcResponse<'storyCodex:listRelationHistory'>>;
  readonly listAttributeHistory: (
    input: IpcRequest<'storyCodex:listAttributeHistory'>,
  ) => Promise<IpcResponse<'storyCodex:listAttributeHistory'>>;
  readonly updateEntity: (
    input: IpcRequest<'storyCodex:updateEntity'>,
  ) => Promise<IpcResponse<'storyCodex:updateEntity'>>;
  readonly updateEvent: (
    input: IpcRequest<'storyCodex:updateEvent'>,
  ) => Promise<IpcResponse<'storyCodex:updateEvent'>>;
  readonly updateProfileField: (
    input: IpcRequest<'storyCodex:updateProfileField'>,
  ) => Promise<IpcResponse<'storyCodex:updateProfileField'>>;
  readonly updateRelation: (
    input: IpcRequest<'storyCodex:updateRelation'>,
  ) => Promise<IpcResponse<'storyCodex:updateRelation'>>;
};

export type StoryAttributeLibraryBridge = {
  readonly listTemplates: (
    input: IpcRequest<'storyLibrary:listTemplates'>,
  ) => Promise<IpcResponse<'storyLibrary:listTemplates'>>;
  readonly createTemplate: (
    input: IpcRequest<'storyLibrary:createTemplate'>,
  ) => Promise<IpcResponse<'storyLibrary:createTemplate'>>;
  readonly updateTemplate: (
    input: IpcRequest<'storyLibrary:updateTemplate'>,
  ) => Promise<IpcResponse<'storyLibrary:updateTemplate'>>;
  readonly deleteTemplate: (
    input: IpcRequest<'storyLibrary:deleteTemplate'>,
  ) => Promise<IpcResponse<'storyLibrary:deleteTemplate'>>;
  readonly assist: (
    input: IpcRequest<'storyLibrary:assist'>,
  ) => Promise<IpcResponse<'storyLibrary:assist'>>;
  readonly listGroups: (
    input: IpcRequest<'storyLibrary:listGroups'>,
  ) => Promise<IpcResponse<'storyLibrary:listGroups'>>;
  readonly createGroup: (
    input: IpcRequest<'storyLibrary:createGroup'>,
  ) => Promise<IpcResponse<'storyLibrary:createGroup'>>;
  readonly renameGroup: (
    input: IpcRequest<'storyLibrary:renameGroup'>,
  ) => Promise<IpcResponse<'storyLibrary:renameGroup'>>;
  readonly deleteGroup: (
    input: IpcRequest<'storyLibrary:deleteGroup'>,
  ) => Promise<IpcResponse<'storyLibrary:deleteGroup'>>;
  readonly reorderGroups: (
    input: IpcRequest<'storyLibrary:reorderGroups'>,
  ) => Promise<IpcResponse<'storyLibrary:reorderGroups'>>;
};

export type MessagesBridge = {
  readonly listRecent: (
    input: IpcRequest<'messages:listRecent'>,
  ) => Promise<IpcResponse<'messages:listRecent'>>;
  readonly listPage: (
    input: IpcRequest<'messages:listPage'>,
  ) => Promise<IpcResponse<'messages:listPage'>>;
  readonly getAround: (
    input: IpcRequest<'messages:getAround'>,
  ) => Promise<IpcResponse<'messages:getAround'>>;
  readonly search: (
    input: IpcRequest<'messages:search'>,
  ) => Promise<IpcResponse<'messages:search'>>;
  readonly append: (
    input: IpcRequest<'messages:append'>,
  ) => Promise<IpcResponse<'messages:append'>>;
  readonly update: (
    input: IpcRequest<'messages:update'>,
  ) => Promise<IpcResponse<'messages:update'>>;
  readonly delete: (
    input: IpcRequest<'messages:delete'>,
  ) => Promise<IpcResponse<'messages:delete'>>;
  readonly deleteAfter: (
    input: IpcRequest<'messages:deleteAfter'>,
  ) => Promise<IpcResponse<'messages:deleteAfter'>>;
};

export type MessageTracesBridge = {
  readonly get: (
    input: IpcRequest<'messageTraces:get'>,
  ) => Promise<IpcResponse<'messageTraces:get'>>;
};

export type ProvidersBridge = {
  readonly list: () => Promise<IpcResponse<'providers:list'>>;
  readonly listModels: (
    input: IpcRequest<'providers:listModels'>,
  ) => Promise<IpcResponse<'providers:listModels'>>;
  readonly saveOpenAiCompatible: (
    input: IpcRequest<'providers:saveOpenAiCompatible'>,
  ) => Promise<IpcResponse<'providers:saveOpenAiCompatible'>>;
  readonly updateOpenAiCompatible: (
    input: IpcRequest<'providers:updateOpenAiCompatible'>,
  ) => Promise<IpcResponse<'providers:updateOpenAiCompatible'>>;
  readonly setEnabled: (
    input: IpcRequest<'providers:setEnabled'>,
  ) => Promise<IpcResponse<'providers:setEnabled'>>;
  readonly probeOpenAiCompatible: (
    input: IpcRequest<'providers:probeOpenAiCompatible'>,
  ) => Promise<IpcResponse<'providers:probeOpenAiCompatible'>>;
  readonly syncModels: (
    input: IpcRequest<'providers:syncModels'>,
  ) => Promise<IpcResponse<'providers:syncModels'>>;
};

export type ModelsBridge = {
  readonly getDefaultSelection: () => Promise<IpcResponse<'models:getDefaultSelection'>>;
  readonly setDefaultSelection: (
    input: IpcRequest<'models:setDefaultSelection'>,
  ) => Promise<IpcResponse<'models:setDefaultSelection'>>;
  readonly setDefaultProvider: (
    input: IpcRequest<'models:setDefaultProvider'>,
  ) => Promise<IpcResponse<'models:setDefaultProvider'>>;
  readonly getProviderSelections: (
    input: IpcRequest<'models:getProviderSelections'>,
  ) => Promise<IpcResponse<'models:getProviderSelections'>>;
  readonly addProviderModel: (
    input: IpcRequest<'models:addProviderModel'>,
  ) => Promise<IpcResponse<'models:addProviderModel'>>;
  readonly updateProviderModel: (
    input: IpcRequest<'models:updateProviderModel'>,
  ) => Promise<IpcResponse<'models:updateProviderModel'>>;
  readonly removeProviderModelSelection: (
    input: IpcRequest<'models:removeProviderModelSelection'>,
  ) => Promise<IpcResponse<'models:removeProviderModelSelection'>>;
  readonly setDefaultProviderModel: (
    input: IpcRequest<'models:setDefaultProviderModel'>,
  ) => Promise<IpcResponse<'models:setDefaultProviderModel'>>;
};

export type ChatRuntimeBridge = {
  readonly getContextState: (
    input: IpcRequest<'chatRuntime:getContextState'>,
  ) => Promise<IpcResponse<'chatRuntime:getContextState'>>;
  readonly regenerateAssistantMessage: (
    input: IpcRequest<'chatRuntime:regenerateAssistantMessage'>,
  ) => Promise<IpcResponse<'chatRuntime:regenerateAssistantMessage'>>;
  readonly rollbackToMessage: (
    input: IpcRequest<'chatRuntime:rollbackToMessage'>,
  ) => Promise<IpcResponse<'chatRuntime:rollbackToMessage'>>;
  readonly sendMessage: (
    input: IpcRequest<'chatRuntime:sendMessage'>,
  ) => Promise<IpcResponse<'chatRuntime:sendMessage'>>;
  readonly onStreamEvent: (listener: (event: ChatStreamEvent) => void) => () => void;
};

export type StoryRuntimeBridge = {
  // B4/А1: ambient-ход (сцена движется сама, без реплики игрока). Синхронный (не стрим).
  readonly advanceScene: (
    input: IpcRequest<'storyRuntime:advanceScene'>,
  ) => Promise<IpcResponse<'storyRuntime:advanceScene'>>;
  readonly applySubjectiveProposal: (
    input: IpcRequest<'storyRuntime:applySubjectiveProposal'>,
  ) => Promise<IpcResponse<'storyRuntime:applySubjectiveProposal'>>;
  readonly approveSubjectiveProposal: (
    input: IpcRequest<'storyRuntime:approveSubjectiveProposal'>,
  ) => Promise<IpcResponse<'storyRuntime:approveSubjectiveProposal'>>;
  readonly cancelTurn: (
    input: IpcRequest<'storyRuntime:cancelTurn'>,
  ) => Promise<IpcResponse<'storyRuntime:cancelTurn'>>;
  readonly generateChoices: (
    input: IpcRequest<'storyRuntime:generateChoices'>,
  ) => Promise<IpcResponse<'storyRuntime:generateChoices'>>;
  readonly getContextState: (
    input: IpcRequest<'storyRuntime:getContextState'>,
  ) => Promise<IpcResponse<'storyRuntime:getContextState'>>;
  readonly getCharacterSceneKnowledge: (
    input: IpcRequest<'storyRuntime:getCharacterSceneKnowledge'>,
  ) => Promise<IpcResponse<'storyRuntime:getCharacterSceneKnowledge'>>;
  readonly recallCharacterMemories: (
    input: IpcRequest<'storyRuntime:recallCharacterMemories'>,
  ) => Promise<IpcResponse<'storyRuntime:recallCharacterMemories'>>;
  readonly listPendingSubjectiveProposals: (
    input: IpcRequest<'storyRuntime:listPendingSubjectiveProposals'>,
  ) => Promise<IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>>;
  readonly rejectSubjectiveProposal: (
    input: IpcRequest<'storyRuntime:rejectSubjectiveProposal'>,
  ) => Promise<IpcResponse<'storyRuntime:rejectSubjectiveProposal'>>;
  readonly regenerateAssistantMessage: (
    input: IpcRequest<'storyRuntime:regenerateAssistantMessage'>,
  ) => Promise<IpcResponse<'storyRuntime:regenerateAssistantMessage'>>;
  readonly rollbackToMessage: (
    input: IpcRequest<'storyRuntime:rollbackToMessage'>,
  ) => Promise<IpcResponse<'storyRuntime:rollbackToMessage'>>;
  readonly sendTurn: (
    input: IpcRequest<'storyRuntime:sendTurn'>,
  ) => Promise<IpcResponse<'storyRuntime:sendTurn'>>;
  readonly onStreamEvent: (listener: (event: StoryStreamEvent) => void) => () => void;
};

export type HealthBridge = {
  readonly get: () => Promise<IpcResponse<'health:get'>>;
};

export type JournalBridge = {
  readonly list: (input?: IpcRequest<'journal:list'>) => Promise<IpcResponse<'journal:list'>>;
  readonly clear: (input?: IpcRequest<'journal:clear'>) => Promise<IpcResponse<'journal:clear'>>;
};

export type FilesBridge = {
  readonly listProjectFiles: (
    input: IpcRequest<'files:listProjectFiles'>,
  ) => Promise<IpcResponse<'files:listProjectFiles'>>;
  readonly selectAndRegister: (
    input: IpcRequest<'files:selectAndRegister'>,
  ) => Promise<IpcResponse<'files:selectAndRegister'>>;
  /**
   * Browser/HTTP-only: upload picked files via multipart. Absent on the Electron
   * IPC bridge (which uses the native dialog via `selectAndRegister`); callers
   * must feature-detect.
   */
  readonly uploadFiles?: (input: {
    readonly projectId: string;
    readonly sessionId: string | null;
    readonly files: readonly File[];
  }) => Promise<IpcResponse<'files:selectAndRegister'>>;
};

export type MemoryBridge = {
  readonly listActive: (
    input: IpcRequest<'memory:listActive'>,
  ) => Promise<IpcResponse<'memory:listActive'>>;
  readonly createManual: (
    input: IpcRequest<'memory:createManual'>,
  ) => Promise<IpcResponse<'memory:createManual'>>;
  readonly listProjectMemory: (
    input: IpcRequest<'memory:listProjectMemory'>,
  ) => Promise<IpcResponse<'memory:listProjectMemory'>>;
  readonly listItemHistory: (
    input: IpcRequest<'memory:listItemHistory'>,
  ) => Promise<IpcResponse<'memory:listItemHistory'>>;
  readonly update: (input: IpcRequest<'memory:update'>) => Promise<IpcResponse<'memory:update'>>;
  readonly delete: (input: IpcRequest<'memory:delete'>) => Promise<IpcResponse<'memory:delete'>>;
  readonly listCandidates: (
    input: IpcRequest<'memory:listCandidates'>,
  ) => Promise<IpcResponse<'memory:listCandidates'>>;
  readonly approveCandidate: (
    input: IpcRequest<'memory:approveCandidate'>,
  ) => Promise<IpcResponse<'memory:approveCandidate'>>;
  readonly rejectCandidate: (
    input: IpcRequest<'memory:rejectCandidate'>,
  ) => Promise<IpcResponse<'memory:rejectCandidate'>>;
  readonly extractCandidates: (
    input: IpcRequest<'memory:extractCandidates'>,
  ) => Promise<IpcResponse<'memory:extractCandidates'>>;
  readonly refreshSummary: (
    input: IpcRequest<'memory:refreshSummary'>,
  ) => Promise<IpcResponse<'memory:refreshSummary'>>;
  readonly reindex: () => Promise<IpcResponse<'memory:reindex'>>;
  readonly listEvents: (
    input: IpcRequest<'memory:listEvents'>,
  ) => Promise<IpcResponse<'memory:listEvents'>>;
};

export type JobsBridge = {
  readonly create: (input: IpcRequest<'jobs:create'>) => Promise<IpcResponse<'jobs:create'>>;
  readonly update: (input: IpcRequest<'jobs:update'>) => Promise<IpcResponse<'jobs:update'>>;
  readonly listActive: () => Promise<IpcResponse<'jobs:listActive'>>;
};

export type ElectronBridge = {
  readonly ping: () => Promise<'pong'>;
  readonly getAppInfo: () => Promise<AppInfo>;
  readonly windowControls: WindowControlsBridge;
  readonly setup: SetupBridge;
  readonly appSettings: AppSettingsBridge;
  readonly projects: ProjectsBridge;
  readonly projectAiChats: ProjectAiChatsBridge;
  readonly sessions: SessionsBridge;
  readonly storyScenes: StoryScenesBridge;
  readonly storySceneCheckpoints: StorySceneCheckpointsBridge;
  readonly storyReadiness: StoryReadinessBridge;
  readonly copilot: CopilotBridge;
  readonly storyCodex: StoryCodexBridge;
  readonly storyLibrary: StoryAttributeLibraryBridge;
  readonly messages: MessagesBridge;
  readonly messageTraces: MessageTracesBridge;
  readonly chatRuntime: ChatRuntimeBridge;
  readonly storyRuntime: StoryRuntimeBridge;
  readonly providers: ProvidersBridge;
  readonly models: ModelsBridge;
  readonly health: HealthBridge;
  readonly journal: JournalBridge;
  readonly files: FilesBridge;
  readonly memory: MemoryBridge;
  readonly jobs: JobsBridge;
};

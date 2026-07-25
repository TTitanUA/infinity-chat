import { chatStreamEventSchema, copilotStreamEventSchema, storyStreamEventSchema } from '@shared/ipc';
import type { ChatStreamEvent, CopilotStreamEvent, StoryStreamEvent } from '@shared/ipc';
import type { AppInfo, ElectronBridge, WindowState } from '@shared/lib/electron-api';
import { createHttpInvoker, type HttpInvokeConfig } from './http-client';

const stubWindowState: WindowState = { isMaximized: false };

/**
 * Browser implementation of the same bridge the Electron preload injects as
 * `window.infinity`. Domain channels go over HTTP; the two streaming runtimes
 * fan SSE `stream` frames out to their registered `onStreamEvent` listeners,
 * preserving the renderer-facing API verbatim. Electron-native members (window
 * controls, app info, ping) are stubbed for the web.
 */
export function createInfinityHttpClient(config: HttpInvokeConfig): ElectronBridge {
  const { invokeDomain, invokeStreaming, uploadFiles } = createHttpInvoker(config);

  const chatListeners = new Set<(event: ChatStreamEvent) => void>();
  const storyListeners = new Set<(event: StoryStreamEvent) => void>();
  const copilotListeners = new Set<(event: CopilotStreamEvent) => void>();

  const emitChat = (raw: unknown): void => {
    const event = chatStreamEventSchema.parse(raw);
    for (const listener of chatListeners) {
      listener(event);
    }
  };

  const emitStory = (raw: unknown): void => {
    const event = storyStreamEventSchema.parse(raw);
    for (const listener of storyListeners) {
      listener(event);
    }
  };

  const emitCopilot = (raw: unknown): void => {
    const event = copilotStreamEventSchema.parse(raw);
    for (const listener of copilotListeners) {
      listener(event);
    }
  };

  return {
    ping: () => Promise.resolve('pong' as const),
    getAppInfo: (): Promise<AppInfo> =>
      Promise.resolve({ name: 'Infinity Chat', version: '0.1.0', platform: 'web' }),
    windowControls: {
      minimize: () => Promise.resolve(),
      toggleMaximize: () => Promise.resolve(stubWindowState),
      close: () => Promise.resolve(),
      getState: () => Promise.resolve(stubWindowState),
    },
    setup: {
      getStatus: () => invokeDomain('setup:getStatus'),
      complete: (input) => invokeDomain('setup:complete', input),
    },
    appSettings: {
      get: (input) => invokeDomain('settings:get', input),
      set: (input) => invokeDomain('settings:set', input),
    },
    projects: {
      list: (input) => invokeDomain('projects:list', input),
      get: (input) => invokeDomain('projects:get', input),
      create: (input) => invokeDomain('projects:create', input),
      createChat: (input) => invokeDomain('projects:createChat', input),
      createStory: (input) => invokeDomain('projects:createStory', input),
      selectStoryTemplate: (input) => invokeDomain('projects:selectStoryTemplate', input),
      updateStoryDraft: (input) => invokeDomain('projects:updateStoryDraft', input),
      updateStoryParameters: (input) => invokeDomain('projects:updateStoryParameters', input),
      updateStoryCanvasLayout: (input) => invokeDomain('projects:updateStoryCanvasLayout', input),
      updateDetails: (input) => invokeDomain('projects:updateDetails', input),
      delete: (input) => invokeDomain('projects:delete', input),
      getConfiguration: (input) => invokeDomain('projects:getConfiguration', input),
      updateConfiguration: (input) => invokeDomain('projects:updateConfiguration', input),
    },
    projectAiChats: {
      getSettings: (input) => invokeDomain('projectAiChats:getSettings', input),
      updateSettings: (input) => invokeDomain('projectAiChats:updateSettings', input),
      listSettings: (input) => invokeDomain('projectAiChats:listSettings', input),
      deleteSettings: (input) => invokeDomain('projectAiChats:deleteSettings', input),
    },
    sessions: {
      list: (input) => invokeDomain('sessions:list', input),
      get: (input) => invokeDomain('sessions:get', input),
      create: (input) => invokeDomain('sessions:create', input),
      update: (input) => invokeDomain('sessions:update', input),
      delete: (input) => invokeDomain('sessions:delete', input),
    },
    storyScenes: {
      applyCompletionReview: (input) => invokeDomain('storyScenes:applyCompletionReview', input),
      applyCompletionReviewStep: (input) =>
        invokeDomain('storyScenes:applyCompletionReviewStep', input),
      complete: (input) => invokeDomain('storyScenes:complete', input),
      finalizeCompletionReview: (input) =>
        invokeDomain('storyScenes:finalizeCompletionReview', input),
      create: (input) => invokeDomain('storyScenes:create', input),
      getCompletionReview: (input) => invokeDomain('storyScenes:getCompletionReview', input),
      regenerateCompletionSummary: (input) =>
        invokeDomain('storyScenes:regenerateCompletionSummary', input),
      regenerateCompletionMemoryReflection: (input) =>
        invokeDomain('storyScenes:regenerateCompletionMemoryReflection', input),
      regenerateCompletionCanonFact: (input) =>
        invokeDomain('storyScenes:regenerateCompletionCanonFact', input),
      regenerateCompletionStoryline: (input) =>
        invokeDomain('storyScenes:regenerateCompletionStoryline', input),
      regenerateCompletionRelationChange: (input) =>
        invokeDomain('storyScenes:regenerateCompletionRelationChange', input),
      regenerateCompletionAttributeChange: (input) =>
        invokeDomain('storyScenes:regenerateCompletionAttributeChange', input),
      regenerateCompletionBeliefChange: (input) =>
        invokeDomain('storyScenes:regenerateCompletionBeliefChange', input),
      regenerateCompletionPhantomChange: (input) =>
        invokeDomain('storyScenes:regenerateCompletionPhantomChange', input),
      resetGenerated: (input) => invokeDomain('storyScenes:resetGenerated', input),
      updatePreparation: (input) => invokeDomain('storyScenes:updatePreparation', input),
      draftInitialGoals: (input) => invokeDomain('storyScenes:draftInitialGoals', input),
      getLiveSceneState: (input) => invokeDomain('storyScenes:getLiveSceneState', input),
      applyGmStateEdit: (input) => invokeDomain('storyScenes:applyGmStateEdit', input),
      changeSceneLocation: (input) => invokeDomain('storyScenes:changeSceneLocation', input),
      addSceneCharacter: (input) => invokeDomain('storyScenes:addSceneCharacter', input),
      listSceneRevisions: (input) => invokeDomain('storyScenes:listSceneRevisions', input),
      revertScene: (input) => invokeDomain('storyScenes:revertScene', input),
      updatePlayerRole: (input) => invokeDomain('storyScenes:updatePlayerRole', input),
      updateSceneDirection: (input) => invokeDomain('storyScenes:updateSceneDirection', input),
      updateSceneActorTuning: (input) =>
        invokeDomain('storyScenes:updateSceneActorTuning', input),
      confirmPreparation: (input) => invokeDomain('storyScenes:confirmPreparation', input),
      startCompletionGathering: (input) =>
        invokeDomain('storyScenes:startCompletionGathering', input),
      runCompletionSection: (input) => invokeDomain('storyScenes:runCompletionSection', input),
      cancelCompletionGathering: (input) =>
        invokeDomain('storyScenes:cancelCompletionGathering', input),
      finalizeCompletionGathering: (input) =>
        invokeDomain('storyScenes:finalizeCompletionGathering', input),
    },
    storySceneCheckpoints: {
      list: (input) => invokeDomain('storySceneCheckpoints:list', input),
      update: (input) => invokeDomain('storySceneCheckpoints:update', input),
      approve: (input) => invokeDomain('storySceneCheckpoints:approve', input),
      exclude: (input) => invokeDomain('storySceneCheckpoints:exclude', input),
      regenerate: (input) => invokeDomain('storySceneCheckpoints:regenerate', input),
    },
    storyReadiness: {
      getChecklist: (input) => invokeDomain('storyReadiness:getChecklist', input),
    },
    copilot: {
      ensureLibraryScope: () => invokeDomain('copilot:ensureLibraryScope'),
      createThread: (input) => invokeDomain('copilot:createThread', input),
      listThreads: (input) => invokeDomain('copilot:listThreads', input),
      closeThread: (input) => invokeDomain('copilot:closeThread', input),
      deleteThread: (input) => invokeDomain('copilot:deleteThread', input),
      createProposal: (input) => invokeDomain('copilot:createProposal', input),
      listProposals: (input) => invokeDomain('copilot:listProposals', input),
      applyProposal: (input) => invokeDomain('copilot:applyProposal', input),
      rejectProposal: (input) => invokeDomain('copilot:rejectProposal', input),
      sendTurn: (input) => invokeStreaming('copilot:sendTurn', input, emitCopilot),
      cancelTurn: (input) => invokeDomain('copilot:cancelTurn', input),
      regenerateTurn: (input) => invokeStreaming('copilot:regenerateTurn', input, emitCopilot),
      onStreamEvent: (listener) => {
        copilotListeners.add(listener);

        return () => {
          copilotListeners.delete(listener);
        };
      },
    },
    storyCodex: {
      archiveEntity: (input) => invokeDomain('storyCodex:archiveEntity', input),
      archiveEvent: (input) => invokeDomain('storyCodex:archiveEvent', input),
      archiveRelation: (input) => invokeDomain('storyCodex:archiveRelation', input),
      createEntity: (input) => invokeDomain('storyCodex:createEntity', input),
      createEvent: (input) => invokeDomain('storyCodex:createEvent', input),
      createRelation: (input) => invokeDomain('storyCodex:createRelation', input),
      listEntities: (input) => invokeDomain('storyCodex:listEntities', input),
      listEntityKinds: () => invokeDomain('storyCodex:listEntityKinds'),
      listEntityPerspectives: (input) => invokeDomain('storyCodex:listEntityPerspectives', input),
      revealAttribute: (input) => invokeDomain('storyCodex:revealAttribute', input),
      authorRelationPerspective: (input) =>
        invokeDomain('storyCodex:authorRelationPerspective', input),
      authorCharacterBelief: (input) =>
        invokeDomain('storyCodex:authorCharacterBelief', input),
      updateEntityPerspective: (input) =>
        invokeDomain('storyCodex:updateEntityPerspective', input),
      deleteEntityPerspective: (input) =>
        invokeDomain('storyCodex:deleteEntityPerspective', input),
      listEvents: (input) => invokeDomain('storyCodex:listEvents', input),
      listProfileFields: (input) => invokeDomain('storyCodex:listProfileFields', input),
      createProfileField: (input) => invokeDomain('storyCodex:createProfileField', input),
      listProfileFieldGroups: (input) => invokeDomain('storyCodex:listProfileFieldGroups', input),
      createProfileFieldGroup: (input) =>
        invokeDomain('storyCodex:createProfileFieldGroup', input),
      renameProfileFieldGroup: (input) =>
        invokeDomain('storyCodex:renameProfileFieldGroup', input),
      deleteProfileFieldGroup: (input) =>
        invokeDomain('storyCodex:deleteProfileFieldGroup', input),
      reorderProfileFieldGroups: (input) =>
        invokeDomain('storyCodex:reorderProfileFieldGroups', input),
      listRelations: (input) => invokeDomain('storyCodex:listRelations', input),
      listRelationHistory: (input) => invokeDomain('storyCodex:listRelationHistory', input),
      listAttributeHistory: (input) => invokeDomain('storyCodex:listAttributeHistory', input),
      updateEntity: (input) => invokeDomain('storyCodex:updateEntity', input),
      updateEvent: (input) => invokeDomain('storyCodex:updateEvent', input),
      updateProfileField: (input) => invokeDomain('storyCodex:updateProfileField', input),
      updateRelation: (input) => invokeDomain('storyCodex:updateRelation', input),
    },
    storyLibrary: {
      listTemplates: (input) => invokeDomain('storyLibrary:listTemplates', input),
      createTemplate: (input) => invokeDomain('storyLibrary:createTemplate', input),
      updateTemplate: (input) => invokeDomain('storyLibrary:updateTemplate', input),
      deleteTemplate: (input) => invokeDomain('storyLibrary:deleteTemplate', input),
      assist: (input) => invokeDomain('storyLibrary:assist', input),
      listGroups: (input) => invokeDomain('storyLibrary:listGroups', input),
      createGroup: (input) => invokeDomain('storyLibrary:createGroup', input),
      renameGroup: (input) => invokeDomain('storyLibrary:renameGroup', input),
      deleteGroup: (input) => invokeDomain('storyLibrary:deleteGroup', input),
      reorderGroups: (input) => invokeDomain('storyLibrary:reorderGroups', input),
    },
    messages: {
      listRecent: (input) => invokeDomain('messages:listRecent', input),
      listPage: (input) => invokeDomain('messages:listPage', input),
      getAround: (input) => invokeDomain('messages:getAround', input),
      search: (input) => invokeDomain('messages:search', input),
      append: (input) => invokeDomain('messages:append', input),
      update: (input) => invokeDomain('messages:update', input),
      delete: (input) => invokeDomain('messages:delete', input),
      deleteAfter: (input) => invokeDomain('messages:deleteAfter', input),
    },
    messageTraces: {
      get: (input) => invokeDomain('messageTraces:get', input),
    },
    chatRuntime: {
      getContextState: (input) => invokeDomain('chatRuntime:getContextState', input),
      regenerateAssistantMessage: (input) =>
        invokeStreaming('chatRuntime:regenerateAssistantMessage', input, emitChat),
      rollbackToMessage: (input) =>
        invokeStreaming('chatRuntime:rollbackToMessage', input, emitChat),
      sendMessage: (input) => invokeStreaming('chatRuntime:sendMessage', input, emitChat),
      onStreamEvent: (listener) => {
        chatListeners.add(listener);

        return () => {
          chatListeners.delete(listener);
        };
      },
    },
    storyRuntime: {
      advanceScene: (input) => invokeDomain('storyRuntime:advanceScene', input),
      applySubjectiveProposal: (input) =>
        invokeDomain('storyRuntime:applySubjectiveProposal', input),
      approveSubjectiveProposal: (input) =>
        invokeDomain('storyRuntime:approveSubjectiveProposal', input),
      cancelTurn: (input) => invokeDomain('storyRuntime:cancelTurn', input),
      generateChoices: (input) => invokeDomain('storyRuntime:generateChoices', input),
      getContextState: (input) => invokeDomain('storyRuntime:getContextState', input),
      getCharacterSceneKnowledge: (input) =>
        invokeDomain('storyRuntime:getCharacterSceneKnowledge', input),
      recallCharacterMemories: (input) =>
        invokeDomain('storyRuntime:recallCharacterMemories', input),
      listPendingSubjectiveProposals: (input) =>
        invokeDomain('storyRuntime:listPendingSubjectiveProposals', input),
      rejectSubjectiveProposal: (input) =>
        invokeDomain('storyRuntime:rejectSubjectiveProposal', input),
      regenerateAssistantMessage: (input) =>
        invokeStreaming('storyRuntime:regenerateAssistantMessage', input, emitStory),
      rollbackToMessage: (input) =>
        invokeStreaming('storyRuntime:rollbackToMessage', input, emitStory),
      sendTurn: (input) => invokeStreaming('storyRuntime:sendTurn', input, emitStory),
      onStreamEvent: (listener) => {
        storyListeners.add(listener);

        return () => {
          storyListeners.delete(listener);
        };
      },
    },
    providers: {
      list: () => invokeDomain('providers:list'),
      listModels: (input) => invokeDomain('providers:listModels', input),
      saveOpenAiCompatible: (input) => invokeDomain('providers:saveOpenAiCompatible', input),
      updateOpenAiCompatible: (input) => invokeDomain('providers:updateOpenAiCompatible', input),
      setEnabled: (input) => invokeDomain('providers:setEnabled', input),
      probeOpenAiCompatible: (input) => invokeDomain('providers:probeOpenAiCompatible', input),
      syncModels: (input) => invokeDomain('providers:syncModels', input),
    },
    models: {
      getDefaultSelection: () => invokeDomain('models:getDefaultSelection'),
      setDefaultSelection: (input) => invokeDomain('models:setDefaultSelection', input),
      setDefaultProvider: (input) => invokeDomain('models:setDefaultProvider', input),
      getProviderSelections: (input) => invokeDomain('models:getProviderSelections', input),
      addProviderModel: (input) => invokeDomain('models:addProviderModel', input),
      updateProviderModel: (input) => invokeDomain('models:updateProviderModel', input),
      removeProviderModelSelection: (input) =>
        invokeDomain('models:removeProviderModelSelection', input),
      setDefaultProviderModel: (input) => invokeDomain('models:setDefaultProviderModel', input),
    },
    health: {
      get: () => invokeDomain('health:get'),
    },
    journal: {
      list: (input = {}) => invokeDomain('journal:list', input),
      clear: (input = {}) => invokeDomain('journal:clear', input),
    },
    files: {
      listProjectFiles: (input) => invokeDomain('files:listProjectFiles', input),
      selectAndRegister: (input) => invokeDomain('files:selectAndRegister', input),
      uploadFiles: (input) => uploadFiles(input),
    },
    memory: {
      listActive: (input) => invokeDomain('memory:listActive', input),
      createManual: (input) => invokeDomain('memory:createManual', input),
      listProjectMemory: (input) => invokeDomain('memory:listProjectMemory', input),
      listItemHistory: (input) => invokeDomain('memory:listItemHistory', input),
      update: (input) => invokeDomain('memory:update', input),
      delete: (input) => invokeDomain('memory:delete', input),
      listCandidates: (input) => invokeDomain('memory:listCandidates', input),
      approveCandidate: (input) => invokeDomain('memory:approveCandidate', input),
      rejectCandidate: (input) => invokeDomain('memory:rejectCandidate', input),
      extractCandidates: (input) => invokeDomain('memory:extractCandidates', input),
      refreshSummary: (input) => invokeDomain('memory:refreshSummary', input),
      reindex: () => invokeDomain('memory:reindex'),
      listEvents: (input) => invokeDomain('memory:listEvents', input),
    },
    jobs: {
      create: (input) => invokeDomain('jobs:create', input),
      update: (input) => invokeDomain('jobs:update', input),
      listActive: () => invokeDomain('jobs:listActive'),
    },
  };
}

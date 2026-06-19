import { contextBridge, ipcRenderer } from 'electron';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { chatStreamEventSchema, storyStreamEventSchema } from '@shared/ipc';
import { invokeDomain } from './invoke';

const bridge: ElectronBridge = {
  ping: () => ipcRenderer.invoke('app:ping'),
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  windowControls: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    getState: () => ipcRenderer.invoke('window:get-state'),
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
    resetGenerated: (input) => invokeDomain('storyScenes:resetGenerated', input),
    updatePreparation: (input) => invokeDomain('storyScenes:updatePreparation', input),
    draftInitialGoals: (input) => invokeDomain('storyScenes:draftInitialGoals', input),
    getLiveSceneState: (input) => invokeDomain('storyScenes:getLiveSceneState', input),
    applyGmStateEdit: (input) => invokeDomain('storyScenes:applyGmStateEdit', input),
    listSceneRevisions: (input) => invokeDomain('storyScenes:listSceneRevisions', input),
    revertScene: (input) => invokeDomain('storyScenes:revertScene', input),
    updatePlayerRole: (input) => invokeDomain('storyScenes:updatePlayerRole', input),
    updateSceneDirection: (input) => invokeDomain('storyScenes:updateSceneDirection', input),
    confirmPreparation: (input) => invokeDomain('storyScenes:confirmPreparation', input),
  },
  storySceneCheckpoints: {
    approve: (input) => invokeDomain('storySceneCheckpoints:approve', input),
    exclude: (input) => invokeDomain('storySceneCheckpoints:exclude', input),
    list: (input) => invokeDomain('storySceneCheckpoints:list', input),
    regenerate: (input) => invokeDomain('storySceneCheckpoints:regenerate', input),
    update: (input) => invokeDomain('storySceneCheckpoints:update', input),
  },
  storyCharacterAgents: {
    list: (input) => invokeDomain('storyCharacterAgents:list', input),
    update: (input) => invokeDomain('storyCharacterAgents:update', input),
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
    listEvents: (input) => invokeDomain('storyCodex:listEvents', input),
    createProfileField: (input) => invokeDomain('storyCodex:createProfileField', input),
    listProfileFields: (input) => invokeDomain('storyCodex:listProfileFields', input),
    listRelations: (input) => invokeDomain('storyCodex:listRelations', input),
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
      invokeDomain('chatRuntime:regenerateAssistantMessage', input),
    rollbackToMessage: (input) => invokeDomain('chatRuntime:rollbackToMessage', input),
    sendMessage: (input) => invokeDomain('chatRuntime:sendMessage', input),
    onStreamEvent: (listener) => {
      const handler = (_event: unknown, payload: unknown): void => {
        listener(chatStreamEventSchema.parse(payload));
      };

      ipcRenderer.on('chatRuntime:streamEvent', handler);

      return () => {
        ipcRenderer.removeListener('chatRuntime:streamEvent', handler);
      };
    },
  },
  storyRuntime: {
    applySubjectiveProposal: (input) => invokeDomain('storyRuntime:applySubjectiveProposal', input),
    approveSubjectiveProposal: (input) =>
      invokeDomain('storyRuntime:approveSubjectiveProposal', input),
    generateChoices: (input) => invokeDomain('storyRuntime:generateChoices', input),
    getContextState: (input) => invokeDomain('storyRuntime:getContextState', input),
    listPendingSubjectiveProposals: (input) =>
      invokeDomain('storyRuntime:listPendingSubjectiveProposals', input),
    rejectSubjectiveProposal: (input) =>
      invokeDomain('storyRuntime:rejectSubjectiveProposal', input),
    regenerateAssistantMessage: (input) =>
      invokeDomain('storyRuntime:regenerateAssistantMessage', input),
    rollbackToMessage: (input) => invokeDomain('storyRuntime:rollbackToMessage', input),
    sendTurn: (input) => invokeDomain('storyRuntime:sendTurn', input),
    onStreamEvent: (listener) => {
      const handler = (_event: unknown, payload: unknown): void => {
        listener(storyStreamEventSchema.parse(payload));
      };

      ipcRenderer.on('storyRuntime:streamEvent', handler);

      return () => {
        ipcRenderer.removeListener('storyRuntime:streamEvent', handler);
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
  },
  memory: {
    listActive: (input) => invokeDomain('memory:listActive', input),
    createManual: (input) => invokeDomain('memory:createManual', input),
    listProjectMemory: (input) => invokeDomain('memory:listProjectMemory', input),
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

contextBridge.exposeInMainWorld('infinity', bridge);

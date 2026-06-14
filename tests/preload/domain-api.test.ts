import type { ElectronBridge } from '../../src/shared/lib/electron-api';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => {
  return {
    exposeInMainWorld: vi.fn(),
    invoke: vi.fn(),
    on: vi.fn(),
    removeListener: vi.fn(),
  };
});

vi.mock('electron', () => {
  return {
    contextBridge: {
      exposeInMainWorld: electronMock.exposeInMainWorld,
    },
    ipcRenderer: {
      invoke: electronMock.invoke,
      on: electronMock.on,
      removeListener: electronMock.removeListener,
    },
  };
});

describe('preload domain API bridge', () => {
  beforeEach(() => {
    vi.resetModules();
    electronMock.exposeInMainWorld.mockClear();
    electronMock.invoke.mockReset();
    electronMock.on.mockReset();
    electronMock.removeListener.mockReset();
  });

  it('maps domain methods to fixed IPC channels', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

    await bridge.setup.getStatus();
    await bridge.setup.complete({
      dataDirectoryConfirmed: true,
      locale: 'ru',
      providerMode: 'skip',
    });
    await bridge.projects.list();
    await bridge.projects.createChat({
      title: 'Личный ассистент',
      tags: ['работа'],
    });
    await bridge.projects.getConfiguration({ projectId: 'project-1' });
    await bridge.projects.updateConfiguration({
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
    });
    await bridge.messages.listPage({ sessionId: 'session-1', limit: 25 });
    await bridge.messages.getAround({ messageId: 'message-1' });
    await bridge.messages.search({
      query: 'луна',
      projectId: 'project-1',
      sessionId: 'session-1',
    });
    await bridge.messages.update({
      id: 'message-1',
      sessionId: 'session-1',
      content: 'Edited',
    });
    await bridge.messages.delete({
      id: 'message-1',
      sessionId: 'session-1',
    });
    await bridge.messages.deleteAfter({
      messageId: 'message-1',
      sessionId: 'session-1',
    });
    await bridge.messageTraces.get({
      assistantMessageId: 'message-2',
      sessionId: 'session-1',
    });
    await bridge.files.listProjectFiles({ projectId: 'project-1' });
    await bridge.files.selectAndRegister({
      projectId: 'project-1',
      sessionId: 'session-1',
    });
    await bridge.memory.listActive({ scopeType: 'project', projectId: 'project-1' });
    await bridge.memory.createManual({
      scopeType: 'project',
      projectId: 'project-1',
      type: 'note',
      content: 'Remember this.',
    });
    await bridge.memory.listProjectMemory({
      projectId: 'project-1',
      sessionId: 'session-1',
      includeArchived: true,
    });
    await bridge.memory.update({
      id: 'memory-1',
      content: 'Updated memory.',
      pinned: true,
    });
    await bridge.memory.delete({ id: 'memory-1' });
    await bridge.memory.listCandidates({
      projectId: 'project-1',
      sessionId: 'session-1',
      status: 'pending',
    });
    await bridge.memory.approveCandidate({
      candidateId: 'candidate-1',
      content: 'Approved memory.',
      type: 'fact',
      priority: 3,
      pinned: true,
    });
    await bridge.memory.rejectCandidate({
      candidateId: 'candidate-2',
      reason: 'Not useful.',
    });
    await bridge.memory.extractCandidates({
      projectId: 'project-1',
      sessionId: 'session-1',
      limit: 10,
    });
    await bridge.memory.listEvents({
      projectId: 'project-1',
      limit: 20,
    });
    await bridge.health.get();
    await bridge.journal.list({ levels: ['error'] });
    await bridge.journal.clear({});
    await bridge.jobs.listActive();
    await bridge.projects.list({ includeArchived: true });
    await bridge.projects.updateDetails({
      id: 'project-1',
      title: 'Renamed Project',
      nsfw: true,
      status: 'archived',
    });
    await bridge.projects.delete({ id: 'project-1' });
    await bridge.sessions.update({
      id: 'session-1',
      title: 'Renamed Session',
      status: 'archived',
    });
    await bridge.sessions.delete({ id: 'session-1' });

    expect(electronMock.invoke).toHaveBeenNthCalledWith(1, 'setup:getStatus', undefined);
    expect(electronMock.invoke).toHaveBeenNthCalledWith(2, 'setup:complete', {
      dataDirectoryConfirmed: true,
      locale: 'ru',
      providerMode: 'skip',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(3, 'projects:list', undefined);
    expect(electronMock.invoke).toHaveBeenNthCalledWith(4, 'projects:createChat', {
      title: 'Личный ассистент',
      tags: ['работа'],
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(5, 'projects:getConfiguration', {
      projectId: 'project-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(6, 'projects:updateConfiguration', {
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
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(7, 'messages:listPage', {
      sessionId: 'session-1',
      limit: 25,
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(8, 'messages:getAround', {
      messageId: 'message-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(9, 'messages:search', {
      query: 'луна',
      projectId: 'project-1',
      sessionId: 'session-1',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('messages:update', {
      id: 'message-1',
      sessionId: 'session-1',
      content: 'Edited',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('messages:delete', {
      id: 'message-1',
      sessionId: 'session-1',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('messages:deleteAfter', {
      messageId: 'message-1',
      sessionId: 'session-1',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('messageTraces:get', {
      assistantMessageId: 'message-2',
      sessionId: 'session-1',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('files:listProjectFiles', {
      projectId: 'project-1',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('files:selectAndRegister', {
      projectId: 'project-1',
      sessionId: 'session-1',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('memory:listActive', {
      scopeType: 'project',
      projectId: 'project-1',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('memory:createManual', {
      scopeType: 'project',
      projectId: 'project-1',
      type: 'note',
      content: 'Remember this.',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('memory:listProjectMemory', {
      projectId: 'project-1',
      sessionId: 'session-1',
      includeArchived: true,
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('memory:update', {
      id: 'memory-1',
      content: 'Updated memory.',
      pinned: true,
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('memory:delete', { id: 'memory-1' });
    expect(electronMock.invoke).toHaveBeenCalledWith('memory:listCandidates', {
      projectId: 'project-1',
      sessionId: 'session-1',
      status: 'pending',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('memory:approveCandidate', {
      candidateId: 'candidate-1',
      content: 'Approved memory.',
      type: 'fact',
      priority: 3,
      pinned: true,
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('memory:rejectCandidate', {
      candidateId: 'candidate-2',
      reason: 'Not useful.',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('memory:extractCandidates', {
      projectId: 'project-1',
      sessionId: 'session-1',
      limit: 10,
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('memory:listEvents', {
      projectId: 'project-1',
      limit: 20,
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(26, 'health:get', undefined);
    expect(electronMock.invoke).toHaveBeenNthCalledWith(27, 'journal:list', {
      levels: ['error'],
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(28, 'journal:clear', {});
    expect(electronMock.invoke).toHaveBeenNthCalledWith(29, 'jobs:listActive', undefined);
    expect(electronMock.invoke).toHaveBeenNthCalledWith(30, 'projects:list', {
      includeArchived: true,
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(31, 'projects:updateDetails', {
      id: 'project-1',
      title: 'Renamed Project',
      nsfw: true,
      status: 'archived',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(32, 'projects:delete', {
      id: 'project-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(33, 'sessions:update', {
      id: 'session-1',
      title: 'Renamed Session',
      status: 'archived',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(34, 'sessions:delete', {
      id: 'session-1',
    });
  });

  it('maps Stage 6 provider and chat runtime methods to fixed IPC channels', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

    await bridge.providers.saveOpenAiCompatible({
      apiKey: 'secret-key',
      baseUrl: 'https://api.openai.com/v1',
      externalDataNoticeAccepted: true,
      name: 'OpenAI',
    });
    await bridge.providers.updateOpenAiCompatible({
      apiKey: '__keep_existing__',
      baseUrl: 'https://api.openai.com/v1',
      enabled: true,
      externalDataNoticeAccepted: true,
      name: 'OpenAI',
      providerId: 'provider-1',
      providerLocation: 'external',
    });
    await bridge.providers.setEnabled({ enabled: false, providerId: 'provider-1' });
    await bridge.providers.probeOpenAiCompatible({
      apiKey: '',
      baseUrl: 'http://127.0.0.1:1234/v1',
      externalDataNoticeAccepted: false,
      name: 'LM Studio',
      providerLocation: 'local',
    });
    await bridge.providers.syncModels({ providerId: 'provider-1' });
    await bridge.models.getDefaultSelection();
    await bridge.models.setDefaultSelection({
      providerId: 'provider-1',
      chatModelId: 'chat-1',
      embeddingModelId: null,
    });
    await bridge.models.setDefaultProvider({ providerId: 'provider-1' });
    await bridge.models.getProviderSelections({ providerId: 'provider-1' });
    await bridge.models.addProviderModel({
      providerId: 'provider-1',
      providerModelId: 'real-chat',
      displayName: 'Real Chat',
      modelType: 'chat',
      tokenLimit: 8096,
    });
    await bridge.models.updateProviderModel({
      modelId: 'model-1',
      displayName: 'Updated Chat',
      tokenLimit: 16384,
    });
    await bridge.models.removeProviderModelSelection({
      providerId: 'provider-1',
      modelId: 'model-1',
    });
    await bridge.models.setDefaultProviderModel({
      providerId: 'provider-1',
      modelType: 'chat',
      modelId: 'model-1',
    });
    await bridge.chatRuntime.sendMessage({
      projectId: 'project-1',
      sessionId: 'session-1',
      content: 'Привет',
    });
    await bridge.chatRuntime.rollbackToMessage({
      projectId: 'project-1',
      sessionId: 'session-1',
      targetUserMessageId: 'message-user-1',
      content: 'Новый вопрос',
    });
    await bridge.chatRuntime.regenerateAssistantMessage({
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-assistant-1',
      instructions: 'Сделай мягче',
    });
    await bridge.chatRuntime.getContextState({
      projectId: 'project-1',
      sessionId: 'session-1',
    });

    expect(electronMock.invoke).toHaveBeenNthCalledWith(1, 'providers:saveOpenAiCompatible', {
      apiKey: 'secret-key',
      baseUrl: 'https://api.openai.com/v1',
      externalDataNoticeAccepted: true,
      name: 'OpenAI',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(2, 'providers:updateOpenAiCompatible', {
      apiKey: '__keep_existing__',
      baseUrl: 'https://api.openai.com/v1',
      enabled: true,
      externalDataNoticeAccepted: true,
      name: 'OpenAI',
      providerId: 'provider-1',
      providerLocation: 'external',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(3, 'providers:setEnabled', {
      enabled: false,
      providerId: 'provider-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(4, 'providers:probeOpenAiCompatible', {
      apiKey: '',
      baseUrl: 'http://127.0.0.1:1234/v1',
      externalDataNoticeAccepted: false,
      name: 'LM Studio',
      providerLocation: 'local',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(5, 'providers:syncModels', {
      providerId: 'provider-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(6, 'models:getDefaultSelection', undefined);
    expect(electronMock.invoke).toHaveBeenNthCalledWith(7, 'models:setDefaultSelection', {
      providerId: 'provider-1',
      chatModelId: 'chat-1',
      embeddingModelId: null,
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(8, 'models:setDefaultProvider', {
      providerId: 'provider-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(9, 'models:getProviderSelections', {
      providerId: 'provider-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(10, 'models:addProviderModel', {
      providerId: 'provider-1',
      providerModelId: 'real-chat',
      displayName: 'Real Chat',
      modelType: 'chat',
      tokenLimit: 8096,
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(11, 'models:updateProviderModel', {
      modelId: 'model-1',
      displayName: 'Updated Chat',
      tokenLimit: 16384,
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(12, 'models:removeProviderModelSelection', {
      providerId: 'provider-1',
      modelId: 'model-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(13, 'models:setDefaultProviderModel', {
      providerId: 'provider-1',
      modelType: 'chat',
      modelId: 'model-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(14, 'chatRuntime:sendMessage', {
      projectId: 'project-1',
      sessionId: 'session-1',
      content: 'Привет',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(15, 'chatRuntime:rollbackToMessage', {
      projectId: 'project-1',
      sessionId: 'session-1',
      targetUserMessageId: 'message-user-1',
      content: 'Новый вопрос',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(
      16,
      'chatRuntime:regenerateAssistantMessage',
      {
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'message-assistant-1',
        instructions: 'Сделай мягче',
      },
    );
    expect(electronMock.invoke).toHaveBeenNthCalledWith(17, 'chatRuntime:getContextState', {
      projectId: 'project-1',
      sessionId: 'session-1',
    });
  });

  it('maps story project creation to a fixed IPC channel', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

    await bridge.projects.createStory({
      title: 'Тихий город',
    });
    await bridge.projects.selectStoryTemplate({
      projectId: 'story-project-1',
      templateId: 'slice-of-life',
    });
    await bridge.projects.updateStoryDraft({
      projectId: 'story-project-1',
      draftMarkdown: '# Завязка',
    });
    await bridge.projects.updateStoryParameters({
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
    });
    await bridge.projectAiChats.getSettings({
      projectId: 'story-project-1',
      chatKey: 'story-draft',
    });
    await bridge.projectAiChats.updateSettings({
      projectId: 'story-project-1',
      chatKey: 'story-draft',
      providerId: 'provider-1',
      chatModelId: 'model-1',
      temperature: 0.35,
      topP: 0.82,
      settings: {},
    });

    expect(electronMock.invoke).toHaveBeenCalledWith('projects:createStory', {
      title: 'Тихий город',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('projects:selectStoryTemplate', {
      projectId: 'story-project-1',
      templateId: 'slice-of-life',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('projects:updateStoryDraft', {
      projectId: 'story-project-1',
      draftMarkdown: '# Завязка',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('projects:updateStoryParameters', {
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
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('projectAiChats:getSettings', {
      projectId: 'story-project-1',
      chatKey: 'story-draft',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('projectAiChats:updateSettings', {
      projectId: 'story-project-1',
      chatKey: 'story-draft',
      providerId: 'provider-1',
      chatModelId: 'model-1',
      temperature: 0.35,
      topP: 0.82,
      settings: {},
    });
  });

  it('maps story scene methods to fixed IPC channels', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

    await bridge.storyScenes.create({
      projectId: 'story-project-1',
      title: 'Завтрак',
    });
    await bridge.storyScenes.updatePreparation({
      sessionId: 'scene-1',
      preparation: {
        location: 'Кухня',
        participants: ['hero'],
        openingSituation: 'Чайник свистит.',
      },
    });
    await bridge.storyScenes.resetGenerated({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    await bridge.storyScenes.confirmPreparation({
      sessionId: 'scene-1',
    });
    await bridge.storyScenes.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    await bridge.storyScenes.getCompletionReview({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    await bridge.storyScenes.applyCompletionReview({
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
    });
    await bridge.storyScenes.regenerateCompletionSummary({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      instructions: 'Сожми до двух предложений.',
    });
    await bridge.storyScenes.regenerateCompletionMemoryReflection({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      reflectionId: 'memory-reflection-1',
      instructions: 'Объедини спокойнее.',
    });
    await bridge.storyScenes.regenerateCompletionCanonFact({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      canonFactId: 'fact-1',
      instructions: 'Сделай факт строже.',
    });
    await bridge.storyScenes.regenerateCompletionStoryline({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      storylineId: 'line-1',
      instructions: 'Подчеркни ставки.',
    });

    expect(electronMock.invoke).toHaveBeenCalledWith('storyScenes:create', {
      projectId: 'story-project-1',
      title: 'Завтрак',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('storyScenes:updatePreparation', {
      sessionId: 'scene-1',
      preparation: {
        location: 'Кухня',
        participants: ['hero'],
        openingSituation: 'Чайник свистит.',
      },
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('storyScenes:resetGenerated', {
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('storyScenes:confirmPreparation', {
      sessionId: 'scene-1',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('storyScenes:complete', {
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('storyScenes:getCompletionReview', {
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('storyScenes:applyCompletionReview', {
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
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('storyScenes:regenerateCompletionSummary', {
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      instructions: 'Сожми до двух предложений.',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith(
      'storyScenes:regenerateCompletionMemoryReflection',
      {
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        reflectionId: 'memory-reflection-1',
        instructions: 'Объедини спокойнее.',
      },
    );
    expect(electronMock.invoke).toHaveBeenCalledWith('storyScenes:regenerateCompletionCanonFact', {
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      canonFactId: 'fact-1',
      instructions: 'Сделай факт строже.',
    });
    expect(electronMock.invoke).toHaveBeenCalledWith('storyScenes:regenerateCompletionStoryline', {
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      storylineId: 'line-1',
      instructions: 'Подчеркни ставки.',
    });
  });

  it('maps story character agent methods to fixed IPC channels', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

    await bridge.storyCharacterAgents.list({ projectId: 'story-project-1' });
    await bridge.storyCharacterAgents.update({
      projectId: 'story-project-1',
      entityId: 'character-anna',
      config: {
        enabled: true,
        displayName: 'Анна',
        publicPersona: 'Внимательная соседка.',
        privateNotes: 'SECRET_PRELOAD_NOTE',
        goals: ['понять игрока'],
        boundaries: ['не раскрывать секрет'],
      },
    });

    expect(electronMock.invoke).toHaveBeenNthCalledWith(1, 'storyCharacterAgents:list', {
      projectId: 'story-project-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(2, 'storyCharacterAgents:update', {
      projectId: 'story-project-1',
      entityId: 'character-anna',
      config: {
        enabled: true,
        displayName: 'Анна',
        publicPersona: 'Внимательная соседка.',
        privateNotes: 'SECRET_PRELOAD_NOTE',
        goals: ['понять игрока'],
        boundaries: ['не раскрывать секрет'],
      },
    });
  });

  it('maps story codex methods to fixed IPC channels', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

    await bridge.storyCodex.listEntityKinds();
    await bridge.storyCodex.listEntities({ projectId: 'story-project-1', kindId: 'character' });
    await bridge.storyCodex.createEntity({
      projectId: 'story-project-1',
      kindId: 'character',
      label: 'Анна',
    });
    await bridge.storyCodex.updateEntity({
      projectId: 'story-project-1',
      id: 'character-anna',
      summary: 'Соседка, которая замечает детали.',
    });
    await bridge.storyCodex.archiveEntity({
      projectId: 'story-project-1',
      id: 'character-anna',
    });
    await bridge.storyCodex.listProfileFields({
      projectId: 'story-project-1',
      kindId: 'character',
    });
    await bridge.storyCodex.updateProfileField({
      projectId: 'story-project-1',
      fieldId: 'field-name',
      label: 'Имя',
    });
    await bridge.storyCodex.listEvents({ projectId: 'story-project-1' });
    await bridge.storyCodex.createEvent({
      projectId: 'story-project-1',
      summary: 'Анна поставила чай на стол.',
      entityLinks: [{ entityId: 'character-anna', role: 'participant' }],
    });
    await bridge.storyCodex.updateEvent({
      projectId: 'story-project-1',
      id: 'event-1',
      storyTime: 'утро',
    });
    await bridge.storyCodex.archiveEvent({ projectId: 'story-project-1', id: 'event-1' });
    await bridge.storyCodex.listRelations({ projectId: 'story-project-1' });
    await bridge.storyCodex.createRelation({
      projectId: 'story-project-1',
      sourceEntityId: 'character-anna',
      targetEntityId: 'character-player',
      relationType: 'neighbor',
    });
    await bridge.storyCodex.updateRelation({
      projectId: 'story-project-1',
      id: 'relation-1',
      strength: 2,
    });
    await bridge.storyCodex.archiveRelation({ projectId: 'story-project-1', id: 'relation-1' });

    expect(electronMock.invoke).toHaveBeenNthCalledWith(1, 'storyCodex:listEntityKinds', undefined);
    expect(electronMock.invoke).toHaveBeenNthCalledWith(2, 'storyCodex:listEntities', {
      projectId: 'story-project-1',
      kindId: 'character',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(3, 'storyCodex:createEntity', {
      projectId: 'story-project-1',
      kindId: 'character',
      label: 'Анна',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(4, 'storyCodex:updateEntity', {
      projectId: 'story-project-1',
      id: 'character-anna',
      summary: 'Соседка, которая замечает детали.',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(5, 'storyCodex:archiveEntity', {
      projectId: 'story-project-1',
      id: 'character-anna',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(6, 'storyCodex:listProfileFields', {
      projectId: 'story-project-1',
      kindId: 'character',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(7, 'storyCodex:updateProfileField', {
      projectId: 'story-project-1',
      fieldId: 'field-name',
      label: 'Имя',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(8, 'storyCodex:listEvents', {
      projectId: 'story-project-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(9, 'storyCodex:createEvent', {
      projectId: 'story-project-1',
      summary: 'Анна поставила чай на стол.',
      entityLinks: [{ entityId: 'character-anna', role: 'participant' }],
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(10, 'storyCodex:updateEvent', {
      projectId: 'story-project-1',
      id: 'event-1',
      storyTime: 'утро',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(11, 'storyCodex:archiveEvent', {
      projectId: 'story-project-1',
      id: 'event-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(12, 'storyCodex:listRelations', {
      projectId: 'story-project-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(13, 'storyCodex:createRelation', {
      projectId: 'story-project-1',
      sourceEntityId: 'character-anna',
      targetEntityId: 'character-player',
      relationType: 'neighbor',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(14, 'storyCodex:updateRelation', {
      projectId: 'story-project-1',
      id: 'relation-1',
      strength: 2,
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(15, 'storyCodex:archiveRelation', {
      projectId: 'story-project-1',
      id: 'relation-1',
    });
  });

  it('maps story runtime methods to fixed IPC channels', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

    await bridge.storyRuntime.sendTurn({
      projectId: 'project-1',
      sessionId: 'session-1',
      content: 'Открыть дверь',
      selectedChoiceId: 'choice-1',
    });
    await bridge.storyRuntime.generateChoices({
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-assistant-1',
    });
    await bridge.storyRuntime.rollbackToMessage({
      projectId: 'project-1',
      sessionId: 'session-1',
      targetUserMessageId: 'message-user-1',
      content: 'Постучать',
    });
    await bridge.storyRuntime.regenerateAssistantMessage({
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-assistant-1',
      instructions: 'Больше напряжения',
    });
    await bridge.storyRuntime.getContextState({
      projectId: 'project-1',
      sessionId: 'session-1',
    });
    await bridge.storyRuntime.listPendingSubjectiveProposals({
      projectId: 'project-1',
      sessionId: 'session-1',
    });
    await bridge.storyRuntime.approveSubjectiveProposal({
      projectId: 'project-1',
      sessionId: 'session-1',
      proposalId: 'proposal-1',
    });
    await bridge.storyRuntime.rejectSubjectiveProposal({
      projectId: 'project-1',
      sessionId: 'session-1',
      proposalId: 'proposal-2',
    });
    await bridge.storyRuntime.applySubjectiveProposal({
      projectId: 'project-1',
      sessionId: 'session-1',
      proposalId: 'proposal-3',
    });

    expect(electronMock.invoke).toHaveBeenNthCalledWith(1, 'storyRuntime:sendTurn', {
      projectId: 'project-1',
      sessionId: 'session-1',
      content: 'Открыть дверь',
      selectedChoiceId: 'choice-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(2, 'storyRuntime:generateChoices', {
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-assistant-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(3, 'storyRuntime:rollbackToMessage', {
      projectId: 'project-1',
      sessionId: 'session-1',
      targetUserMessageId: 'message-user-1',
      content: 'Постучать',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(
      4,
      'storyRuntime:regenerateAssistantMessage',
      {
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'message-assistant-1',
        instructions: 'Больше напряжения',
      },
    );
    expect(electronMock.invoke).toHaveBeenNthCalledWith(5, 'storyRuntime:getContextState', {
      projectId: 'project-1',
      sessionId: 'session-1',
    });
    expect(electronMock.invoke).toHaveBeenNthCalledWith(
      6,
      'storyRuntime:listPendingSubjectiveProposals',
      {
        projectId: 'project-1',
        sessionId: 'session-1',
      },
    );
    expect(electronMock.invoke).toHaveBeenNthCalledWith(
      7,
      'storyRuntime:approveSubjectiveProposal',
      {
        projectId: 'project-1',
        sessionId: 'session-1',
        proposalId: 'proposal-1',
      },
    );
    expect(electronMock.invoke).toHaveBeenNthCalledWith(
      8,
      'storyRuntime:rejectSubjectiveProposal',
      {
        projectId: 'project-1',
        sessionId: 'session-1',
        proposalId: 'proposal-2',
      },
    );
    expect(electronMock.invoke).toHaveBeenNthCalledWith(9, 'storyRuntime:applySubjectiveProposal', {
      projectId: 'project-1',
      sessionId: 'session-1',
      proposalId: 'proposal-3',
    });
  });

  it('wraps chat runtime stream subscriptions without exposing raw ipcRenderer', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;
    const listener = vi.fn();
    const unsubscribe = bridge.chatRuntime.onStreamEvent(listener);
    const registered = electronMock.on.mock.calls.find(
      ([channel]) => channel === 'chatRuntime:streamEvent',
    )?.[1] as ((event: unknown, payload: unknown) => void) | undefined;

    registered?.(
      {},
      {
        type: 'delta',
        runId: 'run-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'message-2',
        delta: 'При',
        content: 'При',
      },
    );
    unsubscribe();

    expect(electronMock.on).toHaveBeenCalledWith('chatRuntime:streamEvent', expect.any(Function));
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ type: 'delta', delta: 'При' }));
    expect(electronMock.removeListener).toHaveBeenCalledWith(
      'chatRuntime:streamEvent',
      expect.any(Function),
    );
  });

  it('wraps story runtime stream subscriptions with story payload validation', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;
    const listener = vi.fn();
    const unsubscribe = bridge.storyRuntime.onStreamEvent(listener);
    const registered = electronMock.on.mock.calls.find(
      ([channel]) => channel === 'storyRuntime:streamEvent',
    )?.[1] as ((event: unknown, payload: unknown) => void) | undefined;

    registered?.(
      {},
      {
        type: 'delta',
        runId: 'run-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'message-2',
        delta: 'Дверь',
        content: 'Дверь',
      },
    );
    expect(() => registered?.({}, { type: 'delta', runId: 'run-1' })).toThrow();
    unsubscribe();

    expect(electronMock.on).toHaveBeenCalledWith('storyRuntime:streamEvent', expect.any(Function));
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'delta', delta: 'Дверь' }),
    );
    expect(electronMock.removeListener).toHaveBeenCalledWith(
      'storyRuntime:streamEvent',
      expect.any(Function),
    );
  });

  it('unwraps user-facing errors as InfinityApiError', async () => {
    electronMock.invoke.mockResolvedValue({
      ok: false,
      error: {
        code: 'validation',
        message: 'Некорректные данные запроса.',
      },
    });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

    await expect(bridge.jobs.update({ id: 'job-1', progress: 0.5 })).rejects.toMatchObject({
      name: 'InfinityApiError',
      userFacing: {
        code: 'validation',
      },
    });
  });

  it('does not expose raw ipcRenderer methods', async () => {
    electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

    await import('../../src/preload/index');

    const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as Record<string, unknown>;

    expect(bridge.ipcRenderer).toBeUndefined();
    expect(bridge.invoke).toBeUndefined();
    expect(bridge.on).toBeUndefined();
  });
});

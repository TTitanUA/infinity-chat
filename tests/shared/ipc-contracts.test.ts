import { describe, expect, it } from 'vitest';
import {
  chatMessageTraceGraphSchema,
  chatStreamEventSchema,
  InfinityApiError,
  ipcContracts,
  isIpcChannel,
  mapZodIssuesToFieldErrors,
  OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
  storyStreamEventSchema,
  type IpcRequest,
} from '@shared/ipc';
import { defaultStoryScenePlayerRole } from '@shared/story-settings';

describe('shared IPC contracts', () => {
  it('knows the Stage 3 domain channels', () => {
    expect(isIpcChannel('health:get')).toBe(true);
    expect(isIpcChannel('jobs:create')).toBe(true);
    expect(isIpcChannel('projects:createChat')).toBe(true);
    expect(isIpcChannel('projects:getConfiguration')).toBe(true);
    expect(isIpcChannel('projects:updateConfiguration')).toBe(true);
    expect(isIpcChannel('ipc:unknown')).toBe(false);
  });

  it('knows the Stage 4 setup channels', () => {
    expect(isIpcChannel('setup:getStatus')).toBe(true);
    expect(isIpcChannel('setup:complete')).toBe(true);
  });

  it('knows the Stage 6 provider and chat runtime channels', () => {
    expect(isIpcChannel('providers:saveOpenAiCompatible')).toBe(true);
    expect(isIpcChannel('providers:updateOpenAiCompatible')).toBe(true);
    expect(isIpcChannel('providers:setEnabled')).toBe(true);
    expect(isIpcChannel('providers:probeOpenAiCompatible')).toBe(true);
    expect(isIpcChannel('providers:syncModels')).toBe(true);
    expect(isIpcChannel('chatRuntime:sendMessage')).toBe(true);
  });

  it('validates app-level default model selection contracts', () => {
    expect(isIpcChannel('models:getDefaultSelection')).toBe(true);
    expect(isIpcChannel('models:setDefaultSelection')).toBe(true);

    expect(ipcContracts['models:getDefaultSelection'].input.parse(undefined)).toBeUndefined();
    expect(
      ipcContracts['models:setDefaultSelection'].input.parse({
        providerId: 'provider-1',
        chatModelId: 'chat-1',
        embeddingModelId: null,
        rerankerModelId: 'reranker-1',
      }),
    ).toEqual({
      providerId: 'provider-1',
      chatModelId: 'chat-1',
      embeddingModelId: null,
      rerankerModelId: 'reranker-1',
    });
    expect(
      ipcContracts['models:getDefaultSelection'].output.parse({
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
      }),
    ).toEqual({
      providerId: null,
      chatModelId: null,
      embeddingModelId: null,
      rerankerModelId: null,
    });

    expect(
      ipcContracts['models:setDefaultSelection'].input.safeParse({
        providerId: null,
        chatModelId: 'chat-1',
        embeddingModelId: null,
        rerankerModelId: null,
      }).success,
    ).toBe(false);
  });

  it('validates provider model selection management contracts', () => {
    expect(isIpcChannel('models:setDefaultProvider')).toBe(true);
    expect(isIpcChannel('models:getProviderSelections')).toBe(true);
    expect(isIpcChannel('models:addProviderModel')).toBe(true);
    expect(isIpcChannel('models:updateProviderModel')).toBe(true);
    expect(isIpcChannel('models:removeProviderModelSelection')).toBe(true);
    expect(isIpcChannel('models:setDefaultProviderModel')).toBe(true);

    expect(ipcContracts['models:setDefaultProvider'].input.parse({ providerId: null })).toEqual({
      providerId: null,
    });
    expect(
      ipcContracts['models:getProviderSelections'].input.parse({ providerId: 'provider-1' }),
    ).toEqual({ providerId: 'provider-1' });
    expect(
      ipcContracts['models:addProviderModel'].input.parse({
        providerId: 'provider-1',
        providerModelId: '  real-model-id  ',
        displayName: '  Friendly Model  ',
        modelType: 'chat',
      }),
    ).toEqual({
      providerId: 'provider-1',
      providerModelId: 'real-model-id',
      displayName: 'Friendly Model',
      modelType: 'chat',
      tokenLimit: 8096,
    });
    expect(
      ipcContracts['models:addProviderModel'].input.parse({
        providerId: 'provider-1',
        providerModelId: 'real-model-id',
        displayName: 'Friendly Model',
        modelType: 'chat',
        tokenizerProfile: {
          kind: 'estimated',
        },
      }),
    ).toEqual({
      providerId: 'provider-1',
      providerModelId: 'real-model-id',
      displayName: 'Friendly Model',
      modelType: 'chat',
      tokenLimit: 8096,
      tokenizerProfile: {
        kind: 'estimated',
      },
    });
    expect(
      ipcContracts['models:addProviderModel'].input.parse({
        providerId: 'provider-1',
        providerModelId: 'qwen/qwen3',
        displayName: 'Qwen 3',
        modelType: 'chat',
        tokenLimit: 32768,
        tokenizerProfile: {
          kind: 'hf',
          tokenizerId: 'Qwen/Qwen3-8B',
          localOnly: true,
          trustRemoteCode: false,
          chatTemplate: 'auto',
        },
      }),
    ).toEqual({
      providerId: 'provider-1',
      providerModelId: 'qwen/qwen3',
      displayName: 'Qwen 3',
      modelType: 'chat',
      tokenLimit: 32768,
      tokenizerProfile: {
        kind: 'hf',
        tokenizerId: 'Qwen/Qwen3-8B',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    });
    expect(
      ipcContracts['models:updateProviderModel'].input.parse({
        modelId: 'model-1',
        displayName: 'Updated Model',
        tokenLimit: 16384,
        tokenizerProfile: {
          kind: 'estimated',
        },
      }),
    ).toEqual({
      modelId: 'model-1',
      displayName: 'Updated Model',
      tokenLimit: 16384,
      tokenizerProfile: {
        kind: 'estimated',
      },
    });
    expect(
      ipcContracts['models:updateProviderModel'].input.parse({
        modelId: 'reranker-model-1',
        displayName: 'Updated Reranker',
        tokenLimit: 8192,
        rerankerSettings: {
          endpoint: '  https://rerank.example.test/v1/rerank  ',
          apiKey: OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
          model: '  bge-reranker-v2-m3  ',
        },
      }),
    ).toEqual({
      modelId: 'reranker-model-1',
      displayName: 'Updated Reranker',
      tokenLimit: 8192,
      rerankerSettings: {
        endpoint: 'https://rerank.example.test/v1/rerank',
        apiKey: OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
        model: 'bge-reranker-v2-m3',
      },
    });
    expect(
      ipcContracts['models:removeProviderModelSelection'].input.parse({
        providerId: 'provider-1',
        modelId: 'model-1',
      }),
    ).toEqual({ providerId: 'provider-1', modelId: 'model-1' });
    expect(
      ipcContracts['models:setDefaultProviderModel'].input.parse({
        providerId: 'provider-1',
        modelType: 'reranker',
        modelId: null,
      }),
    ).toEqual({ providerId: 'provider-1', modelType: 'reranker', modelId: null });

    expect(
      ipcContracts['models:getProviderSelections'].output.parse({
        providerId: 'provider-1',
        selectedModels: [],
        defaultChatModelId: null,
        defaultEmbeddingModelId: null,
      }),
    ).toEqual({
      providerId: 'provider-1',
      selectedModels: [],
      defaultChatModelId: null,
      defaultEmbeddingModelId: null,
      defaultRerankerModelId: null,
    });
    expect(
      ipcContracts['models:addProviderModel'].input.parse({
        providerId: 'provider-1',
        providerModelId: 'rerank-model',
        displayName: 'Reranker Model',
        modelType: 'reranker',
        rerankerSettings: {
          endpoint: '  https://rerank.example.test/v1/rerank  ',
          apiKey: '  secret-rerank-key  ',
          model: '  bge-reranker-v2-m3  ',
        },
      }),
    ).toEqual({
      providerId: 'provider-1',
      providerModelId: 'rerank-model',
      displayName: 'Reranker Model',
      modelType: 'reranker',
      tokenLimit: 8096,
      rerankerSettings: {
        endpoint: 'https://rerank.example.test/v1/rerank',
        apiKey: 'secret-rerank-key',
        model: 'bge-reranker-v2-m3',
      },
    });
    expect(
      ipcContracts['models:addProviderModel'].input.safeParse({
        providerId: 'provider-1',
        providerModelId: 'rerank-model',
        displayName: 'Reranker Model',
        modelType: 'reranker',
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['providers:listModels'].output.parse([
        {
          id: 'reranker-model-1',
          providerId: 'provider-1',
          providerModelId: 'rerank-model',
          displayName: 'Reranker Model',
          name: 'Reranker Model',
          modelType: 'reranker',
          contextWindow: 8096,
          supportsStreaming: false,
          supportsVision: false,
          supportsEmbeddings: false,
          tokenizerProfile: { kind: 'estimated' },
          rerankerSettings: {
            endpoint: 'https://rerank.example.test/v1/rerank',
            model: 'bge-reranker-v2-m3',
            hasApiKey: true,
          },
          createdAt: '2026-05-20T10:00:00.000Z',
          updatedAt: '2026-05-20T10:00:00.000Z',
        },
      ])[0],
    ).toMatchObject({
      rerankerSettings: {
        endpoint: 'https://rerank.example.test/v1/rerank',
        model: 'bge-reranker-v2-m3',
        hasApiKey: true,
      },
    });
    expect(
      ipcContracts['providers:listModels'].output.safeParse([
        {
          id: 'reranker-model-1',
          providerId: 'provider-1',
          providerModelId: 'rerank-model',
          displayName: 'Reranker Model',
          name: 'Reranker Model',
          modelType: 'reranker',
          contextWindow: 8096,
          supportsStreaming: false,
          supportsVision: false,
          supportsEmbeddings: false,
          tokenizerProfile: { kind: 'estimated' },
          rerankerSettings: {
            endpoint: 'https://rerank.example.test/v1/rerank',
            model: 'bge-reranker-v2-m3',
            apiKey: 'secret-rerank-key',
            hasApiKey: true,
          },
          createdAt: '2026-05-20T10:00:00.000Z',
          updatedAt: '2026-05-20T10:00:00.000Z',
        },
      ]).success,
    ).toBe(false);
    expect(
      ipcContracts['models:addProviderModel'].input.safeParse({
        providerId: 'provider-1',
        providerModelId: 'model-1',
        displayName: 'Model 1',
        modelType: 'vision',
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['models:addProviderModel'].input.safeParse({
        providerId: 'provider-1',
        providerModelId: 'qwen/qwen3',
        displayName: 'Qwen 3',
        modelType: 'chat',
        tokenizerProfile: {
          kind: 'hf',
          tokenizerId: 'Qwen/Qwen3-8B',
          localOnly: true,
          trustRemoteCode: false,
          chatTemplate: 'invalid-template',
        },
      }).success,
    ).toBe(false);
  });

  it('validates project AI chat settings contracts', () => {
    const timestamp = '2026-05-26T10:00:00.000Z';

    expect(isIpcChannel('projectAiChats:getSettings')).toBe(true);
    expect(isIpcChannel('projectAiChats:updateSettings')).toBe(true);
    expect(
      ipcContracts['projectAiChats:getSettings'].input.parse({
        projectId: ' project-1 ',
        chatKey: ' story-draft ',
      }),
    ).toEqual({
      projectId: 'project-1',
      chatKey: 'story-draft',
    });
    expect(
      ipcContracts['projectAiChats:updateSettings'].input.parse({
        projectId: 'project-1',
        chatKey: 'story-draft',
        providerId: 'provider-1',
        chatModelId: 'model-1',
        temperature: 0.35,
        topP: 0.82,
        settings: {
          mode: 'draft',
        },
      }),
    ).toEqual({
      projectId: 'project-1',
      chatKey: 'story-draft',
      providerId: 'provider-1',
      chatModelId: 'model-1',
      temperature: 0.35,
      topP: 0.82,
      settings: {
        mode: 'draft',
      },
    });
    expect(
      ipcContracts['projectAiChats:getSettings'].output.parse({
        id: 'settings-1',
        projectId: 'project-1',
        chatKey: 'story-draft',
        providerId: 'provider-1',
        chatModelId: 'model-1',
        temperature: 0.7,
        topP: 1,
        settings: {},
        createdAt: timestamp,
        updatedAt: timestamp,
      }),
    ).toMatchObject({
      chatKey: 'story-draft',
      projectId: 'project-1',
      temperature: 0.7,
      topP: 1,
    });
    expect(
      ipcContracts['projectAiChats:updateSettings'].input.safeParse({
        projectId: 'project-1',
        chatKey: 'story-draft',
        providerId: null,
        chatModelId: 'model-1',
        temperature: 0.7,
        topP: 1,
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['projectAiChats:updateSettings'].input.safeParse({
        projectId: 'project-1',
        chatKey: 'story-draft',
        providerId: 'provider-1',
        chatModelId: 'model-1',
        temperature: 2.1,
        topP: 1,
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['projectAiChats:updateSettings'].input.safeParse({
        projectId: 'project-1',
        chatKey: 'story-draft',
        providerId: 'provider-1',
        chatModelId: 'model-1',
        temperature: 0.7,
        topP: 0,
      }).success,
    ).toBe(false);
  });

  it('validates journal list and clear contracts', () => {
    const timestamp = '2026-05-20T10:00:00.000Z';

    expect(isIpcChannel('journal:list')).toBe(true);
    expect(isIpcChannel('journal:clear')).toBe(true);
    expect(
      ipcContracts['journal:list'].input.parse({
        levels: ['error'],
        areas: ['chat'],
        query: 'provider',
        since: timestamp,
        limit: 500,
      }),
    ).toEqual({
      levels: ['error'],
      areas: ['chat'],
      query: 'provider',
      since: timestamp,
      limit: 500,
    });
    expect(
      ipcContracts['journal:list'].output.parse({
        entries: [
          {
            id: 'entry-1',
            createdAt: timestamp,
            level: 'error',
            source: 'provider',
            area: 'chat',
            event: 'provider.chat.failed',
            message: 'Provider failed.',
            projectId: null,
            sessionId: null,
            fileId: null,
            jobId: null,
            providerId: null,
            runId: 'run-1',
            correlationId: null,
            durationMs: 42,
            details: {},
            payload: { messages: [{ role: 'user', content: 'hello' }] },
            error: { message: 'bad response' },
          },
        ],
        nextCursor: null,
      }).entries[0]?.payload,
    ).toEqual({ messages: [{ role: 'user', content: 'hello' }] });
    expect(ipcContracts['journal:clear'].output.parse({ deletedCount: 2 })).toEqual({
      deletedCount: 2,
    });
  });

  it('validates setup completion payloads', () => {
    const payload = {
      dataDirectoryConfirmed: true,
      locale: 'ru',
      providerMode: 'openai-compatible',
      openAiCompatibleProvider: {
        apiKey: '',
        baseUrl: '  http://127.0.0.1:1234/v1///  ',
        externalDataNoticeAccepted: false,
        name: 'Local LM Studio',
        providerLocation: 'local',
      },
    } satisfies IpcRequest<'setup:complete'>;

    expect(ipcContracts['setup:complete'].input.parse(payload)).toEqual({
      dataDirectoryConfirmed: true,
      locale: 'ru',
      providerMode: 'openai-compatible',
      openAiCompatibleProvider: {
        apiKey: '',
        baseUrl: 'http://127.0.0.1:1234/v1',
        capabilityOverrides: {},
        enabled: true,
        externalDataNoticeAccepted: false,
        name: 'Local LM Studio',
        providerLocation: 'local',
        timeoutMs: 30000,
      },
    });
  });

  it('rejects setup completion when the data directory was not confirmed', () => {
    const result = ipcContracts['setup:complete'].input.safeParse({
      dataDirectoryConfirmed: false,
      locale: 'ru',
      providerMode: 'skip',
    });

    expect(result.success).toBe(false);
  });

  it('rejects setup completion without external provider acknowledgement', () => {
    const result = ipcContracts['setup:complete'].input.safeParse({
      dataDirectoryConfirmed: true,
      locale: 'ru',
      providerMode: 'openai-compatible',
      openAiCompatibleProvider: {
        apiKey: 'secret-key',
        baseUrl: 'http://127.0.0.1:1234/v1',
        externalDataNoticeAccepted: false,
        name: 'Local LM Studio',
        providerLocation: 'external',
      },
    });

    expect(result.success).toBe(false);
  });

  it('rejects external setup providers without API key', () => {
    const result = ipcContracts['setup:complete'].input.safeParse({
      dataDirectoryConfirmed: true,
      locale: 'ru',
      providerMode: 'openai-compatible',
      openAiCompatibleProvider: {
        apiKey: '',
        baseUrl: 'https://api.openai.com/v1',
        externalDataNoticeAccepted: true,
        name: 'OpenAI',
        providerLocation: 'external',
      },
    });

    expect(result.success).toBe(false);
  });

  it('does not expose mock as a first-run setup provider mode', () => {
    const result = ipcContracts['setup:complete'].input.safeParse({
      dataDirectoryConfirmed: true,
      locale: 'ru',
      providerMode: 'mock',
    });

    expect(result.success).toBe(false);
  });

  it('validates extended health capability status', () => {
    expect(
      ipcContracts['health:get'].output.parse({
        overall: 'warning',
        database: {
          status: 'ok',
        },
        qdrant: {
          status: 'ok',
        },
        fileVault: {
          status: 'ok',
        },
        providers: {
          configured: false,
          count: 0,
          enabledCount: 0,
        },
        models: {
          chatConfigured: false,
          chatCount: 0,
        },
        embeddings: {
          configured: false,
          count: 0,
        },
        vision: {
          available: false,
          count: 0,
        },
        backgroundJobs: {
          active: 0,
        },
      }),
    ).toMatchObject({
      overall: 'warning',
      database: { status: 'ok' },
      qdrant: { status: 'ok' },
      fileVault: { status: 'ok' },
      providers: { configured: false },
      models: { chatConfigured: false },
    });
  });

  it('rejects sensitive details from public health status', () => {
    const result = ipcContracts['health:get'].output.safeParse({
      overall: 'ok',
      database: {
        status: 'ok',
        path: 'postgres://127.0.0.1:17001/infinity_chat',
      },
      qdrant: {
        status: 'ok',
        url: 'http://127.0.0.1:17002',
      },
      fileVault: {
        status: 'ok',
        url: 'http://127.0.0.1:17003',
        tokenConfigured: true,
        token: 'secret-token',
      },
      providers: {
        configured: true,
        count: 1,
        enabledCount: 1,
      },
      models: {
        chatConfigured: true,
        chatCount: 1,
      },
      embeddings: {
        configured: false,
        count: 0,
      },
      vision: {
        available: false,
        count: 0,
      },
      backgroundJobs: {
        active: 0,
      },
    });

    expect(result.success).toBe(false);
  });

  it('validates project creation payloads', () => {
    const payload = {
      title: 'Local Chat',
      type: 'chat',
      tags: ['local-first'],
    } satisfies IpcRequest<'projects:create'>;

    expect(ipcContracts['projects:create'].input.parse(payload)).toEqual({
      language: 'ru',
      nsfw: false,
      tags: ['local-first'],
      title: 'Local Chat',
      type: 'chat',
    });
  });

  it('validates story project creation payloads with draft-first defaults', () => {
    const storyContract = ipcContracts['projects:createStory' as keyof typeof ipcContracts];
    const payload = {
      title: 'Тихий город',
      tags: ['slice'],
    };

    expect(isIpcChannel('projects:createStory')).toBe(true);
    expect(storyContract.input.parse(payload)).toEqual({
      language: 'ru',
      nsfw: false,
      tags: ['slice'],
      title: 'Тихий город',
    });
    expect(storyContract.input.safeParse({ title: 'Без завязки' }).success).toBe(true);
  });

  it('validates story project creation results without an automatic scene', () => {
    const timestamp = '2026-05-18T10:00:00.000Z';

    expect(
      ipcContracts['projects:createStory'].output.parse({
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
          createdAt: timestamp,
          updatedAt: timestamp,
          lastOpenedAt: null,
          storySetup: {
            setupPhase: 'template-pending',
            templateId: null,
            draftMarkdown: '',
          },
        },
      }),
    ).toMatchObject({
      project: {
        id: 'story-project-1',
        storySetup: {
          setupPhase: 'template-pending',
          templateId: null,
        },
        type: 'interactive-story',
      },
    });
  });

  it('validates story template selection contracts', () => {
    const timestamp = '2026-05-18T10:00:00.000Z';

    expect(isIpcChannel('projects:selectStoryTemplate')).toBe(true);
    expect(
      ipcContracts['projects:selectStoryTemplate'].input.parse({
        projectId: 'story-project-1',
        templateId: 'slice-of-life',
      }),
    ).toEqual({
      projectId: 'story-project-1',
      templateId: 'slice-of-life',
    });
    expect(
      ipcContracts['projects:selectStoryTemplate'].output.parse({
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
        createdAt: timestamp,
        updatedAt: timestamp,
        lastOpenedAt: null,
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '',
        },
      }),
    ).toMatchObject({
      storySetup: {
        setupPhase: 'drafting',
        templateId: 'slice-of-life',
      },
    });
  });

  it('validates story draft update contracts', () => {
    const timestamp = '2026-05-18T10:00:00.000Z';

    expect(isIpcChannel('projects:updateStoryDraft')).toBe(true);
    expect(
      ipcContracts['projects:updateStoryDraft'].input.parse({
        projectId: 'story-project-1',
        draftMarkdown: '# Завязка',
      }),
    ).toEqual({
      projectId: 'story-project-1',
      draftMarkdown: '# Завязка',
    });
    // Ф8: опциональный copilotTrustMode — присутствует в parsed-выходе только если был на входе.
    expect(
      ipcContracts['projects:updateStoryDraft'].input.parse({
        projectId: 'story-project-1',
        draftMarkdown: '# Завязка',
        copilotTrustMode: true,
      }),
    ).toEqual({
      projectId: 'story-project-1',
      draftMarkdown: '# Завязка',
      copilotTrustMode: true,
    });
    expect(
      ipcContracts['projects:updateStoryDraft'].output.parse({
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
        createdAt: timestamp,
        updatedAt: timestamp,
        lastOpenedAt: null,
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '# Завязка',
        },
      }),
    ).toMatchObject({
      storySetup: {
        draftMarkdown: '# Завязка',
        setupPhase: 'drafting',
      },
    });
    expect(
      ipcContracts['projects:updateStoryDraft'].input.safeParse({
        projectId: 'story-project-1',
        draftMarkdown: 'x'.repeat(200001),
      }).success,
    ).toBe(false);
  });

  it('validates story parameter update contracts', () => {
    const timestamp = '2026-05-18T10:00:00.000Z';
    const parameters = {
      agencyMode: 'hybrid',
      detailLevel: 'balanced',
      genreDynamics: {
        baseline: 'Подростковая повседневная проза с тёплой и ироничной подачей.',
        deescalationTriggers: 'примирение; честный разговор; отказ от мести',
        escalationTriggers: 'месть; нарушение деревенского табу; сознательное копание в тайне',
        latentLayer: 'древняя деревенская мистика присутствует фоном и не доминирует заранее',
        narratorRule: 'Не нагнетать хоррор без сюжетного триггера в текущей сцене.',
        upperBound: 'психологический мистический хоррор только при тяжёлой эскалации',
      },
      genres: ['Слайс-оф-лайф', 'Драма'],
      notes: 'Держать семейный конфликт без жесткого давления.',
      pace: 'Размеренный',
      perspective: 'third-person-limited',
      rating: 'teen',
      toneTags: ['Тёплый', 'Тревожный'],
    } satisfies IpcRequest<'projects:updateStoryParameters'>['parameters'];

    expect(isIpcChannel('projects:updateStoryParameters')).toBe(true);
    expect(
      ipcContracts['projects:updateStoryParameters'].input.parse({
        projectId: 'story-project-1',
        parameters,
      }),
    ).toEqual({
      projectId: 'story-project-1',
      parameters,
    });
    expect(
      ipcContracts['projects:updateStoryParameters'].output.parse({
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
        createdAt: timestamp,
        updatedAt: timestamp,
        lastOpenedAt: null,
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '# Завязка',
          parameters,
        },
      }),
    ).toMatchObject({
      storySetup: {
        parameters,
        setupPhase: 'drafting',
      },
    });
    expect(
      ipcContracts['projects:updateStoryParameters'].input.safeParse({
        projectId: 'story-project-1',
        parameters: {
          ...parameters,
          genres: [],
        },
      }).success,
    ).toBe(false);

    expect(
      ipcContracts['projects:updateStoryParameters'].input.parse({
        projectId: 'story-project-1',
        parameters: {
          agencyMode: 'hybrid',
          detailLevel: 'balanced',
          genreDynamics: {
            narratorRule: 'Не нагнетать хоррор без сюжетного триггера в текущей сцене.',
          },
          genres: ['slice-of-life', 'family-drama'],
          notes: '',
          pace: 'slow',
          perspective: 'third-person-limited',
          rating: 'teen',
          toneTags: ['warm', 'tense-undertone'],
        },
      }),
    ).toMatchObject({
      parameters: {
        genreDynamics: expect.objectContaining({
          narratorRule: 'Не нагнетать хоррор без сюжетного триггера в текущей сцене.',
        }),
        genres: ['Слайс-оф-лайф', 'Драма'],
        pace: 'Медленный',
        toneTags: ['Тёплый', 'Тревожный'],
      },
    });
  });

  it('validates story scene creation and preparation contracts', () => {
    expect(isIpcChannel('storyScenes:create')).toBe(true);
    expect(isIpcChannel('storyScenes:updatePreparation')).toBe(true);
    expect(isIpcChannel('storyScenes:confirmPreparation')).toBe(true);
    expect(isIpcChannel('storyScenes:resetGenerated')).toBe(true);
    expect(isIpcChannel('storyScenes:complete')).toBe(true);
    expect(isIpcChannel('storyScenes:getCompletionReview')).toBe(true);
    expect(isIpcChannel('storyScenes:applyCompletionReview')).toBe(true);
    expect(isIpcChannel('storyScenes:regenerateCompletionSummary')).toBe(true);
    expect(isIpcChannel('storyScenes:regenerateCompletionMemoryReflection')).toBe(true);

    expect(
      ipcContracts['storyScenes:create'].input.parse({
        projectId: 'story-project-1',
      }),
    ).toEqual({
      projectId: 'story-project-1',
      title: 'Сцена',
    });

    expect(
      ipcContracts['storyScenes:updatePreparation'].input.parse({
        sessionId: 'scene-1',
        preparation: {
          location: '  Кухня общежития  ',
          participants: ['  hero  ', '', 'npc-1', 'hero'],
          actors: [
            {
              entityId: ' hero ',
              controller: 'player',
              roleLabel: '  Главная героиня  ',
              instructions: '  Игрок действует через нее.  ',
            },
            {
              entityId: ' npc-1 ',
              controller: 'ai-personal',
            },
            {
              entityId: 'hero',
              controller: 'ai-personal',
            },
          ],
          openingSituation: '  Завтрак идет не по плану.  ',
          possibleDevelopments: ['  спор  ', '', 'новость'],
          softLengthTarget: {
            unit: 'words',
            value: 900,
            note: '  короткая сцена  ',
          },
          references: {
            fileIds: [' file-1 ', 'file-1', ''],
            memoryItemIds: ['memory-1', ' memory-1 '],
            storyEntityIds: ['hero', 'npc-1', 'hero'],
            storyEventIds: ['event-1', ''],
          },
        },
      }),
    ).toEqual({
      sessionId: 'scene-1',
      preparation: {
        confirmed: false,
        confirmedAt: null,
        location: 'Кухня общежития',
        participants: ['hero', 'npc-1'],
        actors: [
          {
            entityId: 'hero',
            controller: 'player',
            roleLabel: 'Главная героиня',
            instructions: 'Игрок действует через нее.',
            goals: [],
            conditions: [],
          },
          {
            entityId: 'npc-1',
            controller: 'ai-personal',
            roleLabel: '',
            instructions: '',
            goals: [],
            conditions: [],
          },
        ],
        openingSituation: 'Завтрак идет не по плану.',
        possibleDevelopments: ['спор', 'новость'],
        sceneDirection: {
          tempo: 'auto',
          toneTags: [],
          notes: '',
          maxReactors: 3,
        },
        softLengthTarget: {
          unit: 'words',
          value: 900,
          note: 'короткая сцена',
        },
        ...defaultStoryScenePlayerRole,
        references: {
          fileIds: ['file-1'],
          memoryItemIds: ['memory-1'],
          storyEntityIds: ['hero', 'npc-1'],
          storyEventIds: ['event-1'],
        },
      },
    });
    const normalizedPreparationUpdate = ipcContracts['storyScenes:updatePreparation'].input.parse({
      sessionId: 'scene-1',
      preparation: {
        location: 'Кухня',
        participants: ['hero'],
        openingSituation: 'Чайник свистит.',
      },
    });

    expect(
      ipcContracts['storyScenes:updatePreparation'].input.parse(normalizedPreparationUpdate),
    ).toEqual(normalizedPreparationUpdate);

    expect(
      ipcContracts['storyScenes:confirmPreparation'].input.parse({
        sessionId: 'scene-1',
      }),
    ).toEqual({
      sessionId: 'scene-1',
    });

    expect(
      ipcContracts['storyScenes:complete'].input.parse({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      }),
    ).toEqual({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(
      ipcContracts['storyScenes:getCompletionReview'].input.parse({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      }),
    ).toEqual({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
  });

  it('validates story scene completion review packets and apply payloads', () => {
    const sessionDto = {
      id: 'scene-1',
      projectId: 'story-project-1',
      title: 'Утро на кухне',
      status: 'active',
      settings: {
        story: {
          sessionKind: 'scene',
          phase: 'completed',
          preparationRequired: false,
        },
      },
      storyTimeOrdinal: null,
      storyTimeLabel: null,
      createdAt: '2026-05-25T10:00:00.000Z',
      updatedAt: '2026-05-25T10:00:00.000Z',
      lastMessageAt: null,
    };
    const review = {
      version: 1,
      id: 'review-1',
      status: 'pending',
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      createdAt: '2026-05-25T10:00:00.000Z',
      updatedAt: '2026-05-25T10:00:00.000Z',
      completedAt: '2026-05-25T10:00:00.000Z',
      source: {
        lastMessageId: 'assistant-1',
        stateSnapshotId: 'snapshot-1',
        summaryId: null,
      },
      sceneSummary: {
        text: 'Анна и герой договорились поговорить позже.',
        decision: 'approved',
      },
      memoryPromotions: [
        {
          id: 'memory-proposal-1',
          source: 'session-memory',
          sourceMemoryItemId: 'memory-session-1',
          content: 'Анна доверяет герою чуть больше.',
          type: 'project-state',
          priority: 1,
          pinned: false,
          confidence: 0.8,
          subject: {
            kind: 'character',
            entityId: 'character-anna',
            label: 'Анна',
            refSlug: 'CH_ANNA_1',
          },
          decision: 'approved',
        },
      ],
      canonEvents: [
        {
          id: 'canon-proposal-1',
          sourceEventId: 'event-session-1',
          summary: 'Анна оставила герою записку.',
          storyTime: 'утро',
          sceneKey: 'Утро на кухне',
          entityLinks: [{ entityId: 'character-anna', role: 'participant' }],
          decision: 'approved',
        },
      ],
      patchNotes: [
        {
          id: 'patch-note-1',
          summary: 'Уточнить в лоре, что записка была написана заранее.',
          decision: 'rejected',
        },
      ],
      applied: {
        memoryItemIds: [],
        storyEventIds: [],
      },
    };
    const memoryReflection = {
      id: 'reflection-1',
      subject: {
        kind: 'character',
        entityId: 'character-alina',
        label: 'Алина',
        refSlug: 'CH_SESTRA_1',
      },
      topic: 'планы в деревне',
      relation: 'evolution',
      action: 'merge',
      existingMemory: [
        {
          id: 'old-memory',
          content: 'Алина планирует читать в саду.',
          type: 'note',
          subject: {
            kind: 'character',
            entityId: 'character-alina',
            label: 'Алина',
            refSlug: 'CH_SESTRA_1',
          },
          selectedForSupersede: true,
        },
      ],
      candidatePromotionIds: ['promotion-new'],
      result: {
        content:
          'Алина изначально ехала читать в саду, но теперь готова попробовать речку и лес без принуждения к алкоголю.',
        type: 'note',
        priority: 0,
        pinned: false,
        confidence: 0.8,
      },
      decision: 'approved',
      supersededMemoryItemIds: [],
    };
    const reviewWithReflection = {
      ...review,
      memoryReflections: [memoryReflection],
    };

    expect(
      ipcContracts['storyScenes:complete'].output.parse({ session: sessionDto, review }),
    ).toMatchObject({
      review: {
        id: 'review-1',
        memoryPromotions: [expect.objectContaining({ type: 'project-state' })],
      },
    });
    expect(
      ipcContracts['storyScenes:complete'].output.parse({
        session: sessionDto,
        review: reviewWithReflection,
      }),
    ).toMatchObject({
      review: {
        id: 'review-1',
        memoryReflections: [expect.objectContaining({ relation: 'evolution' })],
      },
    });
    expect(ipcContracts['storyScenes:getCompletionReview'].output.parse(review)).toEqual({
      ...review,
      applied: { ...review.applied, storyEntityIds: [], storyRelationIds: [] },
      canonFacts: [],
      memoryReflections: [],
      storylineUpdates: [],
      relationChanges: [],
      attributeChanges: [],
      beliefChanges: [],
      phantomChanges: [],
      codexExtractionIssues: [],
    });
    expect(
      ipcContracts['storyScenes:getCompletionReview'].output.parse(reviewWithReflection),
    ).toMatchObject({
      memoryReflections: [
        expect.objectContaining({
          id: 'reflection-1',
          existingMemory: [expect.objectContaining({ selectedForSupersede: true })],
        }),
      ],
    });
    expect(ipcContracts['storyScenes:getCompletionReview'].output.parse(null)).toBeNull();
    expect(
      ipcContracts['storyScenes:resetGenerated'].input.parse({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      }),
    ).toEqual({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    expect(ipcContracts['storyScenes:resetGenerated'].output.parse(sessionDto)).toEqual(sessionDto);

    expect(
      ipcContracts['storyScenes:applyCompletionReview'].input.parse({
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
            priority: 2,
            pinned: true,
          },
        ],
        canonEvents: [
          {
            id: 'canon-proposal-1',
            decision: 'approved',
            summary: 'Анна оставила герою записку.',
            storyTime: 'утро',
            entityLinks: [{ entityId: 'character-anna', role: 'participant' }],
          },
        ],
        patchNotes: [{ id: 'patch-note-1', decision: 'rejected' }],
      }),
    ).toMatchObject({
      reviewId: 'review-1',
      memoryPromotions: [expect.objectContaining({ pinned: true })],
    });
    expect(
      ipcContracts['storyScenes:applyCompletionReview'].input.parse({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        memoryReflections: [
          {
            id: 'reflection-1',
            decision: 'approved',
            action: 'merge',
            existingMemory: memoryReflection.existingMemory,
            result: memoryReflection.result,
          },
        ],
      }),
    ).toMatchObject({
      reviewId: 'review-1',
      memoryReflections: [
        expect.objectContaining({
          id: 'reflection-1',
          action: 'merge',
        }),
      ],
    });
    expect(
      ipcContracts['storyScenes:applyCompletionReviewStep'].input.parse({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        step: 'memory-reflections',
        memoryReflections: [
          {
            id: 'reflection-1',
            decision: 'approved',
            action: 'merge',
            existingMemory: memoryReflection.existingMemory,
            result: memoryReflection.result,
          },
        ],
      }),
    ).toMatchObject({
      step: 'memory-reflections',
      memoryReflections: [expect.objectContaining({ id: 'reflection-1' })],
    });
    expect(
      ipcContracts['storyScenes:regenerateCompletionSummary'].input.parse({
        projectId: ' story-project-1 ',
        sessionId: ' scene-1 ',
        reviewId: ' review-1 ',
        instructions: '  Сожми до двух предложений.  ',
      }),
    ).toEqual({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      instructions: 'Сожми до двух предложений.',
    });
    expect(
      ipcContracts['storyScenes:regenerateCompletionMemoryReflection'].input.parse({
        projectId: ' story-project-1 ',
        sessionId: ' scene-1 ',
        reviewId: ' review-1 ',
        reflectionId: ' reflection-1 ',
        instructions: '  Объедини мягче и без технических деталей.  ',
      }),
    ).toEqual({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      reflectionId: 'reflection-1',
      instructions: 'Объедини мягче и без технических деталей.',
    });
    expect(
      ipcContracts['storyScenes:regenerateCompletionMemoryReflection'].input.safeParse({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        reflectionId: 'reflection-1',
        instructions: 'x'.repeat(2001),
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['storyScenes:regenerateCompletionSummary'].output.parse({
        session: sessionDto,
        review,
        promotedMemory: [],
        approvedCanonEvents: [],
      }),
    ).toMatchObject({
      review: { id: 'review-1' },
      promotedMemory: [],
      approvedCanonEvents: [],
    });
    expect(
      ipcContracts['storyScenes:regenerateCompletionMemoryReflection'].output.parse({
        session: sessionDto,
        review: reviewWithReflection,
        promotedMemory: [],
        approvedCanonEvents: [],
      }),
    ).toMatchObject({
      review: { id: 'review-1' },
      promotedMemory: [],
      approvedCanonEvents: [],
    });
  });

  it('rejects renderer-controlled story scene completion lifecycle fields', () => {
    expect(
      ipcContracts['storyScenes:applyCompletionReview'].input.safeParse({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        status: 'applied',
        appliedAt: '2026-05-25T10:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      ipcContracts['storyScenes:applyCompletionReview'].input.safeParse({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        memoryPromotions: [
          { id: 'proposal-1', decision: 'approved', content: 'A', type: 'note' },
          { id: 'proposal-1', decision: 'rejected' },
        ],
      }).success,
    ).toBe(false);

    const duplicateReflectionStep = ipcContracts[
      'storyScenes:applyCompletionReviewStep'
    ].input.safeParse({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      step: 'memory-reflections',
      memoryReflections: [
        { id: 'reflection-1', decision: 'approved' },
        { id: 'reflection-1', decision: 'rejected' },
      ],
    });

    expect(duplicateReflectionStep.success).toBe(false);
    if (!duplicateReflectionStep.success) {
      expect(duplicateReflectionStep.error.issues).toEqual([
        expect.objectContaining({
          message: 'Duplicate completion review item id: reflection-1.',
          path: ['memoryReflections'],
        }),
      ]);
    }
  });

  it('validates story canvas layout update contracts', () => {
    const timestamp = '2026-05-18T10:00:00.000Z';
    const canvasLayout = {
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
    } satisfies IpcRequest<'projects:updateStoryCanvasLayout'>['canvasLayout'];

    expect(isIpcChannel('projects:updateStoryCanvasLayout')).toBe(true);
    expect(
      ipcContracts['projects:updateStoryCanvasLayout'].input.parse({
        projectId: 'story-project-1',
        canvasLayout,
      }),
    ).toEqual({
      projectId: 'story-project-1',
      canvasLayout,
    });
    expect(
      ipcContracts['projects:updateStoryCanvasLayout'].output.parse({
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
        createdAt: timestamp,
        updatedAt: timestamp,
        lastOpenedAt: null,
        storySetup: {
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
          draftMarkdown: '# Завязка',
          canvasLayout,
        },
      }),
    ).toMatchObject({
      storySetup: {
        canvasLayout,
        setupPhase: 'drafting',
      },
    });
    expect(
      ipcContracts['projects:updateStoryCanvasLayout'].input.safeParse({
        projectId: 'story-project-1',
        canvasLayout: {
          version: 1,
          groups: [{ id: 'characters-zone', position: { x: Number.NaN, y: 1 } }],
          nodes: [],
        },
      }).success,
    ).toBe(false);
  });

  it('rejects confirmed story scene preparation with blank required fields', () => {
    const result = ipcContracts['storyScenes:updatePreparation'].input.safeParse({
      sessionId: 'scene-1',
      preparation: {
        confirmed: true,
        location: '   ',
        participants: ['   '],
        openingSituation: '',
      },
    });

    expect(result.success).toBe(false);
  });

  it('rejects renderer-controlled story scene confirmation lifecycle fields', () => {
    expect(
      ipcContracts['storyScenes:create'].input.safeParse({
        projectId: 'story-project-1',
        preparation: {
          confirmed: true,
          confirmedAt: '2026-05-24T10:00:00.000Z',
          location: 'Кухня',
          participants: ['hero'],
          openingSituation: 'Чайник свистит.',
        },
      }).success,
    ).toBe(false);

    expect(
      ipcContracts['storyScenes:updatePreparation'].input.safeParse({
        sessionId: 'scene-1',
        preparation: {
          confirmed: true,
          location: 'Кухня',
          participants: ['hero'],
          openingSituation: 'Чайник свистит.',
        },
      }).success,
    ).toBe(false);
  });

  it('rejects over-limit story scene preparation text and arrays', () => {
    expect(
      ipcContracts['storyScenes:updatePreparation'].input.safeParse({
        sessionId: 'scene-1',
        preparation: {
          location: 'x'.repeat(501),
          participants: ['hero'],
          openingSituation: 'Чайник свистит.',
        },
      }).success,
    ).toBe(false);

    expect(
      ipcContracts['storyScenes:updatePreparation'].input.safeParse({
        sessionId: 'scene-1',
        preparation: {
          location: 'Кухня',
          participants: Array.from({ length: 51 }, (_, index) => `participant-${index}`),
          openingSituation: 'Чайник свистит.',
        },
      }).success,
    ).toBe(false);
  });

  it('rejects negative or fractional story scene soft length targets', () => {
    const basePreparation = {
      location: 'Кухня',
      participants: ['hero'],
      openingSituation: 'Чайник свистит.',
    };

    expect(
      ipcContracts['storyScenes:updatePreparation'].input.safeParse({
        sessionId: 'scene-1',
        preparation: {
          ...basePreparation,
          softLengthTarget: {
            unit: 'turns',
            value: -1,
            note: '',
          },
        },
      }).success,
    ).toBe(false);

    expect(
      ipcContracts['storyScenes:updatePreparation'].input.safeParse({
        sessionId: 'scene-1',
        preparation: {
          ...basePreparation,
          softLengthTarget: {
            unit: 'words',
            value: 12.5,
            note: '',
          },
        },
      }).success,
    ).toBe(false);
  });

  it('validates project and session lifecycle contracts', () => {
    const timestamp = '2026-05-21T10:00:00.000Z';

    expect(isIpcChannel('projects:updateDetails')).toBe(true);
    expect(isIpcChannel('projects:delete')).toBe(true);
    expect(isIpcChannel('sessions:update')).toBe(true);
    expect(isIpcChannel('sessions:delete')).toBe(true);

    expect(ipcContracts['projects:list'].input.parse(undefined)).toEqual({
      includeArchived: false,
    });
    expect(ipcContracts['projects:list'].input.parse({ includeArchived: true })).toEqual({
      includeArchived: true,
    });
    expect(
      ipcContracts['projects:updateDetails'].input.parse({
        id: 'project-1',
        title: 'Renamed Project',
        nsfw: true,
        status: 'archived',
      }),
    ).toEqual({
      id: 'project-1',
      title: 'Renamed Project',
      nsfw: true,
      status: 'archived',
    });
    expect(
      ipcContracts['projects:updateDetails'].input.safeParse({ id: 'project-1' }).success,
    ).toBe(false);
    expect(
      ipcContracts['projects:updateDetails'].output.parse({
        id: 'project-1',
        type: 'chat',
        title: 'Renamed Project',
        language: 'ru',
        nsfw: true,
        tags: [],
        status: 'archived',
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        lastOpenedAt: null,
      }),
    ).toMatchObject({
      id: 'project-1',
      status: 'archived',
    });
    expect(ipcContracts['projects:delete'].output.parse({ id: 'project-1' })).toEqual({
      id: 'project-1',
    });
    expect(
      ipcContracts['sessions:update'].input.parse({
        id: 'session-1',
        title: 'Renamed Session',
        status: 'archived',
      }),
    ).toEqual({
      id: 'session-1',
      title: 'Renamed Session',
      status: 'archived',
    });
    expect(
      ipcContracts['sessions:update'].input.parse({
        id: 'session-1',
        settings: {
          prompts: {
            systemPrompt: 'Сессионная инструкция.',
          },
        },
      }),
    ).toEqual({
      id: 'session-1',
      settings: {
        prompts: {
          systemPrompt: 'Сессионная инструкция.',
        },
      },
    });
    expect(
      ipcContracts['sessions:update'].input.parse({
        id: 'session-1',
        settings: {
          model: {
            chatModelId: 'chat-model-1',
          },
        },
      }),
    ).toEqual({
      id: 'session-1',
      settings: {
        model: {
          chatModelId: 'chat-model-1',
        },
      },
    });
    expect(
      ipcContracts['sessions:update'].input.parse({
        id: 'session-1',
        settings: {
          model: {
            chatModelId: null,
          },
        },
      }),
    ).toEqual({
      id: 'session-1',
      settings: {
        model: {
          chatModelId: null,
        },
      },
    });
    expect(
      ipcContracts['sessions:update'].input.safeParse({
        id: 'session-1',
        settings: {},
      }).success,
    ).toBe(false);
    // Story Hub layer extraction stores the whole draft (до 200000 символов) в системном промпте
    // сессии — поэтому длинный промпт обязан проходить валидацию sessions:update.
    expect(
      ipcContracts['sessions:update'].input.safeParse({
        id: 'session-1',
        settings: {
          prompts: {
            systemPrompt: 'д'.repeat(200000),
          },
        },
      }).success,
    ).toBe(true);
    expect(
      ipcContracts['sessions:update'].input.safeParse({
        id: 'session-1',
        settings: {
          prompts: {
            systemPrompt: 'д'.repeat(262145),
          },
        },
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['sessions:delete'].output.parse({
        id: 'session-1',
        projectId: 'project-1',
      }),
    ).toEqual({
      id: 'session-1',
      projectId: 'project-1',
    });
  });

  it('defaults chat project creation payloads', () => {
    const payload = {
      title: 'Личный ассистент',
      tags: ['работа'],
      settings: {},
    } satisfies IpcRequest<'projects:createChat'>;

    expect(ipcContracts['projects:createChat'].input.parse(payload)).toEqual({
      language: 'ru',
      nsfw: false,
      settings: {
        filesEnabled: true,
        memoryEnabled: true,
      },
      tags: ['работа'],
      title: 'Личный ассистент',
    });
  });

  it('rejects empty chat project titles', () => {
    const result = ipcContracts['projects:createChat'].input.safeParse({
      title: '',
    });

    expect(result.success).toBe(false);
  });

  it('validates chat project creation results', () => {
    const timestamp = '2026-05-18T10:00:00.000Z';

    expect(
      ipcContracts['projects:createChat'].output.parse({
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
          createdAt: timestamp,
          updatedAt: timestamp,
          lastOpenedAt: null,
        },
        defaultSession: {
          id: 'session-1',
          projectId: 'project-1',
          title: 'Новый чат',
          status: 'active',
          settings: {},
          createdAt: timestamp,
          updatedAt: timestamp,
          lastMessageAt: null,
        },
      }),
    ).toMatchObject({
      project: {
        id: 'project-1',
        type: 'chat',
      },
      defaultSession: {
        id: 'session-1',
        projectId: 'project-1',
      },
    });
  });

  it('validates project configuration contracts', () => {
    const payload = {
      projectId: 'project-1',
      providerId: 'provider-1',
      chatModelId: 'chat-1',
      embeddingModelId: 'embedding-1',
      rerankerModelId: 'reranker-1',
      prompts: {
        systemPrompt: 'Отвечай кратко и проверяй факты.',
      },
      memory: {
        enabled: true,
        scopes: ['project', 'session'],
        types: ['fact', 'rule'],
        selectedMemoryIds: ['memory-1'],
      },
    } satisfies IpcRequest<'projects:updateConfiguration'>;

    expect(
      ipcContracts['projects:getConfiguration'].input.parse({ projectId: 'project-1' }),
    ).toEqual({
      projectId: 'project-1',
    });
    expect(ipcContracts['projects:updateConfiguration'].input.parse(payload)).toEqual(payload);
    expect(
      ipcContracts['projects:getConfiguration'].output.parse({
        projectId: 'project-1',
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
      }),
    ).toEqual({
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
    });
    expect(
      ipcContracts['projects:updateConfiguration'].input.safeParse({
        projectId: 'project-1',
        providerId: null,
        chatModelId: 'chat-1',
        embeddingModelId: null,
        rerankerModelId: null,
      }).success,
    ).toBe(false);
  });

  it('requires explicit external provider notice acceptance', () => {
    const rejected = ipcContracts['providers:saveOpenAiCompatible'].input.safeParse({
      apiKey: 'secret-key',
      baseUrl: 'https://api.openai.com/v1',
      externalDataNoticeAccepted: false,
      name: 'OpenAI',
      providerLocation: 'external',
    });

    expect(rejected.success).toBe(false);

    const accepted = ipcContracts['providers:saveOpenAiCompatible'].input.parse({
      apiKey: 'secret-key',
      baseUrl: 'https://api.openai.com/v1/',
      externalDataNoticeAccepted: true,
      name: 'OpenAI',
      providerLocation: 'external',
    });

    expect(accepted).toEqual({
      apiKey: 'secret-key',
      baseUrl: 'https://api.openai.com/v1',
      capabilityOverrides: {},
      enabled: true,
      externalDataNoticeAccepted: true,
      name: 'OpenAI',
      providerLocation: 'external',
      timeoutMs: 30000,
    });
  });

  it('allows local OpenAI-compatible providers without API keys or external notice', () => {
    const accepted = ipcContracts['providers:saveOpenAiCompatible'].input.parse({
      apiKey: '',
      baseUrl: '  http://127.0.0.1:1234/v1//  ',
      externalDataNoticeAccepted: false,
      name: 'LM Studio',
      providerLocation: 'local',
    });

    expect(accepted).toEqual({
      apiKey: '',
      baseUrl: 'http://127.0.0.1:1234/v1',
      capabilityOverrides: {},
      enabled: true,
      externalDataNoticeAccepted: false,
      name: 'LM Studio',
      providerLocation: 'local',
      timeoutMs: 30000,
    });
  });

  it('rejects the API key preservation sentinel when creating OpenAI-compatible providers', () => {
    const rejected = ipcContracts['providers:saveOpenAiCompatible'].input.safeParse({
      apiKey: OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
      baseUrl: 'https://api.openai.com/v1',
      externalDataNoticeAccepted: true,
      name: 'OpenAI',
      providerLocation: 'external',
    });

    expect(rejected.success).toBe(false);
  });

  it('validates OpenAI-compatible provider updates and enabled toggles', () => {
    const update = ipcContracts['providers:updateOpenAiCompatible'].input.parse({
      apiKey: OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
      baseUrl: '  https://api.openai.com/v1///  ',
      enabled: false,
      externalDataNoticeAccepted: true,
      name: 'OpenAI Updated',
      providerId: 'provider-1',
      providerLocation: 'external',
      timeoutMs: 45000,
    });

    expect(update).toEqual({
      apiKey: OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
      baseUrl: 'https://api.openai.com/v1',
      capabilityOverrides: {},
      enabled: false,
      externalDataNoticeAccepted: true,
      name: 'OpenAI Updated',
      providerId: 'provider-1',
      providerLocation: 'external',
      timeoutMs: 45000,
    });
    expect(
      ipcContracts['providers:setEnabled'].input.parse({
        enabled: false,
        providerId: 'provider-1',
      }),
    ).toEqual({
      enabled: false,
      providerId: 'provider-1',
    });
  });

  it('rejects external OpenAI-compatible provider updates without key or notice', () => {
    const result = ipcContracts['providers:updateOpenAiCompatible'].input.safeParse({
      apiKey: '',
      baseUrl: 'https://api.openai.com/v1',
      externalDataNoticeAccepted: false,
      name: 'OpenAI',
      providerId: 'provider-1',
      providerLocation: 'external',
    });

    expect(result.success).toBe(false);
  });

  it('validates OpenAI-compatible provider probe results', () => {
    const input = ipcContracts['providers:probeOpenAiCompatible'].input.parse({
      apiKey: '',
      baseUrl: '  http://127.0.0.1:1234/v1///  ',
      externalDataNoticeAccepted: false,
      name: 'LM Studio',
      providerLocation: 'local',
    });

    expect(input).toEqual(
      expect.objectContaining({
        apiKey: '',
        baseUrl: 'http://127.0.0.1:1234/v1',
        providerLocation: 'local',
        timeoutMs: 30000,
      }),
    );
    expect(
      ipcContracts['providers:probeOpenAiCompatible'].output.parse({
        chatModelCount: 1,
        modelCount: 2,
      }),
    ).toEqual({
      chatModelCount: 1,
      modelCount: 2,
    });
  });

  it('validates chat runtime stream events and send results', () => {
    const timestamp = '2026-05-18T10:00:00.000Z';

    expect(isIpcChannel('chatRuntime:rollbackToMessage')).toBe(true);
    expect(isIpcChannel('chatRuntime:regenerateAssistantMessage')).toBe(true);
    expect(isIpcChannel('chatRuntime:getContextState')).toBe(true);
    expect(
      ipcContracts['chatRuntime:sendMessage'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
        content: 'Use this file',
        contextMode: 'stateless',
        referencedFileIds: ['file-1', 'file-1', 'file-2'],
        runtimeSettings: {
          providerId: 'provider-1',
          chatModelId: 'model-1',
          temperature: 0.35,
          topP: 0.82,
          topK: 40,
          repeatPenalty: 1.1,
          presencePenalty: 0.1,
          frequencyPenalty: 0.2,
          maxTokens: 4096,
          reasoningEffort: 'high',
        },
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
      content: 'Use this file',
      contextMode: 'stateless',
      referencedFileIds: ['file-1', 'file-1', 'file-2'],
      runtimeSettings: {
        providerId: 'provider-1',
        chatModelId: 'model-1',
        temperature: 0.35,
        topP: 0.82,
        topK: 40,
        repeatPenalty: 1.1,
        presencePenalty: 0.1,
        frequencyPenalty: 0.2,
        maxTokens: 4096,
        reasoningEffort: 'high',
      },
    });
    expect(
      ipcContracts['chatRuntime:sendMessage'].input.safeParse({
        projectId: 'project-1',
        sessionId: 'session-1',
        content: 'Bad runtime settings',
        runtimeSettings: {
          providerId: 'provider-1',
          chatModelId: 'model-1',
          topK: 0,
        },
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['chatRuntime:sendMessage'].input.safeParse({
        projectId: 'project-1',
        sessionId: 'session-1',
        content: 'Bad context mode',
        contextMode: 'memory-palace',
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['chatRuntime:sendMessage'].input.safeParse({
        projectId: 'project-1',
        sessionId: 'session-1',
        content: 'Too many files',
        referencedFileIds: Array.from({ length: 21 }, (_, index) => `file-${index}`),
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['chatRuntime:rollbackToMessage'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
        targetUserMessageId: 'message-user-1',
        content: 'Обновленный вопрос',
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
      targetUserMessageId: 'message-user-1',
      content: 'Обновленный вопрос',
    });
    expect(
      ipcContracts['chatRuntime:regenerateAssistantMessage'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'message-assistant-1',
        instructions: '  Сделай мягче  ',
        runtimeSettings: {
          providerId: 'provider-1',
          chatModelId: 'model-1',
          temperature: 0.4,
          topP: 0.9,
        },
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-assistant-1',
      instructions: 'Сделай мягче',
      runtimeSettings: {
        providerId: 'provider-1',
        chatModelId: 'model-1',
        temperature: 0.4,
        topP: 0.9,
      },
    });
    expect(
      ipcContracts['chatRuntime:getContextState'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
    });

    expect(
      chatStreamEventSchema.parse({
        type: 'delta',
        runId: 'run-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'message-2',
        delta: 'Привет',
        content: 'Привет',
      }),
    ).toEqual({
      type: 'delta',
      runId: 'run-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-2',
      delta: 'Привет',
      content: 'Привет',
    });

    expect(
      ipcContracts['chatRuntime:sendMessage'].output.parse({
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
          createdAt: timestamp,
          updatedAt: timestamp,
        },
        assistantMessage: {
          id: 'message-2',
          projectId: 'project-1',
          sessionId: 'session-1',
          orderIndex: 1,
          role: 'assistant',
          status: 'complete',
          content: 'Mock ответ: Привет',
          metadata: { providerKind: 'mock' },
          tokenCount: null,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      }),
    ).toMatchObject({ runId: 'run-1' });

    expect(
      ipcContracts['chatRuntime:getContextState'].output.parse({
        model: {
          id: 'model-1',
          displayName: 'Local Chat',
          providerModelId: 'local-chat',
          source: 'session',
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
          profile: {
            kind: 'estimated',
          },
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
            tokenCountBefore: 80,
            tokenCountAfter: 64,
            budget: 1950,
            source: 'estimatedFallback',
            included: true,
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
              id: 'systemPrompt',
              label: 'System prompt',
              tokenEstimate: 64,
              tokenCountBefore: 64,
              tokenCountAfter: 64,
              budget: 1392,
              source: 'estimatedFallback',
              included: true,
            },
            {
              id: 'recentMessages',
              label: 'Recent messages',
              tokenEstimate: 64,
              tokenCountBefore: 80,
              tokenCountAfter: 64,
              budget: 1950,
              source: 'estimatedFallback',
              included: true,
            },
          ],
          decisions: [
            {
              segmentId: 'systemPrompt',
              action: 'include',
              reason: 'within budget',
            },
            {
              segmentId: 'recentMessages',
              action: 'trim',
              reason: 'trimmed to fit reservation',
            },
          ],
        },
        lastRun: null,
      }),
    ).toMatchObject({
      model: {
        displayName: 'Local Chat',
        source: 'session',
      },
      preview: {
        totalInputTokens: 128,
      },
      lastRun: null,
      segments: expect.arrayContaining([
        expect.objectContaining({ id: 'recentMessages', source: 'estimatedFallback' }),
        expect.objectContaining({ id: 'reservedMemory', source: 'reserved' }),
      ]),
    });

    expect(
      ipcContracts['chatRuntime:getContextState'].output.parse({
        model: {
          id: 'model-1',
          displayName: 'Local Chat',
          providerModelId: 'local-chat',
          source: 'session',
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
          source: 'exact',
          profile: {
            kind: 'hf',
            tokenizerId: 'Qwen/Qwen3-8B',
            localOnly: true,
            trustRemoteCode: false,
            chatTemplate: 'auto',
          },
          tokenizer: {
            id: 'Qwen/Qwen3-8B',
            family: 'huggingface-chat-template',
            version: '@huggingface/transformers',
          },
        },
        segments: [],
        preview: {
          totalInputTokens: 128,
          source: 'exact',
          segments: [],
          decisions: [],
        },
        lastRun: {
          totalInputTokens: 96,
          source: 'exact',
          segments: [
            {
              id: 'recentMessages',
              label: 'Recent messages',
              tokenEstimate: 48,
              tokenCountBefore: 48,
              tokenCountAfter: 48,
              budget: 1950,
              source: 'exact',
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
      }).lastRun,
    ).toMatchObject({
      totalInputTokens: 96,
      source: 'exact',
    });
  });

  it('validates story character agent contracts', () => {
    const timestamp = '2026-05-25T10:00:00.000Z';
    const agentDto = {
      id: 'agent-1',
      projectId: 'project-1',
      entityId: 'character-anna',
      refSlug: 'CH_ANNA_1',
      characterName: 'Анна',
      characterSummary: 'Соседка из квартиры напротив.',
      enabled: true,
      displayName: 'Анна',
      initiative: 'med',
      voice: 'natural',
      goals: ['понять настроение игрока'],
      boundaries: ['не раскрывать письмо'],
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const agentListItem = {
      id: 'agent-1',
      projectId: 'project-1',
      entityId: 'character-anna',
      refSlug: 'CH_ANNA_1',
      characterName: 'Анна',
      characterSummary: 'Соседка из квартиры напротив.',
      enabled: true,
      displayName: 'Анна',
      initiative: 'med',
      voice: 'natural',
      goals: ['понять настроение игрока'],
      boundaries: ['не раскрывать письмо'],
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    expect(isIpcChannel('storyCharacterAgents:list')).toBe(true);
    expect(isIpcChannel('storyCharacterAgents:update')).toBe(true);
    expect(
      ipcContracts['storyCharacterAgents:list'].input.parse({ projectId: 'project-1' }),
    ).toEqual({
      projectId: 'project-1',
    });
    expect(ipcContracts['storyCharacterAgents:list'].output.parse([agentListItem])).toEqual([
      agentListItem,
    ]);
    expect(
      ipcContracts['storyCharacterAgents:update'].input.parse({
        projectId: 'project-1',
        entityId: 'character-anna',
        config: {
          enabled: true,
          displayName: '  Анна  ',
          goals: ['  понять игрока  ', 'понять игрока'],
          boundaries: ['  не раскрывать письмо  '],
        },
      }),
    ).toEqual({
      projectId: 'project-1',
      entityId: 'character-anna',
      config: {
        enabled: true,
        displayName: 'Анна',
        initiative: 'med',
        voice: 'natural',
        goals: ['понять игрока'],
        boundaries: ['не раскрывать письмо'],
      },
    });
    expect(
      ipcContracts['storyCharacterAgents:update'].output.safeParse({
        ...agentDto,
        extraPrivatePrompt: 'should not be part of the public DTO',
      }).success,
    ).toBe(false);
  });

  it('validates story codex read/write contracts', () => {
    const timestamp = '2026-05-25T10:00:00.000Z';
    const entity = {
      id: 'entity-anna',
      projectId: 'project-1',
      kindId: 'character',
      refSlug: 'CH_ANNA_1',
      label: 'Анна из деревни',
      summary: 'Соседка из квартиры напротив.',
      visibility: 'assistant-visible',
      status: 'active',
      attributes: { name: 'Анна', voice: 'quiet' },
      attributeVisibility: {},
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const profileField = {
      id: 'field-name',
      projectId: 'project-1',
      kindId: 'character',
      key: 'name',
      label: 'Имя',
      description: 'Нарративное имя персонажа.',
      fieldType: 'short_text',
      valueFormat: 'free_text',
      storagePath: 'attributes.name',
      isSystem: true,
      isEnabled: true,
      isRequired: true,
      includeInContext: true,
      genderScope: 'all',
      defaultVisibility: 'public',
      sortOrder: 20,
      promptHint: 'Используй это имя в нарративе.',
      settings: {},
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const event = {
      id: 'event-1',
      projectId: 'project-1',
      sessionId: 'scene-1',
      sceneKey: 'kitchen',
      storyTime: 'утро',
      storyTimeOrdinal: null,
      status: 'canon',
      summary: 'Анна поставила чай на стол.',
      sourceMessageId: null,
      attributes: {},
      entityLinks: [{ eventId: 'event-1', entityId: 'entity-anna', role: 'participant' }],
      createdAt: timestamp,
    };
    const relation = {
      id: 'relation-1',
      projectId: 'project-1',
      sourceEntityId: 'entity-anna',
      targetEntityId: 'entity-player',
      relationType: 'neighbor',
      status: 'active',
      reachJson: { all: true, holders: [] },
      attributes: { tension: 'low' },
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    expect(isIpcChannel('storyCodex:listEntityKinds')).toBe(true);
    expect(isIpcChannel('storyCodex:listEntities')).toBe(true);
    expect(isIpcChannel('storyCodex:createEntity')).toBe(true);
    expect(isIpcChannel('storyCodex:updateEntity')).toBe(true);
    expect(isIpcChannel('storyCodex:archiveEntity')).toBe(true);
    expect(isIpcChannel('storyCodex:listProfileFields')).toBe(true);
    expect(isIpcChannel('storyCodex:updateProfileField')).toBe(true);
    expect(isIpcChannel('storyCodex:listEvents')).toBe(true);
    expect(isIpcChannel('storyCodex:createEvent')).toBe(true);
    expect(isIpcChannel('storyCodex:updateEvent')).toBe(true);
    expect(isIpcChannel('storyCodex:archiveEvent')).toBe(true);
    expect(isIpcChannel('storyCodex:listRelations')).toBe(true);
    expect(isIpcChannel('storyCodex:createRelation')).toBe(true);
    expect(isIpcChannel('storyCodex:updateRelation')).toBe(true);
    expect(isIpcChannel('storyCodex:archiveRelation')).toBe(true);

    expect(
      ipcContracts['storyCodex:listEntityKinds'].output.parse([
        { id: 'character', label: 'Character', createdAt: timestamp },
      ]),
    ).toEqual([{ id: 'character', label: 'Character', createdAt: timestamp }]);
    expect(ipcContracts['storyCodex:listEntities'].output.parse([entity])).toEqual([entity]);
    expect(
      ipcContracts['storyCodex:listEntities'].output.safeParse([
        {
          ...entity,
          refSlug: undefined,
        },
      ]).success,
    ).toBe(false);
    expect(ipcContracts['storyCodex:listProfileFields'].output.parse([profileField])).toEqual([
      profileField,
    ]);
    expect(ipcContracts['storyCodex:listEvents'].output.parse([event])).toEqual([event]);
    expect(ipcContracts['storyCodex:listRelations'].output.parse([relation])).toEqual([relation]);
    expect(
      ipcContracts['storyCodex:listEntities'].input.parse({
        projectId: 'project-1',
        kindId: 'character',
      }),
    ).toEqual({ projectId: 'project-1', kindId: 'character', includeArchived: false });
    expect(
      ipcContracts['storyCodex:createEntity'].input.parse({
        projectId: 'project-1',
        kindId: 'character',
        label: '  Анна из деревни  ',
        summary: '  Соседка  ',
        attributes: { name: 'Анна' },
      }),
    ).toEqual({
      projectId: 'project-1',
      kindId: 'character',
      label: 'Анна из деревни',
      summary: 'Соседка',
      visibility: 'assistant-visible',
      attributes: { name: 'Анна' },
      attributeVisibility: {},
    });
    expect(
      ipcContracts['storyCodex:listProfileFields'].input.parse({
        projectId: 'project-1',
        kindId: 'character',
      }),
    ).toEqual({
      projectId: 'project-1',
      kindId: 'character',
      includeDisabled: false,
    });
    expect(
      ipcContracts['storyCodex:createProfileField'].input.parse({
        projectId: 'project-1',
        kindId: 'character',
        key: 'pregnancy_notes',
        label: '  Беременность  ',
        fieldType: 'short_text',
        valueFormat: 'free_text',
        genderScope: 'female',
      }),
    ).toMatchObject({
      projectId: 'project-1',
      kindId: 'character',
      key: 'pregnancy_notes',
      label: 'Беременность',
      fieldType: 'short_text',
      valueFormat: 'free_text',
      genderScope: 'female',
    });
    expect(
      ipcContracts['storyCodex:updateProfileField'].input.parse({
        projectId: 'project-1',
        fieldId: 'field-name',
        label: '  Имя персонажа  ',
        fieldType: 'select',
        valueFormat: 'enum_many',
        genderScope: 'male',
        isEnabled: true,
        includeInContext: true,
        sortOrder: 30,
        promptHint: '  Используй в тексте.  ',
        settings: { options: ['герой', 'соперник'] },
      }),
    ).toMatchObject({
      projectId: 'project-1',
      fieldId: 'field-name',
      label: 'Имя персонажа',
      fieldType: 'select',
      valueFormat: 'enum_many',
      genderScope: 'male',
      includeInContext: true,
      sortOrder: 30,
      promptHint: 'Используй в тексте.',
      settings: { options: ['герой', 'соперник'] },
    });
    expect(
      ipcContracts['storyCodex:updateEntity'].input.safeParse({
        projectId: 'project-1',
        id: 'entity-1',
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['storyCodex:createEvent'].input.parse({
        projectId: 'project-1',
        summary: '  Анна поставила чай.  ',
        entityLinks: [{ entityId: 'entity-anna', role: ' participant ' }],
      }),
    ).toMatchObject({
      projectId: 'project-1',
      status: 'canon',
      summary: 'Анна поставила чай.',
      entityLinks: [{ entityId: 'entity-anna', role: 'participant' }],
    });
    expect(
      ipcContracts['storyCodex:createRelation'].input.parse({
        projectId: 'project-1',
        sourceEntityId: 'entity-anna',
        targetEntityId: 'entity-player',
        relationType: '  neighbor  ',
      }),
    ).toEqual({
      projectId: 'project-1',
      sourceEntityId: 'entity-anna',
      targetEntityId: 'entity-player',
      relationType: 'neighbor',
      reachJson: { all: true, holders: [] },
      attributes: {},
    });
    expect(
      ipcContracts['storyCodex:createRelation'].input.safeParse({
        projectId: 'project-1',
        sourceEntityId: 'entity-anna',
        targetEntityId: 'entity-player',
        relationType: '',
      }).success,
    ).toBe(false);
  });

  it('validates story runtime turn and generated choice contracts', () => {
    const timestamp = '2026-05-18T10:00:00.000Z';
    const sendResult = {
      runId: 'run-1',
      userMessage: {
        id: 'message-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        orderIndex: 0,
        role: 'user',
        status: 'complete',
        content: 'Открыть дверь',
        metadata: {},
        tokenCount: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      assistantMessage: {
        id: 'message-2',
        projectId: 'project-1',
        sessionId: 'session-1',
        orderIndex: 1,
        role: 'assistant',
        status: 'complete',
        content: 'Дверь скрипит.',
        metadata: { providerKind: 'mock' },
        tokenCount: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    };
    const choicesResult = {
      assistantMessage: {
        id: 'message-2',
        projectId: 'project-1',
        sessionId: 'session-1',
        orderIndex: 1,
        role: 'assistant',
        status: 'complete',
        content: 'Дверь скрипит.',
        metadata: {
          story: {
            choices: {
              choices: [
                {
                  id: 'choice-1',
                  label: 'Постучать',
                  actionText: 'Я тихо стучу в дверь.',
                  tags: ['careful'],
                  risk: null,
                  tone: 'quiet',
                  mechanicHooks: { trust: 1 },
                  rationale: 'Мягкое действие для бытовой сцены.',
                  createdAt: timestamp,
                },
              ],
              generatedAt: timestamp,
              rawText: '{"choices":[]}',
              sourceAssistantMessageId: 'message-2',
              stateSnapshotId: null,
            },
          },
        },
        tokenCount: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      choices: [
        {
          id: 'choice-1',
          label: 'Постучать',
          actionText: 'Я тихо стучу в дверь.',
          tags: ['careful'],
          risk: null,
          tone: 'quiet',
          mechanicHooks: { trust: 1 },
          rationale: 'Мягкое действие для бытовой сцены.',
          createdAt: timestamp,
        },
      ],
    };
    const contextState = {
      model: {
        id: 'model-1',
        displayName: 'Local Chat',
        providerModelId: 'local-chat',
        source: 'session',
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
        profile: {
          kind: 'estimated',
        },
        tokenizer: {
          id: 'estimateMessageTokens',
          family: 'rough-char-div-4-plus-role-overhead',
          version: 1,
        },
      },
      segments: [],
      preview: {
        totalInputTokens: 128,
        source: 'estimatedFallback',
        segments: [
          {
            id: 'storyCanon',
            label: 'Story canon',
            tokenEstimate: 32,
            tokenCountBefore: 48,
            tokenCountAfter: 32,
            budget: 64,
            source: 'estimatedFallback',
            included: true,
          },
        ],
        decisions: [
          {
            segmentId: 'storyCanon',
            action: 'trim',
            reason: 'trimmed to fit reservation',
          },
        ],
      },
      lastRun: null,
    };
    const streamEvent = {
      type: 'delta',
      runId: 'run-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-2',
      delta: 'Дверь',
      content: 'Дверь',
    };

    expect(isIpcChannel('storyRuntime:sendTurn')).toBe(true);
    expect(isIpcChannel('storyRuntime:generateChoices')).toBe(true);
    expect(isIpcChannel('storyRuntime:rollbackToMessage')).toBe(true);
    expect(isIpcChannel('storyRuntime:regenerateAssistantMessage')).toBe(true);
    expect(isIpcChannel('storyRuntime:getContextState')).toBe(true);
    expect(isIpcChannel('storyRuntime:listPendingSubjectiveProposals')).toBe(true);
    expect(isIpcChannel('storyRuntime:approveSubjectiveProposal')).toBe(true);
    expect(isIpcChannel('storyRuntime:rejectSubjectiveProposal')).toBe(true);
    expect(isIpcChannel('storyRuntime:applySubjectiveProposal')).toBe(true);

    expect(
      ipcContracts['storyRuntime:sendTurn'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
        content: 'Открыть дверь',
        selectedChoiceId: 'choice-1',
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
      content: 'Открыть дверь',
      selectedChoiceId: 'choice-1',
    });
    expect(ipcContracts['storyRuntime:sendTurn'].output.parse(sendResult)).toEqual(sendResult);

    expect(isIpcChannel('storyRuntime:playTurnSync')).toBe(true);
    expect(
      ipcContracts['storyRuntime:playTurnSync'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
        content: 'Открыть дверь',
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
      content: 'Открыть дверь',
    });
    expect(
      ipcContracts['storyRuntime:playTurnSync'].output.parse({ result: sendResult, trace: null }),
    ).toEqual({ result: sendResult, trace: null });
    expect(
      ipcContracts['storyRuntime:playTurnSync'].output.parse({
        result: sendResult,
        trace: {
          id: 'trace-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          assistantMessageId: 'message-2',
          runId: 'run-1',
          createdAt: timestamp,
          graph: {
            version: 1,
            runId: 'run-1',
            projectId: 'project-1',
            sessionId: 'session-1',
            assistantMessageId: 'message-2',
            createdAt: timestamp,
            nodes: [],
            edges: [],
          },
        },
      }),
    ).toMatchObject({ result: sendResult, trace: { assistantMessageId: 'message-2' } });
    expect(
      ipcContracts['storyRuntime:playTurnSync'].output.safeParse({
        result: sendResult,
        trace: null,
        unexpected: true,
      }).success,
    ).toBe(false);

    // B4/А1: advanceScene — ambient-ход без обязательного content, с опциональным OOC-нуджем.
    expect(isIpcChannel('storyRuntime:advanceScene')).toBe(true);
    expect(
      ipcContracts['storyRuntime:advanceScene'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
      }),
    ).toEqual({ projectId: 'project-1', sessionId: 'session-1' });
    expect(
      ipcContracts['storyRuntime:advanceScene'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
        oocDirective: 'пусть Дорн психанёт',
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
      oocDirective: 'пусть Дорн психанёт',
    });
    // content не принимается (это не игроцкий ход).
    expect(
      ipcContracts['storyRuntime:advanceScene'].input.safeParse({
        projectId: 'project-1',
        sessionId: 'session-1',
        content: 'привет',
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['storyRuntime:advanceScene'].output.parse({ result: sendResult, trace: null }),
    ).toEqual({ result: sendResult, trace: null });

    expect(
      ipcContracts['storyRuntime:generateChoices'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'message-2',
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-2',
    });
    expect(ipcContracts['storyRuntime:generateChoices'].output.parse(choicesResult)).toEqual(
      choicesResult,
    );
    expect(
      ipcContracts['storyRuntime:generateChoices'].output.safeParse({
        ...choicesResult,
        choices: [{ label: 'Нет actionText' }],
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['storyRuntime:rollbackToMessage'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
        targetUserMessageId: 'message-user-1',
        content: 'Постучать',
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
      targetUserMessageId: 'message-user-1',
      content: 'Постучать',
    });
    expect(ipcContracts['storyRuntime:rollbackToMessage'].output.parse(sendResult)).toEqual(
      sendResult,
    );
    expect(
      ipcContracts['storyRuntime:regenerateAssistantMessage'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'message-assistant-1',
        instructions: '  Больше напряжения  ',
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-assistant-1',
      instructions: 'Больше напряжения',
    });
    expect(
      ipcContracts['storyRuntime:regenerateAssistantMessage'].output.parse(sendResult),
    ).toEqual(sendResult);
    expect(
      ipcContracts['storyRuntime:getContextState'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
    });
    expect(ipcContracts['storyRuntime:getContextState'].output.parse(contextState)).toEqual(
      contextState,
    );

    const subjectiveValue = {
      summary: 'Анна считает, что герой держит слово.',
      evidence: ['Герой вернул ключ до финальной реплики.'],
      confidence: 0.74,
      polarity: 0.6,
      band: 2,
      details: {
        cue: 'спокойная реакция',
      },
      aboutAttribute: null,
    };
    const subjectiveProposal = {
      id: 'proposal-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      holderEntityId: 'character-anna',
      targetEntityId: 'character-hero',
      kind: 'belief',
      stateKey: 'hero-keeps-promises',
      proposedValue: subjectiveValue,
      sourceMessageId: null,
      turnRunId: 'run-1',
      userMessageId: 'message-user-1',
      assistantMessageId: 'message-2',
      source: 'extractor',
      rationale: 'Нарратор подтвердил возвращение ключа.',
      status: 'approved',
      createdAt: timestamp,
      resolvedAt: timestamp,
    };
    const subjectiveState = {
      id: 'state-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      holderEntityId: 'character-anna',
      targetEntityId: 'character-hero',
      kind: 'belief',
      stateKey: 'hero-keeps-promises',
      value: subjectiveValue,
      sourceMessageId: 'message-2',
      source: 'extractor',
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const reviewPayload = {
      projectId: ' project-1 ',
      sessionId: ' session-1 ',
      proposalId: ' proposal-1 ',
    };
    const pendingSubjectiveProposal = {
      ...subjectiveProposal,
      status: 'pending',
      resolvedAt: null,
    };
    const pendingSubjectiveProposalWithApplyHint = {
      ...pendingSubjectiveProposal,
      applyHint: {
        effect: 'overwrite',
      },
    };
    const reviewResult = {
      assistantMessage: sendResult.assistantMessage,
      proposal: subjectiveProposal,
      state: null,
    };
    const applyResult = {
      assistantMessage: sendResult.assistantMessage,
      proposal: {
        ...subjectiveProposal,
        status: 'applied',
      },
      state: subjectiveState,
    };

    expect(
      ipcContracts['storyRuntime:approveSubjectiveProposal'].input.parse(reviewPayload),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
      proposalId: 'proposal-1',
    });
    expect(
      ipcContracts['storyRuntime:listPendingSubjectiveProposals'].input.parse({
        projectId: ' project-1 ',
        sessionId: ' session-1 ',
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
    });
    expect(
      ipcContracts['storyRuntime:listPendingSubjectiveProposals'].output.parse([
        pendingSubjectiveProposal,
      ]),
    ).toEqual([pendingSubjectiveProposal]);
    expect(
      ipcContracts['storyRuntime:listPendingSubjectiveProposals'].output.parse([
        pendingSubjectiveProposalWithApplyHint,
      ]),
    ).toEqual([pendingSubjectiveProposalWithApplyHint]);
    expect(
      ipcContracts['storyRuntime:listPendingSubjectiveProposals'].output.safeParse([
        {
          ...pendingSubjectiveProposal,
          applyHint: {
            effect: 'merge',
          },
        },
      ]).success,
    ).toBe(false);
    expect(
      ipcContracts['storyRuntime:rejectSubjectiveProposal'].input.safeParse({
        projectId: 'project-1',
        sessionId: 'session-1',
        proposalId: '',
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['storyRuntime:approveSubjectiveProposal'].output.parse(reviewResult),
    ).toEqual(reviewResult);
    expect(
      ipcContracts['storyRuntime:rejectSubjectiveProposal'].output.parse({
        ...reviewResult,
        proposal: {
          ...subjectiveProposal,
          status: 'rejected',
        },
      }),
    ).toMatchObject({
      proposal: {
        status: 'rejected',
      },
      state: null,
    });
    expect(ipcContracts['storyRuntime:applySubjectiveProposal'].output.parse(applyResult)).toEqual(
      applyResult,
    );
    expect(
      ipcContracts['storyRuntime:applySubjectiveProposal'].output.safeParse({
        ...applyResult,
        proposal: {
          ...applyResult.proposal,
          proposedValue: {
            ...subjectiveValue,
            details: {
              rawPrompt: 'SECRET_RAW_PROMPT',
            },
          },
        },
      }).success,
    ).toBe(false);
    expect(storyStreamEventSchema.parse(streamEvent)).toEqual(
      chatStreamEventSchema.parse(streamEvent),
    );
  });

  it('validates chat message trace graph and get contract', () => {
    const timestamp = '2026-05-24T10:00:00.000Z';
    const graph = {
      version: 1,
      runId: 'run-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-assistant-1',
      createdAt: timestamp,
      nodes: [
        {
          id: 'providerRequest',
          kind: 'providerRequest',
          title: 'Provider request',
          status: 'success',
          details: { model: 'local-chat', retries: 0, safe: true },
          payload: { messages: [{ role: 'user', content: 'hello' }] },
        },
        {
          id: 'providerResponse',
          kind: 'providerResponse',
          title: 'Provider response',
          status: 'success',
          details: { finishReason: 'stop' },
        },
      ],
      edges: [{ from: 'providerRequest', to: 'providerResponse' }],
    } as const;

    expect(isIpcChannel('messageTraces:get')).toBe(true);
    expect(chatMessageTraceGraphSchema.parse(graph)).toEqual(graph);
    expect(
      ipcContracts['messageTraces:get'].input.parse({
        assistantMessageId: 'message-assistant-1',
        sessionId: 'session-1',
      }),
    ).toEqual({
      assistantMessageId: 'message-assistant-1',
      sessionId: 'session-1',
    });
    expect(
      ipcContracts['messageTraces:get'].output.parse({
        id: 'trace-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'message-assistant-1',
        runId: 'run-1',
        createdAt: timestamp,
        graph,
      }),
    ).toMatchObject({
      assistantMessageId: 'message-assistant-1',
      graph: { version: 1 },
    });
    expect(ipcContracts['messageTraces:get'].output.parse(null)).toBeNull();

    expect(
      chatMessageTraceGraphSchema.safeParse({
        ...graph,
        unexpected: true,
      }).success,
    ).toBe(false);
    expect(
      chatMessageTraceGraphSchema.safeParse({
        ...graph,
        nodes: [
          {
            ...graph.nodes[0],
            kind: 'unknownStep',
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      chatMessageTraceGraphSchema.safeParse({
        ...graph,
        nodes: [
          {
            ...graph.nodes[0],
            status: 'done',
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      chatMessageTraceGraphSchema.safeParse({
        ...graph,
        nodes: [
          {
            ...graph.nodes[0],
            details: { unsafe: Number.NaN },
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('validates paged message and search contracts', () => {
    expect(isIpcChannel('messages:update')).toBe(true);
    expect(isIpcChannel('messages:delete')).toBe(true);
    expect(isIpcChannel('messages:deleteAfter')).toBe(true);

    expect(
      ipcContracts['messages:listPage'].input.parse({
        sessionId: 'session-1',
        limit: 25,
      }),
    ).toEqual({
      sessionId: 'session-1',
      limit: 25,
    });

    expect(() =>
      ipcContracts['messages:search'].input.parse({
        query: 'луна',
      }),
    ).toThrow(/projectId|sessionId/i);

    expect(
      ipcContracts['messages:search'].input.parse({
        query: 'луна',
        projectId: 'project-1',
        role: 'assistant',
      }),
    ).toMatchObject({
      query: 'луна',
      projectId: 'project-1',
      role: 'assistant',
    });
    expect(
      ipcContracts['messages:update'].input.parse({
        id: 'message-1',
        sessionId: 'session-1',
        content: 'Новый текст',
      }),
    ).toEqual({
      id: 'message-1',
      sessionId: 'session-1',
      content: 'Новый текст',
    });
    expect(
      ipcContracts['messages:deleteAfter'].input.parse({
        messageId: 'message-1',
        sessionId: 'session-1',
      }),
    ).toEqual({
      messageId: 'message-1',
      sessionId: 'session-1',
    });
  });

  it('rejects renderer-provided token counts on public message append input', () => {
    const result = ipcContracts['messages:append'].input.safeParse({
      projectId: 'project-1',
      sessionId: 'session-1',
      role: 'user',
      content: 'Привет',
      tokenCount: 42,
    });

    expect(result.success).toBe(false);
  });

  it('does not expose internal file paths in renderer file DTOs', () => {
    const timestamp = '2026-05-18T10:00:00.000Z';

    expect(
      ipcContracts['files:listProjectFiles'].output.parse([
        {
          id: 'file-1',
          projectId: 'project-1',
          sessionId: null,
          originalName: 'notes.md',
          mimeType: 'text/markdown',
          kind: 'rag-text',
          sha256: 'a'.repeat(64),
          sizeBytes: 42,
          status: 'registered',
          metadata: {},
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ]),
    ).toEqual([
      expect.not.objectContaining({
        filePath: expect.anything(),
        storageKey: expect.anything(),
      }),
    ]);

    expect(
      ipcContracts['files:listProjectFiles'].output.safeParse([
        {
          id: 'file-1',
          projectId: 'project-1',
          sessionId: null,
          originalName: 'notes.md',
          mimeType: 'text/markdown',
          kind: 'rag-text',
          filePath: 'F:\\secret\\notes.md',
          sha256: 'a'.repeat(64),
          sizeBytes: 42,
          status: 'registered',
          metadata: {},
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ]).success,
    ).toBe(false);
  });

  it('validates safe file selection contracts without local paths', () => {
    expect(isIpcChannel('files:selectAndRegister')).toBe(true);

    const timestamp = '2026-05-19T10:00:00.000Z';
    const output = ipcContracts['files:selectAndRegister'].output.parse({
      cancelled: false,
      files: [
        {
          id: 'file-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          originalName: 'notes.md',
          mimeType: 'text/markdown',
          kind: 'rag-text',
          sha256: 'a'.repeat(64),
          sizeBytes: 42,
          status: 'registered',
          metadata: {},
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
      rejected: [],
    });

    expect(output.files[0]).not.toHaveProperty('filePath');
    expect(output.files[0]).not.toHaveProperty('storageKey');
  });

  it('knows the typed memory v1 channels', () => {
    expect(isIpcChannel('memory:listProjectMemory')).toBe(true);
    expect(isIpcChannel('memory:update')).toBe(true);
    expect(isIpcChannel('memory:delete')).toBe(true);
    expect(isIpcChannel('memory:listCandidates')).toBe(true);
    expect(isIpcChannel('memory:approveCandidate')).toBe(true);
    expect(isIpcChannel('memory:rejectCandidate')).toBe(true);
    expect(isIpcChannel('memory:extractCandidates')).toBe(true);
    expect(isIpcChannel('memory:refreshSummary')).toBe(true);
    expect(isIpcChannel('memory:reindex')).toBe(true);
    expect(isIpcChannel('memory:listEvents')).toBe(true);
  });

  it('validates app-wide memory settings and reindex contracts', () => {
    expect(ipcContracts['settings:get'].input.parse({ key: 'memorySettings' })).toEqual({
      key: 'memorySettings',
    });

    expect(
      ipcContracts['settings:set'].input.parse({
        key: 'memorySettings',
        value: {
          automaticExtractionEnabled: false,
          summaryRefreshEnabled: true,
          retrievalBudgetLevel: 'compact',
          candidateReviewStrictness: 'strict',
        },
      }),
    ).toMatchObject({ key: 'memorySettings' });

    expect(ipcContracts['memory:reindex'].input.parse(undefined)).toBeUndefined();
  });

  it('validates memory candidate and event DTOs', () => {
    const timestamp = '2026-05-20T10:00:00.000Z';

    expect(
      ipcContracts['memory:listCandidates'].output.parse([
        {
          id: 'candidate-1',
          scopeType: 'session',
          projectId: 'project-1',
          sessionId: 'session-1',
          type: 'fact',
          content: 'User prefers concise answers.',
          confidence: 0.82,
          sourceType: 'message',
          sourceMessageId: 'message-1',
          sourceFileId: null,
          status: 'pending',
          metadata: { reason: 'explicit preference' },
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ]),
    ).toEqual([
      expect.objectContaining({
        id: 'candidate-1',
        sourceType: 'message',
        status: 'pending',
      }),
    ]);

    expect(
      ipcContracts['memory:listEvents'].output.parse([
        {
          id: 'event-1',
          memoryItemId: 'memory-1',
          projectId: 'project-1',
          sessionId: 'session-1',
          eventType: 'memory.created',
          payload: { source: 'candidate-1' },
          createdAt: timestamp,
        },
      ]),
    ).toEqual([
      expect.objectContaining({
        eventType: 'memory.created',
        payload: { source: 'candidate-1' },
      }),
    ]);
  });

  it('rejects empty memory updates', () => {
    const result = ipcContracts['memory:update'].input.safeParse({ id: 'memory-1' });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual([
        expect.objectContaining({
          message: 'At least one memory item field must be updated.',
          path: [],
        }),
      ]);
    }
  });

  it('requires project ownership for file-scoped active memory reads', () => {
    expect(
      ipcContracts['memory:listActive'].input.safeParse({
        scopeType: 'file',
        sourceFileId: 'file-1',
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['memory:listActive'].input.safeParse({
        scopeType: 'project',
        projectId: 'project-1',
        sourceFileId: 'file-1',
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['memory:listActive'].input.parse({
        scopeType: 'file',
        projectId: 'project-1',
        sourceFileId: 'file-1',
      }),
    ).toEqual({
      scopeType: 'file',
      projectId: 'project-1',
      sourceFileId: 'file-1',
    });
  });

  it('defaults typed memory v1 input options', () => {
    expect(
      ipcContracts['memory:listProjectMemory'].input.parse({
        projectId: 'project-1',
      }),
    ).toEqual({
      projectId: 'project-1',
      includeArchived: false,
    });
    expect(
      ipcContracts['memory:listCandidates'].input.parse({
        projectId: 'project-1',
      }),
    ).toEqual({
      projectId: 'project-1',
      status: 'pending',
    });
    expect(
      ipcContracts['memory:approveCandidate'].input.parse({
        candidateId: 'candidate-1',
      }),
    ).toEqual({
      candidateId: 'candidate-1',
      priority: 0,
      pinned: false,
    });
    expect(
      ipcContracts['memory:extractCandidates'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
      limit: 30,
    });
    expect(
      ipcContracts['memory:refreshSummary'].input.parse({
        projectId: 'project-1',
        sessionId: 'session-1',
      }),
    ).toEqual({
      projectId: 'project-1',
      sessionId: 'session-1',
      recentWindow: 50,
      limit: 200,
    });
    expect(
      ipcContracts['memory:listEvents'].input.parse({
        projectId: 'project-1',
      }),
    ).toEqual({
      projectId: 'project-1',
      limit: 50,
    });
  });

  it('rejects invalid summary refresh options', () => {
    expect(
      ipcContracts['memory:refreshSummary'].input.safeParse({
        projectId: 'project-1',
        sessionId: 'session-1',
        recentWindow: 0,
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['memory:refreshSummary'].input.safeParse({
        projectId: 'project-1',
        sessionId: 'session-1',
        limit: 501,
      }).success,
    ).toBe(false);
  });

  it('trims memory candidate rejection reasons', () => {
    expect(
      ipcContracts['memory:rejectCandidate'].input.parse({
        candidateId: 'candidate-1',
        reason: '  duplicate  ',
      }),
    ).toEqual({
      candidateId: 'candidate-1',
      reason: 'duplicate',
    });
  });

  it('rejects invalid job progress before it reaches services', () => {
    const result = ipcContracts['jobs:update'].input.safeParse({
      id: 'job-1',
      progress: 2,
    });

    expect(result.success).toBe(false);
  });

  it('formats validation issues as field errors', () => {
    const result = ipcContracts['messages:append'].input.safeParse({
      projectId: '',
      sessionId: 'session-1',
      role: 'user',
      content: '',
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(mapZodIssuesToFieldErrors(result.error.issues)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: 'projectId' }),
          expect.objectContaining({ path: 'content' }),
        ]),
      );
    }
  });

  it('preserves user-facing error details in InfinityApiError', () => {
    const error = new InfinityApiError({
      code: 'validation',
      message: 'Некорректные данные запроса.',
      fieldErrors: [{ message: 'Required', path: 'title' }],
    });

    expect(error.name).toBe('InfinityApiError');
    expect(error.userFacing.code).toBe('validation');
  });
});

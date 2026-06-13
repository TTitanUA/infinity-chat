// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createRepositories, type ProjectDeletionTargets } from '@main/db/repositories';
import type { TimestampValue } from '@main/db/schema';
import { createPostgresTestDb } from './postgres-test-db';

async function createMigratedRepositories() {
  const fixture = await createPostgresTestDb();
  const db = createPostgresKysely(fixture.pool);
  await runPostgresMigrations(fixture.pool, postgresMigrations);

  return {
    connection: { db },
    repos: createRepositories(db),
    cleanup: async () => {
      await db.destroy();
      await fixture.cleanup();
    },
  };
}

function timestampValue(value: TimestampValue | null): string | null {
  return value instanceof Date ? value.toISOString() : value;
}

function traceGraphFixture(input: {
  readonly projectId: string;
  readonly sessionId: string;
  readonly assistantMessageId: string;
  readonly runId: string;
  readonly detailSuffix?: string;
}) {
  const createdAt = '2026-05-24T10:00:00.000Z';

  return {
    version: 1,
    runId: input.runId,
    projectId: input.projectId,
    sessionId: input.sessionId,
    assistantMessageId: input.assistantMessageId,
    createdAt,
    nodes: [
      {
        id: 'providerRequest',
        kind: 'providerRequest',
        title: 'Provider request',
        status: 'success',
        details: { model: `mock-chat${input.detailSuffix ?? ''}` },
        payload: { messages: [{ role: 'user', content: 'hello' }] },
      },
    ],
    edges: [],
  };
}

describe('database repositories', () => {
  it('persists app settings as JSON', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      await repos.appSettings.set('locale', { value: 'ru' });

      await expect(repos.appSettings.get('locale')).resolves.toEqual({ value: 'ru' });
    } finally {
      await cleanup();
    }
  });

  it('rejects app settings values that are not JSON-serializable', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      await expect(repos.appSettings.set('bad', undefined)).rejects.toThrow(/JSON-serializable/i);
    } finally {
      await cleanup();
    }
  });

  it('creates providers, models, projects, and sessions', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const provider = await repos.providers.createProvider({
        name: 'Mock Provider',
        kind: 'mock',
      });
      const model = await repos.providers.createModel({
        providerId: provider.id,
        name: 'Mock Chat',
        modelType: 'chat',
        supportsStreaming: true,
      });
      const rerankerModel = await repos.providers.createModel({
        providerId: provider.id,
        name: 'Mock Reranker',
        modelType: 'reranker',
        contextWindow: 4096,
      });
      const modelWithTokenizer = await repos.providers.createModel({
        providerId: provider.id,
        name: 'Qwen 3',
        providerModelId: 'qwen/qwen3',
        modelType: 'chat',
        contextWindow: 32768,
        tokenizerProfile: {
          kind: 'hf',
          tokenizerId: 'Qwen/Qwen3-8B',
          localOnly: true,
          trustRemoteCode: false,
          chatTemplate: 'auto',
        },
      });
      const project = await repos.projects.createProject({
        title: 'Chat Project',
        type: 'chat',
        tags: ['test', 'chat'],
        providerId: provider.id,
        chatModelId: model.id,
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });

      const projects = await repos.projects.listProjects();
      const sessions = await repos.sessions.listSessions(project.id);

      expect(model.supports_streaming).toBe(true);
      expect(rerankerModel).toMatchObject({
        provider_id: provider.id,
        model_type: 'reranker',
        context_window: 4096,
      });
      expect(modelWithTokenizer.tokenizer_profile_json).toEqual({
        kind: 'hf',
        tokenizerId: 'Qwen/Qwen3-8B',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      });
      expect(projects).toHaveLength(1);
      expect(projects[0]).toMatchObject({
        id: project.id,
        provider_id: provider.id,
        chat_model_id: model.id,
        status: 'active',
      });
      expect(sessions).toEqual([session]);
    } finally {
      await cleanup();
    }
  });

  it('lists active projects by default and can include archived projects', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const activeProject = await repos.projects.createProject({
        title: 'Active Project',
        type: 'chat',
        tags: [],
      });
      const archivedProject = await repos.projects.createProject({
        title: 'Archived Project',
        type: 'chat',
        tags: [],
      });
      const updatedArchivedProject = await repos.projects.updateProjectDetails({
        id: archivedProject.id,
        status: 'archived',
      });

      const activeProjects = await repos.projects.listProjects();
      const allProjects = await repos.projects.listProjects({ includeArchived: true });

      expect(activeProject.status).toBe('active');
      expect(updatedArchivedProject.status).toBe('archived');
      expect(activeProjects.map((project) => project.id)).toEqual([activeProject.id]);
      expect(allProjects.map((project) => project.id)).toEqual(
        expect.arrayContaining([activeProject.id, archivedProject.id]),
      );
    } finally {
      await cleanup();
    }
  });

  it('persists provider model identity, display name, and lookup/update helpers', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const provider = await repos.providers.createProvider({
        name: 'Friendly Provider',
        kind: 'mock',
      });
      const model = await repos.providers.createModel({
        providerId: provider.id,
        name: 'Legacy Model Name',
        providerModelId: 'real-model-id',
        displayName: 'Friendly Model',
        modelType: 'chat',
        contextWindow: 8192,
      });

      expect(model).toMatchObject({
        provider_id: provider.id,
        provider_model_id: 'real-model-id',
        display_name: 'Friendly Model',
        name: 'Friendly Model',
        context_window: 8192,
      });

      await expect(repos.providers.getModel(model.id)).resolves.toMatchObject({
        id: model.id,
        provider_model_id: 'real-model-id',
        display_name: 'Friendly Model',
        name: 'Friendly Model',
      });
      await expect(
        repos.providers.findModelByProviderModelId({
          providerId: provider.id,
          providerModelId: 'real-model-id',
        }),
      ).resolves.toMatchObject({
        id: model.id,
        provider_model_id: 'real-model-id',
      });

      const updated = await repos.providers.updateModel({
        id: model.id,
        displayName: 'Renamed Friendly Model',
        contextWindow: 16_384,
      });

      expect(updated).toMatchObject({
        id: model.id,
        provider_model_id: 'real-model-id',
        display_name: 'Renamed Friendly Model',
        name: 'Renamed Friendly Model',
        context_window: 16_384,
      });
    } finally {
      await cleanup();
    }
  });

  it('preserves provider model tokenizer profiles when replacing synced models without profiles', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const provider = await repos.providers.createProvider({
        name: 'Sync Provider',
        kind: 'mock',
      });
      const model = await repos.providers.createModel({
        providerId: provider.id,
        name: 'Qwen 3',
        providerModelId: 'qwen/qwen3',
        modelType: 'chat',
        contextWindow: 32768,
        tokenizerProfile: {
          kind: 'hf',
          tokenizerId: 'Qwen/Qwen3-8B',
          localOnly: true,
          trustRemoteCode: false,
          chatTemplate: 'auto',
        },
      });

      const [replaced] = await repos.providers.replaceModels({
        providerId: provider.id,
        models: [
          {
            providerId: provider.id,
            name: 'Qwen 3',
            providerModelId: 'qwen/qwen3',
            modelType: 'chat',
            contextWindow: 32768,
          },
        ],
      });

      expect(replaced).toMatchObject({
        id: model.id,
        tokenizer_profile_json: {
          kind: 'hf',
          tokenizerId: 'Qwen/Qwen3-8B',
          localOnly: true,
          trustRemoteCode: false,
          chatTemplate: 'auto',
        },
      });
    } finally {
      await cleanup();
    }
  });

  it('persists provider model settings and preserves them when replacing synced models', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const provider = await repos.providers.createProvider({
        name: 'Reranker Provider',
        kind: 'mock',
      });
      const settings = {
        reranker: {
          endpoint: 'https://rerank.example.test/v1/rerank',
          apiKey: 'secret-rerank-key',
          model: 'bge-reranker-v2-m3',
        },
      };
      const model = await repos.providers.createModel({
        providerId: provider.id,
        name: 'BGE Reranker',
        providerModelId: 'bge-reranker',
        modelType: 'reranker',
        settings,
      });

      expect(model.settings_json).toEqual(settings);
      await expect(repos.providers.getModel(model.id)).resolves.toMatchObject({
        id: model.id,
        settings_json: settings,
      });
      await expect(repos.providers.listModels(provider.id)).resolves.toEqual([
        expect.objectContaining({ id: model.id, settings_json: settings }),
      ]);

      const updatedSettings = {
        reranker: {
          endpoint: 'https://new-rerank.example.test/v1/rerank',
          apiKey: 'new-secret-rerank-key',
          model: 'new-reranker',
        },
      };
      await expect(
        repos.providers.updateModel({
          id: model.id,
          settings: updatedSettings,
        }),
      ).resolves.toMatchObject({
        id: model.id,
        settings_json: updatedSettings,
      });

      const [replaced] = await repos.providers.replaceModels({
        providerId: provider.id,
        models: [
          {
            providerId: provider.id,
            name: 'BGE Reranker',
            providerModelId: 'bge-reranker',
            modelType: 'reranker',
          },
        ],
      });

      expect(replaced).toMatchObject({
        id: model.id,
        settings_json: updatedSettings,
      });
    } finally {
      await cleanup();
    }
  });

  it('persists project AI chat settings separately from project configuration', async () => {
    const { cleanup, connection, repos } = await createMigratedRepositories();

    try {
      const provider = await repos.providers.createProvider({
        name: 'Assistant Provider',
        kind: 'mock',
      });
      const chatModel = await repos.providers.createModel({
        providerId: provider.id,
        name: 'Assistant Chat',
        modelType: 'chat',
      });
      const project = await repos.projects.createProject({
        title: 'Story Project',
        type: 'interactive-story',
        tags: [],
        providerId: provider.id,
        chatModelId: chatModel.id,
      });

      const created = await repos.projectAiChatSettings.upsertSettings({
        projectId: project.id,
        chatKey: 'story-draft',
        providerId: provider.id,
        chatModelId: chatModel.id,
        temperature: 0.45,
        topP: 0.9,
        settings: {
          mode: 'draft',
        },
      });

      expect(created).toMatchObject({
        project_id: project.id,
        chat_key: 'story-draft',
        provider_id: provider.id,
        chat_model_id: chatModel.id,
        temperature: 0.45,
        top_p: 0.9,
        settings_json: {
          mode: 'draft',
        },
      });
      await expect(
        repos.projectAiChatSettings.getSettings({
          projectId: project.id,
          chatKey: 'story-draft',
        }),
      ).resolves.toMatchObject({
        id: created.id,
        project_id: project.id,
        chat_key: 'story-draft',
      });

      const updated = await repos.projectAiChatSettings.upsertSettings({
        projectId: project.id,
        chatKey: 'story-draft',
        providerId: provider.id,
        chatModelId: chatModel.id,
        temperature: 0.2,
        topP: 0.7,
        settings: {
          mode: 'rewrite',
        },
      });
      const rows = await connection.db
        .selectFrom('project_ai_chat_settings')
        .selectAll()
        .where('project_id', '=', project.id)
        .where('chat_key', '=', 'story-draft')
        .execute();

      expect(updated.id).toBe(created.id);
      expect(updated.temperature).toBe(0.2);
      expect(updated.top_p).toBe(0.7);
      expect(updated.settings_json).toEqual({
        mode: 'rewrite',
      });
      expect(rows).toHaveLength(1);
    } finally {
      await cleanup();
    }
  });

  it('persists story profile fields per project and kind', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Story Field Project',
        type: 'interactive-story',
        tags: [],
      });

      await repos.storyProfileFields.upsertFields({
        projectId: project.id,
        fields: [
          {
            kindId: 'character',
            key: 'label',
            label: 'Label',
            description: 'UI label.',
            fieldType: 'short_text',
            valueFormat: 'free_text',
            storagePath: 'entity.label',
            isSystem: true,
            isEnabled: true,
            isRequired: true,
            aiEditable: false,
            includeInContext: false,
            sortOrder: 10,
            promptHint: '',
            settings: {},
          },
          {
            kindId: 'character',
            key: 'appearance',
            label: 'Внешность',
            description: 'SD-friendly visible traits.',
            fieldType: 'tag_list',
            valueFormat: 'sd_visual_tags',
            storagePath: 'attributes.appearance',
            isSystem: false,
            isEnabled: true,
            isRequired: false,
            aiEditable: true,
            includeInContext: true,
            sortOrder: 40,
            promptHint: 'Только видимые физические признаки.',
            settings: { rows: 3 },
          },
        ],
      });

      const fields = await repos.storyProfileFields.listFields({
        projectId: project.id,
        kindId: 'character',
      });

      expect(fields.map((field) => field.key)).toEqual(['label', 'appearance']);
      expect(fields[0]).toMatchObject({
        project_id: project.id,
        kind_id: 'character',
        key: 'label',
        storage_path: 'entity.label',
        is_system: true,
      });
      expect(fields[1]).toMatchObject({
        field_type: 'tag_list',
        value_format: 'sd_visual_tags',
        settings_json: { rows: 3 },
      });

      const updated = await repos.storyProfileFields.updateField({
        fieldType: 'select',
        projectId: project.id,
        fieldId: fields[1]!.id,
        isEnabled: false,
        label: 'Внешность для SD',
        settings: { options: ['обычная', 'яркая'] },
        sortOrder: 30,
        valueFormat: 'enum_many',
      });

      expect(updated).toMatchObject({
        id: fields[1]!.id,
        field_type: 'select',
        label: 'Внешность для SD',
        is_enabled: false,
        settings_json: { options: ['обычная', 'яркая'] },
        sort_order: 30,
        value_format: 'enum_many',
      });
      await expect(
        repos.storyProfileFields.listFields({
          projectId: project.id,
          kindId: 'character',
        }),
      ).resolves.toHaveLength(1);
      await expect(
        repos.storyProfileFields.listFields({
          projectId: project.id,
          includeDisabled: true,
          kindId: 'character',
        }),
      ).resolves.toHaveLength(2);
    } finally {
      await cleanup();
    }
  });

  it('appends messages, returns recent messages ascending, and finds them through FTS', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Search Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });

      const firstMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'пожалуйста найди это сообщение',
      });
      const secondMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'нашел нужное сообщение',
      });

      const recentMessages = await repos.messages.listRecentMessages(session.id, 2);
      const searchResults = await repos.messages.searchMessages({
        projectId: project.id,
        query: 'найди',
      });

      expect(firstMessage.order_index).toBe(0);
      expect(secondMessage.order_index).toBe(1);
      expect(recentMessages).toEqual([firstMessage, secondMessage]);
      expect(searchResults).toHaveLength(1);
      expect(searchResults[0]?.message.content).toContain('найди');
    } finally {
      await cleanup();
    }
  });

  it('updates message content, deletes later messages, and finds nearest complete user before assistant', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Mutable Messages Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });

      const first = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Первое',
      });
      const second = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Второе',
      });
      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Третье',
      });

      const updated = await repos.messages.updateMessageContent({
        id: first.id,
        sessionId: session.id,
        content: 'Первое изменено',
      });
      const nearest = await repos.messages.findNearestCompleteUserBefore({
        sessionId: session.id,
        orderIndex: second.order_index,
      });
      const deletedCount = await repos.messages.deleteMessagesAfter({
        sessionId: session.id,
        messageId: first.id,
      });

      expect(updated?.content).toBe('Первое изменено');
      expect(nearest?.id).toBe(first.id);
      expect(deletedCount).toBe(2);
      expect(await repos.messages.getMessage(second.id)).toBeNull();
    } finally {
      await cleanup();
    }
  });

  it('lists older completed user and assistant messages before the recent window', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Older Messages Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });

      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'system',
        content: 'System instruction',
      });
      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Older user fact',
      });
      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Older assistant answer',
      });
      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'tool',
        content: 'Tool result',
      });
      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        status: 'error',
        content: 'Errored user message',
      });
      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        status: 'streaming',
        content: 'Streaming assistant draft',
      });
      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Recent user message',
      });
      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Recent assistant answer',
      });

      const olderMessages = await repos.messages.listCompletedMessagesBeforeRecentWindow({
        sessionId: session.id,
        recentWindow: 2,
        limit: 10,
      });

      expect(olderMessages.map((message) => message.content)).toEqual([
        'Older user fact',
        'Older assistant answer',
      ]);
      expect(olderMessages.every((message) => message.status === 'complete')).toBe(true);
      expect(olderMessages.map((message) => message.role)).toEqual(['user', 'assistant']);
    } finally {
      await cleanup();
    }
  });

  it('allows summary older-message queries above the public recent-message cap', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Long Summary Source Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });

      for (let index = 0; index < 105; index += 1) {
        await repos.messages.appendMessage({
          projectId: project.id,
          sessionId: session.id,
          role: index % 2 === 0 ? 'user' : 'assistant',
          content: `Summary source message ${index}`,
        });
      }

      const olderMessages = await repos.messages.listCompletedMessagesBeforeRecentWindow({
        sessionId: session.id,
        recentWindow: 0,
        limit: 105,
      });

      expect(olderMessages).toHaveLength(105);
      expect(olderMessages[0]?.content).toBe('Summary source message 0');
      expect(olderMessages.at(-1)?.content).toBe('Summary source message 104');
    } finally {
      await cleanup();
    }
  });

  it('keeps message order contiguous under concurrent inserts for one session', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Concurrent Message Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Concurrent Session',
      });

      const messages = await Promise.all(
        Array.from({ length: 12 }, (_, index) =>
          repos.messages.appendMessage({
            projectId: project.id,
            sessionId: session.id,
            role: index % 2 === 0 ? 'user' : 'assistant',
            content: `Concurrent message ${index}`,
          }),
        ),
      );
      const storedMessages = await repos.messages.listRecentMessages(session.id, 20);

      expect(messages).toHaveLength(12);
      expect(storedMessages.map((message) => message.order_index)).toEqual(
        Array.from({ length: 12 }, (_, index) => index),
      );
    } finally {
      await cleanup();
    }
  });

  it('updates session message timestamps when appending messages', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Timestamp Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });

      await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'first message',
      });
      const secondMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'second message',
      });
      const updatedSession = await repos.sessions.getSession(session.id);

      expect(timestampValue(updatedSession?.last_message_at ?? null)).toBe(
        timestampValue(secondMessage.created_at),
      );
      expect(timestampValue(updatedSession?.updated_at ?? null)).toBe(
        timestampValue(secondMessage.created_at),
      );
    } finally {
      await cleanup();
    }
  });

  it('upserts, reads, updates, and explicitly deletes chat message traces', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Trace Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Trace Session',
      });
      const assistant = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'answer',
        metadata: { runId: 'run-1' },
      });
      const firstGraph = traceGraphFixture({
        projectId: project.id,
        sessionId: session.id,
        assistantMessageId: assistant.id,
        runId: 'run-1',
      });
      const secondGraph = traceGraphFixture({
        projectId: project.id,
        sessionId: session.id,
        assistantMessageId: assistant.id,
        runId: 'run-2',
        detailSuffix: '-updated',
      });

      const inserted = await repos.messageTraces.upsertTrace({
        projectId: project.id,
        sessionId: session.id,
        assistantMessageId: assistant.id,
        runId: 'run-1',
        graph: firstGraph,
      });
      const updated = await repos.messageTraces.upsertTrace({
        projectId: project.id,
        sessionId: session.id,
        assistantMessageId: assistant.id,
        runId: 'run-2',
        graph: secondGraph,
      });

      expect(inserted.id).toBe(updated.id);
      await expect(
        repos.messageTraces.getByAssistantMessageId({
          assistantMessageId: assistant.id,
          sessionId: session.id,
        }),
      ).resolves.toMatchObject({
        id: inserted.id,
        project_id: project.id,
        session_id: session.id,
        assistant_message_id: assistant.id,
        run_id: 'run-2',
        graph_json: secondGraph,
      });
      await expect(
        repos.messageTraces.getByAssistantMessageId({
          assistantMessageId: assistant.id,
          sessionId: 'other-session',
        }),
      ).resolves.toBeNull();
      await expect(repos.messageTraces.deleteByAssistantMessageId(assistant.id)).resolves.toBe(1);
      await expect(
        repos.messageTraces.getByAssistantMessageId({
          assistantMessageId: assistant.id,
          sessionId: session.id,
        }),
      ).resolves.toBeNull();

      await repos.messageTraces.upsertTrace({
        projectId: project.id,
        sessionId: session.id,
        assistantMessageId: assistant.id,
        runId: 'run-3',
        graph: {
          ...secondGraph,
          runId: 'run-3',
        },
      });
      await expect(repos.messageTraces.deleteBySessionId(session.id)).resolves.toBe(1);
      await expect(
        repos.messageTraces.getByAssistantMessageId({
          assistantMessageId: assistant.id,
          sessionId: session.id,
        }),
      ).resolves.toBeNull();

      await repos.messageTraces.upsertTrace({
        projectId: project.id,
        sessionId: session.id,
        assistantMessageId: assistant.id,
        runId: 'run-4',
        graph: {
          ...secondGraph,
          runId: 'run-4',
        },
      });
      await expect(repos.messageTraces.deleteByProjectId(project.id)).resolves.toBe(1);
      await expect(
        repos.messageTraces.getByAssistantMessageId({
          assistantMessageId: assistant.id,
          sessionId: session.id,
        }),
      ).resolves.toBeNull();
    } finally {
      await cleanup();
    }
  });

  it('cascades chat message traces with messages, sessions, and projects', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const createTrace = async (title: string) => {
        const project = await repos.projects.createProject({
          title,
          type: 'chat',
          tags: [],
        });
        const session = await repos.sessions.createSession({
          projectId: project.id,
          title,
        });
        const assistant = await repos.messages.appendMessage({
          projectId: project.id,
          sessionId: session.id,
          role: 'assistant',
          content: 'answer',
        });

        await repos.messageTraces.upsertTrace({
          projectId: project.id,
          sessionId: session.id,
          assistantMessageId: assistant.id,
          runId: `${title}-run`,
          graph: traceGraphFixture({
            projectId: project.id,
            sessionId: session.id,
            assistantMessageId: assistant.id,
            runId: `${title}-run`,
          }),
        });

        return { assistant, project, session };
      };

      const messageTrace = await createTrace('Trace Message Cascade');
      await repos.messages.deleteMessage({
        id: messageTrace.assistant.id,
        sessionId: messageTrace.session.id,
      });
      await expect(
        repos.messageTraces.getByAssistantMessageId({
          assistantMessageId: messageTrace.assistant.id,
          sessionId: messageTrace.session.id,
        }),
      ).resolves.toBeNull();

      const sessionTrace = await createTrace('Trace Session Cascade');
      await repos.sessions.deleteSession(sessionTrace.session.id);
      await expect(
        repos.messageTraces.getByAssistantMessageId({
          assistantMessageId: sessionTrace.assistant.id,
          sessionId: sessionTrace.session.id,
        }),
      ).resolves.toBeNull();

      const projectTrace = await createTrace('Trace Project Cascade');
      await repos.projects.deleteProjectWithExternalCleanup({
        id: projectTrace.project.id,
        cleanup: async () => {},
      });
      await expect(
        repos.messageTraces.getByAssistantMessageId({
          assistantMessageId: projectTrace.assistant.id,
          sessionId: projectTrace.session.id,
        }),
      ).resolves.toBeNull();
    } finally {
      await cleanup();
    }
  });

  it('rejects chat message traces for missing, mismatched, or non-assistant messages', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Trace Scope Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Trace Scope Project B',
        type: 'chat',
        tags: [],
      });
      const sessionA = await repos.sessions.createSession({
        projectId: projectA.id,
        title: 'Trace Scope Session A',
      });
      const sessionB = await repos.sessions.createSession({
        projectId: projectB.id,
        title: 'Trace Scope Session B',
      });
      const userMessage = await repos.messages.appendMessage({
        projectId: projectA.id,
        sessionId: sessionA.id,
        role: 'user',
        content: 'question',
      });
      const assistant = await repos.messages.appendMessage({
        projectId: projectA.id,
        sessionId: sessionA.id,
        role: 'assistant',
        content: 'answer',
      });
      const validGraph = traceGraphFixture({
        projectId: projectA.id,
        sessionId: sessionA.id,
        assistantMessageId: assistant.id,
        runId: 'run-1',
      });

      await expect(
        repos.messageTraces.upsertTrace({
          projectId: projectA.id,
          sessionId: sessionA.id,
          assistantMessageId: 'missing-message',
          runId: 'run-1',
          graph: {
            ...validGraph,
            assistantMessageId: 'missing-message',
          },
        }),
      ).rejects.toThrow(RangeError);
      await expect(
        repos.messageTraces.upsertTrace({
          projectId: projectB.id,
          sessionId: sessionB.id,
          assistantMessageId: assistant.id,
          runId: 'run-1',
          graph: {
            ...validGraph,
            projectId: projectB.id,
            sessionId: sessionB.id,
          },
        }),
      ).rejects.toThrow(RangeError);
      await expect(
        repos.messageTraces.upsertTrace({
          projectId: projectA.id,
          sessionId: sessionB.id,
          assistantMessageId: assistant.id,
          runId: 'run-1',
          graph: {
            ...validGraph,
            sessionId: sessionB.id,
          },
        }),
      ).rejects.toThrow(RangeError);
      await expect(
        repos.messageTraces.upsertTrace({
          projectId: projectA.id,
          sessionId: sessionA.id,
          assistantMessageId: userMessage.id,
          runId: 'run-1',
          graph: {
            ...validGraph,
            assistantMessageId: userMessage.id,
          },
        }),
      ).rejects.toThrow(RangeError);
    } finally {
      await cleanup();
    }
  });

  it('tracks background jobs and file records', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Files Project',
        type: 'chat',
        tags: [],
      });
      const file = await repos.files.registerFile({
        projectId: project.id,
        originalName: 'notes.txt',
        mimeType: 'text/plain',
        filePath: 'F:\\uploads\\notes.txt',
        sha256: 'abc123',
        sizeBytes: 42,
      });
      const job = await repos.jobs.createJob({
        type: 'file.parsing',
        userStatus: 'Файл ожидает обработки',
        scopeType: 'file',
        projectId: project.id,
        fileId: file.id,
      });

      const overProgress = await repos.jobs.updateJob(job.id, {
        status: 'running',
        progress: 2,
        userStatus: 'Файл обрабатывается',
      });
      const underProgress = await repos.jobs.updateJob(job.id, {
        progress: -1,
      });
      const finishedJob = await repos.jobs.updateJob(job.id, {
        status: 'succeeded',
        progress: 1,
        userStatus: 'Файл обработан',
      });
      const activeJobs = await repos.jobs.listActiveJobs();

      expect(file).toMatchObject({
        project_id: project.id,
        session_id: null,
        original_name: 'notes.txt',
        mime_type: 'text/plain',
        file_path: 'F:\\uploads\\notes.txt',
        sha256: 'abc123',
        size_bytes: 42,
        status: 'registered',
        metadata_json: {},
      });
      expect(job).toMatchObject({
        type: 'file.parsing',
        status: 'queued',
        scope_type: 'file',
        project_id: project.id,
        file_id: file.id,
        progress: 0,
        user_status: 'Файл ожидает обработки',
        details_json: {},
      });
      expect(overProgress.progress).toBe(1);
      expect(overProgress.started_at).not.toBeNull();
      expect(underProgress.progress).toBe(0);
      expect(finishedJob).toMatchObject({
        status: 'succeeded',
        progress: 1,
        user_status: 'Файл обработан',
      });
      expect(finishedJob.finished_at).not.toBeNull();
      expect(activeJobs).toEqual([]);
    } finally {
      await cleanup();
    }
  });

  it('returns indexed rag file chunks by vector ids in requested order', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Retrieved Files Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Retrieved Files Session',
      });
      const indexedFile = await repos.files.registerFile({
        projectId: project.id,
        sessionId: session.id,
        originalName: 'deep-research-briefs.md',
        mimeType: 'text/markdown',
        filePath: 'vault-deep-research-briefs',
        storageKey: 'vault-deep-research-briefs',
        kind: 'rag-text',
        sha256: 'b'.repeat(64),
        sizeBytes: 128,
      });
      const registeredFile = await repos.files.registerFile({
        projectId: project.id,
        sessionId: session.id,
        originalName: 'draft.md',
        mimeType: 'text/markdown',
        filePath: 'vault-draft',
        storageKey: 'vault-draft',
        kind: 'rag-text',
        sha256: 'c'.repeat(64),
        sizeBytes: 32,
      });

      await repos.files.updateFileStatus(indexedFile.id, 'indexed');
      await repos.files.replaceFileChunks({
        fileId: indexedFile.id,
        chunks: [
          {
            id: 'chunk-a',
            fileId: indexedFile.id,
            projectId: project.id,
            sessionId: session.id,
            chunkIndex: 0,
            content: 'Chunk A content',
            tokenEstimate: 4,
            charStart: 0,
            charEnd: 15,
            embeddingStatus: 'embedded',
            vectorId: 'vector-a',
          },
          {
            id: 'chunk-b',
            fileId: indexedFile.id,
            projectId: project.id,
            sessionId: session.id,
            chunkIndex: 1,
            content: 'Chunk B content',
            tokenEstimate: 4,
            charStart: 16,
            charEnd: 31,
            embeddingStatus: 'embedded',
            vectorId: 'vector-b',
          },
        ],
      });
      await repos.files.replaceFileChunks({
        fileId: registeredFile.id,
        chunks: [
          {
            id: 'chunk-unindexed',
            fileId: registeredFile.id,
            projectId: project.id,
            sessionId: session.id,
            chunkIndex: 0,
            content: 'Unindexed content',
            tokenEstimate: 3,
            charStart: 0,
            charEnd: 17,
            embeddingStatus: 'embedded',
            vectorId: 'vector-unindexed',
          },
        ],
      });

      const chunks = await repos.files.listChunksByVectorIds([
        'vector-b',
        'vector-a',
        'vector-unindexed',
        'vector-missing',
      ]);

      expect(
        chunks.map((chunk) => ({
          vectorId: chunk.vector_id,
          chunkIndex: chunk.chunk_index,
          content: chunk.content,
          originalName: chunk.original_name,
          fileKind: chunk.file_kind,
          fileStatus: chunk.file_status,
        })),
      ).toEqual([
        {
          vectorId: 'vector-b',
          chunkIndex: 1,
          content: 'Chunk B content',
          originalName: 'deep-research-briefs.md',
          fileKind: 'rag-text',
          fileStatus: 'indexed',
        },
        {
          vectorId: 'vector-a',
          chunkIndex: 0,
          content: 'Chunk A content',
          originalName: 'deep-research-briefs.md',
          fileKind: 'rag-text',
          fileStatus: 'indexed',
        },
      ]);
    } finally {
      await cleanup();
    }
  });

  it('returns project cleanup targets for file and memory vectors', async () => {
    const { cleanup, connection, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Cleanup Target Project',
        type: 'interactive-story',
        tags: [],
      });
      const otherProject = await repos.projects.createProject({
        title: 'Other Cleanup Target Project',
        type: 'interactive-story',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Cleanup Target Session',
      });
      const file = await repos.files.registerFile({
        projectId: project.id,
        sessionId: session.id,
        originalName: 'cleanup-target.txt',
        mimeType: 'text/plain',
        filePath: 'vault-cleanup-target',
        storageKey: 'vault-cleanup-target',
        kind: 'rag-text',
        sha256: 'd'.repeat(64),
        sizeBytes: 64,
      });
      const message = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Cleanup source message',
      });
      const otherFile = await repos.files.registerFile({
        projectId: otherProject.id,
        originalName: 'other-cleanup-target.txt',
        mimeType: 'text/plain',
        filePath: 'vault-other-cleanup-target',
        storageKey: 'vault-other-cleanup-target',
        kind: 'rag-text',
        sha256: 'e'.repeat(64),
        sizeBytes: 64,
      });
      await repos.files.replaceFileChunks({
        fileId: file.id,
        chunks: [
          {
            id: 'cleanup-chunk-a',
            fileId: file.id,
            projectId: project.id,
            sessionId: session.id,
            chunkIndex: 0,
            content: 'Cleanup chunk A',
            tokenEstimate: 3,
            charStart: 0,
            charEnd: 15,
            embeddingStatus: 'embedded',
            vectorId: 'cleanup-vector-b',
          },
          {
            id: 'cleanup-chunk-b',
            fileId: file.id,
            projectId: project.id,
            sessionId: session.id,
            chunkIndex: 1,
            content: 'Cleanup chunk B',
            tokenEstimate: 3,
            charStart: 16,
            charEnd: 31,
            embeddingStatus: 'pending',
            vectorId: null,
          },
          {
            id: 'cleanup-chunk-c',
            fileId: file.id,
            projectId: project.id,
            sessionId: session.id,
            chunkIndex: 2,
            content: 'Cleanup chunk C',
            tokenEstimate: 3,
            charStart: 32,
            charEnd: 47,
            embeddingStatus: 'embedded',
            vectorId: 'cleanup-vector-a',
          },
        ],
      });
      await repos.files.replaceFileChunks({
        fileId: otherFile.id,
        chunks: [
          {
            id: 'other-cleanup-chunk',
            fileId: otherFile.id,
            projectId: otherProject.id,
            sessionId: null,
            chunkIndex: 0,
            content: 'Other cleanup chunk',
            tokenEstimate: 3,
            charStart: 0,
            charEnd: 19,
            embeddingStatus: 'embedded',
            vectorId: 'other-cleanup-vector',
          },
        ],
      });
      const projectMemory = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.id,
        type: 'note',
        content: 'Project cleanup memory',
      });
      const sessionMemory = await repos.memory.createMemoryItem({
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        type: 'note',
        content: 'Session cleanup memory',
      });
      const otherProjectMemory = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: otherProject.id,
        type: 'note',
        content: 'Other project cleanup memory',
      });
      const storyEntity = await repos.storyCodex.createEntity({
        projectId: project.id,
        kindId: 'character',
        label: 'Cleanup story entity',
      });
      const storyEvent = await repos.storyCodex.createEvent({
        projectId: project.id,
        summary: 'Cleanup story event.',
      });
      await repos.storyCodex.createEntity({
        projectId: otherProject.id,
        kindId: 'character',
        label: 'Other cleanup story entity',
      });
      await repos.storyCodex.createEvent({
        projectId: otherProject.id,
        summary: 'Other cleanup story event.',
      });
      await connection.db
        .insertInto('memory_items')
        .values({
          id: 'legacy-session-cleanup-memory',
          scope_type: 'session',
          project_id: null,
          session_id: session.id,
          type: 'note',
          content: 'Legacy session cleanup memory',
        })
        .executeTakeFirstOrThrow();
      await connection.db
        .insertInto('memory_items')
        .values({
          id: 'legacy-file-cleanup-memory',
          scope_type: 'file',
          project_id: null,
          session_id: null,
          type: 'note',
          content: 'Legacy file cleanup memory',
          source_file_id: file.id,
        })
        .executeTakeFirstOrThrow();
      await connection.db
        .insertInto('memory_items')
        .values({
          id: 'legacy-message-cleanup-memory',
          scope_type: 'project',
          project_id: null,
          session_id: null,
          type: 'note',
          content: 'Legacy message cleanup memory',
          source_message_id: message.id,
        })
        .executeTakeFirstOrThrow();
      await connection.db
        .insertInto('memory_candidates')
        .values({
          id: 'legacy-file-cleanup-candidate',
          scope_type: 'file',
          project_id: null,
          session_id: null,
          type: 'note',
          content: 'Legacy file cleanup candidate',
          source_type: 'file',
          source_file_id: file.id,
        })
        .executeTakeFirstOrThrow();
      await connection.db
        .insertInto('memory_candidates')
        .values({
          id: 'legacy-message-cleanup-candidate',
          scope_type: 'project',
          project_id: null,
          session_id: null,
          type: 'note',
          content: 'Legacy message cleanup candidate',
          source_type: 'message',
          source_message_id: message.id,
        })
        .executeTakeFirstOrThrow();
      await connection.db
        .insertInto('memory_events')
        .values({
          id: 'legacy-file-cleanup-event',
          memory_item_id: 'legacy-file-cleanup-memory',
          project_id: null,
          session_id: null,
          event_type: 'legacy.file.cleanup',
        })
        .executeTakeFirstOrThrow();

      await expect(repos.files.listProjectVectorIds(project.id)).resolves.toEqual([
        'cleanup-vector-a',
        'cleanup-vector-b',
      ]);
      await expect(repos.memory.listProjectMemoryItemIds(project.id)).resolves.toEqual(
        expect.arrayContaining([
          projectMemory.id,
          sessionMemory.id,
          'legacy-file-cleanup-memory',
          'legacy-message-cleanup-memory',
          'legacy-session-cleanup-memory',
        ]),
      );
      await expect(repos.memory.listProjectMemoryItemIds(project.id)).resolves.not.toContain(
        otherProjectMemory.id,
      );

      let cleanupTargets: ProjectDeletionTargets | undefined;

      const deletedProject = await repos.projects.deleteProjectWithExternalCleanup({
        id: project.id,
        cleanup: async (targets) => {
          cleanupTargets = targets;
        },
      });

      expect(deletedProject?.id).toBe(project.id);
      expect(cleanupTargets).toEqual({
        fileStorageKeys: ['vault-cleanup-target'],
        fileVectorIds: ['cleanup-vector-a', 'cleanup-vector-b'],
        memoryVectorIds: expect.arrayContaining([
          projectMemory.id,
          sessionMemory.id,
          'legacy-file-cleanup-memory',
          'legacy-message-cleanup-memory',
          'legacy-session-cleanup-memory',
        ]),
        storyEntityVectorIds: [storyEntity.id],
        storyEventVectorIds: [storyEvent.id],
      });
      await expect(repos.projects.getProject(project.id)).resolves.toBeNull();
      await expect(repos.files.listProjectFiles(project.id)).resolves.toEqual([]);
      await expect(repos.memory.listProjectMemoryItemIds(project.id)).resolves.toEqual([]);
      await expect(
        connection.db
          .selectFrom('memory_items')
          .select('id')
          .where('id', 'in', [
            projectMemory.id,
            sessionMemory.id,
            'legacy-file-cleanup-memory',
            'legacy-message-cleanup-memory',
            'legacy-session-cleanup-memory',
          ])
          .execute(),
      ).resolves.toEqual([]);
      await expect(
        connection.db
          .selectFrom('memory_candidates')
          .select('id')
          .where('id', 'in', ['legacy-file-cleanup-candidate', 'legacy-message-cleanup-candidate'])
          .execute(),
      ).resolves.toEqual([]);
      await expect(
        connection.db
          .selectFrom('memory_events')
          .select('id')
          .where('id', '=', 'legacy-file-cleanup-event')
          .execute(),
      ).resolves.toEqual([]);
      await expect(repos.memory.getMemoryItem(otherProjectMemory.id)).resolves.toEqual(
        otherProjectMemory,
      );
    } finally {
      await cleanup();
    }
  });

  it('rejects registering a file for a session from another project', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'File Scope Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'File Scope Project B',
        type: 'chat',
        tags: [],
      });
      const sessionA = await repos.sessions.createSession({
        projectId: projectA.id,
        title: 'Project A Session',
      });

      await expect(
        repos.files.registerFile({
          projectId: projectB.id,
          sessionId: sessionA.id,
          originalName: 'cross-project.txt',
          mimeType: 'text/plain',
          filePath: 'F:\\uploads\\cross-project.txt',
          sha256: 'cross-project-file',
          sizeBytes: 1,
        }),
      ).rejects.toThrow(/project mismatch/i);
    } finally {
      await cleanup();
    }
  });

  it('rejects background jobs with scoped rows from another project', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Job Scope Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Job Scope Project B',
        type: 'chat',
        tags: [],
      });
      const sessionA = await repos.sessions.createSession({
        projectId: projectA.id,
        title: 'Project A Session',
      });
      const fileA = await repos.files.registerFile({
        projectId: projectA.id,
        originalName: 'job-source.txt',
        mimeType: 'text/plain',
        filePath: 'F:\\uploads\\job-source.txt',
        sha256: 'job-source',
        sizeBytes: 1,
      });

      await expect(
        repos.jobs.createJob({
          type: 'file.parsing',
          userStatus: 'Wrong file project',
          scopeType: 'file',
          projectId: projectB.id,
          fileId: fileA.id,
        }),
      ).rejects.toThrow(/project mismatch/i);
      await expect(
        repos.jobs.createJob({
          type: 'summary.refresh',
          userStatus: 'Wrong session project',
          scopeType: 'session',
          projectId: projectB.id,
          sessionId: sessionA.id,
        }),
      ).rejects.toThrow(/project mismatch/i);
    } finally {
      await cleanup();
    }
  });

  it('rejects background jobs with null project and scoped refs from different projects', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Nullable Job Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Nullable Job Project B',
        type: 'chat',
        tags: [],
      });
      const sessionA = await repos.sessions.createSession({
        projectId: projectA.id,
        title: 'Project A Session',
      });
      const fileB = await repos.files.registerFile({
        projectId: projectB.id,
        originalName: 'nullable-job-source.txt',
        mimeType: 'text/plain',
        filePath: 'F:\\uploads\\nullable-job-source.txt',
        sha256: 'nullable-job-source',
        sizeBytes: 1,
      });

      await expect(
        repos.jobs.createJob({
          type: 'file.parsing',
          userStatus: 'Conflicting inferred projects',
          scopeType: 'file',
          sessionId: sessionA.id,
          fileId: fileB.id,
        }),
      ).rejects.toThrow(/project mismatch/i);
    } finally {
      await cleanup();
    }
  });

  it('rejects updating a null-project background job to scoped refs from different projects', async () => {
    const { cleanup, connection, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Nullable Job Update Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Nullable Job Update Project B',
        type: 'chat',
        tags: [],
      });
      const sessionA = await repos.sessions.createSession({
        projectId: projectA.id,
        title: 'Project A Session',
      });
      const fileB = await repos.files.registerFile({
        projectId: projectB.id,
        originalName: 'nullable-job-update-source.txt',
        mimeType: 'text/plain',
        filePath: 'F:\\uploads\\nullable-job-update-source.txt',
        sha256: 'nullable-job-update-source',
        sizeBytes: 1,
      });
      const job = await repos.jobs.createJob({
        type: 'file.parsing',
        userStatus: 'Single scoped ref is allowed',
        scopeType: 'session',
        sessionId: sessionA.id,
      });

      await expect(
        connection.db
          .updateTable('background_jobs')
          .set({ file_id: fileB.id })
          .where('id', '=', job.id)
          .execute(),
      ).rejects.toThrow(/project mismatch/i);
    } finally {
      await cleanup();
    }
  });

  it('does not allow terminal background jobs to become active again', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Terminal Job Project',
        type: 'chat',
        tags: [],
      });
      const job = await repos.jobs.createJob({
        type: 'summary.refresh',
        userStatus: 'Summary queued',
        scopeType: 'project',
        projectId: project.id,
      });
      const finishedJob = await repos.jobs.updateJob(job.id, {
        status: 'succeeded',
        progress: 1,
        userStatus: 'Summary refreshed',
      });

      await expect(
        repos.jobs.updateJob(job.id, {
          status: 'running',
          userStatus: 'Running again',
        }),
      ).rejects.toThrow(/terminal/i);

      const activeJobs = await repos.jobs.listActiveJobs();
      const storedJob = await repos.jobs.getJob(job.id);

      expect(activeJobs).toEqual([]);
      expect(storedJob).toMatchObject({
        status: 'succeeded',
        finished_at: finishedJob.finished_at,
      });
    } finally {
      await cleanup();
    }
  });

  it('creates memory items, memory events, and summaries', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Memory Project',
        type: 'chat',
        tags: [],
      });
      const memoryItem = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.id,
        type: 'preference',
        priority: 5,
        content: 'User prefers concise replies.',
      });
      const event = await repos.memory.addMemoryEvent({
        eventType: 'created',
        memoryItemId: memoryItem.id,
        projectId: project.id,
        payload: { source: 'manual' },
      });
      const summary = await repos.summaries.createSummary({
        projectId: project.id,
        kind: 'project',
        content: 'Project prefers concise assistant responses.',
      });

      const activeMemory = await repos.memory.listActiveMemory({
        scopeType: 'project',
        projectId: project.id,
      });
      const projectSummaries = await repos.summaries.listProjectSummaries(project.id);

      expect(memoryItem).toMatchObject({
        scope_type: 'project',
        project_id: project.id,
        session_id: null,
        type: 'preference',
        status: 'active',
        priority: 5,
        content: 'User prefers concise replies.',
        source_type: 'manual',
        pinned: false,
        metadata_json: {},
      });
      expect(event.payload_json).toEqual({ source: 'manual' });
      expect(summary).toMatchObject({
        project_id: project.id,
        session_id: null,
        kind: 'project',
        status: 'active',
        content: 'Project prefers concise assistant responses.',
      });
      expect(activeMemory).toHaveLength(1);
      expect(activeMemory[0]?.id).toBe(memoryItem.id);
      expect(projectSummaries[0]?.content).toBe('Project prefers concise assistant responses.');
    } finally {
      await cleanup();
    }
  });

  it('replaces the active session summary and stales the previous active summary', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Session Summary Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });
      const firstMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'First message',
      });
      const secondMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Second message',
      });
      const thirdMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Third message',
      });

      const first = await repos.summaries.replaceActiveSessionSummary({
        projectId: project.id,
        sessionId: session.id,
        content: 'First summary.',
        rangeStartMessageId: firstMessage.id,
        rangeEndMessageId: secondMessage.id,
        metadata: { messageCount: 2 },
      });
      const second = await repos.summaries.replaceActiveSessionSummary({
        projectId: project.id,
        sessionId: session.id,
        content: 'Second summary.',
        rangeStartMessageId: firstMessage.id,
        rangeEndMessageId: thirdMessage.id,
        metadata: { messageCount: 3 },
      });

      await expect(repos.summaries.getActiveSessionSummary(session.id)).resolves.toMatchObject({
        id: second.id,
        content: 'Second summary.',
        status: 'active',
      });
      const projectSummaries = await repos.summaries.listProjectSummaries(project.id);

      expect(projectSummaries.filter((row) => row.status === 'active')).toHaveLength(1);
      expect(projectSummaries.find((row) => row.id === first.id)?.status).toBe('stale');
    } finally {
      await cleanup();
    }
  });

  it('lists and updates story scene checkpoint range summaries', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Story Checkpoint Project',
        type: 'interactive-story',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Train Scene',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'ready',
            preparationRequired: false,
          },
        },
      });
      const firstMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Артем смотрит в окно.',
      });
      const secondMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Алина закрывает книгу.',
      });
      const checkpoint = await repos.summaries.createSummary({
        projectId: project.id,
        sessionId: session.id,
        kind: 'range',
        content: 'Что произошло: Алина спорит с Артемом.',
        rangeStartMessageId: firstMessage.id,
        rangeEndMessageId: secondMessage.id,
        metadata: {
          domain: 'story-scene-checkpoint',
          formatVersion: 1,
          reviewStatus: 'pending',
          editedByUser: false,
          excludedFromCompletion: false,
        },
      });
      await repos.summaries.createSummary({
        projectId: project.id,
        sessionId: session.id,
        kind: 'session',
        content: 'Active session summary should not appear.',
      });

      await expect(
        repos.summaries.listStorySceneCheckpoints({
          projectId: project.id,
          sessionId: session.id,
        }),
      ).resolves.toEqual([expect.objectContaining({ id: checkpoint.id, kind: 'range' })]);

      await expect(
        repos.summaries.updateStorySceneCheckpoint({
          id: checkpoint.id,
          projectId: project.id,
          sessionId: session.id,
          content: 'Что произошло: Пользователь исправил сводку.',
          metadataPatch: { reviewStatus: 'edited', editedByUser: true },
        }),
      ).resolves.toMatchObject({
        id: checkpoint.id,
        content: 'Что произошло: Пользователь исправил сводку.',
        metadata_json: expect.objectContaining({
          domain: 'story-scene-checkpoint',
          formatVersion: 1,
          reviewStatus: 'edited',
          editedByUser: true,
          excludedFromCompletion: false,
        }),
      });
    } finally {
      await cleanup();
    }
  });

  it('serializes concurrent active session summary replacement for one session', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Concurrent Summary Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });
      const firstMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'First summary source',
      });
      const secondMessage = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Second summary source',
      });

      await repos.summaries.createSummary({
        projectId: project.id,
        sessionId: session.id,
        kind: 'session',
        content: 'Previous active summary.',
      });

      await Promise.all(
        Array.from({ length: 5 }, (_, index) =>
          repos.summaries.replaceActiveSessionSummary({
            projectId: project.id,
            sessionId: session.id,
            content: `Concurrent summary ${index}`,
            rangeStartMessageId: firstMessage.id,
            rangeEndMessageId: secondMessage.id,
            metadata: { index },
          }),
        ),
      );

      const projectSummaries = await repos.summaries.listProjectSummaries(project.id);
      const activeSummaries = projectSummaries.filter(
        (summary) =>
          summary.kind === 'session' &&
          summary.session_id === session.id &&
          summary.status === 'active',
      );

      expect(activeSummaries).toHaveLength(1);
      expect(activeSummaries[0]?.content).toMatch(/^Concurrent summary \d$/u);
      expect(
        projectSummaries.filter(
          (summary) =>
            summary.kind === 'session' &&
            summary.session_id === session.id &&
            summary.status === 'stale',
        ),
      ).toHaveLength(5);
    } finally {
      await cleanup();
    }
  });

  it('rejects summaries scoped to rows from another project', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Summary Scope Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Summary Scope Project B',
        type: 'chat',
        tags: [],
      });
      const sessionA = await repos.sessions.createSession({
        projectId: projectA.id,
        title: 'Project A Session',
      });
      const messageA = await repos.messages.appendMessage({
        projectId: projectA.id,
        sessionId: sessionA.id,
        role: 'user',
        content: 'Project A range start',
      });

      await expect(
        repos.summaries.createSummary({
          projectId: projectB.id,
          sessionId: sessionA.id,
          kind: 'session',
          content: 'Wrong session project.',
        }),
      ).rejects.toThrow(/project mismatch/i);
      await expect(
        repos.summaries.createSummary({
          projectId: projectB.id,
          kind: 'range',
          content: 'Wrong range project.',
          rangeStartMessageId: messageA.id,
        }),
      ).rejects.toThrow(/project mismatch/i);
    } finally {
      await cleanup();
    }
  });

  it('rejects memory rows scoped to rows from another project', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Memory Scope Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Memory Scope Project B',
        type: 'chat',
        tags: [],
      });
      const sessionA = await repos.sessions.createSession({
        projectId: projectA.id,
        title: 'Project A Session',
      });
      const fileA = await repos.files.registerFile({
        projectId: projectA.id,
        originalName: 'memory-source.txt',
        mimeType: 'text/plain',
        filePath: 'F:\\uploads\\memory-source.txt',
        sha256: 'memory-source',
        sizeBytes: 1,
      });
      const messageA = await repos.messages.appendMessage({
        projectId: projectA.id,
        sessionId: sessionA.id,
        role: 'user',
        content: 'Project A memory source',
      });
      const memoryItemA = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: projectA.id,
        type: 'note',
        content: 'Project A memory item.',
      });
      const fileMemoryItemA = await repos.memory.createMemoryItem({
        scopeType: 'file',
        projectId: projectA.id,
        sourceFileId: fileA.id,
        type: 'fact',
        content: 'Project A file memory item.',
      });

      await expect(
        repos.memory.createMemoryItem({
          scopeType: 'session',
          projectId: projectB.id,
          sessionId: sessionA.id,
          type: 'note',
          content: 'Wrong session project.',
        }),
      ).rejects.toThrow(/project mismatch/i);
      await expect(
        repos.memory.createMemoryItem({
          scopeType: 'project',
          projectId: projectB.id,
          type: 'fact',
          content: 'Wrong source file project.',
          sourceType: 'file',
          sourceFileId: fileA.id,
        }),
      ).rejects.toThrow(/project mismatch/i);
      await expect(
        repos.memory.createMemoryItem({
          scopeType: 'project',
          projectId: projectB.id,
          type: 'fact',
          content: 'Wrong source message project.',
          sourceType: 'message',
          sourceMessageId: messageA.id,
        }),
      ).rejects.toThrow(/project mismatch/i);
      await expect(
        repos.memory.createMemoryCandidate({
          scopeType: 'session',
          projectId: projectB.id,
          sessionId: sessionA.id,
          type: 'note',
          content: 'Wrong candidate session project.',
        }),
      ).rejects.toThrow(/project mismatch/i);
      await expect(
        repos.memory.createMemoryCandidate({
          scopeType: 'project',
          projectId: projectB.id,
          type: 'fact',
          content: 'Wrong candidate source file project.',
          sourceType: 'file',
          sourceFileId: fileA.id,
        }),
      ).rejects.toThrow(/project mismatch/i);
      await expect(
        repos.memory.createMemoryCandidate({
          scopeType: 'project',
          projectId: projectB.id,
          type: 'fact',
          content: 'Wrong candidate source message project.',
          sourceType: 'message',
          sourceMessageId: messageA.id,
        }),
      ).rejects.toThrow(/project mismatch/i);
      await expect(
        repos.memory.addMemoryEvent({
          eventType: 'wrong-session',
          projectId: projectB.id,
          sessionId: sessionA.id,
        }),
      ).rejects.toThrow(/project mismatch/i);
      await expect(
        repos.memory.addMemoryEvent({
          eventType: 'wrong-memory-item',
          projectId: projectB.id,
          memoryItemId: memoryItemA.id,
        }),
      ).rejects.toThrow(/project mismatch/i);
      await expect(
        repos.memory.addMemoryEvent({
          eventType: 'wrong-file-memory-item',
          projectId: projectB.id,
          memoryItemId: fileMemoryItemA.id,
        }),
      ).rejects.toThrow(/project mismatch/i);
    } finally {
      await cleanup();
    }
  });

  it('rejects memory items with null project and scoped refs from different projects', async () => {
    const { cleanup, connection, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Nullable Memory Item Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Nullable Memory Item Project B',
        type: 'chat',
        tags: [],
      });
      const sessionA = await repos.sessions.createSession({
        projectId: projectA.id,
        title: 'Project A Session',
      });
      const fileB = await repos.files.registerFile({
        projectId: projectB.id,
        originalName: 'nullable-memory-item-source.txt',
        mimeType: 'text/plain',
        filePath: 'F:\\uploads\\nullable-memory-item-source.txt',
        sha256: 'nullable-memory-item-source',
        sizeBytes: 1,
      });

      await expect(
        connection.db
          .insertInto('memory_items')
          .values({
            id: 'nullable-memory-item-conflict',
            scope_type: 'session',
            project_id: null,
            session_id: sessionA.id,
            type: 'fact',
            content: 'Conflicting inferred projects.',
            source_type: 'file',
            source_file_id: fileB.id,
          })
          .executeTakeFirstOrThrow(),
      ).rejects.toThrow(/project mismatch/i);
    } finally {
      await cleanup();
    }
  });

  it('rejects updating a null-project memory item to scoped refs from different projects', async () => {
    const { cleanup, connection, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Nullable Memory Item Update Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Nullable Memory Item Update Project B',
        type: 'chat',
        tags: [],
      });
      const sessionA = await repos.sessions.createSession({
        projectId: projectA.id,
        title: 'Project A Session',
      });
      const fileB = await repos.files.registerFile({
        projectId: projectB.id,
        originalName: 'nullable-memory-item-update-source.txt',
        mimeType: 'text/plain',
        filePath: 'F:\\uploads\\nullable-memory-item-update-source.txt',
        sha256: 'nullable-memory-item-update-source',
        sizeBytes: 1,
      });
      const memoryItem = await repos.memory.createMemoryItem({
        scopeType: 'file',
        projectId: projectB.id,
        sourceFileId: fileB.id,
        type: 'fact',
        content: 'Single file scoped ref is allowed.',
      });

      await expect(
        connection.db
          .updateTable('memory_items')
          .set({ session_id: sessionA.id })
          .where('id', '=', memoryItem.id)
          .execute(),
      ).rejects.toThrow(/project mismatch/i);
    } finally {
      await cleanup();
    }
  });

  it('rejects memory candidates with null project and scoped refs from different projects', async () => {
    const { cleanup, connection, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Nullable Candidate Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Nullable Candidate Project B',
        type: 'chat',
        tags: [],
      });
      const sessionA = await repos.sessions.createSession({
        projectId: projectA.id,
        title: 'Project A Session',
      });
      const sessionB = await repos.sessions.createSession({
        projectId: projectB.id,
        title: 'Project B Session',
      });
      const messageB = await repos.messages.appendMessage({
        projectId: projectB.id,
        sessionId: sessionB.id,
        role: 'user',
        content: 'Project B candidate source',
      });

      await expect(
        connection.db
          .insertInto('memory_candidates')
          .values({
            id: 'nullable-memory-candidate-conflict',
            scope_type: 'session',
            project_id: null,
            session_id: sessionA.id,
            type: 'fact',
            content: 'Conflicting inferred projects.',
            source_type: 'message',
            source_message_id: messageB.id,
          })
          .executeTakeFirstOrThrow(),
      ).rejects.toThrow(/project mismatch/i);
    } finally {
      await cleanup();
    }
  });

  it('rejects memory events with null project and scoped refs from different projects', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Nullable Memory Event Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Nullable Memory Event Project B',
        type: 'chat',
        tags: [],
      });
      const sessionB = await repos.sessions.createSession({
        projectId: projectB.id,
        title: 'Project B Session',
      });
      const memoryItemA = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: projectA.id,
        type: 'note',
        content: 'Project A memory item.',
      });

      await expect(
        repos.memory.addMemoryEvent({
          eventType: 'conflicting-inferred-projects',
          sessionId: sessionB.id,
          memoryItemId: memoryItemA.id,
        }),
      ).rejects.toThrow(/project mismatch/i);
    } finally {
      await cleanup();
    }
  });

  it('requires explicit memory scope and isolates project memory', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const projectA = await repos.projects.createProject({
        title: 'Project A',
        type: 'chat',
        tags: [],
      });
      const projectB = await repos.projects.createProject({
        title: 'Project B',
        type: 'chat',
        tags: [],
      });
      const memoryA = await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: projectA.id,
        type: 'note',
        content: 'Project A memory',
      });
      await repos.memory.createMemoryItem({
        scopeType: 'project',
        projectId: projectB.id,
        type: 'note',
        content: 'Project B memory',
      });

      const missingScopeInput = {} as Parameters<typeof repos.memory.listActiveMemory>[0];

      await expect(repos.memory.listActiveMemory(missingScopeInput)).rejects.toThrow(/scope/i);

      const activeMemory = await repos.memory.listActiveMemory({
        scopeType: 'project',
        projectId: projectA.id,
      });

      expect(activeMemory).toHaveLength(1);
      expect(activeMemory[0]?.id).toBe(memoryA.id);
      expect(activeMemory[0]?.project_id).toBe(projectA.id);
    } finally {
      await cleanup();
    }
  });

  it('validates memory scope fields when creating rows', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Scope Validation Project',
        type: 'chat',
        tags: [],
      });

      await expect(
        repos.memory.createMemoryItem({
          scopeType: 'project',
          type: 'note',
          content: 'Missing project.',
        }),
      ).rejects.toThrow(/projectId/i);
      await expect(
        repos.memory.createMemoryItem({
          scopeType: 'session',
          projectId: project.id,
          type: 'note',
          content: 'Missing session.',
        }),
      ).rejects.toThrow(/sessionId/i);
      await expect(
        repos.memory.createMemoryCandidate({
          scopeType: 'file',
          type: 'fact',
          content: 'Missing file.',
        }),
      ).rejects.toThrow(/sourceFileId/i);
    } finally {
      await cleanup();
    }
  });

  it('isolates active file memory by source file', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'File Memory Project',
        type: 'chat',
        tags: [],
      });
      const otherProject = await repos.projects.createProject({
        title: 'Other File Memory Project',
        type: 'chat',
        tags: [],
      });
      const fileA = await repos.files.registerFile({
        projectId: project.id,
        originalName: 'file-a.txt',
        mimeType: 'text/plain',
        filePath: 'F:\\uploads\\file-a.txt',
        sha256: 'file-a',
        sizeBytes: 1,
      });
      const fileB = await repos.files.registerFile({
        projectId: project.id,
        originalName: 'file-b.txt',
        mimeType: 'text/plain',
        filePath: 'F:\\uploads\\file-b.txt',
        sha256: 'file-b',
        sizeBytes: 1,
      });
      const fileMemory = await repos.memory.createMemoryItem({
        scopeType: 'file',
        projectId: project.id,
        sourceFileId: fileA.id,
        type: 'fact',
        content: 'File A memory',
      });
      await repos.memory.createMemoryItem({
        scopeType: 'file',
        projectId: project.id,
        sourceFileId: fileB.id,
        type: 'fact',
        content: 'File B memory',
      });

      const activeMemory = await repos.memory.listActiveMemory({
        scopeType: 'file',
        projectId: project.id,
        sourceFileId: fileA.id,
      });
      const otherProjectMemory = await repos.memory.listActiveMemory({
        scopeType: 'file',
        projectId: otherProject.id,
        sourceFileId: fileA.id,
      });

      expect(activeMemory).toHaveLength(1);
      expect(activeMemory[0]?.id).toBe(fileMemory.id);
      expect(activeMemory[0]?.source_file_id).toBe(fileA.id);
      expect(otherProjectMemory).toHaveLength(0);
    } finally {
      await cleanup();
    }
  });

  it('rejects invalid message query limits', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const project = await repos.projects.createProject({
        title: 'Limit Project',
        type: 'chat',
        tags: [],
      });
      const session = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Default',
      });

      await expect(repos.messages.listRecentMessages(session.id, -1)).rejects.toThrow(RangeError);
      await expect(
        repos.messages.searchMessages({
          query: 'x',
          limit: -1,
        }),
      ).rejects.toThrow(RangeError);
    } finally {
      await cleanup();
    }
  });
});

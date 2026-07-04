// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMainBackend } from '@main/backend';
import type { IpcRequest } from '@shared/ipc';
import { createPostgresTestDb } from '../db/postgres-test-db';

const originalFetch = globalThis.fetch;

function mockLocalServicesFetch(
  responses: {
    readonly qdrantStatus?: number;
    readonly fileVaultStatus?: number;
    readonly qdrantApi?: boolean;
  } = {},
) {
  const qdrantCollectionNames = new Set<string>();

  globalThis.fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const value = String(url);
    const parsed = new URL(value);
    const method = init?.method ?? (url instanceof Request ? url.method : 'GET');

    if (value === 'http://127.0.0.1:17002/healthz') {
      return new Response('healthz check passed', { status: responses.qdrantStatus ?? 200 });
    }

    if (value === 'http://127.0.0.1:17003/health') {
      return Response.json({ ok: true }, { status: responses.fileVaultStatus ?? 200 });
    }

    if (responses.qdrantApi === true && parsed.origin === 'http://127.0.0.1:17002') {
      if (parsed.pathname === '/collections' && method === 'GET') {
        return qdrantResponse({
          collections: [...qdrantCollectionNames].map((name) => ({ name })),
        });
      }

      const collectionMatch = /^\/collections\/([^/]+)$/u.exec(parsed.pathname);

      if (collectionMatch !== null && method === 'PUT') {
        qdrantCollectionNames.add(decodeURIComponent(collectionMatch[1] ?? ''));

        return qdrantResponse(true);
      }

      const upsertMatch = /^\/collections\/([^/]+)\/points$/u.exec(parsed.pathname);

      if (upsertMatch !== null && method === 'PUT') {
        const collectionName = decodeURIComponent(upsertMatch[1] ?? '');

        if (!qdrantCollectionNames.has(collectionName)) {
          return qdrantResponse(
            { error: `Collection ${collectionName} does not exist` },
            { status: 404 },
          );
        }

        return qdrantResponse({ operation_id: 1, status: 'completed' });
      }
    }

    return new Response('not found', { status: 404 });
  }) as typeof fetch;

  return {
    qdrantCollectionNames,
  };
}

function qdrantResponse(result: unknown, init: { readonly status?: number } = {}) {
  const status = init.status ?? 200;

  return Response.json(
    {
      result,
      status: status >= 200 && status < 300 ? 'ok' : 'error',
      time: 0,
    },
    { status },
  );
}

async function createBackendFixture() {
  const userDataPath = join(tmpdir(), `infinity-chat-services-${crypto.randomUUID()}`);
  await mkdir(userDataPath, { recursive: true });
  const postgres = await createPostgresTestDb();
  const backend = await createMainBackend({ postgresPool: postgres.pool, userDataPath });
  let disposed = false;

  return {
    backend,
    cleanup: async () => {
      if (!disposed) {
        await backend.dispose();
        disposed = true;
      }
      await postgres.cleanup();
      await rm(userDataPath, { force: true, recursive: true });
    },
    markDisposed: () => {
      disposed = true;
    },
  };
}

describe('backend services', () => {
  beforeEach(() => {
    mockLocalServicesFetch();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
  });

  it('stores and returns allowed app settings', async () => {
    const fixture = await createBackendFixture();

    try {
      await fixture.backend.services.appSettings.set({
        key: 'configured',
        value: true,
      });

      await expect(
        fixture.backend.services.appSettings.get({ key: 'configured' }),
      ).resolves.toEqual({
        key: 'configured',
        value: true,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('persists app-level default model selection under a typed service', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Mock Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'mock-chat',
        providerId: provider.id,
      });
      const embeddingModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'embedding',
        name: 'mock-embedding',
        providerId: provider.id,
      });

      await expect(fixture.backend.services.models.getDefaultSelection()).resolves.toEqual({
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
        rerankerModelId: null,
      });

      await expect(
        fixture.backend.services.models.setDefaultSelection({
          providerId: provider.id,
          chatModelId: chatModel.id,
          embeddingModelId: embeddingModel.id,
        }),
      ).resolves.toEqual({
        providerId: provider.id,
        chatModelId: chatModel.id,
        embeddingModelId: embeddingModel.id,
        rerankerModelId: null,
      });
      await expect(fixture.backend.services.models.getDefaultSelection()).resolves.toEqual({
        providerId: provider.id,
        chatModelId: chatModel.id,
        embeddingModelId: embeddingModel.id,
        rerankerModelId: null,
      });
      await expect(fixture.backend.repositories.appSettings.get('defaultModels')).resolves.toEqual({
        providerId: provider.id,
        chatModelId: chatModel.id,
        embeddingModelId: embeddingModel.id,
        rerankerModelId: null,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('validates app-level default model selections before persisting them', async () => {
    const fixture = await createBackendFixture();

    try {
      const enabledProvider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Enabled Provider',
      });
      const disabledProvider = await fixture.backend.repositories.providers.createProvider({
        enabled: 0,
        kind: 'mock',
        name: 'Disabled Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'mock-chat',
        providerId: enabledProvider.id,
      });
      const embeddingModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'embedding',
        name: 'mock-embedding',
        providerId: enabledProvider.id,
      });

      await expect(
        fixture.backend.services.models.setDefaultSelection({
          providerId: disabledProvider.id,
          chatModelId: chatModel.id,
          embeddingModelId: null,
        }),
      ).rejects.toThrow(new RangeError('Выбранный провайдер недоступен.'));
      await expect(
        fixture.backend.services.models.setDefaultSelection({
          providerId: enabledProvider.id,
          chatModelId: embeddingModel.id,
          embeddingModelId: null,
        }),
      ).rejects.toThrow(new RangeError('Выбранная модель чата недоступна для этого провайдера.'));
      await expect(
        fixture.backend.services.models.setDefaultSelection({
          providerId: enabledProvider.id,
          chatModelId: chatModel.id,
          embeddingModelId: chatModel.id,
        }),
      ).rejects.toThrow(
        new RangeError('Выбранная embedding-модель недоступна для этого провайдера.'),
      );
      await expect(fixture.backend.services.models.getDefaultSelection()).resolves.toEqual({
        providerId: null,
        chatModelId: null,
        embeddingModelId: null,
        rerankerModelId: null,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates projects, sessions and messages through camelCase DTOs', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.services.projects.create({
        title: 'Service Project',
        type: 'chat',
        tags: ['ipc'],
      });
      const session = await fixture.backend.services.sessions.create({
        projectId: project.id,
        title: 'General',
      });
      const message = await fixture.backend.services.messages.append({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Привет',
      });

      expect(project.tags).toEqual(['ipc']);
      expect(project.status).toBe('active');
      expect(session.projectId).toBe(project.id);
      expect(message.orderIndex).toBe(0);
      await expect(
        fixture.backend.services.messages.listRecent({
          sessionId: session.id,
          limit: 10,
        }),
      ).resolves.toHaveLength(1);
      await expect(
        fixture.backend.services.messages.listPage({
          sessionId: session.id,
          limit: 10,
        }),
      ).resolves.toMatchObject({
        messages: [expect.objectContaining({ id: message.id })],
        pageInfo: {
          oldestOrderIndex: 0,
          newestOrderIndex: 0,
          hasMoreBefore: false,
          hasMoreAfter: false,
        },
      });
      await expect(
        fixture.backend.services.messages.search({
          query: 'Привет',
          projectId: project.id,
          sessionId: session.id,
        }),
      ).resolves.toEqual([
        expect.objectContaining({
          message: expect.objectContaining({ id: message.id }),
          contextAfter: [],
          contextBefore: [],
        }),
      ]);
      await expect(
        fixture.backend.services.messages.getAround({
          messageId: message.id,
        }),
      ).resolves.toMatchObject({
        pageInfo: {
          targetMessageId: message.id,
        },
      });
      await expect(
        fixture.backend.services.messages.update({
          id: message.id,
          sessionId: session.id,
          content: 'Привет заново',
        }),
      ).resolves.toEqual(expect.objectContaining({ id: message.id, content: 'Привет заново' }));
      await expect(
        fixture.backend.services.messages.delete({
          id: message.id,
          sessionId: session.id,
        }),
      ).resolves.toEqual({ id: message.id, sessionId: session.id });
      await expect(
        fixture.backend.services.messages.update({
          id: message.id,
          sessionId: session.id,
          content: 'Недоступно',
        }),
      ).rejects.toThrow(new RangeError('Сообщение недоступно.'));

      const first = await fixture.backend.services.messages.append({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Первое',
      });
      await fixture.backend.services.messages.append({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Второе',
      });
      await fixture.backend.services.messages.append({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Третье',
      });

      await expect(
        fixture.backend.services.messages.deleteAfter({
          sessionId: session.id,
          messageId: first.id,
        }),
      ).resolves.toEqual({ sessionId: session.id, deletedCount: 2 });
    } finally {
      await fixture.cleanup();
    }
  });

  it('updates, archives, and deletes projects and sessions through lifecycle services', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.services.projects.create({
        title: 'Lifecycle Project',
        type: 'chat',
        tags: [],
      });

      await expect(
        fixture.backend.services.projects.updateDetails({
          id: project.id,
          title: 'Renamed Project',
          nsfw: true,
          status: 'archived',
        }),
      ).resolves.toEqual(
        expect.objectContaining({
          id: project.id,
          title: 'Renamed Project',
          nsfw: true,
          status: 'archived',
        }),
      );
      await expect(fixture.backend.services.projects.list()).resolves.not.toEqual(
        expect.arrayContaining([expect.objectContaining({ id: project.id })]),
      );
      await expect(
        fixture.backend.services.projects.list({ includeArchived: true }),
      ).resolves.toEqual(expect.arrayContaining([expect.objectContaining({ id: project.id })]));
      await expect(fixture.backend.services.projects.delete({ id: project.id })).resolves.toEqual({
        id: project.id,
      });
      await expect(fixture.backend.services.projects.get({ id: project.id })).resolves.toBeNull();

      const sessionProject = await fixture.backend.services.projects.create({
        title: 'Session Lifecycle Project',
        type: 'chat',
        tags: [],
      });
      const session = await fixture.backend.services.sessions.create({
        projectId: sessionProject.id,
        title: 'Lifecycle Session',
      });

      await expect(
        fixture.backend.services.sessions.update({
          id: session.id,
          title: 'Renamed Session',
          status: 'archived',
        }),
      ).resolves.toEqual(
        expect.objectContaining({
          id: session.id,
          projectId: sessionProject.id,
          title: 'Renamed Session',
          status: 'archived',
        }),
      );
      await expect(fixture.backend.services.sessions.delete({ id: session.id })).resolves.toEqual({
        id: session.id,
        projectId: sessionProject.id,
      });
      await expect(fixture.backend.services.sessions.get({ id: session.id })).resolves.toBeNull();

      const promptSession = await fixture.backend.services.sessions.create({
        projectId: sessionProject.id,
        title: 'Prompt Session',
        settings: {
          createdBy: 'test',
          prompts: {
            systemPrompt: 'Старый сессионный промпт.',
          },
        },
      });

      await expect(
        fixture.backend.services.sessions.update({
          id: promptSession.id,
          settings: {
            prompts: {
              systemPrompt: 'Новый сессионный промпт.',
            },
          },
        }),
      ).resolves.toEqual(
        expect.objectContaining({
          id: promptSession.id,
          settings: {
            createdBy: 'test',
            prompts: {
              systemPrompt: 'Новый сессионный промпт.',
            },
          },
        }),
      );
      await expect(
        fixture.backend.services.sessions.get({ id: promptSession.id }),
      ).resolves.toEqual(
        expect.objectContaining({
          settings: {
            createdBy: 'test',
            prompts: {
              systemPrompt: 'Новый сессионный промпт.',
            },
          },
        }),
      );

      const branchMergeSession = await fixture.backend.services.sessions.create({
        projectId: sessionProject.id,
        title: 'Session',
        settings: {
          prompts: { systemPrompt: 'Сохрани меня.' },
        },
      });

      const modelUpdated = await fixture.backend.services.sessions.update({
        id: branchMergeSession.id,
        settings: {
          model: { chatModelId: 'chat-model-1' },
        },
      });

      expect(modelUpdated.settings).toMatchObject({
        prompts: { systemPrompt: 'Сохрани меня.' },
        model: { chatModelId: 'chat-model-1' },
      });

      const promptUpdated = await fixture.backend.services.sessions.update({
        id: branchMergeSession.id,
        settings: {
          prompts: { systemPrompt: 'Новый промпт.' },
        },
      });

      expect(promptUpdated.settings).toMatchObject({
        prompts: { systemPrompt: 'Новый промпт.' },
        model: { chatModelId: 'chat-model-1' },
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates chat projects with selected models and a default active session', async () => {
    const fixture = await createBackendFixture();

    try {
      const existingProject = await fixture.backend.services.projects.create({
        title: 'Existing Project',
        type: 'chat',
        tags: ['old'],
      });
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Mock Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'mock-chat',
        providerId: provider.id,
      });
      const embeddingModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'embedding',
        name: 'mock-embedding',
        providerId: provider.id,
      });

      const result = await fixture.backend.services.projects.createChat({
        title: 'Личный ассистент',
        tags: ['работа', 'идеи'],
        providerId: provider.id,
        chatModelId: chatModel.id,
        embeddingModelId: embeddingModel.id,
        settings: {
          filesEnabled: false,
          memoryEnabled: true,
        },
      });

      expect(result.project).toEqual(
        expect.objectContaining({
          id: expect.any(String),
          type: 'chat',
          title: 'Личный ассистент',
          language: 'ru',
          nsfw: false,
          tags: ['работа', 'идеи'],
          providerId: provider.id,
          chatModelId: chatModel.id,
          embeddingModelId: embeddingModel.id,
          lastOpenedAt: expect.any(String),
        }),
      );
      expect(result.defaultSession).toEqual(
        expect.objectContaining({
          id: expect.any(String),
          projectId: result.project.id,
          title: 'Основная сессия',
          status: 'active',
          settings: {
            createdBy: 'stage-5-create-project-wizard',
            default: true,
            settingsVersion: 1,
          },
        }),
      );

      const sessions = await fixture.backend.services.sessions.list({
        projectId: result.project.id,
      });
      expect(sessions).toHaveLength(1);
      expect(sessions[0]).toEqual(result.defaultSession);

      const projects = await fixture.backend.services.projects.list();
      expect(projects[0]?.id).toBe(result.project.id);
      expect(projects.some((project) => project.id === existingProject.id)).toBe(true);
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates chat projects without provider or model selection', async () => {
    const fixture = await createBackendFixture();

    try {
      const result = await fixture.backend.services.projects.createChat({
        title: 'Без модели',
      });

      expect(result.project).toEqual(
        expect.objectContaining({
          providerId: null,
          chatModelId: null,
          embeddingModelId: null,
          language: 'ru',
          lastOpenedAt: expect.any(String),
        }),
      );
      expect(result.defaultSession).toEqual(
        expect.objectContaining({
          projectId: result.project.id,
          title: 'Основная сессия',
          status: 'active',
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates story projects without an automatic scene', async () => {
    const fixture = await createBackendFixture();

    try {
      const result = await (
        fixture.backend.services.projects as unknown as {
          readonly createStory: (input: {
            readonly tags?: readonly string[];
            readonly title: string;
          }) => Promise<{
            readonly project: {
              readonly id: string;
              readonly storySetup?: unknown;
              readonly type: string;
            };
          }>;
        }
      ).createStory({
        title: 'Тихий город',
        tags: ['slice'],
      });

      expect(result.project).toEqual(
        expect.objectContaining({
          id: expect.any(String),
          storySetup: {
            draftMarkdown: '',
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
          },
          type: 'interactive-story',
        }),
      );

      const storedProject = await fixture.backend.repositories.projects.getProject(
        result.project.id,
      );

      expect(storedProject?.settings_json).toMatchObject({
        createdBy: 'story-rework-project-wizard',
        settingsVersion: 3,
        story: {
          draftMarkdown: '',
          filesEnabled: false,
          memoryEnabled: true,
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
        },
      });

      await expect(
        fixture.backend.services.sessions.list({ projectId: result.project.id }),
      ).resolves.toEqual([]);
      await expect(
        fixture.backend.services.storyCodex.listProfileFields({
          projectId: result.project.id,
          kindId: 'character',
        }),
      ).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: 'label',
            isSystem: true,
            isEnabled: true,
            storagePath: 'entity.label',
          }),
          expect.objectContaining({
            key: 'name',
            isSystem: true,
            isEnabled: true,
            storagePath: 'attributes.name',
          }),
          expect.objectContaining({
            key: 'age',
            isSystem: true,
            isEnabled: true,
            storagePath: 'attributes.age',
          }),
          expect.objectContaining({
            key: 'gender',
            isSystem: true,
            isEnabled: true,
            storagePath: 'attributes.gender',
          }),
          expect.objectContaining({ key: 'appearance', valueFormat: 'sd_visual_tags' }),
        ]),
      );
      await expect(
        fixture.backend.services.storyCodex.listProfileFields({
          projectId: result.project.id,
          kindId: 'location',
        }),
      ).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: 'label',
            isSystem: true,
            isEnabled: true,
            storagePath: 'entity.label',
          }),
          expect.objectContaining({
            key: 'name',
            isSystem: true,
            isEnabled: true,
            storagePath: 'attributes.name',
          }),
        ]),
      );
      await expect(
        fixture.backend.services.storyCodex.listProfileFields({
          projectId: result.project.id,
          kindId: 'faction',
        }),
      ).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: 'label',
            isSystem: true,
            isEnabled: true,
            storagePath: 'entity.label',
          }),
          expect.objectContaining({
            key: 'name',
            isSystem: true,
            isEnabled: true,
            storagePath: 'attributes.name',
          }),
        ]),
      );
      await expect(
        fixture.backend.services.storyCodex.listProfileFields({
          projectId: result.project.id,
          kindId: 'rule',
        }),
      ).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: 'label',
            isSystem: true,
            isEnabled: true,
            storagePath: 'entity.label',
          }),
          expect.objectContaining({
            key: 'name',
            isSystem: true,
            isEnabled: true,
            storagePath: 'attributes.name',
          }),
        ]),
      );
      await expect(
        fixture.backend.services.storyCodex.listProfileFields({
          projectId: result.project.id,
          kindId: 'quest',
        }),
      ).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: 'label',
            isSystem: true,
            isEnabled: true,
            storagePath: 'entity.label',
          }),
          expect.objectContaining({
            key: 'name',
            isSystem: true,
            isEnabled: true,
            storagePath: 'attributes.name',
          }),
        ]),
      );

      // Категории вики сидируются ВСЕГДА при createStory (не зависит от шаблона) — 18 групп по
      // 5 видам с точными лейблами/порядком, ровно как в миграции 0038.
      const allGroups = await fixture.backend.services.storyCodex.listProfileFieldGroups({
        projectId: result.project.id,
      });

      expect(allGroups).toHaveLength(18);
      // Все дефолтные сидовые категории — системные (миграция 0039): защищены от переименования и
      // удаления (пересортировка при этом разрешена всем, включая их).
      expect(allGroups.every((group) => group.isSystem)).toBe(true);
      expect(
        allGroups.filter((group) => group.kindId === 'character').map((group) => ({
          key: group.key,
          label: group.label,
          sortOrder: group.sortOrder,
          isSystem: group.isSystem,
        })),
      ).toEqual([
        { key: 'appearance', label: 'Облик', sortOrder: 10, isSystem: true },
        { key: 'inner', label: 'Внутренний мир', sortOrder: 20, isSystem: true },
        { key: 'social', label: 'Связи и социальное', sortOrder: 30, isSystem: true },
        { key: 'notes', label: 'Заметки', sortOrder: 40, isSystem: true },
      ]);
      expect(
        allGroups.filter((group) => group.kindId === 'location').map((group) => group.label),
      ).toEqual(['Образ', 'Устройство', 'Жизнь и связи', 'Правила и заметки']);
      expect(
        allGroups.filter((group) => group.kindId === 'faction').map((group) => group.label),
      ).toEqual(['Суть', 'Люди и связи', 'Динамика', 'Заметки']);
      expect(
        allGroups.filter((group) => group.kindId === 'rule').map((group) => group.label),
      ).toEqual(['Суть', 'Границы и следствия', 'Заметки']);
      expect(
        allGroups.filter((group) => group.kindId === 'quest').map((group) => group.label),
      ).toEqual(['Суть', 'Развитие', 'Связи и заметки']);
    } finally {
      await fixture.cleanup();
    }
  });

  it('selects the initial Story Hub template without creating a scene', async () => {
    const fixture = await createBackendFixture();

    try {
      const created = await fixture.backend.services.projects.createStory({
        title: 'Тихий город',
      });
      const updated = await fixture.backend.services.projects.selectStoryTemplate({
        projectId: created.project.id,
        templateId: 'slice-of-life',
      });

      expect(updated).toEqual(
        expect.objectContaining({
          id: created.project.id,
          storySetup: {
            draftMarkdown: '',
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
          },
          type: 'interactive-story',
        }),
      );

      const storedProject = await fixture.backend.repositories.projects.getProject(
        created.project.id,
      );
      expect(storedProject?.settings_json).toMatchObject({
        createdBy: 'story-rework-project-wizard',
        settingsVersion: 3,
        story: {
          draftMarkdown: '',
          filesEnabled: false,
          memoryEnabled: true,
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
        },
      });
      await expect(
        fixture.backend.services.sessions.list({ projectId: created.project.id }),
      ).resolves.toEqual([]);
      await expect(
        fixture.backend.services.storyCodex.listProfileFields({
          projectId: created.project.id,
          kindId: 'character',
        }),
      ).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: 'label', isSystem: true }),
          expect.objectContaining({ key: 'name', isSystem: true }),
          expect.objectContaining({ key: 'appearance', valueFormat: 'sd_visual_tags' }),
          expect.objectContaining({ key: 'clothing', valueFormat: 'sd_visual_tags' }),
          expect.objectContaining({ key: 'personality', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'relations_summary', includeInContext: true }),
        ]),
      );
      await expect(
        fixture.backend.services.storyCodex.listProfileFields({
          projectId: created.project.id,
          kindId: 'location',
        }),
      ).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: 'label', isSystem: true }),
          expect.objectContaining({ key: 'name', isSystem: true }),
          expect.objectContaining({ key: 'type', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'visual', valueFormat: 'sd_visual_tags' }),
          expect.objectContaining({ key: 'atmosphere', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'relations_summary', includeInContext: true }),
        ]),
      );
      await expect(
        fixture.backend.services.storyCodex.listProfileFields({
          projectId: created.project.id,
          kindId: 'faction',
        }),
      ).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: 'label', isSystem: true }),
          expect.objectContaining({ key: 'name', isSystem: true }),
          expect.objectContaining({ key: 'type', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'members_summary', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'role', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'dynamics', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'rules', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'conflicts', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'relations_summary', includeInContext: true }),
          expect.objectContaining({ key: 'extras', valueFormat: 'free_text' }),
        ]),
      );
      await expect(
        fixture.backend.services.storyCodex.listProfileFields({
          projectId: created.project.id,
          kindId: 'rule',
        }),
      ).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: 'label', isSystem: true }),
          expect.objectContaining({ key: 'name', isSystem: true }),
          expect.objectContaining({ key: 'fact', valueFormat: 'free_text' }),
          expect.objectContaining({ key: 'status', valueFormat: 'enum_one' }),
          expect.objectContaining({ key: 'scope', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'implications', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'extras', valueFormat: 'free_text' }),
        ]),
      );
      await expect(
        fixture.backend.services.storyCodex.listProfileFields({
          projectId: created.project.id,
          kindId: 'quest',
        }),
      ).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: 'label', isSystem: true }),
          expect.objectContaining({ key: 'name', isSystem: true }),
          expect.objectContaining({ key: 'dramatic_question', valueFormat: 'free_text' }),
          expect.objectContaining({ key: 'engine', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'stakes', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'entry_point', valueFormat: 'free_text' }),
          expect.objectContaining({ key: 'beats', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'resolution_options', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'related_entities', valueFormat: 'compact_tags' }),
          expect.objectContaining({ key: 'state', valueFormat: 'enum_one' }),
          expect.objectContaining({ key: 'extras', valueFormat: 'free_text' }),
        ]),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('marks a project as opened when its hub data is requested', async () => {
    const fixture = await createBackendFixture();

    try {
      const created = await fixture.backend.services.projects.createStory({
        title: 'Тихий город',
      });

      expect(created.project.lastOpenedAt).toBeNull();

      const opened = await fixture.backend.services.projects.get({ id: created.project.id });

      expect(opened).toEqual(
        expect.objectContaining({
          id: created.project.id,
          lastOpenedAt: expect.any(String),
        }),
      );

      const storedProject = await fixture.backend.repositories.projects.getProject(
        created.project.id,
      );

      expect(storedProject?.last_opened_at).toBeTruthy();
    } finally {
      await fixture.cleanup();
    }
  });

  it('updates story draft markdown in project settings', async () => {
    const fixture = await createBackendFixture();

    try {
      const created = await fixture.backend.services.projects.createStory({
        title: 'Тихий город',
      });
      await fixture.backend.services.projects.selectStoryTemplate({
        projectId: created.project.id,
        templateId: 'slice-of-life',
      });

      const updated = await fixture.backend.services.projects.updateStoryDraft({
        projectId: created.project.id,
        draftMarkdown: '# Завязка\n\nАнна слышит шаги на лестнице.',
      });

      expect(updated).toEqual(
        expect.objectContaining({
          id: created.project.id,
          storySetup: {
            draftMarkdown: '# Завязка\n\nАнна слышит шаги на лестнице.',
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
          },
        }),
      );
      await expect(
        fixture.backend.services.sessions.list({ projectId: created.project.id }),
      ).resolves.toEqual([]);

      const storedProject = await fixture.backend.repositories.projects.getProject(
        created.project.id,
      );

      expect(storedProject?.settings_json).toMatchObject({
        story: {
          draftMarkdown: '# Завязка\n\nАнна слышит шаги на лестнице.',
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
        },
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('updates story parameters in project settings', async () => {
    const fixture = await createBackendFixture();

    try {
      const created = await fixture.backend.services.projects.createStory({
        title: 'Тихий город',
      });
      await fixture.backend.services.projects.selectStoryTemplate({
        projectId: created.project.id,
        templateId: 'slice-of-life',
      });

      const parameters = {
        agencyMode: 'hybrid',
        detailLevel: 'dense',
        genreDynamics: {
          baseline: 'Подростковая повседневная проза с ироничной семейной драмой.',
          deescalationTriggers: 'примирение; честный разговор; поддержка сестры',
          escalationTriggers: 'месть Максима; отказ доверять Алине; нарушение старого правила',
          latentLayer: 'деревенская мистика существует как потенциальный скрытый слой',
          narratorRule:
            'Не превращать бытовую сцену в хоррор без действий, которые открыли угрозу.',
          upperBound: 'психологическая мистика с последствиями, если конфликт резко обострится',
        },
        genres: ['Слайс-оф-лайф', 'Драма'],
        notes: 'Сцены спокойные, но с тревожным подтекстом.',
        pace: 'Медленный',
        perspective: 'third-person-limited',
        rating: 'teen',
        toneTags: ['Тёплый', 'Тревожный'],
      } satisfies IpcRequest<'projects:updateStoryParameters'>['parameters'];
      const updated = await fixture.backend.services.projects.updateStoryParameters({
        projectId: created.project.id,
        parameters,
      });

      expect(updated).toEqual(
        expect.objectContaining({
          id: created.project.id,
          storySetup: {
            draftMarkdown: '',
            parameters,
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
          },
        }),
      );

      const storedProject = await fixture.backend.repositories.projects.getProject(
        created.project.id,
      );

      expect(storedProject?.settings_json).toMatchObject({
        story: {
          parameters,
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
        },
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('persists Story Hub canvas layout in story project settings', async () => {
    const fixture = await createBackendFixture();

    try {
      const created = await fixture.backend.services.projects.createStory({
        title: 'Тихий город',
      });
      await fixture.backend.services.projects.selectStoryTemplate({
        projectId: created.project.id,
        templateId: 'slice-of-life',
      });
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

      const updated = await fixture.backend.services.projects.updateStoryCanvasLayout({
        projectId: created.project.id,
        canvasLayout,
      });

      expect(updated).toEqual(
        expect.objectContaining({
          id: created.project.id,
          storySetup: expect.objectContaining({
            canvasLayout,
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
          }),
        }),
      );

      const storedProject = await fixture.backend.repositories.projects.getProject(
        created.project.id,
      );

      expect(storedProject?.settings_json).toMatchObject({
        story: {
          canvasLayout,
          setupPhase: 'drafting',
          templateId: 'slice-of-life',
        },
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects 18+ story parameters for a non-NSFW project', async () => {
    const fixture = await createBackendFixture();

    try {
      const created = await fixture.backend.services.projects.createStory({
        title: 'Тихий город',
      });
      await fixture.backend.services.projects.selectStoryTemplate({
        projectId: created.project.id,
        templateId: 'slice-of-life',
      });

      await expect(
        fixture.backend.services.projects.updateStoryParameters({
          projectId: created.project.id,
          parameters: {
            agencyMode: 'hybrid',
            detailLevel: 'balanced',
            genres: ['Слайс-оф-лайф', 'Эротика'],
            notes: '',
            pace: 'Размеренный',
            perspective: 'third-person-limited',
            rating: 'teen',
            toneTags: ['Тёплый', 'Уютный'],
          },
        }),
      ).rejects.toThrow(new RangeError('18+ параметры доступны только для NSFW-проекта: Эротика.'));

      const nsfwCreated = await fixture.backend.services.projects.createStory({
        nsfw: true,
        title: 'Ночная история',
      });
      await fixture.backend.services.projects.selectStoryTemplate({
        projectId: nsfwCreated.project.id,
        templateId: 'slice-of-life',
      });

      await expect(
        fixture.backend.services.projects.updateStoryParameters({
          projectId: nsfwCreated.project.id,
          parameters: {
            agencyMode: 'hybrid',
            detailLevel: 'balanced',
            genres: ['Слайс-оф-лайф', 'Эротика'],
            notes: '',
            pace: 'Размеренный',
            perspective: 'third-person-limited',
            rating: 'mature',
            toneTags: ['Тёплый', 'Интимный'],
          },
        }),
      ).resolves.toEqual(
        expect.objectContaining({
          nsfw: true,
          storySetup: expect.objectContaining({
            parameters: expect.objectContaining({
              genres: ['Слайс-оф-лайф', 'Эротика'],
            }),
          }),
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('persists typed project configuration without exposing raw project settings', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Project Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'project-chat',
        providerId: provider.id,
      });
      const embeddingModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'embedding',
        name: 'project-embedding',
        providerId: provider.id,
        supportsEmbeddings: true,
      });
      const rerankerModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'embedding',
        name: 'text-embedding-bge-reranker-v2-m3',
        providerId: provider.id,
        supportsEmbeddings: true,
      });
      const result = await fixture.backend.services.projects.createChat({
        title: 'Configurable Project',
        providerId: provider.id,
        chatModelId: chatModel.id,
      });

      await expect(
        fixture.backend.services.projects.updateConfiguration({
          projectId: result.project.id,
          providerId: provider.id,
          chatModelId: chatModel.id,
          embeddingModelId: embeddingModel.id,
          rerankerModelId: rerankerModel.id,
          prompts: {
            systemPrompt: 'Отвечай кратко и проверяй факты.',
          },
          memory: {
            enabled: true,
            scopes: ['project', 'session'],
            types: ['fact', 'rule'],
            selectedMemoryIds: ['memory-1'],
          },
        }),
      ).resolves.toEqual({
        projectId: result.project.id,
        providerId: provider.id,
        chatModelId: chatModel.id,
        embeddingModelId: embeddingModel.id,
        rerankerModelId: rerankerModel.id,
        prompts: {
          systemPrompt: 'Отвечай кратко и проверяй факты.',
        },
        memory: {
          enabled: true,
          scopes: ['project', 'session'],
          types: ['fact', 'rule'],
          selectedMemoryIds: ['memory-1'],
        },
      });
      await expect(
        fixture.backend.services.projects.getConfiguration({ projectId: result.project.id }),
      ).resolves.toEqual({
        projectId: result.project.id,
        providerId: provider.id,
        chatModelId: chatModel.id,
        embeddingModelId: embeddingModel.id,
        rerankerModelId: rerankerModel.id,
        prompts: {
          systemPrompt: 'Отвечай кратко и проверяй факты.',
        },
        memory: {
          enabled: true,
          scopes: ['project', 'session'],
          types: ['fact', 'rule'],
          selectedMemoryIds: ['memory-1'],
        },
      });

      const storedProject = await fixture.backend.repositories.projects.getProject(
        result.project.id,
      );
      expect(JSON.stringify(storedProject?.settings_json)).toContain(
        'stage-5-create-project-wizard',
      );
      expect(JSON.stringify(storedProject?.settings_json)).toContain('Отвечай кратко');
      expect(storedProject?.reranker_model_id).toBe(rerankerModel.id);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects incompatible project model configuration selections', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Project Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'project-chat',
        providerId: provider.id,
      });
      const project = await fixture.backend.services.projects.createChat({
        title: 'Configurable Project',
        providerId: provider.id,
        chatModelId: chatModel.id,
      });

      await expect(
        fixture.backend.services.projects.updateConfiguration({
          projectId: project.project.id,
          providerId: provider.id,
          chatModelId: chatModel.id,
          embeddingModelId: chatModel.id,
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
      ).rejects.toThrow(
        new RangeError('Выбранная embedding-модель недоступна для этого провайдера.'),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects a chat model selection that points to an embedding model', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Mock Provider',
      });
      const embeddingModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'embedding',
        name: 'mock-embedding',
        providerId: provider.id,
      });

      await expect(
        fixture.backend.services.projects.createChat({
          title: 'Wrong chat model type',
          providerId: provider.id,
          chatModelId: embeddingModel.id,
        }),
      ).rejects.toThrow(new RangeError('Выбранная модель чата недоступна для этого провайдера.'));
      await expect(fixture.backend.services.projects.list()).resolves.toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects a provider selection without a chat model selection', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Mock Provider',
      });
      await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'mock-chat',
        providerId: provider.id,
      });

      await expect(
        fixture.backend.services.projects.createChat({
          title: 'Provider without chat model',
          providerId: provider.id,
        }),
      ).rejects.toThrow(new RangeError('Выберите модель чата.'));
      await expect(fixture.backend.services.projects.list()).resolves.toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects a chat model selection from another provider', async () => {
    const fixture = await createBackendFixture();

    try {
      const selectedProvider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Selected Provider',
      });
      const otherProvider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Other Provider',
      });
      const otherProviderChatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'other-chat',
        providerId: otherProvider.id,
      });

      await expect(
        fixture.backend.services.projects.createChat({
          title: 'Wrong provider chat model',
          providerId: selectedProvider.id,
          chatModelId: otherProviderChatModel.id,
        }),
      ).rejects.toThrow(new RangeError('Выбранная модель чата недоступна для этого провайдера.'));
      await expect(fixture.backend.services.projects.list()).resolves.toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects a model selection for an unavailable provider', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Disabled Provider',
        enabled: 0,
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'mock-chat',
        providerId: provider.id,
      });

      await expect(
        fixture.backend.services.projects.createChat({
          title: 'Disabled provider',
          providerId: provider.id,
          chatModelId: chatModel.id,
        }),
      ).rejects.toThrow(new RangeError('Выбранный провайдер недоступен.'));
      await expect(fixture.backend.services.projects.list()).resolves.toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects an embedding model selection without embedding support', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Mock Provider',
      });
      const chatOnlyModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'chat-only',
        providerId: provider.id,
      });

      await expect(
        fixture.backend.services.projects.createChat({
          title: 'Wrong embedding model capability',
          providerId: provider.id,
          chatModelId: chatOnlyModel.id,
          embeddingModelId: chatOnlyModel.id,
        }),
      ).rejects.toThrow(new RangeError('Выбранная embedding-модель не поддерживает embeddings.'));
      await expect(fixture.backend.services.projects.list()).resolves.toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects model selections without a provider selection', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Mock Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'mock-chat',
        providerId: provider.id,
      });

      await expect(
        fixture.backend.services.projects.createChat({
          title: 'Model without provider',
          providerId: null,
          chatModelId: chatModel.id,
        }),
      ).rejects.toThrow(new RangeError('Сначала выберите провайдера.'));
      await expect(fixture.backend.services.projects.list()).resolves.toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('creates, updates and lists active background jobs', async () => {
    const fixture = await createBackendFixture();

    try {
      const job = await fixture.backend.services.jobs.create({
        type: 'health.check',
        userStatus: 'Проверка ожидает запуска',
      });
      const running = await fixture.backend.services.jobs.update({
        id: job.id,
        status: 'running',
        progress: 0.5,
        userStatus: 'Проверка выполняется',
      });

      expect(running.status).toBe('running');
      expect(running.progress).toBe(0.5);
      await expect(fixture.backend.services.jobs.listActive()).resolves.toHaveLength(1);

      await fixture.backend.services.jobs.update({
        id: job.id,
        status: 'succeeded',
        progress: 1,
        userStatus: 'Проверка завершена',
      });

      await expect(fixture.backend.services.jobs.listActive()).resolves.toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('constructs memory service with the real extraction queue', async () => {
    const fixture = await createBackendFixture();

    try {
      expect(fixture.backend.services.memoryExtractionRunner).toBeDefined();
      expect(fixture.backend.services.summaryRefreshRunner).toBeDefined();
      expect(fixture.backend.services.storySceneCheckpointRunner).toBeDefined();
      expect(fixture.backend.services.summaryRefreshRunner?.isRunning()).toBe(true);
      expect(fixture.backend.services.storySceneCheckpointRunner?.isRunning()).toBe(true);
      const project = await fixture.backend.services.projects.create({
        title: 'Memory Extraction Project',
        type: 'chat',
        tags: [],
      });
      const session = await fixture.backend.services.sessions.create({
        projectId: project.id,
        title: 'Memory Session',
      });

      const job = await fixture.backend.services.memory.extractCandidates({
        projectId: project.id,
        sessionId: session.id,
        limit: 7,
      });

      expect(job).toMatchObject({
        type: 'memory.extract',
        status: 'queued',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
        details: { limit: 7 },
      });

      const summaryJob = await fixture.backend.services.memory.refreshSummary({
        projectId: project.id,
        sessionId: session.id,
        recentWindow: 10,
        limit: 120,
      });

      expect(summaryJob).toMatchObject({
        type: 'summary.refresh',
        status: 'queued',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Обновляем summary сессии',
        details: { trigger: 'manual', recentWindow: 10, limit: 120 },
      });
      await expect(fixture.backend.services.jobs.listActive()).resolves.toEqual([
        expect.objectContaining({ id: job.id, type: 'memory.extract' }),
        expect.objectContaining({ id: summaryJob.id, type: 'summary.refresh' }),
      ]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('constructs the memory reindex runner with the configured embedding runtime', async () => {
    const fixture = await createBackendFixture();

    try {
      expect(fixture.backend.services.memoryReindexRunner).toBeDefined();
      expect(fixture.backend.services.memoryReindexRunner?.isRunning()).toBe(true);
    } finally {
      await fixture.cleanup();
    }
  });

  it('processes queued memory reindex jobs through the wired runner with runtime metadata', async () => {
    const qdrant = mockLocalServicesFetch({ qdrantApi: true });
    const fixture = await createBackendFixture();

    try {
      const runner = fixture.backend.services.memoryReindexRunner;

      expect(runner).toBeDefined();
      await runner?.stop();
      const project = await fixture.backend.services.projects.create({
        title: 'Memory Reindex Wiring Project',
        type: 'chat',
        tags: [],
      });
      await fixture.backend.repositories.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.id,
        type: 'fact',
        content: 'Wired reindex runner should embed this active memory.',
      });
      const job = await fixture.backend.services.jobs.create({
        type: 'memory.reindex',
        scopeType: 'project',
        projectId: project.id,
        userStatus: 'Переиндексируем память',
      });

      await runner?.runOnce();

      const storedJob = await fixture.backend.repositories.jobs.getJob(job.id);

      expect(qdrant.qdrantCollectionNames.has('memories')).toBe(true);
      expect(storedJob).toEqual(
        expect.objectContaining({
          id: job.id,
          status: 'succeeded',
          progress: 1,
        }),
      );
      expect(storedJob?.result_json).toEqual(
        expect.objectContaining({
          jobId: job.id,
          reindexedCount: 1,
          runtime: {
            name: 'local-hash-v1',
            kind: 'hash-fallback',
            model: 'local-hash',
            version: '1',
            dimensions: 64,
            localOnly: true,
          },
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('wires chat completion to automatic memory extraction job queue', async () => {
    const fixture = await createBackendFixture();

    try {
      await fixture.backend.services.memoryExtractionRunner?.stop();
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Mock Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'mock-chat',
        providerId: provider.id,
        supportsStreaming: true,
      });
      const project = await fixture.backend.services.projects.createChat({
        title: 'Automatic Memory Project',
        providerId: provider.id,
        chatModelId: chatModel.id,
        settings: {
          memoryEnabled: true,
          filesEnabled: true,
        },
      });

      await fixture.backend.services.chatRuntime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Запомни: авто-extraction должна поставить job.',
        },
        vi.fn(),
      );

      await vi.waitFor(async () => {
        const jobs = await fixture.backend.services.jobs.listActive();

        expect(jobs).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              type: 'memory.extract',
              status: 'queued',
              projectId: project.project.id,
              sessionId: project.defaultSession.id,
              details: expect.objectContaining({
                trigger: 'automatic',
                source: 'chat-completion',
                runId: expect.any(String),
              }),
            }),
          ]),
        );
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('wires story narrator turns to automatic session memory extraction jobs', async () => {
    const fixture = await createBackendFixture();

    try {
      await fixture.backend.services.memoryExtractionRunner?.stop();
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Story Mock Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'story-mock-chat',
        providerId: provider.id,
        supportsStreaming: true,
      });
      const createdProject = await fixture.backend.services.projects.createStory({
        title: 'Automatic Story Memory Project',
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      await fixture.backend.repositories.projects.updateProjectConfiguration({
        id: createdProject.project.id,
        providerId: provider.id,
        chatModelId: chatModel.id,
        embeddingModelId: null,
        rerankerModelId: null,
        settings: {
          createdBy: 'test',
          settingsVersion: 2,
          story: {
            premise: 'Двор хранит тайну старого фонтана.',
            tone: 'Теплый реализм.',
            playerRole: 'новый сосед',
            memoryEnabled: true,
          },
        },
      });
      const project = {
        defaultSession: await fixture.backend.services.storyScenes.create({
          projectId: createdProject.project.id,
          title: 'Сцена 1',
        }),
        project: (await fixture.backend.services.projects.get({
          id: createdProject.project.id,
        }))!,
      };
      expect(project.project).toEqual(
        expect.objectContaining({
          id: createdProject.project.id,
          type: 'interactive-story',
        }),
      );
      expect(project.defaultSession).toEqual(
        expect.objectContaining({
          projectId: createdProject.project.id,
        }),
      );
      /*
        Runtime story settings stay explicit in this test until Story Hub grows
        the dedicated configuration workflow.
      */
      expect(
        (await fixture.backend.repositories.projects.getProject(createdProject.project.id))
          ?.settings_json,
      ).toMatchObject({
        story: {
          premise: 'Двор хранит тайну старого фонтана.',
          tone: 'Теплый реализм.',
          playerRole: 'новый сосед',
          memoryEnabled: true,
        },
      });

      const playerNeighbor = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Новый сосед',
        summary: 'Игрок в тестовой сцене.',
      });

      await fixture.backend.repositories.sessions.updateSession({
        id: project.defaultSession.id,
        settings: {
          createdBy: 'test',
          settingsVersion: 2,
          story: {
            sessionKind: 'scene',
            phase: 'ready',
            preparationRequired: false,
            readyAt: '2026-05-25T10:00:00.000Z',
            sceneSetup: {
              confirmed: true,
              confirmedAt: '2026-05-25T10:00:00.000Z',
              location: 'Коммунальный двор',
              participants: [playerNeighbor.id],
              openingSituation: 'Игрок замечает свет в пустой квартире.',
              possibleDevelopments: [],
              softLengthTarget: {
                unit: 'turns',
                value: null,
                note: '',
              },
              references: {
                fileIds: [],
                memoryItemIds: [],
                storyEntityIds: [],
                storyEventIds: [],
              },
            },
          },
        },
      });

      await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Запомни: Анна оставляет синюю чашку у фонтана.',
        },
        vi.fn(),
      );

      await vi.waitFor(async () => {
        const jobs = await fixture.backend.services.jobs.listActive();

        expect(jobs).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              type: 'memory.extract',
              status: 'queued',
              projectId: project.project.id,
              sessionId: project.defaultSession.id,
              details: expect.objectContaining({
                trigger: 'automatic',
                source: 'story-narrator-turn',
                candidateScopeType: 'session',
                runId: expect.any(String),
              }),
            }),
          ]),
        );
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('constructs and stops background runners during dispose', async () => {
    const fixture = await createBackendFixture();
    const fileRunner = fixture.backend.services.fileIngestionRunner;
    const memoryRunner = fixture.backend.services.memoryExtractionRunner;
    const summaryRunner = fixture.backend.services.summaryRefreshRunner;
    const storySceneCheckpointRunner = fixture.backend.services.storySceneCheckpointRunner;
    const reindexRunner = fixture.backend.services.memoryReindexRunner;

    expect(memoryRunner).toBeDefined();
    expect(memoryRunner?.isRunning()).toBe(true);
    expect(summaryRunner).toBeDefined();
    expect(summaryRunner?.isRunning()).toBe(true);
    expect(storySceneCheckpointRunner).toBeDefined();
    expect(storySceneCheckpointRunner?.isRunning()).toBe(true);
    expect(reindexRunner).toBeDefined();
    expect(reindexRunner?.isRunning()).toBe(true);

    await expect(fixture.backend.dispose()).resolves.toBeUndefined();
    fixture.markDisposed();

    expect(fileRunner?.isRunning()).toBe(false);
    expect(memoryRunner?.isRunning()).toBe(false);
    expect(summaryRunner?.isRunning()).toBe(false);
    expect(storySceneCheckpointRunner?.isRunning()).toBe(false);
    expect(reindexRunner?.isRunning()).toBe(false);
    await fixture.cleanup();
  });

  it('returns health status based on database and active jobs', async () => {
    const fixture = await createBackendFixture();

    try {
      await fixture.backend.services.jobs.create({
        type: 'health.check',
        userStatus: 'Фоновая проверка',
      });

      const health = await fixture.backend.services.health.get();

      expect(health.database.status).toBe('ok');
      expect(health.qdrant.status).toBe('ok');
      expect(health.fileVault.status).toBe('ok');
      expect(health.backgroundJobs.active).toBe(1);
      expect(health.providers.enabledCount).toBe(0);
      expect(health.models.chatConfigured).toBe(false);
      expect(health.embeddings.configured).toBe(false);
      expect(health.vision.available).toBe(false);
      expect(health.overall).toBe('warning');
    } finally {
      await fixture.cleanup();
    }
  });

  it('reports warning health when Qdrant probe fails', async () => {
    mockLocalServicesFetch({ qdrantStatus: 503 });
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Chat Provider',
      });
      await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'mock-chat',
        providerId: provider.id,
      });

      const health = await fixture.backend.services.health.get();

      expect(health.database.status).toBe('ok');
      expect(health.qdrant.status).toBe('error');
      expect(health.fileVault.status).toBe('ok');
      expect(health.overall).toBe('warning');
    } finally {
      await fixture.cleanup();
    }
  });

  it('reports internal local service health without exposing secrets', async () => {
    const fixture = await createBackendFixture();

    try {
      await fixture.backend.services.setup.complete({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'skip',
      });

      const token = await fixture.backend.repositories.appSettings.get<string>(
        'localServices.fileVaultToken',
      );
      const snapshot = await fixture.backend.services.health.getInternalSnapshot();
      const probedUrls = vi.mocked(globalThis.fetch).mock.calls.map(([url]) => String(url));

      expect(snapshot.localServices).toEqual({
        postgres: {
          status: 'ok',
          host: '127.0.0.1',
          port: 17001,
          database: 'infinity_chat',
        },
        qdrant: {
          status: 'ok',
          url: 'http://127.0.0.1:17002',
        },
        fileVault: {
          status: 'ok',
          url: 'http://127.0.0.1:17003',
          tokenConfigured: true,
        },
      });
      expect(token).toBe(fixture.backend.localServicesConfig.fileVault.token);
      expect(JSON.stringify(snapshot.localServices)).not.toContain(token);
      expect(probedUrls.filter((url) => url === 'http://127.0.0.1:17002/healthz')).toHaveLength(1);
      expect(probedUrls.filter((url) => url === 'http://127.0.0.1:17003/health')).toHaveLength(1);
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps overall health ok when chat is ready without embeddings or vision', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Chat Only Provider',
      });
      await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'chat-only',
        providerId: provider.id,
      });

      const health = await fixture.backend.services.health.get();

      expect(health.database.status).toBe('ok');
      expect(health.qdrant.status).toBe('ok');
      expect(health.fileVault.status).toBe('ok');
      expect(health.providers.configured).toBe(true);
      expect(health.models.chatConfigured).toBe(true);
      expect(health.embeddings.configured).toBe(false);
      expect(health.vision.available).toBe(false);
      expect(health.backgroundJobs.active).toBe(0);
      expect(health.overall).toBe('ok');
    } finally {
      await fixture.cleanup();
    }
  });
});

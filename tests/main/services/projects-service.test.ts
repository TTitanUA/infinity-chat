// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProjectDeletionTargets, Repositories } from '@main/db/repositories';
import { qdrantCollections } from '@main/rag/qdrant-collections';
import { createProjectsService } from '@main/services/projects-service';

function createRepositoryFixture(
  deletionTargets: ProjectDeletionTargets = {
    fileStorageKeys: ['stored-file-1', 'stored-file-2'],
    fileVectorIds: ['file-vector-1', 'file-vector-2'],
    memoryVectorIds: ['memory-1', 'memory-2'],
    storyEntityVectorIds: ['story-entity-1'],
    storyEventVectorIds: ['story-event-1', 'story-event-2'],
  },
) {
  const projectRow = { id: 'project-1' };
  const repositories = {
    projects: {
      getProject: vi.fn(async () => projectRow),
      deleteProjectWithExternalCleanup: vi.fn(
        async (input: {
          readonly cleanup: (targets: typeof deletionTargets) => Promise<void>;
          readonly id: string;
        }) => {
          await input.cleanup(deletionTargets);

          return projectRow;
        },
      ),
    },
  } as unknown as Repositories;

  return { deletionTargets, projectRow, repositories };
}

function createStoryRepositoryFixture(
  options: {
    readonly defaultModels?: unknown;
  } = {},
) {
  const appSettingsGet = vi.fn(async () => options.defaultModels ?? null);
  const createProject = vi.fn(async (input: Record<string, unknown>) => ({
    id: 'story-project-1',
    type: input.type,
    title: input.title,
    language: input.language,
    nsfw: input.nsfw,
    tags_json: JSON.stringify(input.tags),
    status: 'active',
    provider_id: input.providerId ?? null,
    chat_model_id: input.chatModelId ?? null,
    embedding_model_id: input.embeddingModelId ?? null,
    reranker_model_id: input.rerankerModelId ?? null,
    settings_json: JSON.stringify(input.settings),
    created_at: '2026-07-02T10:00:00.000Z',
    updated_at: '2026-07-02T10:00:00.000Z',
    last_opened_at: null,
  }));
  const upsertFields = vi.fn(async () => []);
  const upsertGroups = vi.fn(async () => []);
  const repositories = {
    appSettings: {
      get: appSettingsGet,
    },
    projects: {
      createProject,
    },
    providers: {
      listProviders: vi.fn(async () => [{ enabled: true, id: 'provider-1' }]),
      listModels: vi.fn(async () => [
        { id: 'chat-model-1', model_type: 'chat' },
        { id: 'embedding-model-1', model_type: 'embedding', supports_embeddings: true },
      ]),
    },
    storyProfileFields: {
      upsertFields,
    },
    storyProfileFieldGroups: {
      upsertGroups,
    },
  } as unknown as Repositories;

  return { appSettingsGet, createProject, repositories, upsertFields, upsertGroups };
}

describe('projects service', () => {
  it('cleans project file blobs and semantic vectors before deleting the project row', async () => {
    const { repositories } = createRepositoryFixture();
    const fileVault = { delete: vi.fn(async () => undefined) };
    const semanticIndex = { deleteByIds: vi.fn(async () => undefined) };
    const ensureSemanticCollections = vi.fn(async () => undefined);
    const service = createProjectsService(repositories, {
      fileVault,
      semanticIndex,
      ensureSemanticCollections,
    });

    await expect(service.delete({ id: 'project-1' })).resolves.toEqual({ id: 'project-1' });

    expect(repositories.projects.deleteProjectWithExternalCleanup).toHaveBeenCalledWith({
      id: 'project-1',
      cleanup: expect.any(Function),
    });
    expect(semanticIndex.deleteByIds).toHaveBeenCalledWith(qdrantCollections.knowledgeChunks, [
      'file-vector-1',
      'file-vector-2',
    ]);
    expect(semanticIndex.deleteByIds).toHaveBeenCalledWith(qdrantCollections.memories, [
      'memory-1',
      'memory-2',
    ]);
    expect(
      ensureSemanticCollections.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    ).toBeLessThan(
      semanticIndex.deleteByIds.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
    expect(semanticIndex.deleteByIds).toHaveBeenCalledWith(qdrantCollections.narrativeEntities, [
      'story-entity-1',
    ]);
    expect(semanticIndex.deleteByIds).toHaveBeenCalledWith(qdrantCollections.narrativeEvents, [
      'story-event-1',
      'story-event-2',
    ]);
    expect(fileVault.delete).toHaveBeenCalledTimes(2);
    expect(fileVault.delete).toHaveBeenNthCalledWith(1, 'stored-file-1');
    expect(fileVault.delete).toHaveBeenNthCalledWith(2, 'stored-file-2');
  });

  it('does not delete the project row when required external cleanup dependencies are unavailable', async () => {
    const { repositories } = createRepositoryFixture();
    const service = createProjectsService(repositories);

    await expect(service.delete({ id: 'project-1' })).rejects.toThrow(
      'Semantic index service is not configured.',
    );

    expect(repositories.projects.deleteProjectWithExternalCleanup).toHaveBeenCalledWith({
      id: 'project-1',
      cleanup: expect.any(Function),
    });
  });

  it('does not require semantic index cleanup for story rows that may never have been indexed', async () => {
    const { repositories } = createRepositoryFixture({
      fileStorageKeys: [],
      fileVectorIds: [],
      memoryVectorIds: [],
      storyEntityVectorIds: ['story-entity-1'],
      storyEventVectorIds: ['story-event-1'],
    });
    const service = createProjectsService(repositories);

    await expect(service.delete({ id: 'project-1' })).resolves.toEqual({ id: 'project-1' });

    expect(repositories.projects.deleteProjectWithExternalCleanup).toHaveBeenCalledWith({
      id: 'project-1',
      cleanup: expect.any(Function),
    });
  });

  it('rejects deleting an unavailable project without touching external resources', async () => {
    const { repositories } = createRepositoryFixture();
    repositories.projects.deleteProjectWithExternalCleanup = vi.fn(async () => null);
    const fileVault = { delete: vi.fn(async () => undefined) };
    const semanticIndex = { deleteByIds: vi.fn(async () => undefined) };
    const service = createProjectsService(repositories, { fileVault, semanticIndex });

    await expect(service.delete({ id: 'missing-project' })).rejects.toThrow(
      new RangeError('Проект недоступен.'),
    );

    expect(fileVault.delete).not.toHaveBeenCalled();
    expect(semanticIndex.deleteByIds).not.toHaveBeenCalled();
    expect(repositories.projects.deleteProjectWithExternalCleanup).toHaveBeenCalledWith({
      id: 'missing-project',
      cleanup: expect.any(Function),
    });
  });

  it('fills story project models from the default app selection when providerId is omitted', async () => {
    const { appSettingsGet, createProject, repositories } = createStoryRepositoryFixture({
      defaultModels: {
        providerId: 'provider-1',
        chatModelId: 'chat-model-1',
        embeddingModelId: 'embedding-model-1',
        rerankerModelId: 'reranker-model-1',
      },
    });
    const service = createProjectsService(repositories);

    const result = await service.createStory({
      language: 'ru',
      nsfw: false,
      tags: ['slice'],
      title: 'Тихий город',
    });

    expect(appSettingsGet).toHaveBeenCalledWith('defaultModels');
    expect(createProject).toHaveBeenCalledWith(
      expect.objectContaining({
        chatModelId: 'chat-model-1',
        embeddingModelId: 'embedding-model-1',
        providerId: 'provider-1',
        rerankerModelId: 'reranker-model-1',
        type: 'interactive-story',
      }),
    );
    expect(result.project.providerId).toBe('provider-1');
    expect(result.project.chatModelId).toBe('chat-model-1');
  });

  it('keeps the legacy explicit no-provider path without reading default models', async () => {
    const { appSettingsGet, createProject, repositories } = createStoryRepositoryFixture({
      defaultModels: {
        providerId: 'provider-1',
        chatModelId: 'chat-model-1',
        embeddingModelId: null,
        rerankerModelId: null,
      },
    });
    const service = createProjectsService(repositories);

    await service.createStory({
      chatModelId: null,
      embeddingModelId: null,
      language: 'ru',
      nsfw: false,
      providerId: null,
      tags: [],
      title: 'Легаси история',
    });

    expect(appSettingsGet).not.toHaveBeenCalled();
    expect(createProject).toHaveBeenCalledWith(
      expect.objectContaining({
        chatModelId: null,
        embeddingModelId: null,
        providerId: null,
        rerankerModelId: null,
      }),
    );
  });

  it('creates story projects already in the drafting phase with the slice-of-life template', async () => {
    const { repositories, upsertFields } = createStoryRepositoryFixture();
    const service = createProjectsService(repositories);

    const result = await service.createStory({
      language: 'ru',
      nsfw: false,
      tags: [],
      title: 'Тихий город',
    });

    expect(result.project.storySetup).toEqual(
      expect.objectContaining({
        setupPhase: 'drafting',
        templateId: 'slice-of-life',
      }),
    );
    expect(upsertFields).toHaveBeenCalledTimes(1);
    expect(upsertFields).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        fields: expect.arrayContaining([
          expect.objectContaining({ isSystem: true, key: 'label' }),
          expect.objectContaining({ isSystem: false, key: 'appearance' }),
        ]),
      }),
    );
  });

  describe('list', () => {
    it('hides the hidden copilot-library system project container from the list', async () => {
      const visibleProject = {
        id: 'story-project-1',
        type: 'interactive-story',
        title: 'Тихий город',
        language: 'ru',
        nsfw: false,
        tags_json: '[]',
        status: 'active',
        provider_id: null,
        chat_model_id: null,
        embedding_model_id: null,
        settings_json: '{}',
        created_at: '2026-07-02T10:00:00.000Z',
        updated_at: '2026-07-02T10:00:00.000Z',
        last_opened_at: null,
      };
      const libraryContainerProject = {
        ...visibleProject,
        id: 'copilot-library-project-1',
        title: 'Библиотека (служебный тред соавтора)',
        settings_json: JSON.stringify({ systemRole: 'copilot-library' }),
      };
      const listProjects = vi.fn(async () => [visibleProject, libraryContainerProject]);
      const repositories = {
        projects: { listProjects },
      } as unknown as Repositories;
      const service = createProjectsService(repositories);

      const result = await service.list();

      expect(result.map((project) => project.id)).toEqual(['story-project-1']);
      expect(listProjects).toHaveBeenCalledTimes(1);
    });
  });
});

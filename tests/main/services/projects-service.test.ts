// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { Repositories } from '@main/db/repositories';
import { qdrantCollections } from '@main/rag/qdrant-collections';
import { createProjectsService } from '@main/services/projects-service';

function createRepositoryFixture() {
  const projectRow = { id: 'project-1' };
  const deletionTargets = {
    fileStorageKeys: ['stored-file-1', 'stored-file-2'],
    fileVectorIds: ['file-vector-1', 'file-vector-2'],
    memoryVectorIds: ['memory-1', 'memory-2'],
  };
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

describe('projects service', () => {
  it('cleans project file blobs and semantic vectors before deleting the project row', async () => {
    const { repositories } = createRepositoryFixture();
    const fileVault = { delete: vi.fn(async () => undefined) };
    const semanticIndex = { deleteByIds: vi.fn(async () => undefined) };
    const service = createProjectsService(repositories, { fileVault, semanticIndex });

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
});

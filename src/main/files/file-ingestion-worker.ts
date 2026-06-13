import type { Repositories } from '@main/db/repositories';
import type { FileVaultClient } from '@main/files/file-vault-client';
import {
  runFileIngestionPipeline,
  type EmbeddingRuntime,
  type FileIngestionPipelineResult,
} from '@main/files/file-ingestion-pipeline';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import { qdrantCollections } from '@main/rag/qdrant-collections';
import type { SemanticIndex } from '@main/rag/semantic-index';

export type FileIngestionWorkerDependencies = {
  readonly repositories: Repositories;
  readonly jobQueue: PostgresJobQueue;
  readonly fileVault: Pick<FileVaultClient, 'get'>;
  readonly semanticIndex: SemanticIndex;
  readonly embeddingRuntime: EmbeddingRuntime;
  readonly collectionName?: string;
};

export async function claimAndRunFileIngestionJob(
  dependencies: FileIngestionWorkerDependencies,
): Promise<FileIngestionPipelineResult | null> {
  const job = await dependencies.jobQueue.claimNext(['file.ingest']);

  if (job === null) {
    return null;
  }

  if (job.file_id === null) {
    await dependencies.jobQueue.fail(
      job.id,
      new Error('Claimed file.ingest job is missing file_id.'),
    );

    return null;
  }

  return runFileIngestionPipeline({
    fileId: job.file_id,
    sessionId: job.session_id,
    repositories: dependencies.repositories,
    semanticIndex: dependencies.semanticIndex,
    embeddingRuntime: dependencies.embeddingRuntime,
    fileVault: dependencies.fileVault,
    jobQueue: dependencies.jobQueue,
    jobId: job.id,
    collectionName: dependencies.collectionName ?? qdrantCollections.knowledgeChunks,
    ...(job.project_id === null ? {} : { projectId: job.project_id }),
  });
}

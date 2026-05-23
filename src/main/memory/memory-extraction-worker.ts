import type { Repositories } from '@main/db/repositories';
import type { JsonValue } from '@main/db/schema';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import {
  candidateReviewConfidenceThreshold,
  parseMemorySettings,
} from '@shared/memory-settings';
import {
  extractMemoryCandidatesFromMessages,
  type MemoryCandidateExtractor,
} from './memory-candidate-extractor';

export type MemoryExtractionWorkerDependencies = {
  readonly repositories: Repositories;
  readonly jobQueue: PostgresJobQueue;
  readonly extractors?: readonly MemoryCandidateExtractor[];
};

export type MemoryExtractionWorkerResult = {
  readonly candidateCount: number;
  readonly createdCount: number;
  readonly reusedCount: number;
};

const defaultRecentMessageLimit = 30;
const maxRecentMessageLimit = 80;

function isJsonObject(value: JsonValue): value is Readonly<Record<string, JsonValue>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clampRecentMessageLimit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return defaultRecentMessageLimit;
  }

  return Math.min(Math.max(Math.floor(value), 1), maxRecentMessageLimit);
}

function getRecentMessageLimit(details: JsonValue): number {
  if (!isJsonObject(details)) {
    return defaultRecentMessageLimit;
  }

  return clampRecentMessageLimit(details.limit);
}

export async function claimAndRunMemoryExtractionJob(
  dependencies: MemoryExtractionWorkerDependencies,
): Promise<MemoryExtractionWorkerResult | null> {
  const job = await dependencies.jobQueue.claimNext(['memory.extract']);

  if (job === null) {
    return null;
  }

  try {
    if (job.project_id === null || job.session_id === null) {
      throw new Error('Memory extraction job requires project and session scope.');
    }

    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.2,
      userStatus: 'Читаем последние сообщения',
    });

    const messages = await dependencies.repositories.messages.listRecentMessages(
      job.session_id,
      getRecentMessageLimit(job.details_json),
    );
    const scope = {
      projectId: job.project_id,
      sessionId: job.session_id,
    };
    const candidates =
      dependencies.extractors === undefined
        ? extractMemoryCandidatesFromMessages(messages, scope)
        : extractMemoryCandidatesFromMessages(messages, scope, {
            extractors: dependencies.extractors,
          });
    const memorySettings = parseMemorySettings(
      await dependencies.repositories.appSettings.get('memorySettings'),
    );
    const confidenceThreshold = candidateReviewConfidenceThreshold(
      memorySettings.candidateReviewStrictness,
    );
    const candidatesForReview = candidates.filter(
      (candidate) => (candidate.confidence ?? 1) >= confidenceThreshold,
    );

    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.65,
      userStatus: 'Сохраняем кандидаты памяти',
      detailsPatch: { candidateCount: candidatesForReview.length },
    });

    const persisted =
      await dependencies.repositories.memory.createMemoryCandidatesFromExtraction(
        candidatesForReview,
      );
    const result = {
      candidateCount: persisted.matchedCount,
      createdCount: persisted.createdCount,
      reusedCount: persisted.reusedCount,
    };
    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.65,
      userStatus: 'Сохраняем кандидаты памяти',
      detailsPatch: result,
    });
    await dependencies.jobQueue.complete(job.id, result);

    return result;
  } catch (error) {
    await dependencies.jobQueue.fail(job.id, error);

    return null;
  }
}

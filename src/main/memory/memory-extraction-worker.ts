import type { Repositories } from '@main/db/repositories';
import type { JsonValue } from '@main/db/schema';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import { extractMemoryCandidatesFromMessages } from './memory-candidate-extractor';

export type MemoryExtractionWorkerDependencies = {
  readonly repositories: Repositories;
  readonly jobQueue: PostgresJobQueue;
};

export type MemoryExtractionWorkerResult = {
  readonly candidateCount: number;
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
    const candidates = extractMemoryCandidatesFromMessages(messages, {
      projectId: job.project_id,
      sessionId: job.session_id,
    });

    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.65,
      userStatus: 'Сохраняем кандидаты памяти',
      detailsPatch: { candidateCount: candidates.length },
    });

    for (const candidateInput of candidates) {
      const candidate =
        await dependencies.repositories.memory.createMemoryCandidate(candidateInput);
      await dependencies.repositories.memory.addMemoryEvent({
        eventType: 'memory.candidate.created',
        projectId: job.project_id,
        sessionId: job.session_id,
        payload: {
          candidateId: candidate.id,
          extractor: 'explicit-marker-v0',
        },
      });
    }

    const result = { candidateCount: candidates.length };
    await dependencies.jobQueue.complete(job.id, result);

    return result;
  } catch (error) {
    await dependencies.jobQueue.fail(job.id, error);

    return null;
  }
}

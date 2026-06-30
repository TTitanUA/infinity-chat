import type { BackgroundJobRow } from '@main/db/schema';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import type { JournalService, RecordJournalEntryInput } from '@main/observability/journal-service';

export type MemoryExtractionPolicyResult =
  | { readonly status: 'enqueued'; readonly jobId: string }
  | { readonly status: 'skipped'; readonly reason: 'memory-disabled' | 'already-queued' };

export type MemoryExtractionSource = 'chat-completion' | 'story-narrator-turn';
export type MemoryExtractionCandidateScopeType = 'project' | 'session';

export type MemoryExtractionPolicyInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly runId: string;
  readonly userMessageId: string;
  readonly assistantMessageId: string;
  readonly memoryEnabled: boolean;
  readonly source?: MemoryExtractionSource;
  readonly candidateScopeType?: MemoryExtractionCandidateScopeType;
  // Ф-M2: кто воспринял ход (present-set). Кладётся в payload джоба → воркер ставит reach памяти на них.
  readonly perceiverEntityIds?: readonly string[];
};

export type MemoryExtractionPolicy = {
  readonly afterAssistantCompletion: (
    input: MemoryExtractionPolicyInput,
  ) => Promise<MemoryExtractionPolicyResult>;
};

export type MemoryExtractionPolicyDependencies = {
  readonly jobQueue: Pick<PostgresJobQueue, 'enqueue' | 'listActive'>;
  readonly journal?: Pick<JournalService, 'record'>;
  readonly now?: () => Date;
  readonly limit?: number;
  readonly debounceMs?: number;
};

type MemoryExtractionPolicyEvaluation = {
  readonly result: MemoryExtractionPolicyResult;
  readonly knownJobId?: string;
};

const defaultLimit = 30;
const defaultDebounceMs = 3000;
const automaticMemoryExtractionPriority = -10;

function getPolicyKey(input: MemoryExtractionPolicyInput): string {
  if (getExtractionSource(input) === 'story-narrator-turn') {
    return `${input.projectId}\u0000${input.sessionId}\u0000${input.assistantMessageId}`;
  }

  return `${input.projectId}\u0000${input.sessionId}`;
}

function getExtractionSource(input: MemoryExtractionPolicyInput): MemoryExtractionSource {
  return input.source ?? 'chat-completion';
}

function getCandidateScopeType(
  input: MemoryExtractionPolicyInput,
): MemoryExtractionCandidateScopeType {
  return input.candidateScopeType ?? 'project';
}

function resolveLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return defaultLimit;
  }

  return Math.floor(value);
}

function resolveDebounceMs(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    return defaultDebounceMs;
  }

  return Math.floor(value);
}

function isQueuedMatchingExtractionJob(
  job: BackgroundJobRow,
  input: MemoryExtractionPolicyInput,
): boolean {
  const baseMatch =
    job.status === 'queued' &&
    job.type === 'memory.extract' &&
    job.project_id === input.projectId &&
    job.session_id === input.sessionId;

  if (!baseMatch) {
    return false;
  }

  if (getExtractionSource(input) !== 'story-narrator-turn') {
    return true;
  }

  if (!isJsonObject(job.details_json)) {
    return false;
  }

  return (
    job.details_json.source === 'story-narrator-turn' &&
    job.details_json.assistantMessageId === input.assistantMessageId
  );
}

function isJsonObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function recordPolicyDecision(
  journal: Pick<JournalService, 'record'> | undefined,
  input: MemoryExtractionPolicyInput,
  result: MemoryExtractionPolicyResult,
  existingJobId?: string,
): Promise<void> {
  if (journal === undefined) {
    return;
  }

  const details = {
    projectId: input.projectId,
    sessionId: input.sessionId,
    runId: input.runId,
    status: result.status,
    ...(result.status === 'enqueued' ? { jobId: result.jobId } : { reason: result.reason }),
    ...(existingJobId === undefined ? {} : { jobId: existingJobId }),
  };
  const journalInput: RecordJournalEntryInput = {
    level: 'debug',
    source: 'job',
    area: 'memory',
    event: 'memory.extraction_policy.evaluated',
    message: 'Memory extraction policy evaluated.',
    projectId: input.projectId,
    sessionId: input.sessionId,
    runId: input.runId,
    ...(result.status === 'enqueued' ? { jobId: result.jobId } : {}),
    ...(result.status === 'skipped' && existingJobId !== undefined ? { jobId: existingJobId } : {}),
    details,
  };

  try {
    await journal.record(journalInput);
  } catch (error) {
    console.warn('Memory extraction policy journal record failed.', error);
  }
}

export function createMemoryExtractionPolicy(
  dependencies: MemoryExtractionPolicyDependencies,
): MemoryExtractionPolicy {
  const limit = resolveLimit(dependencies.limit);
  const debounceMs = resolveDebounceMs(dependencies.debounceMs);
  const now = dependencies.now ?? (() => new Date());
  const inFlightEvaluations = new Map<string, Promise<MemoryExtractionPolicyEvaluation>>();

  async function evaluateEnabledCompletion(
    input: MemoryExtractionPolicyInput,
  ): Promise<MemoryExtractionPolicyEvaluation> {
    const activeJobs = await dependencies.jobQueue.listActive();
    const queuedExtractionJob = activeJobs.find((job) => isQueuedMatchingExtractionJob(job, input));

    if (queuedExtractionJob !== undefined) {
      const result: MemoryExtractionPolicyResult = {
        status: 'skipped',
        reason: 'already-queued',
      };
      await recordPolicyDecision(dependencies.journal, input, result, queuedExtractionJob.id);

      return { result, knownJobId: queuedExtractionJob.id };
    }

    const runAfter = new Date(now().getTime() + debounceMs);
    const source = getExtractionSource(input);
    const candidateScopeType = getCandidateScopeType(input);
    const job = await dependencies.jobQueue.enqueue({
      type: 'memory.extract',
      scopeType: 'session',
      projectId: input.projectId,
      sessionId: input.sessionId,
      userStatus: 'Ищем кандидаты памяти',
      details: {
        trigger: 'automatic',
        source,
        runId: input.runId,
        userMessageId: input.userMessageId,
        assistantMessageId: input.assistantMessageId,
        limit,
        ...(candidateScopeType === 'project' ? {} : { candidateScopeType }),
        ...(input.perceiverEntityIds !== undefined && input.perceiverEntityIds.length > 0
          ? { perceiverEntityIds: input.perceiverEntityIds }
          : {}),
      },
      priority: automaticMemoryExtractionPriority,
      runAfter,
    });
    const result: MemoryExtractionPolicyResult = { status: 'enqueued', jobId: job.id };
    await recordPolicyDecision(dependencies.journal, input, result);

    return { result, knownJobId: job.id };
  }

  return {
    async afterAssistantCompletion(input) {
      if (!input.memoryEnabled) {
        const result: MemoryExtractionPolicyResult = {
          status: 'skipped',
          reason: 'memory-disabled',
        };
        await recordPolicyDecision(dependencies.journal, input, result);

        return result;
      }

      const key = getPolicyKey(input);
      const inFlightEvaluation = inFlightEvaluations.get(key);

      if (inFlightEvaluation !== undefined) {
        const inFlightEvaluationResult = await inFlightEvaluation;
        const result: MemoryExtractionPolicyResult = {
          status: 'skipped',
          reason: 'already-queued',
        };
        await recordPolicyDecision(
          dependencies.journal,
          input,
          result,
          inFlightEvaluationResult.knownJobId,
        );

        return result;
      }

      const evaluation = evaluateEnabledCompletion(input);
      inFlightEvaluations.set(key, evaluation);

      try {
        return (await evaluation).result;
      } finally {
        if (inFlightEvaluations.get(key) === evaluation) {
          inFlightEvaluations.delete(key);
        }
      }
    },
  };
}

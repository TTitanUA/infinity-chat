import type { CreateMemoryCandidateInput, Repositories } from '@main/db/repositories';
import { decodeJson } from '@main/db/json';
import type { JsonValue, MessageRow, ProviderModelRow, ProviderRow } from '@main/db/schema';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import { resolveRuntimeChatModel } from '@main/chat/runtime-model-selection';
import { projectStoryMessagesForMemoryVisible } from '@main/story/story-message-projection';
import { candidateReviewConfidenceThreshold, parseMemorySettings } from '@shared/memory-settings';
import { storySceneSessionSettingsSchema } from '@shared/story-settings';
import {
  extractMemoryCandidatesFromMessages,
  type MemoryCandidateExtractor,
} from './memory-candidate-extractor';

export type MemoryExtractionWorkerDependencies = {
  readonly repositories: Repositories;
  readonly jobQueue: PostgresJobQueue;
  readonly extractors?: readonly MemoryCandidateExtractor[];
  readonly llmExtractor?: MemoryCandidateLlmExtractor;
};

export type MemoryExtractionWorkerResult = {
  readonly candidateCount: number;
  readonly createdCount: number;
  readonly reusedCount: number;
  readonly skippedReason?: 'stale-story-turn';
};

export type MemoryCandidateLlmExtractorInput = {
  readonly messages: readonly MessageRow[];
  readonly scope: {
    readonly projectId: string;
    readonly sessionId: string;
  };
  readonly provider: ProviderRow;
  readonly chatModel: ProviderModelRow;
};

export type MemoryCandidateLlmExtractor = {
  readonly extract: (
    input: MemoryCandidateLlmExtractorInput,
  ) => Promise<readonly CreateMemoryCandidateInput[]>;
};

const defaultRecentMessageLimit = 30;
const maxRecentMessageLimit = 80;
const staleStoryTurnResult = {
  candidateCount: 0,
  createdCount: 0,
  reusedCount: 0,
  skippedReason: 'stale-story-turn',
} as const satisfies MemoryExtractionWorkerResult;

type StoryExtractionJobValidation =
  | {
      readonly status: 'fresh';
      readonly sourceMessages?: readonly MessageRow[];
      readonly fallbackSourceMessageId?: string;
    }
  | { readonly status: 'stale' };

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

function isStoryNarratorTurnJob(details: JsonValue): boolean {
  return isJsonObject(details) && details.source === 'story-narrator-turn';
}

function getStringDetail(details: JsonValue, key: string): string | null {
  if (!isJsonObject(details)) {
    return null;
  }

  const value = details[key];

  return typeof value === 'string' && value.length > 0 ? value : null;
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

    const storyValidation = await validateStoryExtractionJob(
      dependencies.repositories,
      job.project_id,
      job.session_id,
      job.details_json,
    );

    if (storyValidation.status === 'stale') {
      await dependencies.jobQueue.updateProgress(job.id, {
        progress: 1,
        userStatus: 'Ход истории больше не требует извлечения памяти',
        detailsPatch: staleStoryTurnResult,
      });
      await dependencies.jobQueue.complete(job.id, staleStoryTurnResult);

      return staleStoryTurnResult;
    }

    const messages =
      storyValidation.sourceMessages ??
      (await dependencies.repositories.messages.listRecentMessages(
        job.session_id,
        getRecentMessageLimit(job.details_json),
      ));
    const scope = {
      projectId: job.project_id,
      sessionId: job.session_id,
    };
    const extractedCandidates = await extractCandidatesForJob(dependencies, messages, scope);
    const candidates = isStoryNarratorTurnJob(job.details_json)
      ? extractedCandidates.map((candidate) =>
          normalizeStoryCandidate(candidate, scope, storyValidation.fallbackSourceMessageId),
        )
      : extractedCandidates;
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

async function validateStoryExtractionJob(
  repositories: Repositories,
  projectId: string,
  sessionId: string,
  details: JsonValue,
): Promise<StoryExtractionJobValidation> {
  if (!isStoryNarratorTurnJob(details)) {
    return { status: 'fresh' };
  }

  const userMessageId = getStringDetail(details, 'userMessageId');
  const assistantMessageId = getStringDetail(details, 'assistantMessageId');

  if (userMessageId === null || assistantMessageId === null) {
    return { status: 'stale' };
  }

  const [session, userMessage, assistantMessage] = await Promise.all([
    repositories.sessions.getSession(sessionId),
    repositories.messages.getMessage(userMessageId),
    repositories.messages.getMessage(assistantMessageId),
  ]);

  if (session === null || session.project_id !== projectId) {
    return { status: 'stale' };
  }

  if (!isStoryScenePlayableForExtraction(session.settings_json)) {
    return { status: 'stale' };
  }

  if (
    userMessage === null ||
    assistantMessage === null ||
    userMessage.project_id !== projectId ||
    userMessage.session_id !== sessionId ||
    assistantMessage.project_id !== projectId ||
    assistantMessage.session_id !== sessionId ||
    userMessage.role !== 'user' ||
    assistantMessage.role !== 'assistant' ||
    userMessage.status !== 'complete' ||
    assistantMessage.status !== 'complete' ||
    assistantMessage.order_index <= userMessage.order_index
  ) {
    return { status: 'stale' };
  }

  return {
    status: 'fresh',
    sourceMessages: projectStoryMessagesForMemoryVisible([userMessage, assistantMessage]),
    fallbackSourceMessageId: assistantMessage.id,
  };
}

function isStoryScenePlayableForExtraction(settingsJson: JsonValue): boolean {
  const settings = decodeJson<unknown>(settingsJson);

  if (!isUnknownRecord(settings)) {
    return false;
  }

  const parsed = storySceneSessionSettingsSchema.safeParse(settings.story);

  if (!parsed.success) {
    return false;
  }

  return (
    (parsed.data.phase === 'ready' || parsed.data.phase === 'playing') &&
    !parsed.data.preparationRequired &&
    parsed.data.sceneSetup?.confirmed === true
  );
}

function normalizeStoryCandidate(
  candidate: CreateMemoryCandidateInput,
  scope: {
    readonly projectId: string;
    readonly sessionId: string;
  },
  fallbackSourceMessageId: string | undefined,
): CreateMemoryCandidateInput {
  return {
    ...candidate,
    scopeType: 'session',
    projectId: scope.projectId,
    sessionId: scope.sessionId,
    ...(candidate.sourceMessageId !== undefined
      ? { sourceMessageId: candidate.sourceMessageId }
      : fallbackSourceMessageId === undefined
        ? {}
        : { sourceMessageId: fallbackSourceMessageId }),
    metadata: withStoryExtractionMetadata(candidate.metadata),
  };
}

function withStoryExtractionMetadata(metadata: unknown): unknown {
  if (!isUnknownRecord(metadata)) {
    return { storySource: 'story-narrator-turn' };
  }

  return {
    ...metadata,
    storySource: 'story-narrator-turn',
  };
}

function isUnknownRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function extractCandidatesForJob(
  dependencies: MemoryExtractionWorkerDependencies,
  messages: readonly MessageRow[],
  scope: {
    readonly projectId: string;
    readonly sessionId: string;
  },
): Promise<readonly CreateMemoryCandidateInput[]> {
  if (dependencies.llmExtractor !== undefined) {
    try {
      const project = await dependencies.repositories.projects.getProject(scope.projectId);
      const session = await dependencies.repositories.sessions.getSession(scope.sessionId);

      if (project === null || session === null || session.project_id !== project.id) {
        throw new Error('Memory extraction project or session is unavailable.');
      }

      const modelSelection = await resolveRuntimeChatModel({
        repositories: dependencies.repositories,
        project,
        session,
      });

      if (modelSelection !== null) {
        const llmCandidates = await dependencies.llmExtractor.extract({
          messages,
          scope,
          provider: modelSelection.provider,
          chatModel: modelSelection.chatModel,
        });

        if (llmCandidates.length > 0) {
          return llmCandidates;
        }
      }
    } catch {
      // Fall through to deterministic markers so extraction jobs remain best-effort.
    }
  }

  return dependencies.extractors === undefined
    ? extractMemoryCandidatesFromMessages(messages, scope)
    : extractMemoryCandidatesFromMessages(messages, scope, {
        extractors: dependencies.extractors,
      });
}

import type { ChatContextAssemblyReport } from '@main/chat';
import type { ProjectRow, SessionRow } from '@main/db/schema';
import type { JournalService, RecordJournalEntryInput } from '@main/observability/journal-service';
import type { StoryCanonContext } from './story-canon-context';
import type { StoryRuntimeResponsePlan } from './story-runtime-setup';

export type StoryRuntimeJournal = Pick<JournalService, 'record'> &
  Partial<Pick<JournalService, 'list'>>;

type StoryContextAssemblyJournalModelSelection = {
  readonly chatModel: Pick<
    StoryRuntimeResponsePlan['modelSelection']['chatModel'],
    'id' | 'provider_model_id'
  >;
};

type StoryMemoryExtractionFailureJournalInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly runId: string;
  readonly userMessageId: string;
  readonly assistantMessageId: string;
  readonly memoryEnabled: boolean;
};

export async function recordStoryContextAssemblyJournal(
  journal: StoryRuntimeJournal | undefined,
  input: {
    readonly project: Pick<ProjectRow, 'id'>;
    readonly session: Pick<SessionRow, 'id'>;
    readonly providerId: string;
    readonly runId: string;
    readonly modelSelection: StoryContextAssemblyJournalModelSelection;
    readonly report: ChatContextAssemblyReport;
    readonly storyCanonContext: StoryCanonContext;
  },
): Promise<void> {
  await recordStoryJournalSafely(journal, {
    level: 'info',
    source: 'main',
    area: 'story',
    event: 'story.context_assembled',
    message: 'Assembled story context for provider request.',
    projectId: input.project.id,
    sessionId: input.session.id,
    providerId: input.providerId,
    runId: input.runId,
    details: {
      modelId: input.modelSelection.chatModel.id,
      providerModelId: input.modelSelection.chatModel.provider_model_id,
      storyCanon: {
        entityCount: input.storyCanonContext.entityCount,
        eventCount: input.storyCanonContext.eventCount,
        relationCount: input.storyCanonContext.relationCount,
        included: input.storyCanonContext.message !== null,
      },
      totalInputTokens: input.report.totalInputTokens,
      segmentCount: input.report.segments.length,
      decisionCount: input.report.decisions.length,
    },
    payload: input.report,
  });
}

export async function recordStoryMemoryExtractionPolicyFailureJournal(
  journal: StoryRuntimeJournal | undefined,
  input: {
    readonly input: StoryMemoryExtractionFailureJournalInput;
    readonly error: unknown;
  },
): Promise<void> {
  await recordStoryJournalSafely(journal, {
    level: 'warn',
    source: 'job',
    area: 'story',
    event: 'story.memory_extraction_policy.failed',
    message: 'Memory extraction policy failed after story narrator turn.',
    projectId: input.input.projectId,
    sessionId: input.input.sessionId,
    runId: input.input.runId,
    details: {
      projectId: input.input.projectId,
      sessionId: input.input.sessionId,
      runId: input.input.runId,
      userMessageId: input.input.userMessageId,
      assistantMessageId: input.input.assistantMessageId,
      memoryEnabled: input.input.memoryEnabled,
    },
    error: storyErrorToJournalError(input.error),
  });
}

export async function recordStorySceneContinuityFailureJournal(
  journal: StoryRuntimeJournal | undefined,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
    readonly runId: string;
    readonly userMessageId: string;
    readonly assistantMessageId: string;
    readonly error: unknown;
  },
): Promise<void> {
  await recordStoryJournalSafely(journal, {
    level: 'warn',
    source: 'main',
    area: 'story',
    event: 'story.scene_continuity.failed',
    message: 'Scene continuity update failed after story narrator turn.',
    projectId: input.projectId,
    sessionId: input.sessionId,
    runId: input.runId,
    details: {
      projectId: input.projectId,
      sessionId: input.sessionId,
      runId: input.runId,
      userMessageId: input.userMessageId,
      assistantMessageId: input.assistantMessageId,
    },
    error: storyErrorToJournalError(input.error),
  });
}

export async function recordStorySceneExtractV2FailureJournal(
  journal: StoryRuntimeJournal | undefined,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
    readonly runId: string;
    readonly userMessageId: string;
    readonly assistantMessageId: string;
    readonly error: unknown;
  },
): Promise<void> {
  await recordStoryJournalSafely(journal, {
    level: 'warn',
    source: 'main',
    area: 'story',
    event: 'story.scene_extract_v2.failed',
    message: 'Scene state extract (v2) failed after story narrator turn.',
    projectId: input.projectId,
    sessionId: input.sessionId,
    runId: input.runId,
    details: {
      projectId: input.projectId,
      sessionId: input.sessionId,
      runId: input.runId,
      userMessageId: input.userMessageId,
      assistantMessageId: input.assistantMessageId,
    },
    error: storyErrorToJournalError(input.error),
  });
}

export async function recordStoryJournalSafely(
  journal: StoryRuntimeJournal | undefined,
  input: RecordJournalEntryInput,
): Promise<void> {
  try {
    await journal?.record(input);
  } catch {
    // Journal writes are diagnostic-only.
  }
}

function storyErrorToJournalError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
    };
  }

  return {
    message: String(error),
  };
}

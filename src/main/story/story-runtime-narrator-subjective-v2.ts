import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type {
  MessageRow,
  ProjectRow,
  SessionRow,
  StorySubjectiveProposalRow,
} from '@main/db/schema';
import type { ProviderAdapter } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import type { StoryAgenticInputSplit } from '@shared/story-agentic-input';
import type { StoryNpcPrivateProposal } from '@shared/story-scene-memory';
import { readCurrentThoughtLifecycle } from './story-current-thought-lifecycle';
import {
  dedupeStorySubjectiveProposalDrafts,
  dedupeStorySubjectiveProposalDraftsAgainstPendingProposals,
} from './story-psyche-signal-proposals';
import type { StoryRuntimeEntityRef } from './story-runtime-context';
import { normalizeStorySubjectiveProposalDrafts } from './story-subjective-draft-normalization';
import {
  applyStorySubjectiveProposalQualityPolicy,
  createEmptyStorySubjectiveProposalQualitySummary,
} from './story-subjective-proposal-quality-policy';
import {
  runStoryV2SubjectiveProposalExtractor,
  type StoryV2SubjectiveExtractorTrace,
} from './story-v2-subjective-extract';

/**
 * Запись review-gated приватной памяти НПС хода v2 (шаг 9b/10 — см.
 * `00plans/story-turn-loop-v2-plan.md`). Прогоняет прозо-экстрактор и тот же review-gating, что и
 * легаси-путь (нормализация → дедуп против pending → quality-policy → очередь на ревью), но без
 * agentic-frame. Легаси `updateStoryNarratorSubjectiveProposalMetadata` в v2 пропускается (там
 * agenticFrame === null), поэтому durable-психику НПС в v2 пишет именно этот модуль.
 */
export async function updateStoryV2SubjectiveProposalMetadata(input: {
  readonly repositories: Pick<Repositories, 'storySubjective' | 'messages'>;
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly signal?: AbortSignal;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly userMessage: MessageRow;
  readonly assistantMessage: MessageRow;
  readonly turnRunId: string;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly holderEntityIds: readonly string[];
  readonly presentEntityIds: readonly string[];
  readonly npcPrivateProposals: readonly StoryNpcPrivateProposal[];
  readonly inputSplit: StoryAgenticInputSplit;
  readonly entityLabels?: ReadonlyMap<string, string>;
}): Promise<MessageRow> {
  if (input.holderEntityIds.length === 0) {
    return input.repositories.messages.updateMessage({
      id: input.assistantMessage.id,
      metadata: mergeStoryV2SubjectiveExtractMetadata(
        mergeStorySubjectiveProposalsMetadata(readMessageMetadata(input.assistantMessage), {
          status: 'skipped',
          items: [],
          quality: createEmptyStorySubjectiveProposalQualitySummary(),
        }),
        { status: 'skipped' },
      ),
    });
  }

  let trace: StoryV2SubjectiveExtractorTrace | null = null;

  try {
    const currentSubjectiveRows = await input.repositories.storySubjective.listStatesForHolders({
      projectId: input.project.id,
      sessionId: input.session.id,
      holderEntityIds: [...new Set([...input.holderEntityIds, ...input.presentEntityIds])],
    });
    const extractorDrafts = normalizeStorySubjectiveProposalDrafts(
      await runStoryV2SubjectiveProposalExtractor({
        adapter: input.adapter,
        providerId: input.providerId,
        model: input.model,
        settings: input.settings,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
        storyEntityRefs: input.storyEntityRefs,
        holderEntityIds: input.holderEntityIds,
        inputSplit: input.inputSplit,
        npcPrivateProposals: input.npcPrivateProposals,
        currentSubjectiveRows,
        finalProse: input.assistantMessage.content,
        ...(input.entityLabels === undefined ? {} : { entityLabels: input.entityLabels }),
        captureTrace: (captured) => {
          trace = captured;
        },
      }),
    );
    const pendingProposals = await input.repositories.storySubjective.listPendingProposals({
      projectId: input.project.id,
      sessionId: input.session.id,
    });
    const pendingDedupedDrafts = dedupeStorySubjectiveProposalDraftsAgainstPendingProposals(
      extractorDrafts,
      pendingProposals,
    );
    const dedupedDrafts = dedupeStorySubjectiveProposalDrafts(pendingDedupedDrafts);
    const policyResult = applyStorySubjectiveProposalQualityPolicy(dedupedDrafts);
    const subjectiveProposalQuality = policyResult.quality;
    const subjectiveExtractDebug = buildStoryV2SubjectiveExtractDebug({
      status: 'ok',
      trace,
      pipeline: {
        normalized: extractorDrafts.length,
        afterPendingDedupe: pendingDedupedDrafts.length,
        afterDraftDedupe: dedupedDrafts.length,
        kept: policyResult.drafts.length,
      },
    });

    const result = await input.repositories.storySubjective.createProposalsForAssistantMessage({
      projectId: input.project.id,
      sessionId: input.session.id,
      assistantMessageId: input.assistantMessage.id,
      proposals: policyResult.drafts.map((draft) => ({
        holderEntityId: draft.holderEntityId,
        targetEntityId: draft.targetEntityId,
        kind: draft.kind,
        stateKey: draft.stateKey,
        proposedValue: draft.proposedValue,
        turnRunId: input.turnRunId,
        userMessageId: input.userMessage.id,
        assistantMessageId: input.assistantMessage.id,
        source: 'extractor',
        rationale: draft.rationale,
      })),
      buildAssistantMetadata: (proposals) =>
        mergeStoryV2SubjectiveExtractMetadata(
          mergeStorySubjectiveProposalsMetadata(readMessageMetadata(input.assistantMessage), {
            status: 'ok',
            items: proposals.map(toSubjectiveProposalMetadataItem),
            quality: subjectiveProposalQuality,
          }),
          subjectiveExtractDebug,
        ),
    });

    return result.assistantMessage;
  } catch (error) {
    return input.repositories.messages.updateMessage({
      id: input.assistantMessage.id,
      metadata: mergeStoryV2SubjectiveExtractMetadata(
        mergeStorySubjectiveProposalsMetadata(readMessageMetadata(input.assistantMessage), {
          status: 'error',
          items: [],
          error: error instanceof Error ? error.message : 'Subjective proposal extraction failed.',
          quality: createEmptyStorySubjectiveProposalQualitySummary(),
        }),
        buildStoryV2SubjectiveExtractDebug({
          status: 'error',
          trace,
          error: error instanceof Error ? error.message : 'Subjective proposal extraction failed.',
        }),
      ),
    });
  }
}

/**
 * Свободный debug-блок 9b под `story.v2.subjectiveExtract`. Кладём именно в v2 (а не в строгий,
 * охраняемый `subjectiveProposals`), потому что v2-debug автор-владелец и не проходит фильтр
 * запрещённых полей — туда можно положить сырой ответ модели и постадийные счётчики отсева.
 */
function buildStoryV2SubjectiveExtractDebug(input: {
  readonly status: 'ok' | 'skipped' | 'error';
  readonly trace: StoryV2SubjectiveExtractorTrace | null;
  readonly pipeline?: {
    readonly normalized: number;
    readonly afterPendingDedupe: number;
    readonly afterDraftDedupe: number;
    readonly kept: number;
  };
  readonly error?: string;
}): Record<string, unknown> {
  const trace = input.trace;

  return {
    status: input.status,
    ...(input.error === undefined ? {} : { error: input.error }),
    ...(trace === null
      ? {}
      : {
          pipeline: {
            rawCandidates: trace.parseStats.rawCandidates,
            parsed: trace.parseStats.kept,
            droppedSchema: trace.parseStats.droppedSchema,
            droppedUnknownEntity: trace.parseStats.droppedUnknownEntity,
            droppedIdentity: trace.parseStats.droppedIdentity,
            ...(input.pipeline ?? {}),
          },
          trace: {
            systemPrompt: trace.systemPrompt,
            userPrompt: trace.userPrompt,
            rawResponse: trace.rawResponse,
          },
        }),
  };
}

function mergeStoryV2SubjectiveExtractMetadata(
  metadata: Record<string, unknown>,
  subjectiveExtract: Record<string, unknown>,
): Record<string, unknown> {
  const story = isRecord(metadata.story) ? metadata.story : {};
  const v2 = isRecord(story.v2) ? story.v2 : {};

  return {
    ...metadata,
    story: {
      ...story,
      v2: {
        ...v2,
        subjectiveExtract,
      },
    },
  };
}

function toSubjectiveProposalMetadataItem(proposal: StorySubjectiveProposalRow) {
  const proposedValue = isRecord(proposal.proposed_value_json) ? proposal.proposed_value_json : {};
  const summary = typeof proposedValue.summary === 'string' ? proposedValue.summary : '';
  const confidence =
    typeof proposedValue.confidence === 'number' && Number.isFinite(proposedValue.confidence)
      ? proposedValue.confidence
      : proposal.confidence;
  const currentThoughtLifecycle =
    proposal.kind === 'currentThought' ? readCurrentThoughtLifecycle(proposedValue) : null;

  return {
    id: proposal.id,
    holderEntityId: proposal.holder_entity_id,
    targetEntityId: proposal.target_entity_id,
    kind: proposal.kind,
    stateKey: proposal.state_key,
    summary,
    confidence,
    source: proposal.source,
    status: proposal.status,
    ...(currentThoughtLifecycle === null ? {} : { currentThoughtLifecycle }),
    ...(proposal.rationale.length === 0 ? {} : { rationale: proposal.rationale }),
  };
}

function mergeStorySubjectiveProposalsMetadata(
  metadata: Record<string, unknown>,
  subjectiveProposals: Record<string, unknown>,
): Record<string, unknown> {
  const story = isRecord(metadata.story) ? metadata.story : {};

  return {
    ...metadata,
    story: {
      ...story,
      subjectiveProposals,
    },
  };
}

function readMessageMetadata(message: MessageRow): Record<string, unknown> {
  const metadata = decodeJson<unknown>(message.metadata_json);

  return isRecord(metadata) ? metadata : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

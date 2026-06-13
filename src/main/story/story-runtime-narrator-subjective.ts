import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type {
  MessageRow,
  ProjectRow,
  SessionRow,
  StorySubjectiveProposalRow,
  StorySubjectiveStateRow,
} from '@main/db/schema';
import type { ProviderAdapter } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';
import type { StoryScenePreparation } from '@shared/story-settings';
import type { StorySubjectiveSource } from '@shared/story-subjective';
import { readCurrentThoughtLifecycle } from './story-current-thought-lifecycle';
import { createImageIntentProposalDrafts } from './story-image-intent-proposals';
import { createImagePoiseProposalDrafts } from './story-image-poise-proposals';
import { runStoryPlayerSelfReportProposalExtractor } from './story-player-self-report-proposals';
import {
  createPsycheSignalProposalDrafts,
  dedupeExtractorDraftsAgainstStorySubjectiveProposalDrafts,
  dedupeStorySubjectiveProposalDrafts,
  dedupeStorySubjectiveProposalDraftsAgainstPendingProposals,
} from './story-psyche-signal-proposals';
import type { StoryAgenticPipelineFrame } from './story-agentic-runtime';
import type { StoryRuntimeEntityRef } from './story-runtime-context';
import { normalizeStorySubjectiveProposalDrafts } from './story-subjective-draft-normalization';
import {
  runStorySubjectiveProposalExtractor,
  type StorySubjectiveProposalDraft,
} from './story-subjective-proposal-extractor';
import {
  applyStorySubjectiveProposalQualityPolicy,
  createEmptyStorySubjectiveProposalQualitySummary,
} from './story-subjective-proposal-quality-policy';

type RuntimeSubjectiveProposalDraft = StorySubjectiveProposalDraft & {
  readonly source?: StorySubjectiveSource;
};

export async function updateStoryNarratorSubjectiveProposalMetadata(input: {
  readonly repositories: Repositories;
  readonly adapter: ProviderAdapter;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly userMessage: MessageRow;
  readonly assistantMessage: MessageRow;
  readonly turnRunId: string;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly sceneSetup: StoryScenePreparation;
  readonly agenticFrame: StoryAgenticPipelineFrame | null;
  readonly characterAgentIntents: readonly StoryCharacterAgentIntent[];
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
}): Promise<MessageRow> {
  let subjectiveProposalQuality = createEmptyStorySubjectiveProposalQualitySummary();

  if (input.agenticFrame === null) {
    return input.repositories.messages.updateMessage({
      id: input.assistantMessage.id,
      metadata: mergeStorySubjectiveProposalsMetadata(readMessageMetadata(input.assistantMessage), {
        status: 'skipped',
        items: [],
        quality: subjectiveProposalQuality,
      }),
    });
  }

  try {
    const sceneStoryEntityRefs = selectSceneStoryEntityRefs({
      sceneSetup: input.sceneSetup,
      storyEntityRefs: input.storyEntityRefs,
      agenticFrame: input.agenticFrame,
    });
    const holderEntityIds = collectAgenticHolderEntityIds(input.agenticFrame);
    const presentEntityIds = collectAgenticPresentEntityIds({
      frame: input.agenticFrame,
      sceneSetup: input.sceneSetup,
    });
    const subjectiveRowHolderEntityIds = collectAgenticSubjectiveRowHolderEntityIds({
      holderEntityIds,
      presentEntityIds,
    });
    const currentSubjectiveRows = await input.repositories.storySubjective.listStatesForHolders({
      projectId: input.project.id,
      sessionId: input.session.id,
      holderEntityIds: subjectiveRowHolderEntityIds,
    });
    const extractorSubjectiveRows = filterStorySubjectiveRowsForHolders(
      currentSubjectiveRows,
      holderEntityIds,
    );
    const playerSelfReportDrafts = normalizeStorySubjectiveProposalDrafts(
      await runStoryPlayerSelfReportProposalExtractor({
        adapter: input.adapter,
        providerId: input.providerId,
        model: input.model,
        settings: input.settings,
        projectId: input.project.id,
        sessionId: input.session.id,
        storyEntityRefs: sceneStoryEntityRefs,
        frame: input.agenticFrame,
      }),
    );
    const signalDrafts = normalizeStorySubjectiveProposalDrafts(
      createPsycheSignalProposalDrafts({
        characterAgentIntents: input.characterAgentIntents,
        storyEntityRefs: sceneStoryEntityRefs,
        holderEntityIds,
      }),
    );
    const imageIntentDrafts = normalizeStorySubjectiveProposalDrafts(
      createImageIntentProposalDrafts({
        characterAgentIntents: input.characterAgentIntents,
        storyEntityRefs: sceneStoryEntityRefs,
        holderEntityIds,
        presentEntityIds,
      }),
    );
    const imagePoiseDrafts = normalizeStorySubjectiveProposalDrafts(
      createImagePoiseProposalDrafts({
        characterAgentIntents: input.characterAgentIntents,
        storyEntityRefs: sceneStoryEntityRefs,
        holderEntityIds,
        presentEntityIds,
        currentSubjectiveRows,
      }),
    );
    const deterministicDrafts = dedupeStorySubjectiveProposalDrafts([
      ...playerSelfReportDrafts,
      ...signalDrafts,
      ...imageIntentDrafts,
      ...imagePoiseDrafts,
    ]);
    subjectiveProposalQuality =
      applyStorySubjectiveProposalQualityPolicy(deterministicDrafts).quality;
    const extractorDrafts = normalizeStorySubjectiveProposalDrafts(
      await runStorySubjectiveProposalExtractor({
        adapter: input.adapter,
        providerId: input.providerId,
        model: input.model,
        settings: input.settings,
        projectId: input.project.id,
        sessionId: input.session.id,
        storyEntityRefs: sceneStoryEntityRefs,
        presentEntityIds,
        frame: input.agenticFrame,
        characterAgentIntents: input.characterAgentIntents,
        finalAssistantText: input.assistantMessage.content,
        currentSubjectiveRows: extractorSubjectiveRows,
      }),
    );
    const drafts: RuntimeSubjectiveProposalDraft[] = [
      ...deterministicDrafts,
      ...dedupeExtractorDraftsAgainstStorySubjectiveProposalDrafts(
        extractorDrafts,
        deterministicDrafts,
      ),
    ];
    const pendingProposals = await input.repositories.storySubjective.listPendingProposals({
      projectId: input.project.id,
      sessionId: input.session.id,
    });
    const pendingFilteredDrafts = dedupeStorySubjectiveProposalDraftsAgainstPendingProposals(
      drafts,
      pendingProposals,
    );
    const policyResult = applyStorySubjectiveProposalQualityPolicy(pendingFilteredDrafts);
    subjectiveProposalQuality = policyResult.quality;
    const qualityDrafts = policyResult.drafts as RuntimeSubjectiveProposalDraft[];

    const result = await input.repositories.storySubjective.createProposalsForAssistantMessage({
      projectId: input.project.id,
      sessionId: input.session.id,
      assistantMessageId: input.assistantMessage.id,
      proposals: qualityDrafts.map((draft) => ({
        holderEntityId: draft.holderEntityId,
        targetEntityId: draft.targetEntityId,
        kind: draft.kind,
        stateKey: draft.stateKey,
        proposedValue: draft.proposedValue,
        turnRunId: input.turnRunId,
        userMessageId: input.userMessage.id,
        assistantMessageId: input.assistantMessage.id,
        source: draft.source ?? 'extractor',
        rationale: draft.rationale,
      })),
      buildAssistantMetadata: (proposals) =>
        mergeStorySubjectiveProposalsMetadata(readMessageMetadata(input.assistantMessage), {
          status: 'ok',
          items: proposals.map(toSubjectiveProposalMetadataItem),
          quality: subjectiveProposalQuality,
        }),
    });

    return result.assistantMessage;
  } catch {
    return input.repositories.messages.updateMessage({
      id: input.assistantMessage.id,
      metadata: mergeStorySubjectiveProposalsMetadata(readMessageMetadata(input.assistantMessage), {
        status: 'error',
        items: [],
        error: 'Subjective proposal extraction failed.',
        quality: subjectiveProposalQuality,
      }),
    });
  }
}

function collectAgenticHolderEntityIds(frame: StoryAgenticPipelineFrame): string[] {
  return [...new Set(frame.actors.map((actor) => actor.entityId))];
}

function collectAgenticSubjectiveRowHolderEntityIds(input: {
  readonly holderEntityIds: readonly string[];
  readonly presentEntityIds: readonly string[];
}): string[] {
  return [...new Set([...input.holderEntityIds, ...input.presentEntityIds])];
}

function filterStorySubjectiveRowsForHolders(
  rows: readonly StorySubjectiveStateRow[],
  holderEntityIds: readonly string[],
): StorySubjectiveStateRow[] {
  const allowedHolderEntityIds = new Set(holderEntityIds);

  return rows.filter((row) => allowedHolderEntityIds.has(row.holder_entity_id));
}

function collectAgenticPresentEntityIds(input: {
  readonly frame: StoryAgenticPipelineFrame;
  readonly sceneSetup: StoryScenePreparation;
}): string[] {
  return [
    ...new Set([
      ...input.sceneSetup.participants,
      ...input.frame.actors.map((actor) => actor.entityId),
    ]),
  ];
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

function selectSceneStoryEntityRefs(input: {
  readonly sceneSetup: StoryScenePreparation;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly agenticFrame: StoryAgenticPipelineFrame | null;
}): StoryRuntimeEntityRef[] {
  const sceneEntityIds = new Set([
    ...input.sceneSetup.participants,
    ...input.sceneSetup.npcAgents.map((agent) => agent.entityId),
    ...input.sceneSetup.references.storyEntityIds,
    ...(input.agenticFrame?.actors.map((actor) => actor.entityId) ?? []),
  ]);

  return input.storyEntityRefs.filter((ref) => sceneEntityIds.has(ref.id));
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

  if (!isRecord(metadata)) {
    return {};
  }

  return metadata;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

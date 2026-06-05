import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import { storySubjectiveKindValues } from '@shared/story-subjective';
import type { StoryAgenticPipelineFrame } from './story-agentic-runtime';
import type { StoryRuntimeEntityRef } from './story-runtime-context';
import {
  parseStorySubjectiveProposalExtraction,
  type StorySubjectiveProposalDraft,
} from './story-subjective-proposal-extractor';

export type PlayerSelfReportProposalDraft = StorySubjectiveProposalDraft & {
  readonly source: 'manual';
};

export type RunStoryPlayerSelfReportProposalExtractorInput = {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly projectId: string;
  readonly sessionId: string;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly frame: StoryAgenticPipelineFrame;
};

export async function runStoryPlayerSelfReportProposalExtractor(
  input: RunStoryPlayerSelfReportProposalExtractorInput,
): Promise<PlayerSelfReportProposalDraft[]> {
  const playerSelfReport = readPlayerSelfReport(input.frame).trim();
  const holderEntityId = resolvePlayerSelfReportHolderEntityId(input.frame);

  if (playerSelfReport.length === 0 || holderEntityId === null) {
    return [];
  }

  const completion = await input.adapter.completeChat({
    providerId: input.providerId,
    model: input.model,
    settings: input.settings,
    messages: buildPlayerSelfReportProposalExtractorMessages({
      ...input,
      holderEntityId,
      playerSelfReport,
    }),
    signal: new AbortController().signal,
  });

  return parseStorySubjectiveProposalExtraction(completion.content, {
    knownEntityIds: collectKnownEntityIds(input),
  })
    .filter((draft) => draft.holderEntityId === holderEntityId)
    .map((draft) => ({
      ...draft,
      proposedValue: {
        ...draft.proposedValue,
        details: {
          ...draft.proposedValue.details,
          source: 'playerSelfReport',
        },
      },
      source: 'manual' as const,
    }));
}

export function resolvePlayerSelfReportHolderEntityId(
  frame: StoryAgenticPipelineFrame,
): string | null {
  const playerActors = frame.actors.filter((actor) => actor.controller === 'player');

  return playerActors.length === 1 ? playerActors[0]!.entityId : null;
}

function buildPlayerSelfReportProposalExtractorMessages(
  input: RunStoryPlayerSelfReportProposalExtractorInput & {
    readonly holderEntityId: string;
    readonly playerSelfReport: string;
  },
): ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'story player self-report proposal extraction request',
        'Extract pending subjective state proposals from the player-character private self-report only.',
        'Use complete JSON only. Do not stream and do not return markdown.',
        'The holderEntityId must be the provided single player actor id. Do not create proposals for any other holder.',
        'Use null targetEntityId for self/current state, or a known scene entity id for a target.',
        'A player motivation can become a drive proposal when it describes persistent private motivation.',
        'drive is private, self-only/default after normalization, useful for intent/restraint, and not public truth or literal prose leakage.',
        `Allowed subjective kinds: ${storySubjectiveKindValues.join(', ')}.`,
        'Return shape: {"proposals":[{"holderEntityId":"...","targetEntityId":null,"kind":"currentThought","stateKey":"...","proposedValue":{"summary":"...","evidence":["..."],"confidence":0.5,"polarity":0,"band":null,"details":{}},"rationale":"..."}]}.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `projectId: ${input.projectId}`,
        `sessionId: ${input.sessionId}`,
        `singlePlayerActorEntityId: ${input.holderEntityId}`,
        '',
        'Known scene entity refs JSON:',
        JSON.stringify(sanitizeEntityRefs(input.storyEntityRefs)),
        '',
        'Actors JSON:',
        JSON.stringify(sanitizeActors(input.frame.actors)),
        '',
        'playerSelfReport:',
        input.playerSelfReport,
      ].join('\n'),
    },
  ];
}

function readPlayerSelfReport(frame: StoryAgenticPipelineFrame): string {
  const input = frame.input as { readonly playerSelfReport?: unknown };

  return typeof input.playerSelfReport === 'string' ? input.playerSelfReport : '';
}

function collectKnownEntityIds(input: RunStoryPlayerSelfReportProposalExtractorInput): string[] {
  return [
    ...new Set([
      ...input.storyEntityRefs.map((ref) => ref.id),
      ...input.frame.actors.map((actor) => actor.entityId),
    ]),
  ];
}

function sanitizeEntityRefs(refs: readonly StoryRuntimeEntityRef[]) {
  return refs.map((ref) => ({
    id: ref.id,
    kindId: ref.kindId,
    label: ref.label,
    refSlug: ref.refSlug,
  }));
}

function sanitizeActors(actors: StoryAgenticPipelineFrame['actors']) {
  return actors.map((actor) => ({
    entityId: actor.entityId,
    controller: actor.controller,
    roleLabel: actor.roleLabel,
  }));
}

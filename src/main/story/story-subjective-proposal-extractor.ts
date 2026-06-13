import { z } from 'zod';
import type { StorySubjectiveStateRow } from '@main/db/schema';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';
import {
  storySubjectiveKindSchema,
  storySubjectiveKindValues,
  storySubjectiveValueSchema,
  type StorySubjectiveKind,
  type StorySubjectiveValue,
} from '@shared/story-subjective';
import {
  assertStorySubjectiveIdentity,
  isStorySubjectiveSelfDefaultKind,
} from '@shared/story-subjective-identity';
import type { StoryAgenticPipelineFrame } from './story-agentic-runtime';
import { isCurrentThoughtInactiveValue } from './story-current-thought-lifecycle';
import {
  STORY_CURRENT_THOUGHT_STATE_KEY,
  STORY_DRIVE_STATE_KEY,
} from './story-subjective-draft-normalization';
import type { StoryRuntimeEntityRef } from './story-runtime-context';

export type StorySubjectiveProposalDraft = {
  readonly holderEntityId: string;
  readonly targetEntityId: string | null;
  readonly kind: StorySubjectiveKind;
  readonly stateKey: string;
  readonly proposedValue: StorySubjectiveValue;
  readonly rationale: string;
};

export type ParseStorySubjectiveProposalExtractionInput = {
  readonly knownEntityIds: readonly string[];
};

export type RunStorySubjectiveProposalExtractorInput = {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly projectId: string;
  readonly sessionId: string;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly presentEntityIds: readonly string[];
  readonly frame: StoryAgenticPipelineFrame;
  readonly characterAgentIntents: readonly StoryCharacterAgentIntent[];
  readonly finalAssistantText: string;
  readonly currentSubjectiveRows?: readonly StorySubjectiveStateRow[];
};

const generatedProposalSchema = z
  .object({
    holderEntityId: z.string().trim().min(1),
    targetEntityId: z.string().trim().min(1).nullable().default(null),
    kind: storySubjectiveKindSchema,
    stateKey: z.string().trim().min(1).max(160),
    proposedValue: storySubjectiveValueSchema,
    rationale: z.string().trim().max(2000).default(''),
  })
  .strip();

export async function runStorySubjectiveProposalExtractor(
  input: RunStorySubjectiveProposalExtractorInput,
): Promise<StorySubjectiveProposalDraft[]> {
  const completion = await input.adapter.completeChat({
    providerId: input.providerId,
    model: input.model,
    settings: input.settings,
    messages: buildSubjectiveProposalExtractorMessages(input),
    signal: new AbortController().signal,
  });

  return parseStorySubjectiveProposalExtraction(completion.content, {
    knownEntityIds: collectKnownEntityIds(input),
  });
}

export function parseStorySubjectiveProposalExtraction(
  rawText: string,
  input: ParseStorySubjectiveProposalExtractionInput,
): StorySubjectiveProposalDraft[] {
  const knownEntityIds = new Set(input.knownEntityIds);
  const json = parseJsonObjectFromProviderText(rawText);
  const proposals = readProposalCandidates(json);
  const drafts: StorySubjectiveProposalDraft[] = [];

  for (const proposal of proposals) {
    const parsed = generatedProposalSchema.safeParse(proposal);

    if (!parsed.success) {
      continue;
    }

    if (!knownEntityIds.has(parsed.data.holderEntityId)) {
      continue;
    }

    if (parsed.data.targetEntityId !== null && !knownEntityIds.has(parsed.data.targetEntityId)) {
      continue;
    }

    if (!isParseableStorySubjectiveIdentity(parsed.data)) {
      continue;
    }

    drafts.push(parsed.data);
  }

  return drafts;
}

function isParseableStorySubjectiveIdentity(proposal: StorySubjectiveProposalDraft): boolean {
  if (isStorySubjectiveSelfDefaultKind(proposal.kind)) {
    return true;
  }

  try {
    assertStorySubjectiveIdentity(proposal);
    return true;
  } catch {
    return false;
  }
}

function buildSubjectiveProposalExtractorMessages(
  input: RunStorySubjectiveProposalExtractorInput,
): ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'You extract subjective state proposals only.',
        'Return strict JSON without markdown.',
        'Все proposedValue.summary, proposedValue.evidence и rationale пиши на русском языке проекта; JSON-ключи остаются как в схеме.',
        'Не оставляй безымянные местоимения про присутствующих персонажей: если предложение о ком-то конкретном, называй targetEntityId через имя или refSlug в summary/rationale.',
        'currentThought и drive описывают внутренний слот holder self/default; если смысл про отношение holder к другому персонажу, создай отдельный направленный sentiment, belief, phantom или desiredImage proposal с targetEntityId.',
        'Не копируй английские технические подсказки в пользовательские текстовые поля.',
        'Do not create durable canon.',
        'Do not infer private facts unless the holder directly expressed or noticed them.',
        'NPCs understand image management and can try to shape phantoms.',
        'Treat frame.input.playerSelfReport as holder self-report from the player character, but manual drafts may already cover it.',
        'Treat characterAgentIntents[].psycheSignals as holder self-reports with higher authority than free feeling/noticed text.',
        'Do not duplicate the same holder/target/kind/stateKey when manual player self-report or NPC psyche signal drafts already cover it.',
        'Deterministic imageIntent drafts may already cover desiredImage changes.',
        'Do not create near-duplicate desiredImage proposals for the same holder/audience/image attempt, even with a different stateKey.',
        'Deterministic image-poise drafts may already cover phantom changes.',
        'Do not duplicate the same audience/target/image attempt as phantom, even with a different stateKey.',
        'Use currentThought lifecycle markers as review-first proposal metadata, not as a scheduler or automatic expiry job.',
        'currentThought inactive markers: details.currentThoughtLifecycle "cleared" means no active private thought remains, "expired" means the prior thought is stale, and "suppressed" means the thought should not be used as prompt context.',
        'currentThought active marker: details.currentThoughtLifecycle "refocused" means a new active private thought deliberately replaces the older focus.',
        'drive is a private persistent motivation/drive, self-only with stateKey "default"; proposal normalization will force targetEntityId null and stateKey "default".',
        'Drive may shape intent, restraint, speech/action choice, and future self-report, but it is not public truth or literal prose to leak.',
        `Allowed subjective kinds: ${storySubjectiveKindValues.join(', ')}.`,
        'Return shape: {"proposals":[{"holderEntityId":"...","targetEntityId":null,"kind":"sentiment","stateKey":"...","proposedValue":{"summary":"...","evidence":["..."],"confidence":0.5,"polarity":0,"band":null,"details":{}},"rationale":"..."}]}.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `projectId: ${input.projectId}`,
        `sessionId: ${input.sessionId}`,
        '',
        'Known scene entity refs JSON:',
        JSON.stringify(sanitizeEntityRefs(input.storyEntityRefs)),
        '',
        'Agentic input split JSON:',
        JSON.stringify({
          playerAction: input.frame.input.playerAction,
          playerSelfReport: input.frame.input.playerSelfReport,
          oocDirective: input.frame.input.oocDirective,
        }),
        '',
        'Actors JSON:',
        JSON.stringify(sanitizeActors(input.frame.actors)),
        '',
        'Planner frame JSON:',
        JSON.stringify(input.frame.planner),
        '',
        'Composer frame JSON:',
        JSON.stringify(input.frame.composer),
        '',
        'Character agent sanitized intents JSON:',
        JSON.stringify(input.characterAgentIntents.map(sanitizeCharacterAgentIntent)),
        '',
        'Current subjective rows JSON:',
        JSON.stringify(sanitizeSubjectiveRows(input.currentSubjectiveRows ?? [], input)),
        '',
        'Final assistant text:',
        input.finalAssistantText,
      ].join('\n'),
    },
  ];
}

function collectKnownEntityIds(input: RunStorySubjectiveProposalExtractorInput): string[] {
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

function sanitizeCharacterAgentIntent(intent: StoryCharacterAgentIntent) {
  return {
    entityId: intent.entityId,
    displayName: intent.displayName,
    status: intent.status,
    feeling: intent.feeling,
    noticed: intent.noticed,
    imageIntent: intent.imageIntent,
    psycheSignals: intent.psycheSignals,
    publicIntent: intent.publicIntent,
    speech: intent.speech,
    action: intent.action,
    visibleEmotion: intent.visibleEmotion,
    publicConstraints: intent.publicConstraints,
    error: intent.error,
  };
}

function sanitizeSubjectiveRows(
  rows: readonly StorySubjectiveStateRow[],
  input: RunStorySubjectiveProposalExtractorInput,
) {
  const presentEntityIds = new Set(input.presentEntityIds);
  const activeCurrentThoughtRowIds = selectActiveCurrentThoughtPromptRowIds(rows, presentEntityIds);

  return rows
    .filter((row) =>
      isSubjectiveRowVisibleInPrompt(row, presentEntityIds, activeCurrentThoughtRowIds),
    )
    .map((row) => {
      const value = storySubjectiveValueSchema.safeParse(row.value_json);

      if (!value.success) {
        return null;
      }

      if (row.kind === 'currentThought' && isCurrentThoughtInactiveValue(row.value_json)) {
        return null;
      }

      return {
        holderEntityId: row.holder_entity_id,
        targetEntityId: row.target_entity_id,
        kind: row.kind,
        stateKey: row.state_key,
        value: {
          summary: value.data.summary,
          confidence: value.data.confidence,
          polarity: value.data.polarity,
          band: value.data.band,
        },
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);
}

function isSubjectiveRowVisibleInPrompt(
  row: StorySubjectiveStateRow,
  presentEntityIds: ReadonlySet<string>,
  activeCurrentThoughtRowIds: ReadonlySet<string>,
): boolean {
  if (!presentEntityIds.has(row.holder_entity_id)) {
    return false;
  }

  if (row.kind === 'currentThought') {
    return activeCurrentThoughtRowIds.has(row.id);
  }

  if (row.kind === 'drive') {
    return row.target_entity_id === null && row.state_key === STORY_DRIVE_STATE_KEY;
  }

  if (row.target_entity_id === null) {
    return false;
  }

  return presentEntityIds.has(row.target_entity_id);
}

function selectActiveCurrentThoughtPromptRowIds(
  rows: readonly StorySubjectiveStateRow[],
  presentEntityIds: ReadonlySet<string>,
): ReadonlySet<string> {
  const rowsByHolder = new Map<string, StorySubjectiveStateRow[]>();

  for (const row of rows) {
    if (!isCurrentThoughtPromptCandidate(row, presentEntityIds)) {
      continue;
    }

    rowsByHolder.set(row.holder_entity_id, [
      ...(rowsByHolder.get(row.holder_entity_id) ?? []),
      row,
    ]);
  }

  const selectedIds = new Set<string>();

  for (const holderRows of rowsByHolder.values()) {
    const [selected] = [...holderRows].sort(compareCurrentThoughtRows);

    if (selected !== undefined && !isCurrentThoughtInactiveValue(selected.value_json)) {
      selectedIds.add(selected.id);
    }
  }

  return selectedIds;
}

function isCurrentThoughtPromptCandidate(
  row: StorySubjectiveStateRow,
  presentEntityIds: ReadonlySet<string>,
): boolean {
  return (
    row.kind === 'currentThought' &&
    presentEntityIds.has(row.holder_entity_id) &&
    (row.target_entity_id === null || row.target_entity_id === row.holder_entity_id)
  );
}

function compareCurrentThoughtRows(
  left: StorySubjectiveStateRow,
  right: StorySubjectiveStateRow,
): number {
  const leftTier = left.state_key === STORY_CURRENT_THOUGHT_STATE_KEY ? 0 : 1;
  const rightTier = right.state_key === STORY_CURRENT_THOUGHT_STATE_KEY ? 0 : 1;

  if (leftTier !== rightTier) {
    return leftTier - rightTier;
  }

  const leftUpdatedAt = toTimestamp(left.updated_at);
  const rightUpdatedAt = toTimestamp(right.updated_at);

  if (leftUpdatedAt !== rightUpdatedAt) {
    return rightUpdatedAt - leftUpdatedAt;
  }

  return left.id.localeCompare(right.id);
}

function toTimestamp(value: Date | string): number {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

function readProposalCandidates(json: unknown): readonly unknown[] {
  if (Array.isArray(json)) {
    return json;
  }

  if (isRecord(json) && Array.isArray(json.proposals)) {
    return json.proposals;
  }

  return [];
}

function parseJsonObjectFromProviderText(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/iu)?.[1]?.trim();
  const firstBraceIndex = trimmed.indexOf('{');
  const lastBraceIndex = trimmed.lastIndexOf('}');
  const braced =
    firstBraceIndex >= 0 && lastBraceIndex > firstBraceIndex
      ? trimmed.slice(firstBraceIndex, lastBraceIndex + 1)
      : undefined;
  const candidates = [fenced, trimmed, braced].filter(
    (candidate): candidate is string => candidate !== undefined && candidate.length > 0,
  );

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Try the next extraction strategy.
    }
  }

  return {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

import { z } from 'zod';
import {
  storySubjectiveKindSchema,
  storySubjectiveValueSchema,
  type StorySubjectiveKind,
  type StorySubjectiveValue,
} from '@shared/story-subjective';
import {
  assertStorySubjectiveIdentity,
  isStorySubjectiveSelfDefaultKind,
} from '@shared/story-subjective-identity';

/**
 * Парсер субъективных пропозалов (ход v2 — см. `00plans/story-turn-loop-v2-plan.md`).
 *
 * После сноса старого хода остался только разбор ответа модели в черновики пропозалов. Промпт под
 * экстракцию собирает потребитель (v2 `story-v2-subjective-extract.ts`); здесь — общий контракт
 * черновика + строгая фильтрация по известным сущностям и идентичности.
 */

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

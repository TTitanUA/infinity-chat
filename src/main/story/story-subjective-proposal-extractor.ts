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

/**
 * Счётчики причин отсева — для наблюдаемости 9b (см. `00plans/story-turn-loop-v2-plan.md`). Малая
 * локальная модель часто слегка ломает форму `proposedValue`; без этих счётчиков «модель ничего не
 * вернула» и «мы всё выкинули на парсе» неразличимы в метаданных хода.
 */
export type StorySubjectiveProposalParseStats = {
  readonly rawCandidates: number;
  readonly kept: number;
  readonly droppedSchema: number;
  readonly droppedUnknownEntity: number;
  readonly droppedIdentity: number;
};

export type ParseStorySubjectiveProposalExtractionResult = {
  readonly drafts: StorySubjectiveProposalDraft[];
  readonly stats: StorySubjectiveProposalParseStats;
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
  return parseStorySubjectiveProposalExtractionWithStats(rawText, input).drafts;
}

/**
 * Как `parseStorySubjectiveProposalExtraction`, но возвращает ещё и постадийные счётчики отсева.
 *
 * Парс намеренно снисходителен к второстепенным полям `proposedValue` (лишние ключи срезаются,
 * пропущенные `polarity`/`band`/`evidence`/`details` дефолтятся, диапазоны зажимаются): курировать
 * качество — задача quality-policy, а не парсера. Жёстко по-прежнему отсеиваются только проблемы
 * существа: пустой summary, confidence вне диапазона, запрещённые поля в details, неизвестные
 * сущности и нарушения identity-инвариантов.
 */
export function parseStorySubjectiveProposalExtractionWithStats(
  rawText: string,
  input: ParseStorySubjectiveProposalExtractionInput,
): ParseStorySubjectiveProposalExtractionResult {
  const knownEntityIds = new Set(input.knownEntityIds);
  const json = parseJsonObjectFromProviderText(rawText);
  const proposals = readProposalCandidates(json);
  const drafts: StorySubjectiveProposalDraft[] = [];
  let droppedSchema = 0;
  let droppedUnknownEntity = 0;
  let droppedIdentity = 0;

  for (const proposal of proposals) {
    const parsed = generatedProposalSchema.safeParse(coerceGeneratedProposal(proposal));

    if (!parsed.success) {
      droppedSchema += 1;
      continue;
    }

    if (
      !knownEntityIds.has(parsed.data.holderEntityId) ||
      (parsed.data.targetEntityId !== null && !knownEntityIds.has(parsed.data.targetEntityId))
    ) {
      droppedUnknownEntity += 1;
      continue;
    }

    if (!isParseableStorySubjectiveIdentity(parsed.data)) {
      droppedIdentity += 1;
      continue;
    }

    drafts.push(parsed.data);
  }

  return {
    drafts,
    stats: {
      rawCandidates: proposals.length,
      kept: drafts.length,
      droppedSchema,
      droppedUnknownEntity,
      droppedIdentity,
    },
  };
}

/**
 * Срезает лишние ключи и дефолтит/зажимает второстепенные поля `proposedValue`, чтобы одна мелкая
 * оплошность формы у локальной модели не убивала весь пропозал. `summary` и `confidence` не
 * трогаем — это поля существа, их валидирует строгая схема.
 */
function coerceGeneratedProposal(proposal: unknown): unknown {
  if (!isRecord(proposal)) {
    return proposal;
  }

  const value = proposal.proposedValue;

  if (!isRecord(value)) {
    return proposal;
  }

  const evidence = Array.isArray(value.evidence)
    ? value.evidence.filter((entry): entry is string => typeof entry === 'string')
    : typeof value.evidence === 'string' && value.evidence.trim().length > 0
      ? [value.evidence]
      : [];

  return {
    ...proposal,
    proposedValue: {
      summary: value.summary,
      evidence,
      confidence: value.confidence,
      polarity: clampNumber(value.polarity, -1, 1, 0),
      band: clampBand(value.band),
      details: isRecord(value.details) ? value.details : {},
      aboutAttribute: readOptionalAttributeKey(value.aboutAttribute),
    },
  };
}

function readOptionalAttributeKey(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, value));
}

function clampBand(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }

  return Math.min(3, Math.max(-3, Math.round(value)));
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

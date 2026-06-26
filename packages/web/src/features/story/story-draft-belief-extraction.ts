import {
  classifyBeliefVsTruth,
  type StoryBeliefTruthVerdict,
} from '@shared/story-belief-truth';

/**
 * Ф6c (opt-in T3 from draft): a pure model that asks the chat assistant for the lasting BELIEFS
 * characters hold about each other as written in the project draft, and parses them into reviewable
 * candidates. Holder/target resolve deterministically against the roster; `aboutAttribute` optionally
 * pins a belief to a target attribute so it is verdicted vs truth. Content is independent of truth
 * (a draft may establish a character's WRONG impression). Candidates are surfaced default-OFF — the
 * author opts each in — and persisted via `storyCodex:authorCharacterBelief`. This is the bulk/draft
 * cousin of the per-character `belief_patch` tool (Ф6b).
 */

export const DRAFT_BELIEF_EXTRACTION_TOOL_NAME = 'draft.extract_beliefs';

export type DraftBeliefRosterEntry = {
  readonly id: string;
  readonly label: string;
  readonly refSlug: string;
  readonly name?: string | null;
  readonly attributes?: unknown;
};

export type DraftBeliefCandidate = {
  readonly aboutAttribute: string | null;
  readonly belief: string;
  readonly confidence: number;
  readonly holderEntityId: string;
  readonly holderLabel: string;
  readonly id: string;
  readonly provenance: string;
  readonly targetEntityId: string;
  readonly targetLabel: string;
  readonly verdict: StoryBeliefTruthVerdict;
};

const DEFAULT_BELIEF_CONFIDENCE = 0.6;
const PROVENANCE_MAX = 280;

export function buildDraftBeliefExtractionPrompt(input: {
  readonly draftMarkdown: string;
  readonly roster: readonly DraftBeliefRosterEntry[];
  readonly instructions?: string;
  /** When set, scope the extraction to beliefs HELD BY this one character (holder fixed). */
  readonly holderLabel?: string;
}): string {
  const instructions = input.instructions?.trim();
  const holderLabel = input.holderLabel?.trim();
  const scoped = holderLabel !== undefined && holderLabel.length > 0;

  return [
    scoped
      ? `Ты служебный помощник интерактивной истории. Извлеки из черновика устойчивые УБЕЖДЕНИЯ персонажа «${holderLabel}» о ДРУГИХ персонажах — что именно ОН думает/знает о них (в т.ч. возможно ошибочно).`
      : 'Ты служебный помощник интерактивной истории. Извлеки из черновика устойчивые УБЕЖДЕНИЯ персонажей друг о друге — что один персонаж думает/знает о другом (в т.ч. возможно ошибочно).',
    'Это НЕ объективные факты о персонаже (те — атрибуты), а его субъективная трактовка другого. Бери только то, что ЯВНО следует из черновика, не выдумывай.',
    scoped
      ? `holder ВСЕГДА = «${holderLabel}»; target — о ком его убеждение (имена или refSlug строго из списка ниже, кроме самого holder'а).`
      : 'holder — носитель убеждения; target — о ком; имена или refSlug строго из списка ниже.',
    'aboutAttribute — ключ атрибута цели, если убеждение о конкретном атрибуте (иначе null). belief — формулировка одной-двумя фразами. confidence — 0..1. source — короткая цитата/отсылка к месту черновика.',
    'Если устойчивых убеждений нет, верни {"beliefs":[]}.',
    'Формат строго JSON без markdown:',
    '{"beliefs":[{"holder":"имя или refSlug","target":"имя или refSlug","aboutAttribute":null,"belief":"...","confidence":0.7,"source":"цитата из черновика"}]}',
    instructions === undefined || instructions.length === 0
      ? null
      : `Дополнительная инструкция автора: ${instructions}`,
    '',
    'Персонажи (holder и target строго отсюда):',
    formatRoster(input.roster),
    '',
    'Черновик истории:',
    input.draftMarkdown.trim().length === 0 ? '(черновик пуст)' : input.draftMarkdown.trim(),
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function parseDraftBeliefCandidates(
  rawText: string,
  roster: readonly DraftBeliefRosterEntry[],
): DraftBeliefCandidate[] {
  const items = readBeliefArray(rawText);
  const result: DraftBeliefCandidate[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const candidate = buildCandidate(item, roster);

    if (candidate === null || seen.has(candidate.id)) {
      continue;
    }

    seen.add(candidate.id);
    result.push(candidate);
  }

  return result;
}

function buildCandidate(
  item: Record<string, unknown>,
  roster: readonly DraftBeliefRosterEntry[],
): DraftBeliefCandidate | null {
  const holder = resolveEntity(readString(item.holder), roster);
  const target = resolveEntity(readString(item.target), roster);
  const belief = readString(item.belief) ?? readString(item.summary) ?? readString(item.text);

  if (holder === null || target === null || holder.id === target.id || belief === null) {
    return null;
  }

  const trimmedBelief = belief.trim();

  if (trimmedBelief.length === 0) {
    return null;
  }

  const aboutAttributeRaw = readString(item.aboutAttribute) ?? readString(item.attributeKey);
  const aboutAttribute =
    aboutAttributeRaw === null || aboutAttributeRaw.trim().length === 0
      ? null
      : aboutAttributeRaw.trim();
  const confidence = clampConfidence(readNumber(item.confidence));
  const verdict =
    aboutAttribute === null
      ? 'unlinked'
      : classifyBeliefVsTruth(
          { aboutAttribute, summary: trimmedBelief, confidence },
          { attributes: asRecord(target.attributes) },
        );

  return {
    aboutAttribute,
    belief: trimmedBelief,
    confidence,
    holderEntityId: holder.id,
    holderLabel: holder.label,
    id: `${holder.id}:${target.id}:${aboutAttribute ?? 'free'}`,
    provenance: capText(readString(item.source) ?? readString(item.provenance) ?? '', PROVENANCE_MAX),
    targetEntityId: target.id,
    targetLabel: target.label,
    verdict,
  };
}

function resolveEntity(
  ref: string | null,
  roster: readonly DraftBeliefRosterEntry[],
): DraftBeliefRosterEntry | null {
  if (ref === null) {
    return null;
  }

  const normalized = ref.trim().toLocaleLowerCase('ru-RU');

  if (normalized.length === 0) {
    return null;
  }

  return (
    roster.find((entity) => entity.refSlug.toLocaleLowerCase('ru-RU') === normalized) ??
    roster.find((entity) => entity.label.toLocaleLowerCase('ru-RU') === normalized) ??
    roster.find((entity) => (entity.name ?? '').trim().toLocaleLowerCase('ru-RU') === normalized) ??
    null
  );
}

function readBeliefArray(rawText: string): Record<string, unknown>[] {
  for (const candidate of getJsonCandidates(rawText)) {
    const parsed = parseJson(candidate);

    if (!isRecord(parsed)) {
      continue;
    }

    const list = parsed.beliefs ?? parsed.candidates ?? parsed.items;

    if (Array.isArray(list)) {
      return list.filter(isRecord);
    }
  }

  return [];
}

function getJsonCandidates(content: string): string[] {
  const trimmed = content.trim();
  const candidates = trimmed.length === 0 ? [] : [trimmed];
  const fencedBlockPattern = /```(?:json)?\s*([\s\S]*?)```/gi;
  let fencedBlock = fencedBlockPattern.exec(content);

  while (fencedBlock !== null) {
    const fencedJson = fencedBlock[1];

    if (fencedJson !== undefined) {
      candidates.push(fencedJson.trim());
    }

    fencedBlock = fencedBlockPattern.exec(content);
  }

  const firstBrace = content.indexOf('{');
  const lastBrace = content.lastIndexOf('}');

  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(content.slice(firstBrace, lastBrace + 1));
  }

  return candidates;
}

function parseJson(candidate: string): unknown {
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function formatRoster(roster: readonly DraftBeliefRosterEntry[]): string {
  if (roster.length === 0) {
    return 'нет';
  }

  return roster
    .map((entry) => `- ${entry.name?.trim() || entry.label} (${entry.refSlug})`)
    .join('\n');
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function readNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value.replace(',', '.'));

    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function clampConfidence(value: number | null): number {
  if (value === null) {
    return DEFAULT_BELIEF_CONFIDENCE;
  }

  return Math.min(1, Math.max(0, value));
}

function capText(value: string, maxLength: number): string {
  const trimmed = value.trim().replace(/\s+/gu, ' ');

  return trimmed.length <= maxLength ? trimmed : `${trimmed.slice(0, maxLength).trimEnd()}…`;
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

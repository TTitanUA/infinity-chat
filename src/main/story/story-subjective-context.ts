import type { StorySubjectiveStateRow } from '@main/db/schema';
import { formatStoryEntityRef, type StoryEntityRefLike } from '@shared/story-entity-refs';
import { storySubjectiveValueSchema, type StorySubjectiveValue } from '@shared/story-subjective';
import { isCurrentThoughtInactiveValue } from './story-current-thought-lifecycle';
import {
  STORY_CURRENT_THOUGHT_STATE_KEY,
  STORY_DRIVE_STATE_KEY,
} from './story-subjective-draft-normalization';

export type BuildStorySubjectiveContextByHolderInput = {
  readonly holderEntityIds: readonly string[];
  readonly presentEntityIds: readonly string[];
  readonly rows: readonly StorySubjectiveStateRow[];
  readonly storyEntityRefs: readonly StoryEntityRefLike[];
};

export type FormatStorySubjectiveContextBlockInput = {
  readonly holderEntityId: string;
  readonly presentEntityIds: readonly string[];
  readonly rows: readonly StorySubjectiveStateRow[];
  readonly storyEntityRefs: readonly StoryEntityRefLike[];
};

const promptValueSchema = storySubjectiveValueSchema.strip();

type SubjectiveContextSections = {
  readonly currentThought: string[];
  readonly drive: string[];
  readonly desiredImage: string[];
  readonly phantom: string[];
  readonly belief: string[];
  readonly sentiment: string[];
};

// Текущий фокус НПС для rerank-запроса (B3): только сырые summary активной скрытой мысли и драйва,
// без форматирования «[stateKey, confidence…]». Реранкер сопоставляет смысл, поэтому короткая фраза
// фокуса лучше, чем оформленная строка контекста.
export type StoryNpcFocus = {
  readonly currentThought: string | null;
  readonly drive: string | null;
};

export type BuildStoryNpcFocusByHolderInput = {
  readonly holderEntityIds: readonly string[];
  readonly rows: readonly StorySubjectiveStateRow[];
};

export function buildStoryNpcFocusByHolder(
  input: BuildStoryNpcFocusByHolderInput,
): Map<string, StoryNpcFocus> {
  return new Map(
    input.holderEntityIds.map((holderEntityId) => [
      holderEntityId,
      selectStoryNpcFocus(holderEntityId, input.rows),
    ]),
  );
}

function selectStoryNpcFocus(
  holderEntityId: string,
  rows: readonly StorySubjectiveStateRow[],
): StoryNpcFocus {
  const currentThoughtRows: StorySubjectiveStateRow[] = [];
  let driveSummary: string | null = null;

  for (const row of rows) {
    if (row.holder_entity_id !== holderEntityId) {
      continue;
    }

    // Скрытая мысль о себе: target null (общая) или target === владелец (саморефлексия) — как в
    // formatStorySubjectiveContextBlock; чужая-таргетированная мысль в фокус не идёт.
    if (
      row.kind === 'currentThought' &&
      (row.target_entity_id === null || row.target_entity_id === holderEntityId)
    ) {
      currentThoughtRows.push(row);
      continue;
    }

    if (
      driveSummary === null &&
      row.kind === 'drive' &&
      row.target_entity_id === null &&
      row.state_key === STORY_DRIVE_STATE_KEY
    ) {
      driveSummary = readStorySubjectiveSummary(row.value_json);
    }
  }

  return {
    currentThought: selectActiveCurrentThoughtSummary(currentThoughtRows),
    drive: driveSummary,
  };
}

function selectActiveCurrentThoughtSummary(
  rows: readonly StorySubjectiveStateRow[],
): string | null {
  const selected = selectActiveCurrentThoughtRow(rows);

  if (selected === null || isCurrentThoughtInactiveValue(selected.value_json)) {
    return null;
  }

  return readStorySubjectiveSummary(selected.value_json);
}

function readStorySubjectiveSummary(valueJson: unknown): string | null {
  const parsed = promptValueSchema.safeParse(valueJson);

  return parsed.success ? parsed.data.summary : null;
}

export function buildStorySubjectiveContextByHolder(
  input: BuildStorySubjectiveContextByHolderInput,
): Map<string, string> {
  return new Map(
    input.holderEntityIds.map((holderEntityId) => [
      holderEntityId,
      formatStorySubjectiveContextBlock({
        holderEntityId,
        presentEntityIds: input.presentEntityIds,
        rows: input.rows,
        storyEntityRefs: input.storyEntityRefs,
      }),
    ]),
  );
}

export function formatStorySubjectiveContextBlock(
  input: FormatStorySubjectiveContextBlockInput,
): string {
  const presentEntityIds = new Set(input.presentEntityIds);
  const entityRefIndex = createEntityRefIndex(input.storyEntityRefs);
  const sections = createEmptySections();
  const currentThoughtRows: StorySubjectiveStateRow[] = [];

  for (const row of input.rows) {
    if (row.holder_entity_id !== input.holderEntityId) {
      continue;
    }

    if (!isSubjectiveRowPresent(row, input.holderEntityId, presentEntityIds)) {
      continue;
    }

    if (row.kind === 'currentThought') {
      currentThoughtRows.push(row);
      continue;
    }

    const line = formatSubjectiveRow(row, entityRefIndex);

    if (line === null) {
      continue;
    }

    getSectionLines(sections, row.kind).push(line);
  }
  const activeCurrentThoughtRow = selectActiveCurrentThoughtRow(currentThoughtRows);

  if (
    activeCurrentThoughtRow !== null &&
    !isCurrentThoughtInactiveValue(activeCurrentThoughtRow.value_json)
  ) {
    const line = formatSubjectiveRow(activeCurrentThoughtRow, entityRefIndex);

    if (line !== null) {
      sections.currentThought.push(line);
    }
  }

  const lines = formatSubjectiveSections(sections);

  return ['Субъективный контекст персонажа:', lines.length === 0 ? 'none' : lines.join('\n')]
    .join('\n')
    .trimEnd();
}

function createEmptySections(): SubjectiveContextSections {
  return {
    currentThought: [],
    drive: [],
    desiredImage: [],
    phantom: [],
    belief: [],
    sentiment: [],
  };
}

function getSectionLines(
  sections: SubjectiveContextSections,
  kind: StorySubjectiveStateRow['kind'],
): string[] {
  if (kind === 'currentThought') {
    return sections.currentThought;
  }

  if (kind === 'desiredImage') {
    return sections.desiredImage;
  }

  if (kind === 'drive') {
    return sections.drive;
  }

  if (kind === 'phantom') {
    return sections.phantom;
  }

  if (kind === 'belief') {
    return sections.belief;
  }

  return sections.sentiment;
}

function formatSubjectiveSections(sections: SubjectiveContextSections): string[] {
  return [
    ...formatSubjectiveSection('Текущая скрытая мысль:', sections.currentThought),
    ...formatSubjectiveSection('Драйв / мотивация:', sections.drive),
    ...formatSubjectiveSection('Желаемый образ / управление образом:', sections.desiredImage),
    ...formatSubjectiveSection('Фантомы / воспринимаемые образы:', sections.phantom),
    ...formatSubjectiveSection('Убеждения:', sections.belief),
    ...formatSubjectiveSection('Чувства:', sections.sentiment),
  ];
}

function formatSubjectiveSection(heading: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : [heading, ...lines];
}

function selectActiveCurrentThoughtRow(
  rows: readonly StorySubjectiveStateRow[],
): StorySubjectiveStateRow | null {
  const [selected] = [...rows].sort(compareCurrentThoughtRows);

  return selected ?? null;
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

function isSubjectiveRowPresent(
  row: StorySubjectiveStateRow,
  holderEntityId: string,
  presentEntityIds: ReadonlySet<string>,
): boolean {
  if (row.target_entity_id === null) {
    return (
      row.kind === 'currentThought' ||
      (row.kind === 'drive' && row.state_key === STORY_DRIVE_STATE_KEY)
    );
  }

  if (row.kind === 'currentThought' && row.target_entity_id === holderEntityId) {
    return true;
  }

  if (row.kind === 'currentThought' || row.kind === 'drive') {
    return false;
  }

  return presentEntityIds.has(row.target_entity_id);
}

function formatSubjectiveRow(
  row: StorySubjectiveStateRow,
  entityRefIndex: ReadonlyMap<string, StoryEntityRefLike>,
): string | null {
  const parsedValue = promptValueSchema.safeParse(row.value_json);

  if (!parsedValue.success) {
    return null;
  }

  const value = parsedValue.data;
  const target = formatSubjectiveTarget(row, entityRefIndex);
  const attributes = formatSubjectiveAttributes(row.state_key, value);
  const evidence = formatEvidence(value.evidence);

  if (row.kind === 'currentThought' || row.kind === 'drive') {
    return formatSubjectiveLine(`- ${attributes.trimStart()}: ${value.summary}`, evidence);
  }

  if (
    row.kind === 'desiredImage' ||
    row.kind === 'phantom' ||
    row.kind === 'belief' ||
    row.kind === 'sentiment'
  ) {
    return formatSubjectiveLine(`- ${target.trimStart()}${attributes}: ${value.summary}`, evidence);
  }

  return null;
}

function formatSubjectiveLine(line: string, evidence: string | null): string {
  return [line, evidence === null ? null : `  evidence: ${evidence}`]
    .filter((line): line is string => line !== null)
    .join('\n');
}

function formatSubjectiveTarget(
  row: StorySubjectiveStateRow,
  entityRefIndex: ReadonlyMap<string, StoryEntityRefLike>,
): string {
  if (row.target_entity_id === null) {
    return '';
  }

  const target = entityRefIndex.get(row.target_entity_id);

  if (target === undefined) {
    return ` к ${row.target_entity_id}`;
  }

  return ` к ${formatStoryEntityRef(target)}`;
}

function formatSubjectiveAttributes(stateKey: string, value: StorySubjectiveValue): string {
  const parts = [
    stateKey,
    `confidence ${formatNumber(value.confidence)}`,
    `polarity ${formatSignedNumber(value.polarity)}`,
  ];

  if (value.band !== null) {
    parts.push(`band ${formatSignedNumber(value.band)}`);
  }

  return ` [${parts.join(', ')}]`;
}

function formatEvidence(evidence: readonly string[]): string | null {
  return evidence.length === 0 ? null : evidence.join(' | ');
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2).replace(/0+$/u, '');
}

function formatSignedNumber(value: number): string {
  const formatted = formatNumber(value);

  return value > 0 ? `+${formatted}` : formatted;
}

function createEntityRefIndex(
  storyEntityRefs: readonly StoryEntityRefLike[],
): ReadonlyMap<string, StoryEntityRefLike> {
  return new Map(storyEntityRefs.map((ref) => [ref.id, ref]));
}

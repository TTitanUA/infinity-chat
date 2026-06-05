import type { StorySubjectiveStateRow } from '@main/db/schema';
import { formatStoryEntityRef, type StoryEntityRefLike } from '@shared/story-entity-refs';
import { storySubjectiveValueSchema, type StorySubjectiveValue } from '@shared/story-subjective';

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
  readonly desiredImage: string[];
  readonly other: string[];
};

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

  for (const row of input.rows) {
    if (row.holder_entity_id !== input.holderEntityId) {
      continue;
    }

    if (!isSubjectiveRowPresent(row, input.holderEntityId, presentEntityIds)) {
      continue;
    }

    const line = formatSubjectiveRow(row, entityRefIndex);

    if (line === null) {
      continue;
    }

    getSectionLines(sections, row.kind).push(line);
  }

  const lines = formatSubjectiveSections(sections);

  return ['Subjective context for this character:', lines.length === 0 ? 'none' : lines.join('\n')]
    .join('\n')
    .trimEnd();
}

function createEmptySections(): SubjectiveContextSections {
  return {
    currentThought: [],
    desiredImage: [],
    other: [],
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

  return sections.other;
}

function formatSubjectiveSections(sections: SubjectiveContextSections): string[] {
  return [
    ...formatSubjectiveSection('Current private thought:', sections.currentThought),
    ...formatSubjectiveSection('Desired image / image management:', sections.desiredImage),
    ...formatSubjectiveSection('Other subjective overlays:', sections.other),
  ];
}

function formatSubjectiveSection(heading: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : [heading, ...lines];
}

function isSubjectiveRowPresent(
  row: StorySubjectiveStateRow,
  holderEntityId: string,
  presentEntityIds: ReadonlySet<string>,
): boolean {
  if (row.target_entity_id === null) {
    return row.kind === 'currentThought';
  }

  if (row.kind === 'currentThought' && row.target_entity_id === holderEntityId) {
    return true;
  }

  if (row.kind === 'currentThought') {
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

  if (row.kind === 'currentThought') {
    return formatSubjectiveLine(`- ${attributes.trimStart()}: ${value.summary}`, evidence);
  }

  if (row.kind === 'desiredImage') {
    return formatSubjectiveLine(`- ${target.trimStart()}${attributes}: ${value.summary}`, evidence);
  }

  return formatSubjectiveLine(`- ${row.kind}${target}${attributes}: ${value.summary}`, evidence);
}

function formatSubjectiveLine(line: string, evidence: string | null): string {
  return [
    line,
    evidence === null ? null : `  evidence: ${evidence}`,
  ]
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
    return ` toward ${row.target_entity_id}`;
  }

  return ` toward ${formatStoryEntityRef(target)}`;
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

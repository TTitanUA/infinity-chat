import { decodeJson } from '@main/db/json';
import type { StoryEntityRow } from '@main/db/schema';
import type { JsonValue } from '@main/db/schema';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import { readStoryEntityNameAttribute } from '@shared/story-entity-refs';
import type { StorySceneSessionSettings } from '@shared/story-settings';
import type { StorySceneCompletionCheckpointSummary } from './story-scene-completion';

/**
 * Shared scaffolding for the scene-completion canon (`rule`) and storyline (`quest`) extractors:
 * a compact existing-entity directory, deterministic relation/action classification, existing-entity
 * matching, scene-context formatting, and the provider call + JSON envelope parsing. The two
 * extractors (`story-scene-canon-extractor.ts`, `story-scene-storyline-extractor.ts`) stay thin.
 */

export type StorySceneCodexExtractorInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly sessionTitle: string;
  readonly storySettings: StorySceneSessionSettings;
  readonly checkpointSummaries: readonly StorySceneCompletionCheckpointSummary[];
  readonly sceneSummary: string;
  readonly instructions?: string;
  // Fix 9 качество (00plans/story-canon-refinement-plan.md): извлечённые события канона сцены —
  // подаётся факт-экстрактору, чтобы деривировать факты ИЗ событий, а не отдельным «холодным» проходом.
  // Остальные экстракторы (storyline/relation/belief/phantom) это поле игнорируют.
  readonly canonEvents?: readonly { readonly summary: string }[];
  // Ф1 (00plans/story-stress-gripes-plan.md): длина сцены (сыгранных ходов) — только
  // story-scene-canon-event-extractor.ts читает это поле, чтобы адаптивно поднять кап
  // STORY_CANON_EVENT_MAX на длинных сценах (resolveStoryCanonEventMax). Остальные экстракторы
  // игнорируют. `| undefined` явный (exactOptionalPropertyTypes): вызывающая сторона
  // (resolveCompletionCanonEvents) прокидывает уже посчитанный `number | undefined` как есть.
  readonly turnCount?: number | undefined;
};

export type StorySceneCodexDirectoryEntry = {
  readonly id: string;
  readonly refSlug: string | null;
  readonly label: string;
  readonly name: string;
  readonly detail: string;
};

export type StoryCodexCandidateRelation =
  | 'new'
  | 'refinement'
  | 'evolution'
  | 'duplicate'
  | 'conflict';

const directoryDetailMaxLength = 200;

export function projectStoryCodexDirectory(
  rows: readonly StoryEntityRow[],
  detailAttributeKey: string,
): StorySceneCodexDirectoryEntry[] {
  return rows.map((row) => {
    const attributes = decodeJson<unknown>(row.attributes_json);
    const name = readStoryEntityNameAttribute(attributes) ?? '';
    const refSlug = row.ref_slug.trim();

    return {
      id: row.id,
      refSlug: refSlug.length === 0 ? null : refSlug,
      label: row.label,
      name,
      detail: readStringAttribute(attributes, detailAttributeKey),
    };
  });
}

export function formatStoryCodexDirectoryForPrompt(
  directory: readonly StorySceneCodexDirectoryEntry[],
  detailLabel: string,
): string {
  if (directory.length === 0) {
    return 'нет';
  }

  return directory
    .map((entry) => {
      const ref = entry.refSlug ?? 'без refSlug';
      const name = entry.name.trim() || entry.label.trim();
      const detail =
        entry.detail.trim().length === 0
          ? ''
          : ` — ${detailLabel}: ${truncateText(entry.detail, directoryDetailMaxLength)}`;

      return `- ${name} (${ref})${detail}`;
    })
    .join('\n');
}

export function formatStorySceneExtractionContext(input: {
  readonly sessionTitle: string;
  readonly storySettings: StorySceneSessionSettings;
  readonly checkpointSummaries: readonly StorySceneCompletionCheckpointSummary[];
  readonly sceneSummary: string;
}): readonly string[] {
  const setup = input.storySettings.sceneSetup;
  const checkpointText =
    input.checkpointSummaries.length === 0
      ? 'Сводок чекпоинтов нет.'
      : input.checkpointSummaries
          .map((checkpoint, index) => `${index + 1}. ${checkpoint.content}`)
          .join('\n');

  return [
    `Название сцены: ${input.sessionTitle}`,
    setup?.location ? `Место: ${setup.location}` : null,
    setup?.openingSituation ? `Начальная ситуация: ${setup.openingSituation}` : null,
    '',
    'Итог сцены:',
    input.sceneSummary.trim() || 'нет',
    '',
    'Сводки чекпоинтов:',
    checkpointText,
  ].filter((line): line is string => line !== null);
}

export function matchStoryCodexDirectoryEntry(input: {
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
  readonly refSlugHint: string | null | undefined;
  readonly nameHint: string | null | undefined;
  readonly candidateName: string;
}): StorySceneCodexDirectoryEntry | null {
  const refSlug = normalizeMatchKey(input.refSlugHint);

  if (refSlug.length > 0) {
    const byRefSlug = input.directory.find(
      (entry) => entry.refSlug !== null && normalizeMatchKey(entry.refSlug) === refSlug,
    );

    if (byRefSlug !== undefined) {
      return byRefSlug;
    }
  }

  return matchDirectoryByName(input.directory, input.nameHint) ?? matchDirectoryByName(input.directory, input.candidateName);
}

export function resolveCodexCandidateClassification(input: {
  readonly modelRelation: string | undefined;
  readonly matched: boolean;
  readonly kind: 'canon' | 'storyline';
}): {
  readonly relation: StoryCodexCandidateRelation;
  readonly action: 'create' | 'update' | 'skip';
} {
  const normalized = normalizeModelRelation(input.modelRelation, input.kind);

  if (!input.matched) {
    const relation = normalized === 'conflict' ? 'conflict' : 'new';

    return { relation, action: relation === 'conflict' ? 'skip' : 'create' };
  }

  const relation = normalized === undefined || normalized === 'new' ? 'refinement' : normalized;
  const action = relation === 'duplicate' || relation === 'conflict' ? 'skip' : 'update';

  return { relation, action };
}

export function pickExtractionArray(value: unknown, keys: readonly string[]): unknown[] {
  if (Array.isArray(value)) {
    return value;
  }

  if (!isRecord(value)) {
    return [];
  }

  for (const key of keys) {
    const candidate = value[key];

    if (Array.isArray(candidate)) {
      return candidate;
    }
  }

  return [];
}

export function pickExtractionRecord(
  value: unknown,
  keys: readonly string[],
): Record<string, unknown> | null {
  if (!isRecord(value)) {
    return null;
  }

  for (const key of keys) {
    const candidate = value[key];

    if (isRecord(candidate)) {
      return candidate;
    }
  }

  return value;
}

export async function completeStoryCodexExtractionText(input: {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly messages: readonly ProviderChatMessage[];
  readonly settings: JsonValue;
}): Promise<string> {
  const completion = await input.adapter.completeChat({
    providerId: input.providerId,
    model: input.model,
    messages: input.messages,
    settings: input.settings,
    signal: new AbortController().signal,
  });

  return completion.content;
}

export function parseStoryCodexExtractionJson(rawText: string): unknown {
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

  throw new RangeError('Модель не вернула корректный JSON с извлечением канона или линий.');
}

export function safeParseStoryCodexExtractionJson(rawText: string): unknown {
  try {
    return parseStoryCodexExtractionJson(rawText);
  } catch {
    return null;
  }
}

function matchDirectoryByName(
  directory: readonly StorySceneCodexDirectoryEntry[],
  value: string | null | undefined,
): StorySceneCodexDirectoryEntry | null {
  const key = normalizeMatchKey(value);

  if (key.length === 0) {
    return null;
  }

  return (
    directory.find(
      (entry) => normalizeMatchKey(entry.name) === key || normalizeMatchKey(entry.label) === key,
    ) ?? null
  );
}

function normalizeModelRelation(
  value: string | undefined,
  kind: 'canon' | 'storyline',
): StoryCodexCandidateRelation | undefined {
  const lowered = value?.trim().toLocaleLowerCase('en');

  if (lowered === undefined || lowered.length === 0) {
    return undefined;
  }

  if (kind === 'canon' && lowered === 'evolution') {
    return 'refinement';
  }

  const allowed: readonly StoryCodexCandidateRelation[] =
    kind === 'canon'
      ? ['new', 'refinement', 'duplicate', 'conflict']
      : ['new', 'refinement', 'evolution', 'duplicate', 'conflict'];

  return allowed.find((relation) => relation === lowered);
}

function normalizeMatchKey(value: string | null | undefined): string {
  return (value ?? '').trim().toLocaleLowerCase('ru');
}

function readStringAttribute(attributes: unknown, key: string): string {
  if (!isRecord(attributes)) {
    return '';
  }

  const value = attributes[key];

  return typeof value === 'string' ? value.trim() : '';
}

function truncateText(value: string, maxLength: number): string {
  const trimmed = value.trim().replace(/\s+/gu, ' ');

  if (trimmed.length <= maxLength) {
    return trimmed;
  }

  return `${trimmed.slice(0, maxLength).trimEnd()}...`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

import {
  STORY_SCENE_MAX_REACTORS_DEFAULT,
  STORY_SCENE_MAX_REACTORS_MAX,
  STORY_SCENE_MAX_REACTORS_MIN,
} from '@shared/story-settings';
import type { StorySession } from '../story-session-model';

export type SceneTempo = 'auto' | 'slow' | 'steady' | 'fast';

export type SceneDirectionDraft = {
  readonly tempo: SceneTempo;
  readonly toneTags: readonly string[];
  readonly notes: string;
  readonly maxReactors: number;
};

export type SceneDirectionFormDraft = {
  readonly tempo: SceneTempo;
  readonly toneTagsText: string;
  readonly notes: string;
  readonly maxReactors: number;
};

export const sceneTempoOptions = [
  { id: 'auto', label: 'Авто' },
  { id: 'slow', label: 'Медленный' },
  { id: 'steady', label: 'Размеренный' },
  { id: 'fast', label: 'Быстрый' },
] satisfies readonly { readonly id: SceneTempo; readonly label: string }[];

export const emptySceneDirection: SceneDirectionDraft = {
  tempo: 'auto',
  toneTags: [],
  notes: '',
  maxReactors: STORY_SCENE_MAX_REACTORS_DEFAULT,
};

export function getSceneDirection(session: StorySession): SceneDirectionDraft {
  const sceneSetup = getSceneSetup(session);
  const direction = isRecord(sceneSetup.sceneDirection) ? sceneSetup.sceneDirection : {};

  return {
    tempo: normalizeSceneTempo(direction.tempo),
    toneTags: readStringList(direction.toneTags),
    notes: readString(direction.notes),
    maxReactors: normalizeMaxReactors(direction.maxReactors),
  };
}

export function normalizeMaxReactors(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return STORY_SCENE_MAX_REACTORS_DEFAULT;
  }

  const rounded = Math.round(value);

  return Math.min(Math.max(rounded, STORY_SCENE_MAX_REACTORS_MIN), STORY_SCENE_MAX_REACTORS_MAX);
}

export function getSceneTempoLabel(tempo: SceneTempo): string {
  return sceneTempoOptions.find((option) => option.id === tempo)?.label ?? 'Авто';
}

export function toSceneDirectionFormDraft(direction: SceneDirectionDraft): SceneDirectionFormDraft {
  return {
    tempo: direction.tempo,
    toneTagsText: direction.toneTags.join(', '),
    notes: direction.notes,
    maxReactors: direction.maxReactors,
  };
}

export function parseSceneToneTags(value: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];

  for (const raw of value.split(/[,\n]/u)) {
    const tag = raw.trim();

    if (tag.length === 0 || tag.length > 60 || seen.has(tag) || tags.length >= 12) {
      continue;
    }

    seen.add(tag);
    tags.push(tag);
  }

  return tags;
}

export function getSceneDirectionSummaryLabel(direction: SceneDirectionDraft): string {
  const hasTone = direction.toneTags.length > 0;
  const hasNotes = direction.notes.trim().length > 0;

  if (direction.tempo === 'auto' && !hasTone && !hasNotes) {
    return 'не задан';
  }

  const parts: string[] = [getSceneTempoLabel(direction.tempo)];

  if (hasTone) {
    parts.push(`тон: ${direction.toneTags.join(', ')}`);
  }

  if (hasNotes) {
    parts.push('+ заметка');
  }

  return parts.join(' · ');
}

function getSceneSetup(session: StorySession): Record<string, unknown> {
  const settings = session.settings;

  if (!isRecord(settings) || !isRecord(settings.story) || !isRecord(settings.story.sceneSetup)) {
    return {};
  }

  return settings.story.sceneSetup;
}

function normalizeSceneTempo(value: unknown): SceneTempo {
  if (value === 'auto' || value === 'slow' || value === 'steady' || value === 'fast') {
    return value;
  }

  return 'auto';
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

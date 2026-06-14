import type { JsonValue } from '@shared/ipc';

/**
 * Pure attribute builders for story codex entities (`rule` canon facts and `quest` storylines).
 *
 * Shared by the renderer editor screens (`story-canon-screen-model.ts`,
 * `story-storyline-screen-model.ts`) and the main-process scene completion apply path, so canon and
 * storyline attribute shaping has a single source of truth.
 */

export type StoryEntityAttributeBuildConfig = {
  /** Profile field keys written from the draft as trimmed strings (deleted when empty). */
  readonly fieldKeys: readonly string[];
  /** Draft keys that are managed explicitly and must not be re-added by the passthrough loop. */
  readonly reservedKeys: readonly string[];
  /** Legacy attribute keys removed from existing attributes on every save. */
  readonly legacyKeys?: readonly string[];
  /** Profile version marker key and value, e.g. `storyCanonProfileVersion: 1`. */
  readonly versionKey: string;
  readonly versionValue: number;
};

export const storyCanonAttributeFieldKeys = [
  'fact',
  'status',
  'scope',
  'source',
  'evidence',
  'implications',
  'contradictions',
  'extras',
] as const;

export const storyCanonAttributeBuildConfig: StoryEntityAttributeBuildConfig = {
  fieldKeys: storyCanonAttributeFieldKeys,
  reservedKeys: ['name', 'profileStatus', 'sourceNodeId', 'storyCanonProfileVersion'],
  versionKey: 'storyCanonProfileVersion',
  versionValue: 1,
};

export const storyStorylineAttributeFieldKeys = [
  'dramatic_question',
  'engine',
  'stakes',
  'entry_point',
  'beats',
  'resolution_options',
  'related_entities',
  'state',
  'extras',
] as const;

export const storyStorylineAttributeBuildConfig: StoryEntityAttributeBuildConfig = {
  fieldKeys: storyStorylineAttributeFieldKeys,
  reservedKeys: ['name', 'profileStatus', 'sourceNodeId', 'status', 'storyLineProfileVersion'],
  legacyKeys: ['conflict', 'progression', 'resolution_hint', 'role', 'status'],
  versionKey: 'storyLineProfileVersion',
  versionValue: 2,
};

export function buildStoryEntityAttributes(input: {
  readonly draft: Record<string, string>;
  readonly existingAttributes: JsonValue | undefined;
  readonly name: string;
  readonly profileStatus: string;
  readonly sourceNodeId: string;
  readonly config: StoryEntityAttributeBuildConfig;
}): Record<string, JsonValue> {
  const { config } = input;
  const attributes: Record<string, JsonValue> = {
    ...toRecord(input.existingAttributes),
    name: input.name,
    profileStatus: input.profileStatus,
    sourceNodeId: input.sourceNodeId,
    [config.versionKey]: config.versionValue,
  };
  const reserved = new Set(config.reservedKeys);
  const fieldKeys = new Set<string>(config.fieldKeys);

  (config.legacyKeys ?? []).forEach((key) => {
    delete attributes[key];
  });
  config.fieldKeys.forEach((key) => {
    const value = (input.draft[key] ?? '').trim();

    if (value.length > 0) {
      attributes[key] = value;
    } else {
      delete attributes[key];
    }
  });
  Object.entries(input.draft).forEach(([key, value]) => {
    if (reserved.has(key) || fieldKeys.has(key)) {
      return;
    }

    const trimmedValue = value.trim();

    if (trimmedValue.length > 0) {
      attributes[key] = trimmedValue;
    } else {
      delete attributes[key];
    }
  });

  return attributes;
}

function toRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  if (!isJsonRecord(value)) {
    return {};
  }

  return { ...value };
}

function isJsonRecord(value: JsonValue | undefined): value is Record<string, JsonValue> {
  return (
    value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)
  );
}

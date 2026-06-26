import type { StoryAttributeVisibility, StoryAttributeVisibilityMap } from './story-codex';

/**
 * A profile field as far as visibility resolution cares: its key and its definition-level
 * default tier. Structurally compatible with both the DB row and the IPC DTO.
 */
export type AttributeVisibilityField = {
  readonly key: string;
  readonly defaultVisibility?: StoryAttributeVisibility | null | undefined;
};

/** Anything carrying a per-entity override map (DTO, form draft, …). */
export type AttributeVisibilitySource = {
  readonly attributeVisibility?: StoryAttributeVisibilityMap | null;
};

/**
 * Coerce arbitrary JSON into a clean visibility map, dropping any non-`public`/`private`
 * entries. Used when reading the persisted `attribute_visibility_json` blob.
 */
export function normalizeStoryAttributeVisibilityMap(value: unknown): StoryAttributeVisibilityMap {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  const result: Record<string, StoryAttributeVisibility> = {};

  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (raw === 'public' || raw === 'private') {
      result[key] = raw;
    }
  }

  return result;
}

/**
 * Resolve the effective visibility of one attribute on one entity:
 * per-value override (if set) wins over the field-definition default, which defaults to
 * `private` when unspecified (privacy-by-default, Ф7). Pure — this is the single source of
 * truth for the L1 firewall. In practice DB rows always carry a concrete `default_visibility`,
 * so this fallback only governs synthetic fields built without one; making it `private` keeps
 * the "secret unless declared public" intent intact even for those.
 */
export function resolveAttributeVisibility(
  field: AttributeVisibilityField,
  entity: AttributeVisibilitySource,
): StoryAttributeVisibility {
  const override = entity.attributeVisibility?.[field.key];

  if (override === 'public' || override === 'private') {
    return override;
  }

  return field.defaultVisibility ?? 'private';
}

/** Convenience predicate: is this attribute hidden from other characters? */
export function isAttributePrivate(
  field: AttributeVisibilityField,
  entity: AttributeVisibilitySource,
): boolean {
  return resolveAttributeVisibility(field, entity) === 'private';
}

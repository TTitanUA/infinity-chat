import { describe, expect, it } from 'vitest';
import {
  isAttributePrivate,
  normalizeStoryAttributeVisibilityMap,
  resolveAttributeVisibility,
} from '@shared/story-attribute-visibility';

describe('normalizeStoryAttributeVisibilityMap', () => {
  it('keeps only valid public/private entries', () => {
    expect(
      normalizeStoryAttributeVisibilityMap({
        goals: 'private',
        appearance: 'public',
        bogus: 'secret',
        nested: { tier: 'private' },
        count: 3,
      }),
    ).toEqual({ goals: 'private', appearance: 'public' });
  });

  it('returns an empty map for non-object input', () => {
    expect(normalizeStoryAttributeVisibilityMap(null)).toEqual({});
    expect(normalizeStoryAttributeVisibilityMap(undefined)).toEqual({});
    expect(normalizeStoryAttributeVisibilityMap('private')).toEqual({});
    expect(normalizeStoryAttributeVisibilityMap(['private'])).toEqual({});
  });
});

describe('resolveAttributeVisibility', () => {
  it('falls back to the field default when no override is set', () => {
    expect(
      resolveAttributeVisibility({ key: 'fears', defaultVisibility: 'private' }, {}),
    ).toBe('private');
    expect(
      resolveAttributeVisibility({ key: 'appearance', defaultVisibility: 'public' }, {}),
    ).toBe('public');
  });

  it('defaults to private when the field default is missing (privacy-by-default, Ф7)', () => {
    expect(resolveAttributeVisibility({ key: 'role' }, {})).toBe('private');
    expect(resolveAttributeVisibility({ key: 'role', defaultVisibility: null }, {})).toBe(
      'private',
    );
  });

  it('lets a per-entity override win over the field default', () => {
    expect(
      resolveAttributeVisibility(
        { key: 'appearance', defaultVisibility: 'public' },
        { attributeVisibility: { appearance: 'private' } },
      ),
    ).toBe('private');
    expect(
      resolveAttributeVisibility(
        { key: 'fears', defaultVisibility: 'private' },
        { attributeVisibility: { fears: 'public' } },
      ),
    ).toBe('public');
  });

  it('ignores an override for a different attribute key', () => {
    expect(
      resolveAttributeVisibility(
        { key: 'goals', defaultVisibility: 'private' },
        { attributeVisibility: { fears: 'public' } },
      ),
    ).toBe('private');
  });

  it('exposes a convenience predicate', () => {
    expect(isAttributePrivate({ key: 'fears', defaultVisibility: 'private' }, {})).toBe(true);
    expect(isAttributePrivate({ key: 'role', defaultVisibility: 'public' }, {})).toBe(false);
  });
});

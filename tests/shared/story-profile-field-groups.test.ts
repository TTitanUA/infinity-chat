import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY,
  STORY_CHARACTER_FIELD_GROUPS,
  resolveStoryProfileFieldGroup,
} from '@shared/story-profile-field-groups';

describe('STORY_CHARACTER_FIELD_GROUPS', () => {
  it('is ordered appearance -> inner -> social -> notes', () => {
    expect(STORY_CHARACTER_FIELD_GROUPS.map((group) => group.key)).toEqual([
      'appearance',
      'inner',
      'social',
      'notes',
    ]);
    expect(STORY_CHARACTER_FIELD_GROUPS.map((group) => group.order)).toEqual([10, 20, 30, 40]);
  });
});

describe('resolveStoryProfileFieldGroup', () => {
  it('prefers an explicit settings.group over the default key mapping', () => {
    expect(
      resolveStoryProfileFieldGroup({ key: 'goals', settings: { group: 'social' } }),
    ).toBe('social');
  });

  it('falls back to the default key mapping when settings.group is absent', () => {
    expect(resolveStoryProfileFieldGroup({ key: 'appearance', settings: {} })).toBe('appearance');
    expect(resolveStoryProfileFieldGroup({ key: 'clothing', settings: undefined })).toBe(
      'appearance',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'personality', settings: null })).toBe('inner');
    expect(resolveStoryProfileFieldGroup({ key: 'manners', settings: {} })).toBe('inner');
    expect(resolveStoryProfileFieldGroup({ key: 'goals', settings: {} })).toBe('inner');
    expect(resolveStoryProfileFieldGroup({ key: 'fears', settings: {} })).toBe('inner');
    expect(resolveStoryProfileFieldGroup({ key: 'role', settings: {} })).toBe('social');
    expect(resolveStoryProfileFieldGroup({ key: 'relations_summary', settings: {} })).toBe(
      'social',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'extras', settings: {} })).toBe('notes');
  });

  it('falls back to notes for an unknown custom field key with no group', () => {
    expect(resolveStoryProfileFieldGroup({ key: 'combat_style', settings: {} })).toBe('notes');
  });

  it('ignores an invalid settings.group value and falls back', () => {
    expect(
      resolveStoryProfileFieldGroup({ key: 'appearance', settings: { group: 'bogus' } }),
    ).toBe('appearance');
    expect(resolveStoryProfileFieldGroup({ key: 'combat_style', settings: { group: 42 } })).toBe(
      'notes',
    );
  });

  it('ignores settings that are not a plain object (array/primitive)', () => {
    expect(resolveStoryProfileFieldGroup({ key: 'goals', settings: ['group', 'social'] })).toBe(
      'inner',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'goals', settings: 'social' })).toBe('inner');
  });

  it('keeps DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY free of lead fields (name/age/gender)', () => {
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.name).toBeUndefined();
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.age).toBeUndefined();
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.gender).toBeUndefined();
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.label).toBeUndefined();
  });
});

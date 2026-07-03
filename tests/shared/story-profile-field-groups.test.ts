import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY,
  DEFAULT_FACTION_FIELD_GROUP_BY_KEY,
  DEFAULT_LOCATION_FIELD_GROUP_BY_KEY,
  DEFAULT_QUEST_FIELD_GROUP_BY_KEY,
  DEFAULT_RULE_FIELD_GROUP_BY_KEY,
  STORY_CHARACTER_FIELD_GROUPS,
  STORY_FACTION_FIELD_GROUPS,
  STORY_LOCATION_FIELD_GROUPS,
  STORY_QUEST_FIELD_GROUPS,
  STORY_RULE_FIELD_GROUPS,
  getStoryProfileFieldGroups,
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

describe('STORY_LOCATION_FIELD_GROUPS', () => {
  it('is ordered appearance -> structure -> life -> notes', () => {
    expect(STORY_LOCATION_FIELD_GROUPS.map((group) => group.key)).toEqual([
      'appearance',
      'structure',
      'life',
      'notes',
    ]);
    expect(STORY_LOCATION_FIELD_GROUPS.map((group) => group.order)).toEqual([10, 20, 30, 40]);
    expect(STORY_LOCATION_FIELD_GROUPS.map((group) => group.label)).toEqual([
      'Образ',
      'Устройство',
      'Жизнь и связи',
      'Правила и заметки',
    ]);
  });
});

describe('STORY_FACTION_FIELD_GROUPS', () => {
  it('is ordered essence -> people -> dynamics -> notes', () => {
    expect(STORY_FACTION_FIELD_GROUPS.map((group) => group.key)).toEqual([
      'essence',
      'people',
      'dynamics',
      'notes',
    ]);
    expect(STORY_FACTION_FIELD_GROUPS.map((group) => group.order)).toEqual([10, 20, 30, 40]);
    expect(STORY_FACTION_FIELD_GROUPS.map((group) => group.label)).toEqual([
      'Суть',
      'Люди и связи',
      'Динамика',
      'Заметки',
    ]);
  });
});

describe('STORY_RULE_FIELD_GROUPS', () => {
  it('is ordered core -> bounds -> notes', () => {
    expect(STORY_RULE_FIELD_GROUPS.map((group) => group.key)).toEqual([
      'core',
      'bounds',
      'notes',
    ]);
    expect(STORY_RULE_FIELD_GROUPS.map((group) => group.order)).toEqual([10, 20, 30]);
    expect(STORY_RULE_FIELD_GROUPS.map((group) => group.label)).toEqual([
      'Суть',
      'Границы и следствия',
      'Заметки',
    ]);
  });
});

describe('STORY_QUEST_FIELD_GROUPS', () => {
  it('is ordered core -> development -> notes', () => {
    expect(STORY_QUEST_FIELD_GROUPS.map((group) => group.key)).toEqual([
      'core',
      'development',
      'notes',
    ]);
    expect(STORY_QUEST_FIELD_GROUPS.map((group) => group.order)).toEqual([10, 20, 30]);
    expect(STORY_QUEST_FIELD_GROUPS.map((group) => group.label)).toEqual([
      'Суть',
      'Развитие',
      'Связи и заметки',
    ]);
  });
});

describe('getStoryProfileFieldGroups', () => {
  it('returns the matching dictionary for character/location/faction/rule/quest', () => {
    expect(getStoryProfileFieldGroups('character')).toBe(STORY_CHARACTER_FIELD_GROUPS);
    expect(getStoryProfileFieldGroups('location')).toBe(STORY_LOCATION_FIELD_GROUPS);
    expect(getStoryProfileFieldGroups('faction')).toBe(STORY_FACTION_FIELD_GROUPS);
    expect(getStoryProfileFieldGroups('rule')).toBe(STORY_RULE_FIELD_GROUPS);
    expect(getStoryProfileFieldGroups('quest')).toBe(STORY_QUEST_FIELD_GROUPS);
  });

  it('falls back to a single "notes" group for a kind without its own wiki', () => {
    expect(getStoryProfileFieldGroups('item')).toEqual([
      { key: 'notes', label: 'Профиль', order: 10 },
    ]);
    expect(getStoryProfileFieldGroups('species')).toEqual([
      { key: 'notes', label: 'Профиль', order: 10 },
    ]);
  });
});

describe('resolveStoryProfileFieldGroup', () => {
  it('prefers an explicit settings.group over the default key mapping (character)', () => {
    expect(
      resolveStoryProfileFieldGroup({ key: 'goals', settings: { group: 'social' } }, 'character'),
    ).toBe('social');
  });

  it('falls back to the default key mapping when settings.group is absent (character)', () => {
    expect(resolveStoryProfileFieldGroup({ key: 'appearance', settings: {} }, 'character')).toBe(
      'appearance',
    );
    expect(
      resolveStoryProfileFieldGroup({ key: 'clothing', settings: undefined }, 'character'),
    ).toBe('appearance');
    expect(resolveStoryProfileFieldGroup({ key: 'personality', settings: null }, 'character')).toBe(
      'inner',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'manners', settings: {} }, 'character')).toBe(
      'inner',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'goals', settings: {} }, 'character')).toBe('inner');
    expect(resolveStoryProfileFieldGroup({ key: 'fears', settings: {} }, 'character')).toBe('inner');
    expect(resolveStoryProfileFieldGroup({ key: 'role', settings: {} }, 'character')).toBe('social');
    expect(
      resolveStoryProfileFieldGroup({ key: 'relations_summary', settings: {} }, 'character'),
    ).toBe('social');
    expect(resolveStoryProfileFieldGroup({ key: 'extras', settings: {} }, 'character')).toBe(
      'notes',
    );
  });

  it('falls back to notes for an unknown custom field key with no group (character)', () => {
    expect(resolveStoryProfileFieldGroup({ key: 'combat_style', settings: {} }, 'character')).toBe(
      'notes',
    );
  });

  it('does not read Object.prototype members through the default key mapping', () => {
    // 'constructor' проходит серверный regex ключей поля — без Object.hasOwn-гарда lookup достал
    // бы функцию из прототипа вместо ключа группы.
    expect(resolveStoryProfileFieldGroup({ key: 'constructor', settings: {} }, 'character')).toBe(
      'notes',
    );
  });

  it('ignores an invalid settings.group value and falls back (character)', () => {
    expect(
      resolveStoryProfileFieldGroup({ key: 'appearance', settings: { group: 'bogus' } }, 'character'),
    ).toBe('appearance');
    expect(
      resolveStoryProfileFieldGroup({ key: 'combat_style', settings: { group: 42 } }, 'character'),
    ).toBe('notes');
  });

  it('ignores settings that are not a plain object (array/primitive)', () => {
    expect(
      resolveStoryProfileFieldGroup({ key: 'goals', settings: ['group', 'social'] }, 'character'),
    ).toBe('inner');
    expect(resolveStoryProfileFieldGroup({ key: 'goals', settings: 'social' }, 'character')).toBe(
      'inner',
    );
  });

  it('keeps DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY free of lead fields (name/age/gender)', () => {
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.name).toBeUndefined();
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.age).toBeUndefined();
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.gender).toBeUndefined();
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.label).toBeUndefined();
  });

  it('resolves an explicit valid settings.group for location', () => {
    expect(
      resolveStoryProfileFieldGroup({ key: 'type', settings: { group: 'structure' } }, 'location'),
    ).toBe('structure');
  });

  it('rejects a settings.group belonging to a different kind\'s dictionary (location)', () => {
    // 'inner' is a valid character group key, but not part of the location dictionary — falls
    // back to the default key mapping for 'personality'-like custom fields.
    expect(
      resolveStoryProfileFieldGroup({ key: 'visual', settings: { group: 'inner' } }, 'location'),
    ).toBe('appearance');
  });

  it('falls back to the default key mapping for location fields', () => {
    expect(resolveStoryProfileFieldGroup({ key: 'visual', settings: {} }, 'location')).toBe(
      'appearance',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'atmosphere', settings: {} }, 'location')).toBe(
      'appearance',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'type', settings: {} }, 'location')).toBe(
      'structure',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'geography', settings: {} }, 'location')).toBe(
      'structure',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'inhabitants', settings: {} }, 'location')).toBe(
      'life',
    );
    expect(
      resolveStoryProfileFieldGroup({ key: 'relations_summary', settings: {} }, 'location'),
    ).toBe('life');
    expect(resolveStoryProfileFieldGroup({ key: 'secrets', settings: {} }, 'location')).toBe(
      'notes',
    );
  });

  it('falls back to notes for an unknown location field key', () => {
    expect(
      resolveStoryProfileFieldGroup({ key: 'unmapped_field', settings: {} }, 'location'),
    ).toBe('notes');
  });

  it('falls back to the default key mapping for faction fields', () => {
    expect(resolveStoryProfileFieldGroup({ key: 'type', settings: {} }, 'faction')).toBe(
      'essence',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'role', settings: {} }, 'faction')).toBe(
      'essence',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'members_summary', settings: {} }, 'faction')).toBe(
      'people',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'conflicts', settings: {} }, 'faction')).toBe(
      'dynamics',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'extras', settings: {} }, 'faction')).toBe(
      'notes',
    );
  });

  it('resolves an explicit valid settings.group for faction', () => {
    expect(
      resolveStoryProfileFieldGroup({ key: 'conflicts', settings: { group: 'dynamics' } }, 'faction'),
    ).toBe('dynamics');
  });

  it('falls back to notes for an unrecognized kindId (no dictionary at all)', () => {
    expect(resolveStoryProfileFieldGroup({ key: 'anything', settings: {} }, 'item')).toBe(
      'notes',
    );
  });

  it('keeps DEFAULT_LOCATION_FIELD_GROUP_BY_KEY and DEFAULT_FACTION_FIELD_GROUP_BY_KEY free of lead fields', () => {
    expect(DEFAULT_LOCATION_FIELD_GROUP_BY_KEY.name).toBeUndefined();
    expect(DEFAULT_LOCATION_FIELD_GROUP_BY_KEY.label).toBeUndefined();
    expect(DEFAULT_FACTION_FIELD_GROUP_BY_KEY.name).toBeUndefined();
    expect(DEFAULT_FACTION_FIELD_GROUP_BY_KEY.label).toBeUndefined();
  });

  it('falls back to the default key mapping for rule fields', () => {
    expect(resolveStoryProfileFieldGroup({ key: 'fact', settings: {} }, 'rule')).toBe('core');
    expect(resolveStoryProfileFieldGroup({ key: 'status', settings: {} }, 'rule')).toBe('core');
    expect(resolveStoryProfileFieldGroup({ key: 'scope', settings: {} }, 'rule')).toBe('bounds');
    expect(resolveStoryProfileFieldGroup({ key: 'source', settings: {} }, 'rule')).toBe('bounds');
    expect(resolveStoryProfileFieldGroup({ key: 'evidence', settings: {} }, 'rule')).toBe(
      'bounds',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'implications', settings: {} }, 'rule')).toBe(
      'bounds',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'contradictions', settings: {} }, 'rule')).toBe(
      'bounds',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'extras', settings: {} }, 'rule')).toBe('notes');
  });

  it('resolves an explicit valid settings.group for rule', () => {
    expect(
      resolveStoryProfileFieldGroup({ key: 'scope', settings: { group: 'core' } }, 'rule'),
    ).toBe('core');
  });

  it("rejects a settings.group belonging to a different kind's dictionary (rule)", () => {
    // 'social' is a valid character group key, but not part of the rule dictionary — falls back
    // to the default key mapping for 'fact'.
    expect(
      resolveStoryProfileFieldGroup({ key: 'fact', settings: { group: 'social' } }, 'rule'),
    ).toBe('core');
  });

  it('falls back to notes for an unknown custom rule field key', () => {
    expect(resolveStoryProfileFieldGroup({ key: 'custom_note', settings: {} }, 'rule')).toBe(
      'notes',
    );
  });

  it('falls back to the default key mapping for quest fields', () => {
    expect(
      resolveStoryProfileFieldGroup({ key: 'dramatic_question', settings: {} }, 'quest'),
    ).toBe('core');
    expect(resolveStoryProfileFieldGroup({ key: 'engine', settings: {} }, 'quest')).toBe('core');
    expect(resolveStoryProfileFieldGroup({ key: 'stakes', settings: {} }, 'quest')).toBe('core');
    expect(resolveStoryProfileFieldGroup({ key: 'state', settings: {} }, 'quest')).toBe('core');
    expect(resolveStoryProfileFieldGroup({ key: 'entry_point', settings: {} }, 'quest')).toBe(
      'development',
    );
    expect(resolveStoryProfileFieldGroup({ key: 'beats', settings: {} }, 'quest')).toBe(
      'development',
    );
    expect(
      resolveStoryProfileFieldGroup({ key: 'resolution_options', settings: {} }, 'quest'),
    ).toBe('development');
    expect(
      resolveStoryProfileFieldGroup({ key: 'related_entities', settings: {} }, 'quest'),
    ).toBe('notes');
    expect(resolveStoryProfileFieldGroup({ key: 'extras', settings: {} }, 'quest')).toBe('notes');
  });

  it('resolves an explicit valid settings.group for quest', () => {
    expect(
      resolveStoryProfileFieldGroup({ key: 'beats', settings: { group: 'core' } }, 'quest'),
    ).toBe('core');
  });

  it('falls back to notes for an unknown custom quest field key', () => {
    expect(resolveStoryProfileFieldGroup({ key: 'custom_note', settings: {} }, 'quest')).toBe(
      'notes',
    );
  });

  it('keeps DEFAULT_RULE_FIELD_GROUP_BY_KEY and DEFAULT_QUEST_FIELD_GROUP_BY_KEY free of lead fields', () => {
    expect(DEFAULT_RULE_FIELD_GROUP_BY_KEY.name).toBeUndefined();
    expect(DEFAULT_RULE_FIELD_GROUP_BY_KEY.label).toBeUndefined();
    expect(DEFAULT_QUEST_FIELD_GROUP_BY_KEY.name).toBeUndefined();
    expect(DEFAULT_QUEST_FIELD_GROUP_BY_KEY.label).toBeUndefined();
  });
});

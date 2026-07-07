import { describe, expect, it } from 'vitest';
import {
  createStoryProfileFieldGroupInputSchema,
  DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY,
  DEFAULT_FACTION_FIELD_GROUP_BY_KEY,
  DEFAULT_LOCATION_FIELD_GROUP_BY_KEY,
  DEFAULT_QUEST_FIELD_GROUP_BY_KEY,
  DEFAULT_RULE_FIELD_GROUP_BY_KEY,
  deleteStoryProfileFieldGroupInputSchema,
  getStoryProfileFieldGroupKey,
  listStoryProfileFieldGroupsInputSchema,
  renameStoryProfileFieldGroupInputSchema,
  reorderStoryProfileFieldGroupsInputSchema,
  storyProfileFieldGroupDtoSchema,
  STORY_DEFAULT_FIELD_GROUP_SEEDS,
} from '@shared/story-profile-field-groups';

describe('STORY_DEFAULT_FIELD_GROUP_SEEDS', () => {
  it('is ordered appearance -> inner -> social -> notes for character', () => {
    expect(STORY_DEFAULT_FIELD_GROUP_SEEDS.character.map((seed) => seed.key)).toEqual([
      'appearance',
      'inner',
      'social',
      'notes',
    ]);
    expect(STORY_DEFAULT_FIELD_GROUP_SEEDS.character.map((seed) => seed.sortOrder)).toEqual([
      10, 20, 30, 40,
    ]);
  });

  it('is ordered appearance -> structure -> life -> notes for location', () => {
    expect(STORY_DEFAULT_FIELD_GROUP_SEEDS.location.map((seed) => seed.key)).toEqual([
      'appearance',
      'structure',
      'life',
      'notes',
    ]);
    expect(STORY_DEFAULT_FIELD_GROUP_SEEDS.location.map((seed) => seed.label)).toEqual([
      'Образ',
      'Устройство',
      'Жизнь и связи',
      'Правила и заметки',
    ]);
  });

  it('is ordered essence -> people -> dynamics -> notes for faction', () => {
    expect(STORY_DEFAULT_FIELD_GROUP_SEEDS.faction.map((seed) => seed.key)).toEqual([
      'essence',
      'people',
      'dynamics',
      'notes',
    ]);
    expect(STORY_DEFAULT_FIELD_GROUP_SEEDS.faction.map((seed) => seed.label)).toEqual([
      'Суть',
      'Люди и связи',
      'Динамика',
      'Заметки',
    ]);
  });

  it('is ordered core -> bounds -> notes for rule', () => {
    expect(STORY_DEFAULT_FIELD_GROUP_SEEDS.rule.map((seed) => seed.key)).toEqual([
      'core',
      'bounds',
      'notes',
    ]);
    expect(STORY_DEFAULT_FIELD_GROUP_SEEDS.rule.map((seed) => seed.sortOrder)).toEqual([10, 20, 30]);
    expect(STORY_DEFAULT_FIELD_GROUP_SEEDS.rule.map((seed) => seed.label)).toEqual([
      'Суть',
      'Границы и следствия',
      'Заметки',
    ]);
  });

  it('is ordered core -> development -> notes for quest', () => {
    expect(STORY_DEFAULT_FIELD_GROUP_SEEDS.quest.map((seed) => seed.key)).toEqual([
      'core',
      'development',
      'notes',
    ]);
    expect(STORY_DEFAULT_FIELD_GROUP_SEEDS.quest.map((seed) => seed.label)).toEqual([
      'Суть',
      'Развитие',
      'Связи и заметки',
    ]);
  });

  it('is ordered core -> traits -> story -> notes for item', () => {
    expect(STORY_DEFAULT_FIELD_GROUP_SEEDS.item.map((seed) => seed.key)).toEqual([
      'core',
      'traits',
      'story',
      'notes',
    ]);
    expect(STORY_DEFAULT_FIELD_GROUP_SEEDS.item.map((seed) => seed.label)).toEqual([
      'Суть',
      'Свойства',
      'Роль в истории',
      'Заметки',
    ]);
  });

  it('covers exactly 28 seeds across the 8 kinds (0038 + 0042 item + 0043 species/magic-system)', () => {
    const total = Object.values(STORY_DEFAULT_FIELD_GROUP_SEEDS).reduce(
      (sum, seeds) => sum + seeds.length,
      0,
    );

    expect(total).toBe(28);
  });
});

describe('DEFAULT_*_FIELD_GROUP_BY_KEY (system field seed mapping, unchanged by the data migration)', () => {
  it('keeps the character mapping and stays free of lead fields (name/age/gender)', () => {
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.appearance).toBe('appearance');
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.personality).toBe('inner');
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.role).toBe('social');
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.extras).toBe('notes');
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.name).toBeUndefined();
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.age).toBeUndefined();
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.gender).toBeUndefined();
    expect(DEFAULT_CHARACTER_FIELD_GROUP_BY_KEY.label).toBeUndefined();
  });

  it('keeps the location and faction mappings free of lead fields', () => {
    expect(DEFAULT_LOCATION_FIELD_GROUP_BY_KEY.visual).toBe('appearance');
    expect(DEFAULT_LOCATION_FIELD_GROUP_BY_KEY.inhabitants).toBe('life');
    expect(DEFAULT_LOCATION_FIELD_GROUP_BY_KEY.name).toBeUndefined();
    expect(DEFAULT_LOCATION_FIELD_GROUP_BY_KEY.label).toBeUndefined();
    expect(DEFAULT_FACTION_FIELD_GROUP_BY_KEY.members_summary).toBe('people');
    expect(DEFAULT_FACTION_FIELD_GROUP_BY_KEY.name).toBeUndefined();
    expect(DEFAULT_FACTION_FIELD_GROUP_BY_KEY.label).toBeUndefined();
  });

  it('keeps the rule and quest mappings', () => {
    expect(DEFAULT_RULE_FIELD_GROUP_BY_KEY.fact).toBe('core');
    expect(DEFAULT_RULE_FIELD_GROUP_BY_KEY.scope).toBe('bounds');
    expect(DEFAULT_RULE_FIELD_GROUP_BY_KEY.name).toBeUndefined();
    expect(DEFAULT_QUEST_FIELD_GROUP_BY_KEY.dramatic_question).toBe('core');
    expect(DEFAULT_QUEST_FIELD_GROUP_BY_KEY.entry_point).toBe('development');
    expect(DEFAULT_QUEST_FIELD_GROUP_BY_KEY.name).toBeUndefined();
  });
});

describe('getStoryProfileFieldGroupKey', () => {
  it('reads settings.group as-is, without validating against any dictionary', () => {
    expect(getStoryProfileFieldGroupKey({ group: 'social' })).toBe('social');
    // A key that was never part of any old dictionary is still accepted — categories are
    // arbitrary data now, not a validated union.
    expect(getStoryProfileFieldGroupKey({ group: 'my_custom_category' })).toBe('my_custom_category');
  });

  it('returns null for absent/empty/non-string group values', () => {
    expect(getStoryProfileFieldGroupKey({})).toBeNull();
    expect(getStoryProfileFieldGroupKey({ group: '' })).toBeNull();
    expect(getStoryProfileFieldGroupKey({ group: 42 })).toBeNull();
    expect(getStoryProfileFieldGroupKey(undefined)).toBeNull();
    expect(getStoryProfileFieldGroupKey(null)).toBeNull();
  });

  it('ignores settings that are not a plain object (array/primitive)', () => {
    expect(getStoryProfileFieldGroupKey(['group', 'social'])).toBeNull();
    expect(getStoryProfileFieldGroupKey('social')).toBeNull();
  });
});

describe('storyProfileFieldGroupDtoSchema', () => {
  const timestamp = '2026-07-04T10:00:00.000Z';

  it('parses a well-formed group DTO', () => {
    const dto = {
      id: 'group-1',
      projectId: 'project-1',
      kindId: 'character',
      key: 'gear',
      label: 'Снаряжение',
      sortOrder: 1000,
      isSystem: false,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    expect(storyProfileFieldGroupDtoSchema.parse(dto)).toEqual(dto);
  });

  it('rejects a key that does not match the latin snake_case pattern', () => {
    expect(
      storyProfileFieldGroupDtoSchema.safeParse({
        id: 'group-1',
        projectId: 'project-1',
        kindId: 'character',
        key: 'Gear-1',
        label: 'Снаряжение',
        sortOrder: 1000,
        isSystem: false,
        createdAt: timestamp,
        updatedAt: timestamp,
      }).success,
    ).toBe(false);
  });

  it('rejects a DTO missing the isSystem flag', () => {
    expect(
      storyProfileFieldGroupDtoSchema.safeParse({
        id: 'group-1',
        projectId: 'project-1',
        kindId: 'character',
        key: 'gear',
        label: 'Снаряжение',
        sortOrder: 1000,
        createdAt: timestamp,
        updatedAt: timestamp,
      }).success,
    ).toBe(false);
  });
});

describe('createStoryProfileFieldGroupInputSchema', () => {
  it('trims the label and requires projectId/kindId', () => {
    expect(
      createStoryProfileFieldGroupInputSchema.parse({
        projectId: 'project-1',
        kindId: 'character',
        label: '  Снаряжение  ',
      }),
    ).toEqual({ projectId: 'project-1', kindId: 'character', label: 'Снаряжение' });
  });

  it('rejects an empty label', () => {
    expect(
      createStoryProfileFieldGroupInputSchema.safeParse({
        projectId: 'project-1',
        kindId: 'character',
        label: '   ',
      }).success,
    ).toBe(false);
  });
});

describe('listStoryProfileFieldGroupsInputSchema', () => {
  it('makes kindId optional (list across all kinds)', () => {
    expect(listStoryProfileFieldGroupsInputSchema.parse({ projectId: 'project-1' })).toEqual({
      projectId: 'project-1',
    });
    expect(
      listStoryProfileFieldGroupsInputSchema.parse({ projectId: 'project-1', kindId: 'location' }),
    ).toEqual({ projectId: 'project-1', kindId: 'location' });
  });
});

describe('renameStoryProfileFieldGroupInputSchema', () => {
  it('trims the label and requires projectId/groupId', () => {
    expect(
      renameStoryProfileFieldGroupInputSchema.parse({
        projectId: 'project-1',
        groupId: 'group-1',
        label: '  Инвентарь  ',
      }),
    ).toEqual({ projectId: 'project-1', groupId: 'group-1', label: 'Инвентарь' });
  });

  it('rejects an empty label', () => {
    expect(
      renameStoryProfileFieldGroupInputSchema.safeParse({
        projectId: 'project-1',
        groupId: 'group-1',
        label: '   ',
      }).success,
    ).toBe(false);
  });

  it('rejects unknown extra fields (strict)', () => {
    expect(
      renameStoryProfileFieldGroupInputSchema.safeParse({
        projectId: 'project-1',
        groupId: 'group-1',
        label: 'Инвентарь',
        isSystem: true,
      }).success,
    ).toBe(false);
  });
});

describe('deleteStoryProfileFieldGroupInputSchema', () => {
  it('requires projectId/groupId', () => {
    expect(
      deleteStoryProfileFieldGroupInputSchema.parse({
        projectId: 'project-1',
        groupId: 'group-1',
      }),
    ).toEqual({ projectId: 'project-1', groupId: 'group-1' });
  });

  it('rejects a missing groupId', () => {
    expect(
      deleteStoryProfileFieldGroupInputSchema.safeParse({ projectId: 'project-1' }).success,
    ).toBe(false);
  });
});

describe('reorderStoryProfileFieldGroupsInputSchema', () => {
  it('accepts an ordered list of group ids for a kind', () => {
    expect(
      reorderStoryProfileFieldGroupsInputSchema.parse({
        projectId: 'project-1',
        kindId: 'character',
        orderedGroupIds: ['group-2', 'group-1'],
      }),
    ).toEqual({ projectId: 'project-1', kindId: 'character', orderedGroupIds: ['group-2', 'group-1'] });
  });

  it('rejects an empty orderedGroupIds array', () => {
    expect(
      reorderStoryProfileFieldGroupsInputSchema.safeParse({
        projectId: 'project-1',
        kindId: 'character',
        orderedGroupIds: [],
      }).success,
    ).toBe(false);
  });
});

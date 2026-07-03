import { describe, expect, it } from 'vitest';
import type {
  CharacterAgent,
  CharacterEntity,
  ProfileFieldSchema,
  StoryRelation,
} from '@features/story/story-character-profile-model';
import {
  buildEntityAttributePatch,
  buildEntityLeadPatch,
  buildStoryCodexToc,
  buildStoryEntityWikiDocument,
  describeStoryWikiInitiative,
  describeStoryWikiVoice,
} from '@features/story/story-entity-wiki-model';
import type { PerspectiveState } from '@features/story/story-character-perspectives-model';

const timestamp = '2026-07-02T10:00:00.000Z';

describe('buildStoryEntityWikiDocument (character)', () => {
  it('builds the lead from name/age/gender/importance/summary attributes', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({
          summary: 'Городской писарь.',
          attributes: { name: 'Тобиас', age: '22 года', gender: 'Мужчина', importance: '3' },
        }),
      }),
    );

    expect(doc.lead).toEqual({
      age: '22 года',
      gender: 'Мужчина',
      importance: 3,
      name: 'Тобиас',
      summary: 'Городской писарь.',
      visibility: 'assistant-visible',
    });
    expect(doc.kindId).toBe('character');
  });

  it('reads visibility from the entity for the lead editor initial state', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({ entity: characterEntity({ visibility: 'private' }) }),
    );

    expect(doc.lead.visibility).toBe('private');
  });

  it('reads importance when stored as a JSON number, not just a string (regression: live-run bug)', () => {
    // attributes.importance is a JSON number in the DB (see createCharacterAttributes'
    // normalizeImportanceNumber), not a string — a live check against a real project caught this
    // showing 0/5 instead of the real value when the lead reader only accepted strings.
    const doc = buildStoryEntityWikiDocument(
      baseInput({ entity: characterEntity({ attributes: { importance: 3 } }) }),
    );

    expect(doc.lead.importance).toBe(3);
  });

  it('falls back to the entity label when no narrative name attribute is set', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({ entity: characterEntity({ label: 'CH_UNNAMED', attributes: {} }) }),
    );

    expect(doc.lead.name).toBe('CH_UNNAMED');
    expect(doc.lead.importance).toBe(0);
  });

  it('excludes lead fields (name/age/gender) from the grouped sections', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { name: 'Тобиас', age: '22', gender: 'Мужчина' } }),
        profileFields: [
          profileFieldSchema({ key: 'name', storagePath: 'attributes.name', sortOrder: 20 }),
          profileFieldSchema({ key: 'age', storagePath: 'attributes.age', sortOrder: 30 }),
          profileFieldSchema({ key: 'gender', storagePath: 'attributes.gender', sortOrder: 40 }),
        ],
      }),
    );

    expect(doc.sections).toEqual([]);
    expect(doc.stats).toEqual({ filled: 0, total: 0 });
  });

  it('groups fields by explicit settings.group over the default key mapping', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { goals: 'найти смелость' } }),
        profileFields: [
          // `goals` defaults to 'inner' — explicit settings.group overrides that to 'social'.
          profileFieldSchema({
            key: 'goals',
            label: 'Цели',
            storagePath: 'attributes.goals',
            settings: { group: 'social' },
            sortOrder: 150,
          }),
        ],
      }),
    );

    expect(doc.sections).toHaveLength(1);
    expect(doc.sections[0]?.groupKey).toBe('social');
  });

  it('falls back to the default key mapping when settings.group is absent (legacy projects)', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { appearance: 'высокий, очки' } }),
        profileFields: [
          profileFieldSchema({
            key: 'appearance',
            label: 'Внешность',
            storagePath: 'attributes.appearance',
            settings: {},
            sortOrder: 100,
          }),
        ],
      }),
    );

    expect(doc.sections).toEqual([
      expect.objectContaining({ groupKey: 'appearance', label: 'Облик' }),
    ]);
  });

  it('buckets an unrecognized custom field key into notes', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { combat_style: 'фехтование' } }),
        profileFields: [
          profileFieldSchema({
            key: 'combat_style',
            label: 'Боевой стиль',
            storagePath: 'attributes.combat_style',
            settings: {},
            sortOrder: 200,
          }),
        ],
      }),
    );

    expect(doc.sections).toEqual([expect.objectContaining({ groupKey: 'notes', label: 'Заметки' })]);
  });

  it('orders sections by group order and segments by field sortOrder within a group', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({
          attributes: { manners: 'заикается', personality: 'застенчив', role: 'писарь' },
        }),
        profileFields: [
          // Declared out of natural order on purpose to prove sorting is not insertion-order.
          profileFieldSchema({
            key: 'role',
            label: 'Роль',
            storagePath: 'attributes.role',
            settings: { group: 'social' },
            sortOrder: 140,
          }),
          profileFieldSchema({
            key: 'manners',
            label: 'Манеры',
            storagePath: 'attributes.manners',
            settings: { group: 'inner' },
            sortOrder: 130,
          }),
          profileFieldSchema({
            key: 'personality',
            label: 'Характер',
            storagePath: 'attributes.personality',
            settings: { group: 'inner' },
            sortOrder: 120,
          }),
        ],
      }),
    );

    // 'inner' (order 20) before 'social' (order 30).
    expect(doc.sections.map((section) => section.groupKey)).toEqual(['inner', 'social']);
    // Within 'inner': personality (120) before manners (130).
    expect(doc.sections[0]?.segments.map((segment) => segment.fieldKey)).toEqual([
      'personality',
      'manners',
    ]);
  });

  it('hides empty groups entirely rather than showing an empty section', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { appearance: 'высокий' } }),
        profileFields: [
          profileFieldSchema({
            key: 'appearance',
            storagePath: 'attributes.appearance',
            settings: { group: 'appearance' },
            sortOrder: 100,
          }),
        ],
      }),
    );

    expect(doc.sections.map((section) => section.groupKey)).toEqual(['appearance']);
  });

  it('marks a segment with an empty attribute value as isEmpty and still counts it in stats', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { appearance: 'высокий', clothing: '' } }),
        profileFields: [
          profileFieldSchema({
            key: 'appearance',
            storagePath: 'attributes.appearance',
            settings: { group: 'appearance' },
            sortOrder: 100,
          }),
          profileFieldSchema({
            key: 'clothing',
            storagePath: 'attributes.clothing',
            settings: { group: 'appearance' },
            sortOrder: 110,
          }),
        ],
      }),
    );

    const segments = doc.sections[0]?.segments ?? [];
    expect(segments.find((segment) => segment.fieldKey === 'appearance')?.isEmpty).toBe(false);
    expect(segments.find((segment) => segment.fieldKey === 'clothing')?.isEmpty).toBe(true);
    expect(doc.stats).toEqual({ filled: 1, total: 2 });
  });

  it('renders a tag_list value joined by its configured separator', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { appearance: ['высокий', 'очки', 'шрам'] } }),
        profileFields: [
          profileFieldSchema({
            key: 'appearance',
            fieldType: 'tag_list',
            storagePath: 'attributes.appearance',
            settings: { group: 'appearance', separator: ' | ' },
            sortOrder: 100,
          }),
        ],
      }),
    );

    expect(doc.sections[0]?.segments[0]?.text).toBe('высокий | очки | шрам');
  });

  it('defaults the tag_list separator to "; " when settings has none', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { appearance: ['высокий', 'очки'] } }),
        profileFields: [
          profileFieldSchema({
            key: 'appearance',
            fieldType: 'tag_list',
            storagePath: 'attributes.appearance',
            settings: { group: 'appearance' },
            sortOrder: 100,
          }),
        ],
      }),
    );

    expect(doc.sections[0]?.segments[0]?.text).toBe('высокий; очки');
  });

  it('resolves segment visibility via override then field default (private-by-default)', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({
          attributes: { goals: 'секрет', fears: 'секрет2' },
          attributeVisibility: { goals: 'public' },
        }),
        profileFields: [
          profileFieldSchema({
            key: 'goals',
            storagePath: 'attributes.goals',
            defaultVisibility: 'private',
            settings: { group: 'inner' },
            sortOrder: 150,
          }),
          profileFieldSchema({
            key: 'fears',
            storagePath: 'attributes.fears',
            defaultVisibility: 'private',
            settings: { group: 'inner' },
            sortOrder: 160,
          }),
        ],
      }),
    );

    const segments = doc.sections[0]?.segments ?? [];
    // Per-entity override wins over the field default.
    expect(segments.find((segment) => segment.fieldKey === 'goals')?.visibility).toBe('public');
    // No override -> falls back to the field's private default.
    expect(segments.find((segment) => segment.fieldKey === 'fears')?.visibility).toBe('private');
  });

  it('drops a gender-scoped field that does not apply to this character\'s gender', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { gender: 'Мужчина', pregnancy_note: 'x' } }),
        profileFields: [
          profileFieldSchema({
            key: 'pregnancy_note',
            storagePath: 'attributes.pregnancy_note',
            genderScope: 'female',
            settings: { group: 'inner' },
            sortOrder: 200,
          }),
        ],
      }),
    );

    expect(doc.sections).toEqual([]);
  });

  it('keeps an all-gender-scoped field for any gender value', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { gender: 'Мужчина', role: 'писарь' } }),
        profileFields: [
          profileFieldSchema({
            key: 'role',
            storagePath: 'attributes.role',
            genderScope: 'all',
            settings: { group: 'social' },
            sortOrder: 140,
          }),
        ],
      }),
    );

    expect(doc.sections).toHaveLength(1);
  });

  it('excludes system fields whose storagePath is not attributes.<key> (e.g. entity.label)', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({}),
        profileFields: [
          profileFieldSchema({ key: 'label', storagePath: 'entity.label', sortOrder: 10 }),
        ],
      }),
    );

    expect(doc.sections).toEqual([]);
  });

  it('builds relation rows with direction relative to the character', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ id: 'character-tobias', label: 'Тобиас' }),
        entities: [
          characterEntity({ id: 'character-tobias', label: 'Тобиас' }),
          characterEntity({ id: 'character-lira', label: 'Лира', attributes: { name: 'Лира' } }),
        ],
        relations: [
          relation({
            id: 'rel-1',
            sourceEntityId: 'character-tobias',
            targetEntityId: 'character-lira',
            relationType: 'дружит',
          }),
          relation({
            id: 'rel-2',
            sourceEntityId: 'character-lira',
            targetEntityId: 'character-tobias',
            relationType: 'робеет рядом',
          }),
        ],
      }),
    );

    expect(doc.relations).toEqual([
      {
        direction: 'outgoing',
        id: 'rel-1',
        otherEntityId: 'character-lira',
        otherLabel: 'Лира',
        relationType: 'дружит',
      },
      {
        direction: 'incoming',
        id: 'rel-2',
        otherEntityId: 'character-lira',
        otherLabel: 'Лира',
        relationType: 'робеет рядом',
      },
    ]);
  });

  it('builds perspectives via the shared perspectives model (delegated, not reimplemented)', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ id: 'me', attributes: { role: 'капитан' } }),
        entities: [
          characterEntity({ id: 'me', attributes: { role: 'капитан' } }),
          characterEntity({ id: 'ally', label: 'Союзник' }),
        ],
        perspectiveStates: [
          perspectiveState({
            id: 's-ally',
            holderEntityId: 'ally',
            targetEntityId: 'me',
            value: { summary: 'он капитан', aboutAttribute: 'role' } as PerspectiveState['value'],
          }),
        ],
      }),
    );

    expect(doc.perspectives.asTarget).toHaveLength(1);
    expect(doc.perspectives.asTarget[0]?.entries[0]?.verdict).toBe('correct');
  });

  it('surfaces the agent block only when enabled, with human-readable initiative/voice', () => {
    const disabledDoc = buildStoryEntityWikiDocument(
      baseInput({ agent: characterAgent({ enabled: false }) }),
    );
    expect(disabledDoc.agent).toBeNull();

    const enabledDoc = buildStoryEntityWikiDocument(
      baseInput({
        agent: characterAgent({
          enabled: true,
          displayName: 'Тобиас-агент',
          initiative: 'low',
          voice: 'terse',
          goals: ['набраться смелости'],
          boundaries: ['не грубить'],
        }),
      }),
    );

    expect(enabledDoc.agent).toEqual({
      boundaries: ['не грубить'],
      displayName: 'Тобиас-агент',
      goals: ['набраться смелости'],
      initiative: 'low',
      voice: 'terse',
    });
  });

  it('treats a null agent the same as a disabled agent', () => {
    const doc = buildStoryEntityWikiDocument(baseInput({ agent: null }));
    expect(doc.agent).toBeNull();
  });
});

describe('buildStoryEntityWikiDocument (location)', () => {
  it('groups seed-like fields without settings.group by the location key fallback', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: locationEntity({
          // lead.name читает entity.name (top-level DTO поле, отдельное от JSON attributes) — не
          // attributes.name; сервер сам синхронизирует их при отдаче DTO.
          name: 'Тихий Брод',
          summary: 'Тихий двор у реки.',
          attributes: {
            name: 'Тихий Брод',
            visual: 'старый деревянный дом',
            type: 'дом',
            inhabitants: 'бабушка',
            secrets: 'подпол под кухней',
          },
        }),
        profileFields: [
          profileFieldSchema({
            kindId: 'location',
            key: 'visual',
            label: 'Визуал',
            storagePath: 'attributes.visual',
            settings: {},
            sortOrder: 110,
          }),
          profileFieldSchema({
            kindId: 'location',
            key: 'type',
            label: 'Тип',
            storagePath: 'attributes.type',
            settings: {},
            sortOrder: 100,
          }),
          profileFieldSchema({
            kindId: 'location',
            key: 'inhabitants',
            label: 'Обитатели',
            storagePath: 'attributes.inhabitants',
            settings: {},
            sortOrder: 170,
          }),
          profileFieldSchema({
            kindId: 'location',
            key: 'secrets',
            label: 'Секреты',
            storagePath: 'attributes.secrets',
            settings: {},
            sortOrder: 180,
          }),
        ],
      }),
    );

    expect(doc.kindId).toBe('location');
    expect(doc.lead.name).toBe('Тихий Брод');
    expect(doc.lead.summary).toBe('Тихий двор у реки.');
    expect(doc.sections.map((section) => section.groupKey)).toEqual([
      'appearance',
      'structure',
      'life',
      'notes',
    ]);
    expect(doc.sections[0]?.label).toBe('Образ');
  });
});

describe('buildStoryEntityWikiDocument (faction)', () => {
  it('groups seed-like fields without settings.group by the faction key fallback', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: factionEntity({
          // lead.name читает entity.name (top-level DTO поле), не attributes.name — см. комментарий
          // в location-кейсе выше.
          name: 'Семья Максимовых',
          summary: 'Семья, вокруг которой строится история.',
          attributes: {
            name: 'Семья Максимовых',
            type: 'семья',
            members_summary: 'Максим; Алина',
            conflicts: 'старая ссора',
          },
        }),
        profileFields: [
          profileFieldSchema({
            kindId: 'faction',
            key: 'type',
            label: 'Тип',
            storagePath: 'attributes.type',
            settings: {},
            sortOrder: 100,
          }),
          profileFieldSchema({
            kindId: 'faction',
            key: 'members_summary',
            label: 'Участники',
            storagePath: 'attributes.members_summary',
            settings: {},
            sortOrder: 110,
          }),
          profileFieldSchema({
            kindId: 'faction',
            key: 'conflicts',
            label: 'Конфликты',
            storagePath: 'attributes.conflicts',
            settings: {},
            sortOrder: 150,
          }),
        ],
      }),
    );

    expect(doc.kindId).toBe('faction');
    expect(doc.lead.name).toBe('Семья Максимовых');
    expect(doc.sections.map((section) => section.groupKey)).toEqual([
      'essence',
      'people',
      'dynamics',
    ]);
    expect(doc.sections[0]?.label).toBe('Суть');
  });
});

describe('describeStoryWikiInitiative / describeStoryWikiVoice', () => {
  it('maps the orchestration scales to Russian labels', () => {
    expect(describeStoryWikiInitiative('low')).toContain('сдержанная');
    expect(describeStoryWikiInitiative('med')).toBe('обычная');
    expect(describeStoryWikiInitiative('high')).toContain('высокая');
    expect(describeStoryWikiVoice('terse')).toBe('краткая');
    expect(describeStoryWikiVoice('natural')).toBe('обычная');
    expect(describeStoryWikiVoice('verbose')).toBe('развёрнутая');
  });
});

describe('buildStoryCodexToc', () => {
  it('groups entities by kind in narrative order and drops empty groups', () => {
    const toc = buildStoryCodexToc([
      { id: 'loc-1', kindId: 'location', label: 'Тихий Брод' },
      { id: 'ch-1', kindId: 'character', label: 'Тобиас' },
      { id: 'ch-2', kindId: 'character', label: 'Лира' },
      { id: 'faction-1', kindId: 'faction', label: 'Гильдия' },
    ]);

    expect(toc.map((group) => group.kindId)).toEqual(['character', 'faction', 'location']);
    expect(toc[0]?.items.map((item) => item.label)).toEqual(['Лира', 'Тобиас']);
  });

  it('prefers the narrative name attribute over the raw label', () => {
    const toc = buildStoryCodexToc([{ id: 'ch-1', kindId: 'character', label: 'CH_1', name: 'Тобиас' }]);

    expect(toc[0]?.items[0]?.label).toBe('Тобиас');
  });

  it('filters by a case-insensitive search query', () => {
    const toc = buildStoryCodexToc(
      [
        { id: 'ch-1', kindId: 'character', label: 'Тобиас' },
        { id: 'ch-2', kindId: 'character', label: 'Лира' },
      ],
      'тоб',
    );

    expect(toc[0]?.items.map((item) => item.label)).toEqual(['Тобиас']);
  });

  it('drops entities of an unrecognized kindId instead of throwing', () => {
    const toc = buildStoryCodexToc([{ id: 'x', kindId: 'bogus-kind', label: 'X' }]);
    expect(toc).toEqual([]);
  });
});

describe('buildEntityAttributePatch', () => {
  it('clones attributes fully, changing only the target field (trimmed)', () => {
    const entity = characterEntity({
      attributes: {
        name: 'Тобиас',
        importance: 3,
        appearance: ['высокий', 'очки'],
        goals: 'старая цель',
      },
    });

    const patch = buildEntityAttributePatch({
      entity,
      fieldKey: 'goals',
      value: '  новая цель  ',
      visibility: 'public',
    });

    expect(patch.attributes).toEqual({
      name: 'Тобиас',
      importance: 3,
      appearance: ['высокий', 'очки'],
      goals: 'новая цель',
    });
  });

  it('clones attributeVisibility and sets the target key', () => {
    const entity = characterEntity({
      attributes: { goals: 'x', fears: 'y' },
      attributeVisibility: { fears: 'private' },
    });

    const patch = buildEntityAttributePatch({
      entity,
      fieldKey: 'goals',
      value: 'секрет',
      visibility: 'private',
    });

    expect(patch.attributeVisibility).toEqual({ fears: 'private', goals: 'private' });
  });

  it('does not mutate the source entity', () => {
    const entity = characterEntity({
      attributes: { goals: 'старая цель' },
      attributeVisibility: { goals: 'public' },
    });
    const originalAttributes = entity.attributes;
    const originalVisibility = entity.attributeVisibility;

    buildEntityAttributePatch({
      entity,
      fieldKey: 'goals',
      value: 'новая цель',
      visibility: 'private',
    });

    expect(entity.attributes).toBe(originalAttributes);
    expect(entity.attributeVisibility).toBe(originalVisibility);
    expect((entity.attributes as Record<string, unknown>).goals).toBe('старая цель');
  });

  it('handles an entity with no prior attributeVisibility overrides', () => {
    const entity = characterEntity({ attributes: {}, attributeVisibility: {} });

    const patch = buildEntityAttributePatch({
      entity,
      fieldKey: 'extras',
      value: 'заметка',
      visibility: 'public',
    });

    expect(patch.attributeVisibility).toEqual({ extras: 'public' });
  });

  it('strips legacy status attributes from the clone (regression: classic form used to do this)', () => {
    const entity = characterEntity({
      attributes: { goals: 'старая цель', profileStatus: 'candidate', status: 'draft' },
    });

    const patch = buildEntityAttributePatch({
      entity,
      fieldKey: 'goals',
      value: 'новая цель',
      visibility: 'public',
    });

    expect(patch.attributes).toEqual({ goals: 'новая цель' });
    expect(patch.attributes).not.toHaveProperty('profileStatus');
    expect(patch.attributes).not.toHaveProperty('status');
  });
});

describe('buildEntityLeadPatch', () => {
  it('writes trimmed name/age/gender and a numeric clamped importance for a character', () => {
    const entity = characterEntity({
      attributes: { name: 'Тобиас', age: '20', gender: 'Мужчина', importance: 2, extras: 'заметка' },
    });

    const patch = buildEntityLeadPatch({
      entity,
      kindId: 'character',
      lead: {
        age: ' 23 года ',
        gender: ' Женщина ',
        importance: '4',
        name: ' Лира ',
        summary: ' Новое описание ',
        visibility: 'user-visible',
      },
    });

    expect(patch.attributes).toEqual({
      name: 'Лира',
      age: '23 года',
      gender: 'Женщина',
      importance: 4,
      extras: 'заметка',
    });
    expect(patch.summary).toBe('Новое описание');
    expect(patch.visibility).toBe('user-visible');
  });

  it('clamps importance to 0..5 and treats an empty string as 0', () => {
    const entity = characterEntity({ attributes: {} });

    const overImportance = buildEntityLeadPatch({
      entity,
      kindId: 'character',
      lead: {
        age: '',
        gender: '',
        importance: '99',
        name: 'X',
        summary: '',
        visibility: 'private',
      },
    });
    expect(overImportance.attributes.importance).toBe(5);

    const emptyImportance = buildEntityLeadPatch({
      entity,
      kindId: 'character',
      lead: {
        age: '',
        gender: '',
        importance: '',
        name: 'X',
        summary: '',
        visibility: 'private',
      },
    });
    expect(emptyImportance.attributes.importance).toBe(0);
  });

  it('only writes name for a non-character kind (location/faction), leaving age/gender/importance untouched', () => {
    const entity = locationEntity({ attributes: { name: 'Тихий Брод', visual: 'старый дом' } });

    const patch = buildEntityLeadPatch({
      entity,
      kindId: 'location',
      lead: {
        age: 'должно игнорироваться',
        gender: 'должно игнорироваться',
        importance: '5',
        name: ' Новое имя ',
        summary: 'двор',
        visibility: 'assistant-visible',
      },
    });

    expect(patch.attributes).toEqual({ name: 'Новое имя', visual: 'старый дом' });
    expect(patch.attributes).not.toHaveProperty('age');
    expect(patch.attributes).not.toHaveProperty('gender');
    expect(patch.attributes).not.toHaveProperty('importance');
  });

  it('clones attributes fully (does not drop unrelated fields)', () => {
    const entity = characterEntity({
      attributes: { name: 'Тобиас', goals: 'сохранить эту цель', appearance: ['высокий'] },
    });

    const patch = buildEntityLeadPatch({
      entity,
      kindId: 'character',
      lead: {
        age: '',
        gender: '',
        importance: '0',
        name: 'Тобиас',
        summary: '',
        visibility: 'private',
      },
    });

    expect(patch.attributes.goals).toBe('сохранить эту цель');
    expect(patch.attributes.appearance).toEqual(['высокий']);
  });

  it('strips legacy status attributes from the clone', () => {
    const entity = characterEntity({
      attributes: { name: 'Тобиас', profileStatus: 'candidate', status: 'draft' },
    });

    const patch = buildEntityLeadPatch({
      entity,
      kindId: 'character',
      lead: {
        age: '',
        gender: '',
        importance: '0',
        name: 'Тобиас',
        summary: '',
        visibility: 'private',
      },
    });

    expect(patch.attributes).not.toHaveProperty('profileStatus');
    expect(patch.attributes).not.toHaveProperty('status');
  });

  it('does not mutate the source entity', () => {
    const entity = characterEntity({ attributes: { name: 'Тобиас' } });
    const originalAttributes = entity.attributes;

    buildEntityLeadPatch({
      entity,
      kindId: 'character',
      lead: {
        age: '',
        gender: '',
        importance: '0',
        name: 'Другое имя',
        summary: '',
        visibility: 'private',
      },
    });

    expect(entity.attributes).toBe(originalAttributes);
    expect((entity.attributes as Record<string, unknown>).name).toBe('Тобиас');
  });
});

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

function baseInput(
  overrides: Partial<Parameters<typeof buildStoryEntityWikiDocument>[0]> = {},
): Parameters<typeof buildStoryEntityWikiDocument>[0] {
  const entity = overrides.entity ?? characterEntity({});

  return {
    agent: null,
    entities: [entity],
    entity,
    perspectiveStates: [],
    profileFields: [],
    relations: [],
    ...overrides,
  };
}

function characterEntity(overrides: Partial<CharacterEntity>): CharacterEntity {
  return {
    id: 'character-1',
    projectId: 'project-1',
    kindId: 'character',
    label: 'Тобиас',
    summary: '',
    visibility: 'assistant-visible',
    attributes: {},
    refSlug: 'CH_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function locationEntity(overrides: Partial<CharacterEntity> = {}): CharacterEntity {
  return characterEntity({
    id: 'location-1',
    kindId: 'location',
    label: 'LOC_1',
    refSlug: 'LOC_1',
    ...overrides,
  });
}

function factionEntity(overrides: Partial<CharacterEntity> = {}): CharacterEntity {
  return characterEntity({
    id: 'faction-1',
    kindId: 'faction',
    label: 'FN_1',
    refSlug: 'FN_1',
    ...overrides,
  });
}

function characterAgent(overrides: Partial<CharacterAgent> = {}): CharacterAgent {
  return {
    id: 'agent-1',
    projectId: 'project-1',
    entityId: 'character-1',
    enabled: false,
    displayName: 'Тобиас',
    initiative: 'med',
    voice: 'natural',
    goals: [],
    boundaries: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  } as CharacterAgent;
}

function profileFieldSchema(overrides: Partial<ProfileFieldSchema> = {}): ProfileFieldSchema {
  return {
    id: `field-${overrides.key ?? 'x'}`,
    projectId: 'project-1',
    kindId: 'character',
    key: 'role',
    label: 'role',
    fieldType: 'short_text',
    valueFormat: 'free_text',
    storagePath: 'attributes.role',
    description: '',
    promptHint: '',
    settings: {},
    includeInContext: true,
    genderScope: 'all',
    isEnabled: true,
    isRequired: false,
    isSystem: false,
    sortOrder: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  } as ProfileFieldSchema;
}

function relation(overrides: Partial<StoryRelation> = {}): StoryRelation {
  return {
    id: 'relation-1',
    projectId: 'project-1',
    sourceEntityId: 'character-1',
    targetEntityId: 'character-2',
    relationType: 'Друг',
    attributes: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  } as StoryRelation;
}

function perspectiveState(
  overrides: Partial<PerspectiveState> & Pick<PerspectiveState, 'id'>,
): PerspectiveState {
  return {
    projectId: 'project-1',
    sessionId: 'session-1',
    holderEntityId: 'ally',
    targetEntityId: 'me',
    kind: 'belief',
    stateKey: 'about-role',
    sourceMessageId: null,
    source: 'extractor',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
    value: {
      summary: 'он капитан корабля',
      evidence: [],
      confidence: 0.8,
      polarity: 0,
      band: null,
      details: {},
      aboutAttribute: 'role',
      ...overrides.value,
    },
  } as PerspectiveState;
}

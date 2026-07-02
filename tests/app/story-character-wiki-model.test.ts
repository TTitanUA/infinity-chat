import { describe, expect, it } from 'vitest';
import type { CharacterAgent, CharacterEntity } from '@features/story/story-character-profile-model';
import type { ProfileFieldSchema } from '@features/story/story-character-profile-model';
import type { StoryRelation } from '@features/story/story-character-screen-model';
import {
  buildStoryCharacterWikiDocument,
  buildStoryCodexToc,
  describeStoryWikiInitiative,
  describeStoryWikiVoice,
} from '@features/story/story-character-wiki-model';
import type { PerspectiveState } from '@features/story/story-character-perspectives-model';

const timestamp = '2026-07-02T10:00:00.000Z';

describe('buildStoryCharacterWikiDocument', () => {
  it('builds the lead from name/age/gender/importance/summary attributes', () => {
    const doc = buildStoryCharacterWikiDocument(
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
    });
  });

  it('reads importance when stored as a JSON number, not just a string (regression: live-run bug)', () => {
    // attributes.importance is a JSON number in the DB (see createCharacterAttributes'
    // normalizeImportanceNumber), not a string — a live check against a real project caught this
    // showing 0/5 instead of the real value when the lead reader only accepted strings.
    const doc = buildStoryCharacterWikiDocument(
      baseInput({ entity: characterEntity({ attributes: { importance: 3 } }) }),
    );

    expect(doc.lead.importance).toBe(3);
  });

  it('falls back to the entity label when no narrative name attribute is set', () => {
    const doc = buildStoryCharacterWikiDocument(
      baseInput({ entity: characterEntity({ label: 'CH_UNNAMED', attributes: {} }) }),
    );

    expect(doc.lead.name).toBe('CH_UNNAMED');
    expect(doc.lead.importance).toBe(0);
  });

  it('excludes lead fields (name/age/gender) from the grouped sections', () => {
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(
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
    const disabledDoc = buildStoryCharacterWikiDocument(
      baseInput({ agent: characterAgent({ enabled: false }) }),
    );
    expect(disabledDoc.agent).toBeNull();

    const enabledDoc = buildStoryCharacterWikiDocument(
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
    const doc = buildStoryCharacterWikiDocument(baseInput({ agent: null }));
    expect(doc.agent).toBeNull();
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

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

function baseInput(
  overrides: Partial<Parameters<typeof buildStoryCharacterWikiDocument>[0]> = {},
): Parameters<typeof buildStoryCharacterWikiDocument>[0] {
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

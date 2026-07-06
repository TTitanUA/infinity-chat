import { describe, expect, it } from 'vitest';
import type {
  CharacterAgent,
  CharacterEntity,
  ProfileFieldSchema,
  StoryRelation,
} from '@features/story/story-character-profile-model';
import {
  buildEntityAttributeDeletePatch,
  buildEntityAttributePatch,
  buildEntityLeadPatch,
  buildStoryCodexToc,
  buildStoryEntityWikiDocument,
  describeStoryWikiInitiative,
  describeStoryWikiVoice,
  migrateStoryQuestLegacyAttributes,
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
    });
    expect(doc.kindId).toBe('character');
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

  it('groups fields by explicit settings.group (category is data, arbitrary key)', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { goals: 'найти смелость' } }),
        profileFields: [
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

  it('buckets a field with no settings.group into the virtual "Прочее" section (no key-based fallback anymore)', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { appearance: 'высокий, очки' } }),
        profileFields: [
          // Ключ поля совпадает с именем категории 'appearance', но без явного settings.group
          // фолбэка по ключу больше нет (резолвер снесён) — поле падает в «Прочее».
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
      expect.objectContaining({ groupKey: '__ungrouped', label: 'Прочее' }),
    ]);
  });

  it('buckets a field with an unknown/foreign settings.group into "Прочее" too', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { combat_style: 'фехтование' } }),
        profileFields: [
          // group='bogus' не входит в справочник (character-groups() ниже не содержит такого key).
          profileFieldSchema({
            key: 'combat_style',
            label: 'Боевой стиль',
            storagePath: 'attributes.combat_style',
            settings: { group: 'bogus' },
            sortOrder: 200,
          }),
        ],
      }),
    );

    expect(doc.sections).toEqual([
      expect.objectContaining({ groupKey: '__ungrouped', label: 'Прочее' }),
    ]);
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

  it('drops archived relations from the wiki (Ф-relations-wiki 2d: witness of the extractor-bug cleanup, migration 0040)', () => {
    // Экран сегодня зовёт listRelations без includeArchived (сервер и так не отдаёт архивные), но
    // модель не должна молча полагаться на это — фильтр здесь страхует от будущего вызова с
    // includeArchived, и это тот же путь, которым мусорные "new/evolution/refinement" связи
    // (см. migration 0040) исчезают с вики после архивации без правки клиента.
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ id: 'character-tobias', label: 'Тобиас' }),
        entities: [
          characterEntity({ id: 'character-tobias', label: 'Тобиас' }),
          characterEntity({ id: 'character-fenwick', label: 'Фенвик' }),
        ],
        relations: [
          relation({
            id: 'rel-live',
            sourceEntityId: 'character-tobias',
            targetEntityId: 'character-fenwick',
            relationType: 'дружит',
            status: 'active',
          }),
          relation({
            id: 'rel-archived-junk',
            sourceEntityId: 'character-fenwick',
            targetEntityId: 'character-tobias',
            relationType: 'refinement',
            status: 'archived',
          }),
        ],
      }),
    );

    expect(doc.relations.map((row) => row.id)).toEqual(['rel-live']);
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
  it('groups fields by explicit settings.group into the location wiki sections', () => {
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
        groups: locationFieldGroups(),
        profileFields: [
          profileFieldSchema({
            kindId: 'location',
            key: 'visual',
            label: 'Визуал',
            storagePath: 'attributes.visual',
            settings: { group: 'appearance' },
            sortOrder: 110,
          }),
          profileFieldSchema({
            kindId: 'location',
            key: 'type',
            label: 'Тип',
            storagePath: 'attributes.type',
            settings: { group: 'structure' },
            sortOrder: 100,
          }),
          profileFieldSchema({
            kindId: 'location',
            key: 'inhabitants',
            label: 'Обитатели',
            storagePath: 'attributes.inhabitants',
            settings: { group: 'life' },
            sortOrder: 170,
          }),
          profileFieldSchema({
            kindId: 'location',
            key: 'secrets',
            label: 'Секреты',
            storagePath: 'attributes.secrets',
            settings: { group: 'notes' },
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
  it('groups fields by explicit settings.group into the faction wiki sections', () => {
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
        groups: factionFieldGroups(),
        profileFields: [
          profileFieldSchema({
            kindId: 'faction',
            key: 'type',
            label: 'Тип',
            storagePath: 'attributes.type',
            settings: { group: 'essence' },
            sortOrder: 100,
          }),
          profileFieldSchema({
            kindId: 'faction',
            key: 'members_summary',
            label: 'Участники',
            storagePath: 'attributes.members_summary',
            settings: { group: 'people' },
            sortOrder: 110,
          }),
          profileFieldSchema({
            kindId: 'faction',
            key: 'conflicts',
            label: 'Конфликты',
            storagePath: 'attributes.conflicts',
            settings: { group: 'dynamics' },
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

describe('buildStoryEntityWikiDocument (rule)', () => {
  it('builds the lead as name/summary only (no age/gender/importance) and groups fields core/bounds/notes', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: ruleEntity({
          name: 'Обряд привязки',
          summary: 'Принятый факт истории.',
          attributes: {
            name: 'Обряд привязки',
            fact: 'Обряд навсегда привязывает Алину к деревне.',
            status: 'секрет',
            scope: 'семья; деревня',
            evidence: 'слова старейшины',
          },
        }),
        groups: ruleFieldGroups(),
        profileFields: [
          profileFieldSchema({
            kindId: 'rule',
            key: 'fact',
            label: 'Факт',
            storagePath: 'attributes.fact',
            settings: { group: 'core' },
            sortOrder: 100,
          }),
          profileFieldSchema({
            kindId: 'rule',
            key: 'status',
            label: 'Статус',
            fieldType: 'select',
            storagePath: 'attributes.status',
            settings: { options: ['принято', 'секрет', 'гипотеза', 'отклонено'], group: 'core' },
            sortOrder: 110,
          }),
          profileFieldSchema({
            kindId: 'rule',
            key: 'scope',
            label: 'Область',
            fieldType: 'tag_list',
            storagePath: 'attributes.scope',
            settings: { group: 'bounds' },
            sortOrder: 120,
          }),
          profileFieldSchema({
            kindId: 'rule',
            key: 'evidence',
            label: 'Основание',
            fieldType: 'tag_list',
            storagePath: 'attributes.evidence',
            settings: { group: 'bounds' },
            sortOrder: 140,
          }),
        ],
      }),
    );

    expect(doc.kindId).toBe('rule');
    expect(doc.lead).toEqual({
      age: '',
      gender: '',
      importance: 0,
      name: 'Обряд привязки',
      summary: 'Принятый факт истории.',
    });
    expect(doc.sections.map((section) => section.groupKey)).toEqual(['core', 'bounds']);
    expect(doc.sections[0]?.label).toBe('Суть');
    expect(doc.sections[1]?.label).toBe('Границы и следствия');
    // rule исключён из связей/перспектив по дизайну — оба блока пусты даже если что-то передали.
    expect(doc.relations).toEqual([]);
    expect(doc.perspectives.asTarget).toEqual([]);
    expect(doc.agent).toBeNull();
  });

  it('buckets a field with no settings.group into "Прочее" for rule too (no more core/bounds/notes key fallback)', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: ruleEntity({ attributes: { extras: 'нюанс' } }),
        groups: ruleFieldGroups(),
        profileFields: [
          profileFieldSchema({
            kindId: 'rule',
            key: 'extras',
            label: 'Заметки',
            storagePath: 'attributes.extras',
            settings: {},
            sortOrder: 170,
          }),
        ],
      }),
    );

    expect(doc.sections).toEqual([
      expect.objectContaining({ groupKey: '__ungrouped', label: 'Прочее' }),
    ]);
  });

  it('uses a project custom category (not part of the default seeds) when it is present in groups', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: ruleEntity({ attributes: { extras: 'нюанс' } }),
        groups: [...ruleFieldGroups(), { key: 'origin', label: 'Происхождение', sortOrder: 25 }],
        profileFields: [
          profileFieldSchema({
            kindId: 'rule',
            key: 'extras',
            label: 'Заметки',
            storagePath: 'attributes.extras',
            settings: { group: 'origin' },
            sortOrder: 170,
          }),
        ],
      }),
    );

    expect(doc.sections).toEqual([
      expect.objectContaining({ groupKey: 'origin', label: 'Происхождение' }),
    ]);
  });
});

describe('buildStoryEntityWikiDocument (quest)', () => {
  it('groups fields core/development by explicit settings.group and reads current-key values normally', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: questEntity({
          name: 'Примирение брата и сестры',
          summary: 'Долгая линия про доверие.',
          attributes: {
            name: 'Примирение брата и сестры',
            dramatic_question: 'Поверят ли они друг другу?',
            engine: 'обида после исчезновения письма',
            beats: 'ключ найден; брат отказывается говорить',
            state: 'активна',
          },
        }),
        groups: questFieldGroups(),
        profileFields: [
          profileFieldSchema({
            kindId: 'quest',
            key: 'dramatic_question',
            label: 'Драматический вопрос',
            storagePath: 'attributes.dramatic_question',
            settings: { group: 'core' },
            sortOrder: 100,
          }),
          profileFieldSchema({
            kindId: 'quest',
            key: 'engine',
            label: 'Движок',
            fieldType: 'tag_list',
            storagePath: 'attributes.engine',
            settings: { group: 'core' },
            sortOrder: 110,
          }),
          profileFieldSchema({
            kindId: 'quest',
            key: 'beats',
            label: 'Биты',
            fieldType: 'tag_list',
            storagePath: 'attributes.beats',
            settings: { group: 'development' },
            sortOrder: 140,
          }),
          profileFieldSchema({
            kindId: 'quest',
            key: 'state',
            label: 'Состояние',
            fieldType: 'select',
            storagePath: 'attributes.state',
            settings: {
              options: ['черновик', 'активна', 'пауза', 'закрыта', 'спорная'],
              group: 'core',
            },
            sortOrder: 170,
          }),
        ],
      }),
    );

    expect(doc.kindId).toBe('quest');
    expect(doc.sections.map((section) => section.groupKey)).toEqual(['core', 'development']);
    expect(doc.sections[0]?.label).toBe('Суть');
    expect(doc.sections[1]?.label).toBe('Развитие');
    const dramaticQuestionSegment = doc.sections[0]?.segments.find(
      (segment) => segment.fieldKey === 'dramatic_question',
    );
    expect(dramaticQuestionSegment?.text).toBe('Поверят ли они друг другу?');
    // quest тоже исключён из связей/перспектив/агента по дизайну.
    expect(doc.relations).toEqual([]);
    expect(doc.perspectives.asTarget).toEqual([]);
    expect(doc.agent).toBeNull();
  });

  it('shows legacy-keyed values (question/conflict) in the current segments (legacy migration applied at document build)', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: questEntity({
          attributes: {
            name: 'Доверие семьи',
            // Легаси-ключи классики (never migrated in DB yet) — документ обязан прочитать их в
            // новые сегменты, а не показать пустыми (регрессия: перенос легаси-миграции из
            // story-storyline-screen-model.ts в вики-модель, Ф3d).
            question: 'Поверят ли они друг другу?',
            conflict: 'обида после исчезновения письма',
            progression: ['ключ найден', 'брат отказывается говорить'],
          },
        }),
        groups: questFieldGroups(),
        profileFields: [
          profileFieldSchema({
            kindId: 'quest',
            key: 'dramatic_question',
            label: 'Драматический вопрос',
            storagePath: 'attributes.dramatic_question',
            settings: { group: 'core' },
            sortOrder: 100,
          }),
          profileFieldSchema({
            kindId: 'quest',
            key: 'engine',
            label: 'Движок',
            fieldType: 'tag_list',
            storagePath: 'attributes.engine',
            settings: { group: 'core' },
            sortOrder: 110,
          }),
          profileFieldSchema({
            kindId: 'quest',
            key: 'beats',
            label: 'Биты',
            fieldType: 'tag_list',
            storagePath: 'attributes.beats',
            settings: { group: 'development' },
            sortOrder: 140,
          }),
        ],
      }),
    );

    const segmentByKey = new Map(
      doc.sections.flatMap((section) => section.segments).map((segment) => [segment.fieldKey, segment]),
    );
    expect(segmentByKey.get('dramatic_question')?.text).toBe('Поверят ли они друг другу?');
    expect(segmentByKey.get('engine')?.text).toBe('обида после исчезновения письма');
    expect(segmentByKey.get('beats')?.text).toBe('ключ найден; брат отказывается говорить');
  });
});

describe('buildStoryEntityWikiDocument (species)', () => {
  it('builds the lead as name/summary only (no age/gender/importance) and groups fields core/traits/notes', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: speciesEntity({
          name: 'Кицуне',
          summary: 'Оборотни-лисы северных лесов.',
          attributes: {
            name: 'Кицуне',
            description: 'Разумные лисы-оборотни.',
            appearance: 'рыжий мех, несколько хвостов',
            abilities: 'иллюзии; смена облика',
          },
        }),
        groups: speciesFieldGroups(),
        profileFields: [
          profileFieldSchema({
            kindId: 'species',
            key: 'description',
            label: 'Описание',
            storagePath: 'attributes.description',
            settings: { group: 'core' },
            sortOrder: 100,
          }),
          profileFieldSchema({
            kindId: 'species',
            key: 'appearance',
            label: 'Облик',
            storagePath: 'attributes.appearance',
            settings: { group: 'traits' },
            sortOrder: 110,
          }),
          profileFieldSchema({
            kindId: 'species',
            key: 'abilities',
            label: 'Способности',
            fieldType: 'tag_list',
            storagePath: 'attributes.abilities',
            settings: { separator: '; ', group: 'traits' },
            sortOrder: 120,
          }),
        ],
      }),
    );

    expect(doc.kindId).toBe('species');
    expect(doc.lead).toEqual({
      age: '',
      gender: '',
      importance: 0,
      name: 'Кицуне',
      summary: 'Оборотни-лисы северных лесов.',
    });
    expect(doc.sections.map((section) => section.groupKey)).toEqual(['core', 'traits']);
    expect(doc.sections[0]?.label).toBe('Суть');
    expect(doc.sections[1]?.label).toBe('Черты');
    // species исключён из связей/перспектив по дизайну (как rule/quest) — оба блока пусты.
    expect(doc.relations).toEqual([]);
    expect(doc.perspectives.asTarget).toEqual([]);
    expect(doc.agent).toBeNull();
  });
});

describe('buildStoryEntityWikiDocument (magic-system)', () => {
  it('builds the lead as name/summary only (no age/gender/importance) and groups fields core/rules/notes', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: magicSystemEntity({
          name: 'Кровавые печати',
          summary: 'Магия крови, завязанная на жертву.',
          attributes: {
            name: 'Кровавые печати',
            description: 'Сила через кровный ритуал.',
            source: 'кровь и клятва',
            rules: 'печать держится, пока жив автор',
          },
        }),
        groups: magicSystemFieldGroups(),
        profileFields: [
          profileFieldSchema({
            kindId: 'magic-system',
            key: 'description',
            label: 'Описание',
            storagePath: 'attributes.description',
            settings: { group: 'core' },
            sortOrder: 100,
          }),
          profileFieldSchema({
            kindId: 'magic-system',
            key: 'source',
            label: 'Источник',
            storagePath: 'attributes.source',
            settings: { group: 'core' },
            sortOrder: 110,
          }),
          profileFieldSchema({
            kindId: 'magic-system',
            key: 'rules',
            label: 'Правила',
            fieldType: 'tag_list',
            storagePath: 'attributes.rules',
            settings: { separator: '; ', group: 'rules' },
            sortOrder: 120,
          }),
        ],
      }),
    );

    expect(doc.kindId).toBe('magic-system');
    expect(doc.lead).toEqual({
      age: '',
      gender: '',
      importance: 0,
      name: 'Кровавые печати',
      summary: 'Магия крови, завязанная на жертву.',
    });
    expect(doc.sections.map((section) => section.groupKey)).toEqual(['core', 'rules']);
    expect(doc.sections[0]?.label).toBe('Суть');
    expect(doc.sections[1]?.label).toBe('Правила');
    // magic-system исключён из связей/перспектив по дизайну (как rule/quest) — оба блока пусты.
    expect(doc.relations).toEqual([]);
    expect(doc.perspectives.asTarget).toEqual([]);
    expect(doc.agent).toBeNull();
  });
});

describe('migrateStoryQuestLegacyAttributes', () => {
  it('migrates legacy keys to current keys when the current key is empty', () => {
    const migrated = migrateStoryQuestLegacyAttributes({
      question: 'Поверят ли они друг другу?',
      conflict: 'обида',
      progression: 'ключ найден',
      resolution_hint: 'примирение; открытый разрыв',
      role: 'старая роль',
      status: 'спорная',
    });

    expect(migrated).toEqual({
      dramatic_question: 'Поверят ли они друг другу?',
      engine: 'обида',
      beats: 'ключ найден',
      resolution_options: 'примирение; открытый разрыв',
      state: 'спорная',
    });
    expect(migrated).not.toHaveProperty('question');
    expect(migrated).not.toHaveProperty('conflict');
    expect(migrated).not.toHaveProperty('progression');
    expect(migrated).not.toHaveProperty('resolution_hint');
    expect(migrated).not.toHaveProperty('role');
    expect(migrated).not.toHaveProperty('status');
  });

  it('migrates the camelCase legacy aliases (entryPoint/relatedEntities/resolutionHint)', () => {
    const migrated = migrateStoryQuestLegacyAttributes({
      entryPoint: 'Анна находит старый ключ',
      relatedEntities: 'Анна; Макс',
      resolutionHint: 'примирение',
    });

    expect(migrated).toEqual({
      entry_point: 'Анна находит старый ключ',
      related_entities: 'Анна; Макс',
      resolution_options: 'примирение',
    });
  });

  it('prefers the current key value over the legacy key when both are filled', () => {
    const migrated = migrateStoryQuestLegacyAttributes({
      dramatic_question: 'новый вопрос',
      question: 'старый вопрос',
      engine: 'новый движок',
      conflict: 'старый конфликт',
    });

    expect(migrated.dramatic_question).toBe('новый вопрос');
    expect(migrated.engine).toBe('новый движок');
    expect(migrated).not.toHaveProperty('question');
    expect(migrated).not.toHaveProperty('conflict');
  });

  it('leaves unrelated keys untouched and does not mutate the input', () => {
    const input = { name: 'Линия', extras: 'заметка', sourceNodeId: 'node-1' };
    const migrated = migrateStoryQuestLegacyAttributes(input);

    expect(migrated).toEqual({ name: 'Линия', extras: 'заметка', sourceNodeId: 'node-1' });
    expect(input).toEqual({ name: 'Линия', extras: 'заметка', sourceNodeId: 'node-1' });
  });

  it('treats an empty/blank legacy value as not filled (does not overwrite with blank)', () => {
    const migrated = migrateStoryQuestLegacyAttributes({ question: '   ' });

    expect(migrated).not.toHaveProperty('dramatic_question');
    expect(migrated).not.toHaveProperty('question');
  });
});

describe('buildEntityAttributePatch (quest legacy migration)', () => {
  it('builds the segment patch from migrated attributes, moving legacy values into current keys', () => {
    const entity = questEntity({
      attributes: {
        name: 'Доверие семьи',
        question: 'старый вопрос',
        conflict: 'старое давление',
      },
    });

    const patch = buildEntityAttributePatch({
      entity,
      fieldKey: 'beats',
      value: 'новый бит',
      visibility: 'public',
    });

    expect(patch.attributes).toEqual({
      name: 'Доверие семьи',
      dramatic_question: 'старый вопрос',
      engine: 'старое давление',
      beats: 'новый бит',
    });
    expect(patch.attributes).not.toHaveProperty('question');
    expect(patch.attributes).not.toHaveProperty('conflict');
  });
});

describe('buildEntityLeadPatch (quest legacy migration)', () => {
  it('builds the lead patch from migrated attributes for a quest entity', () => {
    const entity = questEntity({
      attributes: {
        name: 'Старое имя',
        question: 'старый вопрос',
        progression: 'старый бит',
      },
    });

    const patch = buildEntityLeadPatch({
      entity,
      kindId: 'quest',
      lead: {
        age: '',
        gender: '',
        importance: '0',
        name: 'Доверие семьи',
        summary: 'Новое описание',
      },
    });

    expect(patch.attributes).toEqual({
      name: 'Доверие семьи',
      dramatic_question: 'старый вопрос',
      beats: 'старый бит',
    });
    expect(patch.attributes).not.toHaveProperty('question');
    expect(patch.attributes).not.toHaveProperty('progression');
    // quest не несёт age/gender/importance — тот же путь, что и location/faction.
    expect(patch.attributes).not.toHaveProperty('age');
    expect(patch.attributes).not.toHaveProperty('gender');
    expect(patch.attributes).not.toHaveProperty('importance');
  });
});

describe('rule domain status attribute is not stripped as legacy', () => {
  // Регрессия поймана в project-screen.test.tsx (Ф3d): attributes.status у rule (канона) — это
  // ЖИВОЕ доменное поле «Статус факта канона» (принято/секрет/гипотеза/отклонено), омоним легаси-
  // ключа старой статусной модели других видов. stripLegacyStatusAttributes должна пропускать его
  // для kindId==='rule', иначе КАЖДОЕ сохранение факта канона стирало бы выбранный статус.
  it('buildEntityAttributePatch keeps attributes.status for a rule entity', () => {
    const entity = ruleEntity({
      attributes: { fact: 'старый факт', status: 'секрет' },
    });

    const patch = buildEntityAttributePatch({
      entity,
      fieldKey: 'fact',
      value: 'новый факт',
      visibility: 'public',
    });

    expect(patch.attributes).toEqual({ fact: 'новый факт', status: 'секрет' });
  });

  it('buildEntityLeadPatch keeps attributes.status for a rule entity', () => {
    const entity = ruleEntity({
      attributes: { name: 'Старое имя', status: 'гипотеза' },
    });

    const patch = buildEntityLeadPatch({
      entity,
      kindId: 'rule',
      lead: {
        age: '',
        gender: '',
        importance: '0',
        name: 'Новое имя',
        summary: '',
      },
    });

    expect(patch.attributes).toEqual({ name: 'Новое имя', status: 'гипотеза' });
  });

  it('still strips profileStatus (universal legacy key) for a rule entity', () => {
    const entity = ruleEntity({
      attributes: { fact: 'факт', status: 'принято', profileStatus: 'confirmed' },
    });

    const patch = buildEntityAttributePatch({
      entity,
      fieldKey: 'fact',
      value: 'факт',
      visibility: 'public',
    });

    expect(patch.attributes).not.toHaveProperty('profileStatus');
    expect(patch.attributes.status).toBe('принято');
  });

  it('still strips attributes.status as legacy for a character entity (unaffected by the rule carve-out)', () => {
    const entity = characterEntity({
      attributes: { name: 'Тобиас', status: 'draft' },
    });

    const patch = buildEntityAttributePatch({
      entity,
      fieldKey: 'goals',
      value: 'цель',
      visibility: 'public',
    });

    expect(patch.attributes).not.toHaveProperty('status');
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

  it('drops archived entities — the TOC lists only the live codex', () => {
    // Экран грузит listEntities с includeArchived (лейблы архивных нужны связям/перспективам),
    // но в оглавлении архивная сущность выглядела бы как несработавшая архивация.
    const toc = buildStoryCodexToc([
      { id: 'ch-1', kindId: 'character', label: 'Тобиас', status: 'active' },
      { id: 'ch-2', kindId: 'character', label: 'Старый призрак', status: 'archived' },
    ]);

    expect(toc[0]?.items.map((item) => item.label)).toEqual(['Тобиас']);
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
      },
    });

    expect(entity.attributes).toBe(originalAttributes);
    expect((entity.attributes as Record<string, unknown>).name).toBe('Тобиас');
  });
});

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

// Пойман UI-смоуком «Ярмарка в Полых Холмах» (чип task_6658d1ed): draft.extract пишет вольные
// LLM-ключи (goal/items/abilities у Ивги), которых нет среди полей вида — раньше они были
// полностью невидимы и нередактируемы на вики.
describe('атрибуты-сироты (ключи вне полей профиля)', () => {
  it('показывает сирот в «Прочем» приватными по умолчанию и считает их в статистике', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({
          attributes: { role: 'травница', goal: 'вернуть лавку', items: 'амулет; нож' },
        }),
        profileFields: [profileFieldSchema({ key: 'role', settings: { group: 'social' } })],
      }),
    );

    const otherSection = doc.sections.find((section) => section.groupKey === '__ungrouped');

    expect(otherSection?.segments).toEqual([
      expect.objectContaining({
        fieldKey: 'goal',
        isOrphan: true,
        label: 'goal',
        text: 'вернуть лавку',
        visibility: 'private',
      }),
      expect.objectContaining({ fieldKey: 'items', isOrphan: true, text: 'амулет; нож' }),
    ]);
    // role — поле (не сирота), goal/items — сироты: 1 поле + 2 сироты, все заполнены.
    expect(doc.stats).toEqual({ filled: 3, total: 3 });
  });

  it('уважает явный public-override сироты из attributeVisibility', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({
          attributes: { goal: 'вернуть лавку' },
          attributeVisibility: { goal: 'public' },
        }),
      }),
    );

    const otherSection = doc.sections.find((section) => section.groupKey === '__ungrouped');

    expect(otherSection?.segments[0]).toMatchObject({ fieldKey: 'goal', visibility: 'public' });
  });

  it('не считает сиротами лид-ключи, легаси-статус и ключи выключенных полей', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({
          attributes: {
            name: 'Ивга',
            age: '30',
            gender: 'Женщина',
            importance: 2,
            profileStatus: 'ready',
            status: 'active',
            mood: 'встревожена',
          },
        }),
        profileFields: [
          // Выключенное поле — всё ещё поле: его ключ не сирота.
          profileFieldSchema({ key: 'mood', isEnabled: false, storagePath: 'attributes.mood' }),
        ],
      }),
    );

    expect(doc.sections).toEqual([]);
  });

  it('поле-сегмент несёт isOrphan: false', () => {
    const doc = buildStoryEntityWikiDocument(
      baseInput({
        entity: characterEntity({ attributes: { role: 'травница' } }),
        profileFields: [profileFieldSchema({ key: 'role', settings: { group: 'social' } })],
      }),
    );

    expect(doc.sections[0]?.segments[0]).toMatchObject({ fieldKey: 'role', isOrphan: false });
  });
});

describe('buildEntityAttributePatch: переименование ключа сироты', () => {
  it('переносит значение и видимость под новый ключ и удаляет старый', () => {
    const patch = buildEntityAttributePatch({
      entity: characterEntity({
        attributes: { goal: 'вернуть лавку', role: 'травница' },
        attributeVisibility: { goal: 'private' },
      }),
      fieldKey: 'goal',
      renameToKey: 'goals',
      value: 'вернуть лавку',
      visibility: 'private',
    });

    expect(patch.attributes).toEqual({ goals: 'вернуть лавку', role: 'травница' });
    // Приватность переезжает явной записью: легализация в публичное по дефолту поле не должна
    // молча открыть значение.
    expect(patch.attributeVisibility).toEqual({ goals: 'private' });
  });

  it('отклоняет занятый заполненным атрибутом ключ и невалидный формат ключа', () => {
    const entity = characterEntity({
      attributes: { goal: 'вернуть лавку', role: 'травница' },
    });

    expect(() =>
      buildEntityAttributePatch({
        entity,
        fieldKey: 'goal',
        renameToKey: 'role',
        value: 'вернуть лавку',
        visibility: 'private',
      }),
    ).toThrow(/уже занят/u);
    expect(() =>
      buildEntityAttributePatch({
        entity,
        fieldKey: 'goal',
        renameToKey: 'Плохой Ключ',
        value: 'вернуть лавку',
        visibility: 'private',
      }),
    ).toThrow(/латинские/u);
  });
});

describe('buildEntityAttributeDeletePatch', () => {
  it('удаляет атрибут и его видимость, сохраняя остальные (полный клон)', () => {
    const patch = buildEntityAttributeDeletePatch({
      entity: characterEntity({
        attributes: { goal: 'вернуть лавку', role: 'травница' },
        attributeVisibility: { goal: 'private', role: 'public' },
      }),
      fieldKey: 'goal',
    });

    expect(patch.attributes).toEqual({ role: 'травница' });
    expect(patch.attributeVisibility).toEqual({ role: 'public' });
  });
});

function baseInput(
  overrides: Partial<Parameters<typeof buildStoryEntityWikiDocument>[0]> = {},
): Parameters<typeof buildStoryEntityWikiDocument>[0] {
  const entity = overrides.entity ?? characterEntity({});

  return {
    agent: null,
    entities: [entity],
    entity,
    groups: characterFieldGroups(),
    perspectiveStates: [],
    profileFields: [],
    relations: [],
    ...overrides,
  };
}

// Категории per-kind, эквивалент снесённых STORY_*_FIELD_GROUPS словарей — теперь это то, что
// вызывающая сторона (экран) грузит через storyCodex:listProfileFieldGroups и передаёт в модель.
function characterFieldGroups() {
  return [
    { key: 'appearance', label: 'Облик', sortOrder: 10 },
    { key: 'inner', label: 'Внутренний мир', sortOrder: 20 },
    { key: 'social', label: 'Связи и социальное', sortOrder: 30 },
    { key: 'notes', label: 'Заметки', sortOrder: 40 },
  ];
}

function locationFieldGroups() {
  return [
    { key: 'appearance', label: 'Образ', sortOrder: 10 },
    { key: 'structure', label: 'Устройство', sortOrder: 20 },
    { key: 'life', label: 'Жизнь и связи', sortOrder: 30 },
    { key: 'notes', label: 'Правила и заметки', sortOrder: 40 },
  ];
}

function factionFieldGroups() {
  return [
    { key: 'essence', label: 'Суть', sortOrder: 10 },
    { key: 'people', label: 'Люди и связи', sortOrder: 20 },
    { key: 'dynamics', label: 'Динамика', sortOrder: 30 },
    { key: 'notes', label: 'Заметки', sortOrder: 40 },
  ];
}

function ruleFieldGroups() {
  return [
    { key: 'core', label: 'Суть', sortOrder: 10 },
    { key: 'bounds', label: 'Границы и следствия', sortOrder: 20 },
    { key: 'notes', label: 'Заметки', sortOrder: 30 },
  ];
}

function questFieldGroups() {
  return [
    { key: 'core', label: 'Суть', sortOrder: 10 },
    { key: 'development', label: 'Развитие', sortOrder: 20 },
    { key: 'notes', label: 'Связи и заметки', sortOrder: 30 },
  ];
}

function speciesFieldGroups() {
  return [
    { key: 'core', label: 'Суть', sortOrder: 10 },
    { key: 'traits', label: 'Черты', sortOrder: 20 },
    { key: 'notes', label: 'Заметки', sortOrder: 30 },
  ];
}

function magicSystemFieldGroups() {
  return [
    { key: 'core', label: 'Суть', sortOrder: 10 },
    { key: 'rules', label: 'Правила', sortOrder: 20 },
    { key: 'notes', label: 'Заметки', sortOrder: 30 },
  ];
}

function characterEntity(overrides: Partial<CharacterEntity>): CharacterEntity {
  return {
    id: 'character-1',
    projectId: 'project-1',
    kindId: 'character',
    label: 'Тобиас',
    summary: '',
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

function ruleEntity(overrides: Partial<CharacterEntity> = {}): CharacterEntity {
  return characterEntity({
    id: 'rule-1',
    kindId: 'rule',
    label: 'RULE_1',
    refSlug: 'RULE_1',
    ...overrides,
  });
}

function questEntity(overrides: Partial<CharacterEntity> = {}): CharacterEntity {
  return characterEntity({
    id: 'quest-1',
    kindId: 'quest',
    label: 'QUEST_1',
    refSlug: 'QUEST_1',
    ...overrides,
  });
}

function speciesEntity(overrides: Partial<CharacterEntity> = {}): CharacterEntity {
  return characterEntity({
    id: 'species-1',
    kindId: 'species',
    label: 'SPECIES_1',
    refSlug: 'SPECIES_1',
    ...overrides,
  });
}

function magicSystemEntity(overrides: Partial<CharacterEntity> = {}): CharacterEntity {
  return characterEntity({
    id: 'magic-system-1',
    kindId: 'magic-system',
    label: 'MAGIC_SYSTEM_1',
    refSlug: 'MAGIC_SYSTEM_1',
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
    // Фикстура по умолчанию — живая связь: buildRelationRows фильтрует по status==='active' (Ф-
    // relations-wiki 2d), тесты, которым нужна archived-связь, переопределяют статус явно.
    status: 'active',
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

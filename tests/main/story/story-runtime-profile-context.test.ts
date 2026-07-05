// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { StoryEntityProfileFieldRow, StoryEntityRow } from '@main/db/schema';
import {
  buildStoryNpcPrivateRedactionTextByHolder,
  buildStoryNpcProfileContextByHolder,
  buildStoryRuntimeProfileContext,
  collectStoryProfileContextSceneEntityIds,
  STORY_OTHER_PROFILE_LINE_MAX,
  STORY_OTHER_PROFILE_VALUE_MAX,
} from '@main/story/story-runtime-profile-context';
import { storyScenePreparationSchema } from '@shared/story-scene-settings';

const timestamp = '2026-06-12T10:00:00.000Z';

describe('story runtime profile context', () => {
  it('formats enabled in-context field schemas and scene entity values', () => {
    const context = buildStoryRuntimeProfileContext({
      entities: [
        storyEntity({
          attributes_json: {
            attractiveness_level: 7,
            combat_style: 'Фехтование',
            private_note: 'не показывать',
          },
          id: 'character-hero',
          kind_id: 'character',
          label: 'Hero',
          ref_slug: 'CH_HERO_1',
        }),
        // Сущности больше не несут отдельный уровень приватности (снос entity-visibility) —
        // единственная причина исключения из runtime-контекста теперь статус.
        storyEntity({
          attributes_json: { attractiveness_level: 10 },
          id: 'character-private',
          label: 'Private',
          ref_slug: 'CH_PRIVATE_1',
          status: 'archived',
        }),
      ],
      profileFields: [
        profileField({
          field_type: 'number',
          key: 'attractiveness_level',
          label: 'Уровень выразительности',
          settings_json: { max: 10, min: 1, step: 1, unit: 'ур.' },
          value_format: 'number',
        }),
        profileField({
          field_type: 'select',
          key: 'combat_style',
          label: 'Боевой стиль',
          settings_json: { options: ['Фехтование', 'Магия'] },
          sort_order: 20,
          storage_path: 'attributes.combat_style',
          value_format: 'enum_one',
        }),
        profileField({
          include_in_context: false,
          key: 'private_note',
          label: 'Private note',
        }),
      ],
      sceneEntityIds: ['character-hero', 'character-private'],
    });

    expect(context).toContain('Контекст профилей истории:');
    // Всеведущий потребитель (нарратор/экстракт) получает блок «Схема:» с определениями полей.
    expect(context).toContain('Схема:');
    expect(context).toContain(
      '- attractiveness_level (Уровень выразительности): type=number; format=number; required=false; settings=min=1, max=10, step=1, unit=ур.',
    );
    expect(context).toContain('settings=options=[Фехтование | Магия]');
    expect(context).toContain(
      '- Hero (CH_HERO_1) [character]: attractiveness_level=7; combat_style=Фехтование',
    );
    expect(context).not.toContain('CH_PRIVATE_1');
    expect(context).not.toContain('private_note');
  });

  it('filters character profile fields by entity gender scope in runtime context', () => {
    const context = buildStoryRuntimeProfileContext({
      entities: [
        storyEntity({
          attributes_json: {
            beard_style: 'короткая щетина',
            gender: 'мужской',
            pregnancy_notes: 'не должно попасть',
          },
          id: 'character-artem',
          label: 'Артем',
          ref_slug: 'CH_ARTEM_1',
        }),
        storyEntity({
          attributes_json: {
            beard_style: 'не должно попасть',
            gender: 'женский',
            pregnancy_notes: 'на третьем месяце',
          },
          id: 'character-alina',
          label: 'Алина',
          ref_slug: 'CH_ALINA_1',
        }),
      ],
      profileFields: [
        profileField({
          gender_scope: 'male',
          key: 'beard_style',
          label: 'Борода',
          storage_path: 'attributes.beard_style',
        }),
        profileField({
          gender_scope: 'female',
          key: 'pregnancy_notes',
          label: 'Беременность',
          sort_order: 20,
          storage_path: 'attributes.pregnancy_notes',
        }),
      ],
      sceneEntityIds: ['character-artem', 'character-alina'],
    });

    expect(context).toContain('- beard_style (Борода):');
    expect(context).toContain('- pregnancy_notes (Беременность):');
    expect(context).toContain(
      '- Алина (CH_ALINA_1) [character]: pregnancy_notes=на третьем месяце',
    );
    expect(context).toContain('- Артем (CH_ARTEM_1) [character]: beard_style=короткая щетина');
    expect(context).not.toContain('Алина (CH_ALINA_1) [character]: beard_style=');
    expect(context).not.toContain('Артем (CH_ARTEM_1) [character]: pregnancy_notes=');
    expect(context).not.toContain('не должно попасть');
  });

  it('withholds other characters private attributes from a viewer (L1 firewall)', () => {
    const entities = [
      storyEntity({
        attributes_json: { role: 'капитан', fears: 'высоты' },
        id: 'character-a',
        label: 'Alpha',
        ref_slug: 'CH_A_1',
      }),
      storyEntity({
        attributes_json: { role: 'врач', fears: 'крови' },
        id: 'character-b',
        label: 'Beta',
        ref_slug: 'CH_B_1',
      }),
    ];
    const profileFields = [
      profileField({
        default_visibility: 'public',
        key: 'role',
        label: 'Роль',
        storage_path: 'attributes.role',
      }),
      profileField({
        default_visibility: 'private',
        key: 'fears',
        label: 'Страхи',
        sort_order: 20,
        storage_path: 'attributes.fears',
      }),
    ];
    const sceneEntityIds = ['character-a', 'character-b'];

    // Omniscient (narrator/writer): every private attribute is visible.
    const omniscient = buildStoryRuntimeProfileContext({ entities, profileFields, sceneEntityIds });

    expect(omniscient).toContain('fears=высоты');
    expect(omniscient).toContain('fears=крови');

    // Viewer = B: sees own private fears, but NOT A's private fears; A's public role stays.
    const viewerB = buildStoryRuntimeProfileContext({
      entities,
      profileFields,
      sceneEntityIds,
      viewerEntityId: 'character-b',
    });

    expect(viewerB).toContain('fears=крови');
    expect(viewerB).not.toContain('fears=высоты');
    expect(viewerB).toContain('role=капитан');
    expect(viewerB).toContain('role=врач');
  });

  it('respects a per-entity visibility override over the field default', () => {
    const entities = [
      storyEntity({
        attributes_json: { role: 'тайный агент' },
        attribute_visibility_json: { role: 'private' },
        id: 'character-a',
        label: 'Alpha',
        ref_slug: 'CH_A_1',
      }),
      storyEntity({
        attributes_json: { role: 'врач' },
        id: 'character-b',
        label: 'Beta',
        ref_slug: 'CH_B_1',
      }),
    ];
    const profileFields = [
      profileField({
        default_visibility: 'public',
        key: 'role',
        label: 'Роль',
        storage_path: 'attributes.role',
      }),
    ];

    const viewerB = buildStoryRuntimeProfileContext({
      entities,
      profileFields,
      sceneEntityIds: ['character-a', 'character-b'],
      viewerEntityId: 'character-b',
    });

    // A overrode public→private for `role`, so it is withheld from B even though the field
    // default is public; B's own public role is unaffected.
    expect(viewerB).not.toContain('тайный агент');
    expect(viewerB).toContain('role=врач');
  });
});

describe('buildStoryNpcProfileContextByHolder (scene image, Ф4.2)', () => {
  const entities = [
    storyEntity({
      attributes_json: { role: 'капитан', fears: 'высоты' },
      id: 'character-a',
      label: 'Alpha',
      ref_slug: 'CH_A_1',
    }),
    storyEntity({
      attributes_json: { role: 'врач', fears: 'крови' },
      id: 'character-b',
      label: 'Beta',
      ref_slug: 'CH_B_1',
    }),
  ];
  const profileFields = [
    profileField({
      default_visibility: 'public',
      key: 'role',
      label: 'Роль',
      storage_path: 'attributes.role',
    }),
    profileField({
      default_visibility: 'private',
      key: 'fears',
      label: 'Страхи',
      sort_order: 20,
      storage_path: 'attributes.fears',
    }),
  ];
  const sceneEntityIds = ['character-a', 'character-b'];

  it('builds one viewer-aware block per holder that withholds others private attributes', () => {
    const byHolder = buildStoryNpcProfileContextByHolder({
      entities,
      profileFields,
      sceneEntityIds,
      holderEntityIds: ['character-a', 'character-b'],
    });

    const blockA = byHolder.get('character-a') ?? '';
    const blockB = byHolder.get('character-b') ?? '';

    // Читаемая раскладка: человеческий лейбл поля, без служебных slug/kind.
    expect(blockA).toContain('Страхи: высоты');
    expect(blockA).not.toContain('CH_A_1');
    expect(blockA).not.toContain('[character]');

    // A sees own private fear, not B's; both public roles visible.
    expect(blockA).not.toContain('Страхи: крови');
    expect(blockA).toContain('- Beta: врач');

    // B sees own private fear, not A's.
    expect(blockB).toContain('Страхи: крови');
    expect(blockB).not.toContain('Страхи: высоты');
    expect(blockB).toContain('- Alpha: капитан');
  });

  it('drops other characters SD visual-tag fields but keeps the viewer own (context compression)', () => {
    const visualEntities = [
      storyEntity({
        attributes_json: { appearance: 'высокий; шрам', role: 'капитан' },
        id: 'character-a',
        label: 'Alpha',
        ref_slug: 'CH_A_1',
      }),
      storyEntity({
        attributes_json: { appearance: 'низкая; рыжая', role: 'врач' },
        id: 'character-b',
        label: 'Beta',
        ref_slug: 'CH_B_1',
      }),
    ];
    const visualFields = [
      profileField({
        key: 'appearance',
        label: 'Внешность',
        storage_path: 'attributes.appearance',
        value_format: 'sd_visual_tags',
      }),
      profileField({
        key: 'role',
        label: 'Роль',
        sort_order: 20,
        storage_path: 'attributes.role',
      }),
    ];

    const byHolder = buildStoryNpcProfileContextByHolder({
      entities: visualEntities,
      profileFields: visualFields,
      sceneEntityIds: ['character-a', 'character-b'],
      holderEntityIds: ['character-a'],
    });
    const blockA = byHolder.get('character-a') ?? '';

    // Свою внешность viewer видит, чужую (SD-теги) — нет; роль другого остаётся.
    expect(blockA).toContain('Внешность: высокий; шрам');
    expect(blockA).not.toContain('низкая; рыжая');
    expect(blockA).toContain('- Beta: врач');
  });

  it('truncates other characters long public values but keeps the viewer own full (L1 brevity, #C)', () => {
    const longOther = 'B'.repeat(STORY_OTHER_PROFILE_VALUE_MAX + 80);
    const longSelf = 'A'.repeat(STORY_OTHER_PROFILE_VALUE_MAX + 80);
    const wordyEntities = [
      storyEntity({
        attributes_json: { personality: longSelf },
        id: 'character-a',
        label: 'Alpha',
        ref_slug: 'CH_A_1',
      }),
      storyEntity({
        attributes_json: { personality: longOther },
        id: 'character-b',
        label: 'Beta',
        ref_slug: 'CH_B_1',
      }),
    ];
    const wordyFields = [
      profileField({
        default_visibility: 'public',
        key: 'personality',
        label: 'Характер',
        storage_path: 'attributes.personality',
      }),
    ];

    const byHolder = buildStoryNpcProfileContextByHolder({
      entities: wordyEntities,
      profileFields: wordyFields,
      sceneEntityIds: ['character-a', 'character-b'],
      holderEntityIds: ['character-a'],
    });
    const blockA = byHolder.get('character-a') ?? '';

    // Свой полный характер не урезан; чужой — обрезан до окна с многоточием.
    expect(blockA).toContain(`Характер: ${longSelf}`);
    expect(blockA).not.toContain(`Характер: ${longOther}`);
    expect(blockA).toContain('…');
    // № 9 п.4: чужой теперь идёт одной строкой `- Beta: <значения>`, без помечающего поле лейбла.
    const otherLine = blockA.split('\n').find((line) => line.startsWith('- Beta:')) ?? '';
    const otherValue = otherLine.split('- Beta: ')[1] ?? '';
    expect(otherValue.length).toBeLessThanOrEqual(STORY_OTHER_PROFILE_LINE_MAX);
  });

  it('truncates other characters tag lists at whole-tag boundaries, never mid-word', () => {
    const tags = [
      'меланхоличный',
      'глубоко усталый',
      'сдержанный',
      'мудрый',
      'склонный к иронии',
      'наблюдательный',
      'расчётливый',
      'скрытный',
      'непредсказуемо милосердный',
    ];
    const tagEntities = [
      storyEntity({ attributes_json: {}, id: 'character-a', label: 'Alpha', ref_slug: 'CH_A_1' }),
      storyEntity({
        attributes_json: { personality: tags.join('; ') },
        id: 'character-b',
        label: 'Beta',
        ref_slug: 'CH_B_1',
      }),
    ];
    const tagFields = [
      profileField({
        default_visibility: 'public',
        key: 'personality',
        label: 'Характер',
        storage_path: 'attributes.personality',
        value_format: 'compact_tags',
      }),
    ];

    const byHolder = buildStoryNpcProfileContextByHolder({
      entities: tagEntities,
      profileFields: tagFields,
      sceneEntityIds: ['character-a', 'character-b'],
      holderEntityIds: ['character-a'],
    });
    const blockA = byHolder.get('character-a') ?? '';
    const otherLine = blockA.split('\n').find((line) => line.startsWith('- Beta:')) ?? '';
    const otherValue = otherLine.split('- Beta: ')[1] ?? '';

    // Обрезано (есть многоточие) и КАЖДЫЙ оставшийся тег — целый из исходного списка, без огрызков.
    expect(otherValue.endsWith('…')).toBe(true);
    const keptTags = otherValue.replace(/…$/u, '').trim().split('; ').filter(Boolean);
    expect(keptTags.length).toBeGreaterThan(0);

    for (const keptTag of keptTags) {
      expect(tags).toContain(keptTag);
    }
  });

  it('omits the field schema block from per-NPC blocks (authoring metadata noise, #2a)', () => {
    const byHolder = buildStoryNpcProfileContextByHolder({
      entities,
      profileFields,
      sceneEntityIds,
      holderEntityIds: ['character-a'],
    });

    const blockA = byHolder.get('character-a') ?? '';

    // Значения остаются, а блок «Схема:» с определениями полей — нет.
    expect(blockA).toContain('Значения профилей сущностей сцены:');
    expect(blockA).not.toContain('Схема:');
    expect(blockA).not.toContain('type=');
    expect(blockA).toContain('- Beta: врач');
  });

  it('omits holders when there is no in-context profile schema at all', () => {
    const byHolder = buildStoryNpcProfileContextByHolder({
      entities,
      profileFields: [],
      sceneEntityIds,
      holderEntityIds: ['character-a'],
    });

    expect(byHolder.has('character-a')).toBe(false);
  });
});

describe('collectStoryProfileContextSceneEntityIds (location entity binding, gripe № 11)', () => {
  it('includes the bound location entity so its profile reaches the turn', () => {
    const withLocation = storyScenePreparationSchema.parse({
      location: 'Пёстрый Котелок',
      participants: ['character-a'],
      locationEntityId: 'location-tavern',
    });

    expect(collectStoryProfileContextSceneEntityIds(withLocation)).toContain('location-tavern');
  });

  it('omits location from the set when the scene has no bound location entity', () => {
    const withoutLocation = storyScenePreparationSchema.parse({
      location: 'Безымянное место',
      participants: ['character-a'],
    });

    const ids = collectStoryProfileContextSceneEntityIds(withoutLocation);
    expect(ids).toEqual(['character-a']);
  });

  it('renders the bound location entity attributes into the profile context block', () => {
    // Доказательство сквозного фикса: атрибуты сущности-локации (не только имя) доезжают в контекст.
    const context = buildStoryRuntimeProfileContext({
      entities: [
        storyEntity({ id: 'character-a', kind_id: 'character', label: 'Alpha', ref_slug: 'CH_A_1' }),
        storyEntity({
          attributes_json: { atmosphere: 'уютно; пахнет пряностями' },
          id: 'location-tavern',
          kind_id: 'location',
          label: 'Пёстрый Котелок',
          ref_slug: 'LC_TAVERN_1',
        }),
      ],
      profileFields: [
        profileField({
          key: 'atmosphere',
          kind_id: 'location',
          label: 'Атмосфера',
          storage_path: 'attributes.atmosphere',
        }),
      ],
      sceneEntityIds: ['character-a', 'location-tavern'],
    });

    expect(context).toContain('Пёстрый Котелок');
    expect(context).toContain('уютно; пахнет пряностями');
  });

  it('renders the scene location IN FULL to a per-NPC viewer (not truncated as other), but hides its private attrs', () => {
    const longAtmosphere = `Место дышит так: ${'очень уютно '.repeat(20)}`.trim();
    expect(longAtmosphere.length).toBeGreaterThan(STORY_OTHER_PROFILE_VALUE_MAX);

    const context = buildStoryRuntimeProfileContext({
      entities: [
        storyEntity({ id: 'character-a', kind_id: 'character', label: 'Alpha', ref_slug: 'CH_A_1' }),
        storyEntity({
          attributes_json: { atmosphere: longAtmosphere, secrets: 'скрытый ход за очагом' },
          id: 'location-tavern',
          kind_id: 'location',
          label: 'Таверна',
          ref_slug: 'LC_T_1',
        }),
      ],
      profileFields: [
        profileField({
          key: 'atmosphere',
          kind_id: 'location',
          label: 'Атмосфера',
          storage_path: 'attributes.atmosphere',
        }),
        profileField({
          default_visibility: 'private',
          key: 'secrets',
          kind_id: 'location',
          label: 'Секреты',
          storage_path: 'attributes.secrets',
        }),
      ],
      sceneEntityIds: ['character-a', 'location-tavern'],
      viewerEntityId: 'character-a', // per-NPC срез (не всеведущий)
      includeSchema: false,
    });

    // Локация показана НПС полностью — длинная атмосфера не обрезана «…».
    expect(context).toContain(longAtmosphere);
    // Приватный атрибут локации всё равно скрыт от НПС (firewall места держится).
    expect(context).not.toContain('скрытый ход за очагом');
  });
});

// Атрибуты-сироты (чип task_6658d1ed, решение 2026-07-05): вольные ключи извлечения без поля
// профиля доезжают до хода ПРИВАТНЫМИ — их видит сам холдер и всеведущий нарратор/писатель,
// чужой viewer — только при явном public-override; остальные узнают по сюжету через фантомов.
describe('атрибуты-сироты в runtime-контексте', () => {
  const orphanEntities = [
    storyEntity({
      attributes_json: { role: 'травница', goal: 'вернуть лавку' },
      id: 'character-ivga',
      label: 'Ивга',
      ref_slug: 'CH_IVGA_1',
    }),
    storyEntity({
      attributes_json: { role: 'торговец' },
      id: 'character-savras',
      label: 'Саврас',
      ref_slug: 'CH_SAVRAS_1',
    }),
  ];
  const orphanFields = [
    profileField({ key: 'role', label: 'Роль', storage_path: 'attributes.role' }),
  ];
  const orphanSceneIds = ['character-ivga', 'character-savras'];

  it('всеведущий поток видит сироту, holder видит свою, чужой viewer — нет', () => {
    const omniscient = buildStoryRuntimeProfileContext({
      entities: orphanEntities,
      profileFields: orphanFields,
      sceneEntityIds: orphanSceneIds,
    });

    expect(omniscient).toContain('goal=вернуть лавку');

    const selfView = buildStoryRuntimeProfileContext({
      entities: orphanEntities,
      profileFields: orphanFields,
      sceneEntityIds: orphanSceneIds,
      viewerEntityId: 'character-ivga',
      includeSchema: false,
    });

    expect(selfView).toContain('goal: вернуть лавку');

    const otherView = buildStoryRuntimeProfileContext({
      entities: orphanEntities,
      profileFields: orphanFields,
      sceneEntityIds: orphanSceneIds,
      viewerEntityId: 'character-savras',
      includeSchema: false,
    });

    expect(otherView).not.toContain('вернуть лавку');
    // Публичное поле Ивги чужому viewer'у видно по-прежнему.
    expect(otherView).toContain('травница');
  });

  it('явный public-override открывает сироту чужому viewer, ключ выключенного поля — не сирота', () => {
    const entities = [
      storyEntity({
        attributes_json: { goal: 'вернуть лавку', mood: 'встревожена' },
        attribute_visibility_json: { goal: 'public' },
        id: 'character-ivga',
        label: 'Ивга',
        ref_slug: 'CH_IVGA_1',
      }),
      storyEntity({ id: 'character-savras', label: 'Саврас', ref_slug: 'CH_SAVRAS_1' }),
    ];
    const fields = [
      profileField({ key: 'role', label: 'Роль', storage_path: 'attributes.role' }),
      // Выключенное поле: его ключ покрыт схемой — атрибут mood не сирота и в контекст не идёт.
      profileField({
        is_enabled: false,
        key: 'mood',
        label: 'Настроение',
        storage_path: 'attributes.mood',
      }),
    ];

    const otherView = buildStoryRuntimeProfileContext({
      entities,
      profileFields: fields,
      sceneEntityIds: ['character-ivga', 'character-savras'],
      viewerEntityId: 'character-savras',
      includeSchema: false,
    });

    // Чужой present сворачивается в одну строку значений без лейблов (№ 9 п.4).
    expect(otherView).toContain('- Ивга: вернуть лавку');
    expect(otherView).not.toContain('встревожена');

    const omniscient = buildStoryRuntimeProfileContext({
      entities,
      profileFields: fields,
      sceneEntityIds: ['character-ivga', 'character-savras'],
    });

    expect(omniscient).not.toContain('встревожена');
  });

  it('приватная сирота холдера попадает в firewall-редакцию его публичного выхода', () => {
    const redaction = buildStoryNpcPrivateRedactionTextByHolder({
      entities: orphanEntities,
      profileFields: orphanFields,
      holderEntityIds: ['character-ivga'],
    });

    expect(redaction.get('character-ivga')).toContain('вернуть лавку');
  });
});

function storyEntity(overrides: Partial<StoryEntityRow> = {}): StoryEntityRow {
  return {
    attributes_json: {},
    attribute_visibility_json: {},
    created_at: timestamp,
    id: 'character-hero',
    kind_id: 'character',
    label: 'Hero',
    project_id: 'project-1',
    ref_slug: 'CH_HERO_1',
    status: 'active',
    summary: '',
    updated_at: timestamp,
    visibility: 'assistant-visible',
    ...overrides,
  };
}

function profileField(
  overrides: Partial<StoryEntityProfileFieldRow> = {},
): StoryEntityProfileFieldRow {
  return {
    created_at: timestamp,
    default_visibility: 'public',
    description: '',
    field_type: 'short_text',
    gender_scope: 'all',
    id: 'field-attractiveness',
    include_in_context: true,
    is_enabled: true,
    is_required: false,
    is_system: false,
    key: 'attractiveness_level',
    kind_id: 'character',
    label: 'Уровень выразительности',
    project_id: 'project-1',
    prompt_hint: '',
    settings_json: {},
    sort_order: 10,
    storage_path: 'attributes.attractiveness_level',
    updated_at: timestamp,
    value_format: 'free_text',
    ...overrides,
  };
}

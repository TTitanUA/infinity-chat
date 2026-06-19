import { describe, expect, it } from 'vitest';
import {
  STORY_GROUP_NORMALIZE_TOOL_NAME,
  STORY_LOCATION_VALIDATE_CANDIDATES_TOOL_NAME,
  createCharacterCandidateSearchSystemPrompt,
  createCharacterCandidateValidationSystemPrompt,
  createCharacterProfileNormalizationSystemPrompt,
  createGroupProfileNormalizationSystemPrompt,
  createLocationCandidateValidationSystemPrompt,
  createStorylineCandidateSearchSystemPrompt,
  formatStoryProfileFieldsForPrompt,
  type StoryLayerExtractionCandidate,
  type StoryProfileFieldForPrompt,
} from '@features/story/story-project-hub-layer-prompts';
import type { StoryCodexEntity } from '@features/story/story-project-hub-map-model';

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-05-18T07:50:00.000Z',
  id: 'character-nika',
  kindId: 'character',
  label: 'Ника',
  projectId: 'project-1',
  refSlug: 'CH_NIKA_1',
  status: 'active',
  summary: 'Ищет тайный ход.',
  updatedAt: '2026-05-18T07:50:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const profileField = (
  overrides: Partial<StoryProfileFieldForPrompt> = {},
): StoryProfileFieldForPrompt => ({
  description: '',
  fieldType: 'text',
  isEnabled: true,
  isRequired: false,
  key: 'summary',
  label: 'Summary',
  promptHint: '',
  settings: {},
  sortOrder: 10,
  valueFormat: 'plain',
  ...overrides,
});

const candidate = (
  overrides: Partial<StoryLayerExtractionCandidate> = {},
): StoryLayerExtractionCandidate => ({
  evidence: 'Черновик описывает семью как устойчивый коллектив.',
  id: 'candidate-family',
  label: 'Семья Максима',
  name: 'Семья Максима',
  ...overrides,
});

describe('story-project-hub-layer-prompts', () => {
  it('builds character scout prompts with existing entity names and draft context', () => {
    const prompt = createCharacterCandidateSearchSystemPrompt({
      draftMarkdown: 'Ника спорит с Максимом около старого дома.',
      entities: [
        storyEntity({
          attributes: { name: 'Вероника' },
          label: 'Ника',
        }),
      ],
      project: { title: 'Лето у реки' },
    });

    expect(prompt).toContain('извлечь из черновика интерактивной истории возможных персонажей');
    expect(prompt).toContain('Существующие персонажи: Ника / Вероника');
    expect(prompt).toContain('Проект: Лето у реки');
    expect(prompt).toContain('Ника спорит с Максимом');
  });

  it('tells character extraction to keep real names out of role labels', () => {
    const validationPrompt = createCharacterCandidateValidationSystemPrompt({
      draftMarkdown: 'Протагонист Артем едет в деревню с сестрой Алиной.',
      entities: [],
      project: { title: 'Лето у реки' },
      scoutText: '- Протагонист\n- Сестра',
    });
    const normalizationPrompt = createCharacterProfileNormalizationSystemPrompt({
      candidate: {
        evidence: 'сестра Алина',
        id: 'candidate-alina',
        label: 'Алина',
        name: 'Алина',
      },
      profileFields: [],
      profileProse: 'Алина - старшая сестра Артема.',
    });

    expect(validationPrompt).toContain(
      'Если рядом с ролью есть имя, name и label должны быть именем, а роль перенеси в evidence или будущий профиль.',
    );
    expect(validationPrompt).toContain(
      'Не возвращай role-only name/label вроде "Протагонист", "Сестра", "Брат", если в черновике есть имя этого персонажа.',
    );
    expect(normalizationPrompt).toContain(
      'Не записывай роль персонажа в name или label: "Протагонист", "Сестра", "Брат" идут в role, а не в имя.',
    );
    expect(normalizationPrompt).toContain(
      'Если профиль говорит "Алина - сестра Артема", name и label должны остаться "Алина".',
    );
  });

  it('builds location validation prompts with tool name and semantic split rules', () => {
    const prompt = createLocationCandidateValidationSystemPrompt({
      draftMarkdown: 'Дом бабушки и дедушки стоит между деревней и лесом.',
      entities: [
        storyEntity({
          attributes: { name: 'Дом бабушки' },
          id: 'location-house',
          kindId: 'location',
          label: 'Дом бабушки',
          refSlug: 'LOC_HOUSE_1',
        }),
      ],
      project: { title: 'Лето у реки' },
      scoutText: '',
    });

    expect(prompt).toContain(`Имя tool: ${STORY_LOCATION_VALIDATE_CANDIDATES_TOOL_NAME}`);
    expect(prompt).toContain('"Дом бабушки и дедушки" - одна локация');
    expect(prompt).toContain('"Деревня и лес" не одна локация');
    expect(prompt).toContain('Первый проход не вернул текстовых кандидатов.');
  });

  it('pins group normalization prompts to selected candidate identity', () => {
    const selected = candidate({
      id: 'group-family-candidate',
      name: 'Семья Максима',
    });
    const prompt = createGroupProfileNormalizationSystemPrompt({
      candidate: selected,
      profileFields: [],
      profileProse: 'Семья Максима задает домашнее давление и летние правила.',
    });

    expect(prompt).toContain(`Имя tool: ${STORY_GROUP_NORMALIZE_TOOL_NAME}`);
    expect(prompt).toContain('"name": "Семья Максима"');
    expect(prompt).toContain('"label": "Семья Максима"');
    expect(prompt).toContain('"sourceNodeId": "group-family-candidate"');
    expect(prompt).toContain('- members_summary (Участники): кто входит в группу, компактно.');
  });

  it('formats enabled profile fields in stable prompt order with fallback schemas', () => {
    expect(formatStoryProfileFieldsForPrompt([], 'quest')).toContain(
      '- dramatic_question (Драматический вопрос): открытый вопрос',
    );

    expect(
      formatStoryProfileFieldsForPrompt([
        profileField({
          key: 'disabled',
          isEnabled: false,
          label: 'Disabled',
          sortOrder: 1,
        }),
        profileField({
          description: 'Only visible features.',
          fieldType: 'long-text',
          isRequired: true,
          key: 'visual',
          label: 'Visual',
          promptHint: 'No abstractions.',
          sortOrder: 2,
          valueFormat: 'sd-friendly',
        }),
        profileField({
          key: 'name',
          label: 'Name',
          sortOrder: 1,
        }),
      ]),
    ).toBe(
      [
        '- name (Name): type=text; format=plain; required=false; settings=none',
        '- visual (Visual): type=long-text; format=sd-friendly; required=true; settings=none; description=Only visible features.; aiHint=No abstractions.',
      ].join('\n'),
    );
  });

  it('includes typed field settings for all custom profile field kinds', () => {
    expect(
      formatStoryProfileFieldsForPrompt([
        profileField({
          description: 'Оценка внешней выразительности персонажа.',
          fieldType: 'number',
          key: 'attractiveness_level',
          label: 'Уровень выразительности',
          promptHint: 'Заполняй числом от 1 до 10.',
          settings: { max: 10, min: 1, step: 1, unit: 'ур.' },
          sortOrder: 1,
          valueFormat: 'number',
        }),
        profileField({
          fieldType: 'select',
          key: 'combat_style',
          label: 'Боевой стиль',
          settings: { options: ['Фехтование', 'Магия'] },
          sortOrder: 2,
          valueFormat: 'enum_one',
        }),
        profileField({
          fieldType: 'tag_list',
          key: 'motifs',
          label: 'Мотивы',
          settings: { separator: '; ' },
          sortOrder: 3,
          valueFormat: 'compact_tags',
        }),
        profileField({
          fieldType: 'short_text',
          key: 'nickname',
          label: 'Прозвище',
          sortOrder: 4,
          valueFormat: 'free_text',
        }),
      ]),
    ).toBe(
      [
        '- attractiveness_level (Уровень выразительности): type=number; format=number; required=false; settings=min=1, max=10, step=1, unit=ур.; description=Оценка внешней выразительности персонажа.; aiHint=Заполняй числом от 1 до 10.',
        '- combat_style (Боевой стиль): type=select; format=enum_one; required=false; settings=options=[Фехтование | Магия]',
        '- motifs (Мотивы): type=tag_list; format=compact_tags; required=false; settings=separator="; "',
        '- nickname (Прозвище): type=short_text; format=free_text; required=false; settings=none',
      ].join('\n'),
    );
  });

  it('marks private fields with visibility=private and appends the privacy legend', () => {
    const output = formatStoryProfileFieldsForPrompt([
      profileField({ key: 'role', label: 'Роль', sortOrder: 1 }),
      profileField({
        defaultVisibility: 'private',
        key: 'fears',
        label: 'Страхи',
        sortOrder: 2,
      }),
    ]);

    expect(output).toContain('- fears (Страхи): type=text; format=plain; required=false; visibility=private; settings=none');
    // Public field carries no visibility token.
    expect(output).toContain('- role (Роль): type=text; format=plain; required=false; settings=none');
    expect(output).toContain('Пометка visibility=private — приватное поле');
  });

  it('omits the privacy legend when no active field is private', () => {
    const output = formatStoryProfileFieldsForPrompt([
      profileField({ defaultVisibility: 'public', key: 'role', label: 'Роль', sortOrder: 1 }),
    ]);

    expect(output).not.toContain('visibility=private');
    expect(output).not.toContain('Пометка visibility=private');
  });

  it('builds storyline scout prompts with storyline and non-storyline directories separated', () => {
    const prompt = createStorylineCandidateSearchSystemPrompt({
      draftMarkdown: 'Максим должен решить, доверять ли местным детям.',
      entities: [
        storyEntity({
          id: 'quest-trust',
          kindId: 'quest',
          label: 'Доверие местным',
          refSlug: 'Q_TRUST_1',
        }),
        storyEntity({
          id: 'location-river',
          kindId: 'location',
          label: 'Река',
          refSlug: 'LOC_RIVER_1',
        }),
      ],
      project: { title: 'Лето у реки' },
    });

    expect(prompt).toContain('Существующие линии истории: Доверие местным');
    expect(prompt).toContain('Уже существующие персонажи, группы, локации и канон: локация: Река');
    expect(prompt).toContain(
      'Сюжетные линии не являются персонажами, группами, локациями или каноном',
    );
  });
});

import { describe, expect, it } from 'vitest';
import {
  STORY_GROUP_NORMALIZE_TOOL_NAME,
  STORY_LOCATION_VALIDATE_CANDIDATES_TOOL_NAME,
  createCharacterCandidateSearchSystemPrompt,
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
        '- key=name; label=Name; type=text; format=plain; required=false',
        '- key=visual; label=Visual; type=long-text; format=sd-friendly; required=true; hint=No abstractions.; description=Only visible features.',
      ].join('\n'),
    );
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

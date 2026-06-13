import { describe, expect, it } from 'vitest';
import {
  createStoryReadinessAuditSystemPrompt,
  createStoryReadinessAuditUserPrompt,
} from '@features/story/story-project-hub-readiness-audit-prompts';
import type {
  StoryCodexEntity,
  StoryCodexRelation,
  StorySetup,
} from '@features/story/story-project-hub-map-model';

const storySetup = (overrides: Partial<StorySetup> = {}): StorySetup => ({
  draftMarkdown: 'Ника приезжает в дом у реки и замечает, что взрослые обходят старый сарай.',
  parameters: {
    agencyMode: 'свободный ход',
    detailLevel: 'кинематографичная проза',
    genreDynamics: {
      baseline: 'летняя бытовая драма',
      deescalationTriggers: 'доверительный разговор, дневной свет',
      escalationTriggers: 'ночные звуки, запретные комнаты',
      latentLayer: 'мягкая мистика',
      narratorRule: 'темнить только после явного триггера',
      upperBound: 'тревожная тайна без графического хоррора',
    },
    genres: ['slice of life', 'mystery'],
    notes: 'Начинать спокойно.',
    pace: 'медленный',
    perspective: 'третье лицо близко к Нике',
    rating: 'PG-13',
    toneTags: ['тепло', 'напряжение'],
  },
  setupPhase: 'template-selected',
  templateId: 'slice-of-life',
  ...overrides,
});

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

const storyRelation = (overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation => ({
  attributes: {},
  createdAt: '2026-05-18T07:52:00.000Z',
  id: 'relation-1',
  projectId: 'project-1',
  relationType: 'место каникул',
  sourceEntityId: 'character-nika',
  status: 'active',
  strength: 45,
  targetEntityId: 'location-house',
  updatedAt: '2026-05-18T07:52:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

describe('story-project-hub-readiness-audit-prompts', () => {
  it('builds the readiness auditor system prompt with genre-dynamics guardrails', () => {
    const prompt = createStoryReadinessAuditSystemPrompt({
      project: { title: 'Лето у реки' },
    });

    expect(prompt).toContain('Ты аудитор готовности интерактивной истории');
    expect(prompt).toContain('Готовность к сценам: низкая / средняя / высокая.');
    expect(prompt).toContain('скрытый жанровый слой');
    expect(prompt).toContain('Проект: Лето у реки');
  });

  it('formats the full audit snapshot with active entities, parameters and known relations', () => {
    const nika = storyEntity({
      attributes: { name: 'Вероника' },
    });
    const group = storyEntity({
      id: 'group-family',
      kindId: 'faction',
      label: 'Семья',
      refSlug: 'GR_FAMILY_1',
      summary: 'Удерживает бытовые правила.',
    });
    const house = storyEntity({
      id: 'location-house',
      kindId: 'location',
      label: 'Дом',
      refSlug: 'LOC_HOUSE_1',
      summary: 'Большой дом у реки.',
    });
    const archivedCharacter = storyEntity({
      id: 'archived',
      label: 'Старый дубль',
      refSlug: 'CH_ARCHIVED_1',
      status: 'archived',
    });
    const prompt = createStoryReadinessAuditUserPrompt({
      entities: [nika, group, house, archivedCharacter],
      project: { title: 'Лето у реки' },
      relations: [
        storyRelation(),
        storyRelation({ id: 'archived-relation', status: 'archived' }),
        storyRelation({ id: 'missing-target', targetEntityId: 'missing-location' }),
      ],
      storySetup: storySetup(),
    });

    expect(prompt).toContain('Проект: Лето у реки');
    expect(prompt).toContain('Ника приезжает в дом у реки');
    expect(prompt).toContain('Жанры: slice of life; mystery');
    expect(prompt).toContain('- Скрытый жанровый слой: мягкая мистика');
    expect(prompt).toContain(
      '- Вероника (роль: Ника, ref: CH_NIKA_1): name=Вероника | Ищет тайный ход.',
    );
    expect(prompt).toContain('- Семья (GR_FAMILY_1): Удерживает бытовые правила.');
    expect(prompt).toContain('- Дом (LOC_HOUSE_1): Большой дом у реки.');
    expect(prompt).toContain(
      '- Вероника (роль: Ника, ref: CH_NIKA_1) -> Дом (LOC_HOUSE_1): место каникул',
    );
    expect(prompt).not.toContain('Старый дубль');
    expect(prompt).not.toContain('missing-location');
  });

  it('keeps empty audit snapshot fallbacks stable', () => {
    const prompt = createStoryReadinessAuditUserPrompt({
      entities: [],
      project: { title: 'Пустой проект' },
      relations: [],
      storySetup: storySetup({ draftMarkdown: '', parameters: undefined }),
    });

    expect(prompt).toContain('Черновик пуст.');
    expect(prompt).toContain('Параметры еще не заполнены.');
    expect(prompt.match(/- нет/g)).toHaveLength(6);
  });
});

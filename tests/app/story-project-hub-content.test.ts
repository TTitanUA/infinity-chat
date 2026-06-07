import { describe, expect, it } from 'vitest';
import {
  sliceOfLifeStoryHubTemplate,
  storyHubLayers,
} from '@features/story/story-project-hub-content';

describe('story-project-hub-content', () => {
  it('exports the default slice-of-life template copy', () => {
    expect(sliceOfLifeStoryHubTemplate).toEqual({
      id: 'slice-of-life',
      name: 'Slice of life',
      summary: 'Повседневная история с мягкой драмой',
      description:
        'Фокус на обычных ситуациях, отношениях, настроении и маленьких решениях, которые постепенно меняют состояние истории.',
      details: [
        'Темп: спокойные сцены с вниманием к деталям.',
        'Состояние сцены: настроение, энергия, стресс, комфорт, связь и ритм рутины.',
        'Подходит для камерных историй, бытовой мистики, романтики, взросления и городских зарисовок.',
      ],
    });
  });

  it('exports Story Hub layers in rail order with icons', () => {
    expect(storyHubLayers.map((layer) => layer.id)).toEqual([
      'characters',
      'groups',
      'locations',
      'canon',
      'storylines',
      'scenes',
      'memory',
    ]);
    expect(storyHubLayers.map((layer) => layer.label)).toEqual([
      'Персонажи',
      'Группы',
      'Локации',
      'Канон',
      'Линии истории',
      'Сцены',
      'Память',
    ]);
    expect(storyHubLayers.every((layer) => layer.icon !== undefined)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { sliceOfLifeStoryHubTemplate } from '@features/story/story-project-hub-content';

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
});

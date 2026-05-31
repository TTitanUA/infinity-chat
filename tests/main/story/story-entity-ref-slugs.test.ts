// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  createNextStoryEntityRefSlug,
  createStoryEntityRefSlugBase,
} from '@main/story/story-entity-ref-slugs';

const maxRefSlugLength = 160;

describe('story entity ref slugs', () => {
  it('creates prefixed uppercase bases with Cyrillic transliteration', () => {
    expect(createStoryEntityRefSlugBase('character', 'Максим')).toBe('CH_MAKSIM');
    expect(createStoryEntityRefSlugBase('location', 'Дом бабушки')).toBe('LC_DOM_BABUSHKI');
    expect(createStoryEntityRefSlugBase('rule', 'Жертвоприношение')).toBe(
      'CN_ZHERTVOPRINOSHENIE',
    );
    expect(createStoryEntityRefSlugBase('magic-system', 'Тайная магия')).toBe(
      'MG_TAINAYA_MAGIYA',
    );
  });

  it('normalizes punctuation and falls back when the label has no usable characters', () => {
    expect(createStoryEntityRefSlugBase('item', '  меч-кладенец!!!  ')).toBe('IT_MECH_KLADENETS');
    expect(createStoryEntityRefSlugBase('character', '!!!')).toBe('CH_ENTITY');
  });

  it('returns the first free numeric suffix for a project-local collision set', () => {
    expect(
      createNextStoryEntityRefSlug({
        kindId: 'character',
        label: 'Анна',
        existingSlugs: [],
      }),
    ).toBe('CH_ANNA_1');
    expect(
      createNextStoryEntityRefSlug({
        kindId: 'character',
        label: 'Анна',
        existingSlugs: ['CH_ANNA_1', 'CH_ANNA_2'],
      }),
    ).toBe('CH_ANNA_3');
    expect(
      createNextStoryEntityRefSlug({
        kindId: 'character',
        label: 'Анна',
        existingSlugs: ['LC_ANNA_1'],
      }),
    ).toBe('CH_ANNA_1');
  });

  it('caps generated ref slugs to the shared DTO max length', () => {
    const refSlug = createNextStoryEntityRefSlug({
      kindId: 'character',
      label: 'А'.repeat(300),
      existingSlugs: [],
    });

    expect(refSlug).toMatch(/^CH_A+_1$/);
    expect(refSlug).toHaveLength(maxRefSlugLength);
  });

  it('preserves suffix budget when collision suffixes grow', () => {
    let existingSlugs: string[] = [];

    for (let suffix = 1; suffix <= 10; suffix += 1) {
      const refSlug = createNextStoryEntityRefSlug({
        kindId: 'location',
        label: 'Long Location '.repeat(30),
        existingSlugs,
      });

      expect(refSlug).toHaveLength(maxRefSlugLength);
      expect(refSlug.endsWith(`_${suffix}`)).toBe(true);
      existingSlugs = [...existingSlugs, refSlug];
    }
  });
});

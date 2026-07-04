import { describe, expect, it } from 'vitest';
import { parseStoryRelationBackSearch } from '@app/routing/routes';

/**
 * Валидация search-параметра `back` роута связи (ТЗ 2c): экран связи открывается с вики и с карты,
 * и «Назад…» должен вести туда, откуда пришли, а не всегда на пульт проекта. Значение приходит из
 * URL — доверять ему нельзя, поэтому принимаем ТОЛЬКО внутренний путь, начинающийся с `/projects/`.
 */
describe('parseStoryRelationBackSearch', () => {
  it('accepts an internal /projects/ path', () => {
    expect(parseStoryRelationBackSearch('/projects/proj-1/story/map')).toBe(
      '/projects/proj-1/story/map',
    );
  });

  it('accepts a wiki path (character/location/faction/rule/quest)', () => {
    expect(parseStoryRelationBackSearch('/projects/proj-1/story/characters/char-1/wiki')).toBe(
      '/projects/proj-1/story/characters/char-1/wiki',
    );
  });

  it('rejects an absent value (undefined)', () => {
    expect(parseStoryRelationBackSearch(undefined)).toBeNull();
  });

  it('rejects a non-string value', () => {
    expect(parseStoryRelationBackSearch(42)).toBeNull();
    expect(parseStoryRelationBackSearch({ to: '/projects/x' })).toBeNull();
    expect(parseStoryRelationBackSearch(null)).toBeNull();
  });

  it('rejects a path that does not start with /projects/ (external/absolute URL, other route)', () => {
    expect(parseStoryRelationBackSearch('https://evil.example/projects/x')).toBeNull();
    expect(parseStoryRelationBackSearch('/settings')).toBeNull();
    expect(parseStoryRelationBackSearch('projects/proj-1')).toBeNull();
  });

  it('rejects an empty string', () => {
    expect(parseStoryRelationBackSearch('')).toBeNull();
  });
});

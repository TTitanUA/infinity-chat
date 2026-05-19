import { describe, expect, it } from 'vitest';
import {
  normalizeMessageSearchQuery,
  SEARCH_HIT_CLOSE,
  SEARCH_HIT_OPEN,
} from '@main/search/message-search';

describe('message search helpers', () => {
  it('builds a conservative Postgres tsquery from unicode words', () => {
    expect(normalizeMessageSearchQuery('  найди странный - символ  ')).toBe(
      'найди:* & странный:* & символ:*',
    );
    expect(normalizeMessageSearchQuery('"roleplay" OR secret')).toBe(
      'roleplay:* & or:* & secret:*',
    );
  });

  it('rejects input without searchable tokens', () => {
    expect(normalizeMessageSearchQuery('---')).toBeNull();
    expect(normalizeMessageSearchQuery('')).toBeNull();
    expect(normalizeMessageSearchQuery('alpha_omega')).toBeNull();
  });

  it('uses non-rendered snippet markers', () => {
    expect(SEARCH_HIT_OPEN).toBe('\u0002');
    expect(SEARCH_HIT_CLOSE).toBe('\u0003');
  });
});

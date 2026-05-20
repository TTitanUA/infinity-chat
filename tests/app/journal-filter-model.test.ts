import { describe, expect, it } from 'vitest';
import { buildJournalListInput, formatJournalTimestamp } from '@features/journal';

describe('journal filter model', () => {
  it('builds compact journal list input from filter state', () => {
    const since = '2026-05-20T10:00';
    const expectedSince = new Date(since).toISOString();

    expect(
      buildJournalListInput({
        level: 'error',
        area: ' chat ',
        query: ' provider ',
        since,
        until: '',
      }),
    ).toEqual({
      levels: ['error'],
      areas: ['chat'],
      query: 'provider',
      since: expectedSince,
      limit: 100,
    });
  });

  it('formats timestamps for journal rows', () => {
    expect(formatJournalTimestamp('2026-05-20T10:30:00.000Z')).toContain('20.05');
  });
});

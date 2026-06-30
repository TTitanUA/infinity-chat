// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { MessageRow } from '@main/db/schema';
import {
  STORY_NPC_RECENT_TRANSCRIPT_MAX_MESSAGES,
  STORY_NPC_RECENT_TRANSCRIPT_MESSAGE_MAX_CHARS,
  formatStoryRecentTranscriptDigest,
} from '@main/story/story-recent-transcript';

const now = '2026-06-30T10:00:00.000Z';

function message(overrides: Partial<MessageRow>): MessageRow {
  return {
    id: overrides.id ?? 'message-1',
    project_id: overrides.project_id ?? 'project-1',
    session_id: overrides.session_id ?? 'session-1',
    order_index: overrides.order_index ?? 1,
    role: overrides.role ?? 'user',
    status: overrides.status ?? 'complete',
    content: overrides.content ?? '',
    metadata_json: overrides.metadata_json ?? {},
    token_count: overrides.token_count ?? null,
    created_at: overrides.created_at ?? now,
    updated_at: overrides.updated_at ?? now,
  };
}

describe('formatStoryRecentTranscriptDigest', () => {
  it('keeps only the last couple of exchanges (not the full dump)', () => {
    const messages = Array.from({ length: 12 }, (_, index) =>
      message({
        id: `m-${index}`,
        role: index % 2 === 0 ? 'user' : 'assistant',
        content: `строка ${index}`,
      }),
    );

    const digest = formatStoryRecentTranscriptDigest(messages, []);
    const lines = digest.split('\n');

    expect(lines).toHaveLength(STORY_NPC_RECENT_TRANSCRIPT_MAX_MESSAGES);
    expect(lines).toEqual([
      'user: строка 8',
      'assistant: строка 9',
      'user: строка 10',
      'assistant: строка 11',
    ]);
  });

  it('excludes this turn’s own user + assistant messages before slicing', () => {
    const messages = [
      message({ id: 'old-1', role: 'user', content: 'прошлый ход игрока' }),
      message({ id: 'old-2', role: 'assistant', content: 'прошлая проза' }),
      message({ id: 'old-3', role: 'user', content: 'ещё ход игрока' }),
      message({ id: 'old-4', role: 'assistant', content: 'ещё проза' }),
      message({ id: 'cur-user', role: 'user', content: 'текущая реплика игрока' }),
      message({ id: 'cur-assistant', role: 'assistant', content: 'стримящаяся проза' }),
    ];

    const digest = formatStoryRecentTranscriptDigest(messages, ['cur-user', 'cur-assistant']);

    expect(digest).not.toContain('текущая реплика игрока');
    expect(digest).not.toContain('стримящаяся проза');
    expect(digest.split('\n')).toEqual([
      'user: прошлый ход игрока',
      'assistant: прошлая проза',
      'user: ещё ход игрока',
      'assistant: ещё проза',
    ]);
  });

  it('truncates an overlong line to the per-message cap', () => {
    const long = 'я'.repeat(STORY_NPC_RECENT_TRANSCRIPT_MESSAGE_MAX_CHARS + 500);
    const digest = formatStoryRecentTranscriptDigest(
      [message({ id: 'm', role: 'assistant', content: long })],
      [],
    );

    expect(digest.startsWith('assistant: ')).toBe(true);
    expect(digest.endsWith('…')).toBe(true);
    // префикс роли + ровно cap символов контента + многоточие
    expect(digest.length).toBe('assistant: '.length + STORY_NPC_RECENT_TRANSCRIPT_MESSAGE_MAX_CHARS + 1);
  });

  it('returns an empty string for an empty transcript', () => {
    expect(formatStoryRecentTranscriptDigest([], [])).toBe('');
    expect(formatStoryRecentTranscriptDigest([message({ id: 'a' })], ['a'])).toBe('');
  });
});

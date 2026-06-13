// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { MessageRow } from '@main/db/schema';
import {
  projectStoryMessageForMemoryVisible,
  projectStoryMessageForPublicTranscript,
  projectStoryMessagesForMemoryVisible,
  projectStoryUserInput,
} from '@main/story/story-message-projection';

const now = '2026-06-14T10:00:00.000Z';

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

describe('story message projection', () => {
  it('splits user input into audience-specific channels', () => {
    const projection = projectStoryUserInput(
      'Артем молча смотрит в окно.\n(Я: Артем скрывает зависть.)\n(OOC: Держи сцену камерной.)',
    );

    expect(projection.publicTranscript).toBe('Артем молча смотрит в окно.');
    expect(projection.memoryVisible).toBe('Артем молча смотрит в окно.');
    expect(projection.playerPrivateSelf).toBe('Артем скрывает зависть.');
    expect(projection.memoryPrivatePlayer).toBe('Артем скрывает зависть.');
    expect(projection.directorOoc).toBe('Держи сцену камерной.');
  });

  it('keeps private player self-report and OOC out of public transcript messages', () => {
    const projected = projectStoryMessageForPublicTranscript(
      message({
        content: '(Я: SECRET_PRIVATE_SELF)\n(OOC: SECRET_DIRECTOR)',
      }),
    );

    expect(projected.content).toBe('[только приватное состояние игрока и режиссерская инструкция]');
    expect(projected.content).not.toContain('SECRET_PRIVATE_SELF');
    expect(projected.content).not.toContain('SECRET_DIRECTOR');
  });

  it('keeps assistant messages unchanged', () => {
    const assistant = message({
      role: 'assistant',
      content: 'Алина замечает, что Артем молчит.',
    });

    expect(projectStoryMessageForPublicTranscript(assistant)).toEqual(assistant);
  });

  it('uses public transcript for memory-visible message lists', () => {
    const projected = projectStoryMessagesForMemoryVisible([
      message({
        id: 'u1',
        role: 'user',
        content: 'Артем убирает телефон.\n(Я: SECRET_PRIVATE_SELF)',
      }),
      message({
        id: 'a1',
        role: 'assistant',
        content: 'Алина закрывает книгу.',
      }),
    ]);

    expect(projected.map((entry) => entry.content)).toEqual([
      'Артем убирает телефон.',
      'Алина закрывает книгу.',
    ]);
    expect(projectStoryMessageForMemoryVisible(projected[0]!).content).not.toContain(
      'SECRET_PRIVATE_SELF',
    );
  });
});

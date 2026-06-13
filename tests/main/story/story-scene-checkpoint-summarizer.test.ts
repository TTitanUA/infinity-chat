// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStorySceneCheckpointMessages,
  parseStorySceneCheckpointSummary,
} from '@main/story/story-scene-checkpoint-summarizer';
import type { MessageRow } from '@main/db/schema';

const now = '2026-06-13T10:00:00.000Z';

function message(overrides: Partial<MessageRow>): MessageRow {
  return {
    id: overrides.id ?? 'message-1',
    project_id: overrides.project_id ?? 'project-1',
    session_id: overrides.session_id ?? 'session-1',
    order_index: overrides.order_index ?? 0,
    role: overrides.role ?? 'user',
    status: overrides.status ?? 'complete',
    content: overrides.content ?? '',
    metadata_json: overrides.metadata_json ?? {},
    token_count: overrides.token_count ?? null,
    created_at: overrides.created_at ?? now,
    updated_at: overrides.updated_at ?? now,
  };
}

describe('story scene checkpoint summarizer', () => {
  it('builds a Russian service prompt without English transcript role labels', () => {
    const messages = buildStorySceneCheckpointMessages({
      projectId: 'project-1',
      sessionId: 'session-1',
      messages: [
        message({
          id: 'u1',
          role: 'user',
          content:
            'Артем молчит у окна.\n(Я: SECRET_PLAYER_SELF_FOR_CHECKPOINT)\n(OOC: SECRET_DIRECTOR_FOR_CHECKPOINT)',
        }),
        message({ id: 'a1', role: 'assistant', content: 'Алина замечает его раздражение.' }),
      ],
    });
    const promptText = messages.map((entry) => entry.content).join('\n');

    expect(promptText).toContain('Пиши только по-русски');
    expect(promptText).toContain('Игрок: Артем молчит у окна.');
    expect(promptText).toContain('Нарратор: Алина замечает его раздражение.');
    expect(promptText).not.toContain('SECRET_PLAYER_SELF_FOR_CHECKPOINT');
    expect(promptText).not.toContain('SECRET_DIRECTOR_FOR_CHECKPOINT');
    expect(promptText).not.toContain('user:');
    expect(promptText).not.toContain('assistant:');
  });

  it('parses a checkpoint summary JSON envelope', () => {
    expect(
      parseStorySceneCheckpointSummary('```json\n{"summary":"Артем злится, но молчит."}\n```'),
    ).toBe('Артем злится, но молчит.');
  });
});

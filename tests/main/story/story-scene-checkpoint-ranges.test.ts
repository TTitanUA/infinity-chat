// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { selectStorySceneCheckpointRange } from '@main/story/story-scene-checkpoint-ranges';
import type { MessageRow } from '@main/db/schema';

const timestamp = '2026-05-24T10:00:00.000Z';

describe('story scene checkpoint ranges', () => {
  it('does not select the latest mutable narrator answer after one turn', () => {
    expect(
      selectStorySceneCheckpointRange({
        messages: [message('user-1', 'user', 0), message('assistant-1', 'assistant', 1)],
        mode: 'play',
      }),
    ).toBeNull();
  });

  it('selects two sealed turns and excludes the latest mutable narrator answer', () => {
    const range = selectStorySceneCheckpointRange({
      messages: [
        message('user-1', 'user', 0),
        message('assistant-1', 'assistant', 1),
        message('user-2', 'user', 2),
        message('assistant-2', 'assistant', 3),
        message('user-3', 'user', 4),
        message('assistant-3', 'assistant', 5),
      ],
      mode: 'play',
    });

    expect(range).toEqual({
      rangeStartMessageId: 'user-1',
      rangeEndMessageId: 'assistant-2',
      turnStart: 1,
      turnEnd: 2,
    });
  });

  it('starts after the latest stored checkpoint end', () => {
    const range = selectStorySceneCheckpointRange({
      latestCheckpointEndMessageId: 'assistant-2',
      messages: [
        message('user-1', 'user', 0),
        message('assistant-1', 'assistant', 1),
        message('user-2', 'user', 2),
        message('assistant-2', 'assistant', 3),
        message('user-3', 'user', 4),
        message('assistant-3', 'assistant', 5),
        message('user-4', 'user', 6),
        message('assistant-4', 'assistant', 7),
        message('user-5', 'user', 8),
        message('assistant-5', 'assistant', 9),
      ],
      mode: 'play',
    });

    expect(range).toEqual({
      rangeStartMessageId: 'user-3',
      rangeEndMessageId: 'assistant-4',
      turnStart: 3,
      turnEnd: 4,
    });
  });

  it('allows the final narrator answer after completion seals the scene', () => {
    const range = selectStorySceneCheckpointRange({
      messages: [message('user-1', 'user', 0), message('assistant-1', 'assistant', 1)],
      minClosedTurns: 1,
      mode: 'completion',
    });

    expect(range).toEqual({
      rangeStartMessageId: 'user-1',
      rangeEndMessageId: 'assistant-1',
      turnStart: 1,
      turnEnd: 1,
    });
  });

  it('selects the full final tail in completion mode', () => {
    const range = selectStorySceneCheckpointRange({
      latestCheckpointEndMessageId: 'assistant-2',
      messages: [
        message('user-1', 'user', 0),
        message('assistant-1', 'assistant', 1),
        message('user-2', 'user', 2),
        message('assistant-2', 'assistant', 3),
        message('user-3', 'user', 4),
        message('assistant-3', 'assistant', 5),
        message('user-4', 'user', 6),
        message('assistant-4', 'assistant', 7),
      ],
      minClosedTurns: 1,
      mode: 'completion',
    });

    expect(range).toEqual({
      rangeStartMessageId: 'user-3',
      rangeEndMessageId: 'assistant-4',
      turnStart: 3,
      turnEnd: 4,
    });
  });
});

function message(id: string, role: 'user' | 'assistant', orderIndex: number): MessageRow {
  return {
    id,
    project_id: 'story-project-1',
    session_id: 'scene-1',
    order_index: orderIndex,
    role,
    status: 'complete',
    content: `${role} ${orderIndex}`,
    metadata_json: {},
    token_count: null,
    created_at: timestamp,
    updated_at: timestamp,
  };
}

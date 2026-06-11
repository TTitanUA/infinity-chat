import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { getStoryNarrativeQualitySummary } from '@features/story/story-session-model';

type Message = IpcResponse<'messages:listRecent'>[number];

const timestamp = '2026-05-25T10:00:00.000Z';

function message(overrides: Partial<Message> = {}): Message {
  return {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'scene-1',
    orderIndex: 0,
    role: 'assistant',
    status: 'complete',
    content: 'Тихий ответ нарратора.',
    metadata: {},
    tokenCount: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

describe('story session narrative quality summary model', () => {
  it('summarizes recent completed assistant narrative quality warnings', () => {
    const messages: Message[] = [
      message({ id: 'user-1', role: 'user', orderIndex: 1 }),
      message({
        id: 'assistant-old-warning',
        orderIndex: 2,
        metadata: {
          story: {
            narrativeQuality: {
              status: 'warning',
              signals: [
                {
                  id: 'too-short',
                  severity: 'info',
                  message: 'Старый короткий ответ.',
                },
              ],
            },
          },
        },
      }),
      ...Array.from({ length: 9 }, (_, index) =>
        message({
          id: `assistant-ok-${index}`,
          orderIndex: index + 3,
          metadata: {},
        }),
      ),
      message({
        id: 'assistant-warning',
        orderIndex: 12,
        metadata: {
          story: {
            narrativeQuality: {
              status: 'warning',
              signals: [
                {
                  id: 'chatty-assistant',
                  severity: 'warning',
                  message: 'Ответ начинается как чат-помощник.',
                },
                {
                  id: 'instruction-echo',
                  severity: 'warning',
                  message: 'Ответ повторяет служебную инструкцию.',
                },
              ],
            },
          },
        },
      }),
      message({
        id: 'assistant-malformed',
        orderIndex: 13,
        metadata: {
          story: {
            narrativeQuality: {
              status: 'warning',
              rawPrompt: 'SECRET_PROVIDER_PROMPT',
              signals: [
                {
                  id: 'meta-commentary',
                  severity: 'warning',
                  message: 'Служебное поле должно отклонить envelope.',
                },
              ],
            },
          },
        },
      }),
      message({
        id: 'assistant-streaming',
        orderIndex: 14,
        status: 'streaming',
        metadata: {
          story: {
            narrativeQuality: {
              status: 'warning',
              signals: [
                {
                  id: 'meta-commentary',
                  severity: 'warning',
                  message: 'Streaming ход не считается.',
                },
              ],
            },
          },
        },
      }),
    ];

    expect(getStoryNarrativeQualitySummary(messages)).toEqual({
      inspectedTurnCount: 10,
      warningTurnCount: 1,
      signalCounts: [
        { id: 'chatty-assistant', count: 1 },
        { id: 'instruction-echo', count: 1 },
      ],
    });
  });
});

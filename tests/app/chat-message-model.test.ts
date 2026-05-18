import { describe, expect, it } from 'vitest';
import type { ChatStreamEvent, IpcResponse } from '@shared/ipc';
import {
  formatMessageTime,
  mergeChatStreamEvent,
  mergeMessage,
  sortMessagesForDisplay,
} from '@features/chat/chat-message-model';

type ChatMessage = IpcResponse<'messages:listRecent'>[number];

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    orderIndex: 0,
    role: 'user',
    status: 'complete',
    content: 'Привет',
    metadata: {},
    tokenCount: null,
    createdAt: '2026-05-18T07:20:00.000Z',
    updatedAt: '2026-05-18T07:20:00.000Z',
    ...overrides,
  };
}

describe('chat-message-model', () => {
  it('sortMessagesForDisplay sorts by orderIndex, then createdAt', () => {
    const sorted = sortMessagesForDisplay([
      message({ id: 'message-3', orderIndex: 2, createdAt: '2026-05-18T07:22:00.000Z' }),
      message({ id: 'message-2', orderIndex: 1, createdAt: '2026-05-18T07:21:00.000Z' }),
      message({ id: 'message-1', orderIndex: 1, createdAt: '2026-05-18T07:20:00.000Z' }),
    ]);

    expect(sorted.map((item) => item.id)).toEqual(['message-1', 'message-2', 'message-3']);
  });

  it('mergeMessage replaces an existing message with same id and avoids duplicates', () => {
    const merged = mergeMessage(
      [
        message({ id: 'message-1', content: 'Old' }),
        message({ id: 'message-2', orderIndex: 1, content: 'Keep' }),
      ],
      message({ id: 'message-1', content: 'New' }),
    );

    expect(merged).toHaveLength(2);
    expect(merged.find((item) => item.id === 'message-1')?.content).toBe('New');
  });

  it('mergeChatStreamEvent ignores events from another session/project', () => {
    const messages = [message()];
    const result = mergeChatStreamEvent(
      messages,
      {
        type: 'delta',
        runId: 'run-1',
        projectId: 'project-2',
        sessionId: 'session-1',
        assistantMessageId: 'message-2',
        delta: '!',
        content: 'Ответ!',
      },
      { projectId: 'project-1', sessionId: 'session-1' },
    );

    expect(result.messages).toBe(messages);
    expect(result.startedStreamingMessageId).toBeUndefined();
    expect(result.completedStreamingMessageId).toBeUndefined();
  });

  it('mergeChatStreamEvent applies started, delta, and completed events', () => {
    const startedEvent = {
      type: 'started',
      runId: 'run-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      userMessage: message({ id: 'message-1', role: 'user', content: 'Привет', orderIndex: 1 }),
      assistantMessage: message({
        id: 'message-2',
        role: 'assistant',
        status: 'streaming',
        content: '',
        orderIndex: 2,
      }),
    } satisfies ChatStreamEvent;

    const started = mergeChatStreamEvent([], startedEvent, {
      projectId: 'project-1',
      sessionId: 'session-1',
    });

    expect(started.messages.map((item) => item.id)).toEqual(['message-1', 'message-2']);
    expect(started.startedStreamingMessageId).toBe('message-2');

    const delta = mergeChatStreamEvent(
      started.messages,
      {
        type: 'delta',
        runId: 'run-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'message-2',
        delta: 'Ответ',
        content: 'Ответ',
      },
      { projectId: 'project-1', sessionId: 'session-1' },
    );

    expect(delta.messages.find((item) => item.id === 'message-2')).toMatchObject({
      content: 'Ответ',
      status: 'streaming',
    });

    const completed = mergeChatStreamEvent(
      delta.messages,
      {
        type: 'completed',
        runId: 'run-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessage: message({
          id: 'message-2',
          role: 'assistant',
          status: 'complete',
          content: 'Ответ готов',
          orderIndex: 2,
        }),
      },
      { projectId: 'project-1', sessionId: 'session-1' },
    );

    expect(completed.messages.find((item) => item.id === 'message-2')).toMatchObject({
      content: 'Ответ готов',
      status: 'complete',
    });
    expect(completed.completedStreamingMessageId).toBe('message-2');
  });

  it('mergeChatStreamEvent marks failed stream messages as error', () => {
    const messages = [
      message({ id: 'message-1', role: 'user', content: 'Привет' }),
      message({
        id: 'message-2',
        role: 'assistant',
        status: 'streaming',
        content: 'Частичный ответ',
        orderIndex: 1,
      }),
    ];

    const failed = mergeChatStreamEvent(
      messages,
      {
        type: 'failed',
        runId: 'run-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: 'message-2',
        error: {
          code: 'internal',
          message: 'Не удалось получить ответ.',
        },
      },
      { projectId: 'project-1', sessionId: 'session-1' },
    );

    expect(failed.messages).not.toBe(messages);
    expect(failed.messages.find((item) => item.id === 'message-2')).toMatchObject({
      content: 'Частичный ответ',
      status: 'error',
    });
    expect(failed.failedStreamingMessageId).toBe('message-2');

    const failedWithoutMessage = mergeChatStreamEvent(
      messages,
      {
        type: 'failed',
        runId: 'run-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        assistantMessageId: null,
        error: {
          code: 'internal',
          message: 'Не удалось получить ответ.',
        },
      },
      { projectId: 'project-1', sessionId: 'session-1' },
    );

    expect(failedWithoutMessage.messages).toBe(messages);
    expect(failedWithoutMessage.failedStreamingMessageId).toBeNull();
  });

  it('formatMessageTime formats timestamps for Europe/Kiev', () => {
    expect(formatMessageTime('2026-05-18T07:21:00.000Z')).toBe('10:21');
    expect(formatMessageTime('not-a-date')).toBe('');
  });
});

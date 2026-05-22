// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { MessageRow } from '@main/db/schema';
import { buildRecentMessageWindow, toProviderChatMessages } from '@main/chat';

const baseTimestamp = '2026-05-18T09:00:00.000Z';

function message(overrides: Partial<MessageRow> = {}): MessageRow {
  return {
    id: 'message-1',
    project_id: 'project-1',
    session_id: 'session-1',
    order_index: 0,
    role: 'user',
    status: 'complete',
    content: 'Привет',
    metadata_json: '{}',
    token_count: null,
    created_at: baseTimestamp,
    updated_at: baseTimestamp,
    ...overrides,
  };
}

describe('buildRecentMessageWindow', () => {
  it('keeps newest complete user/assistant messages in display order, respecting maxMessages', () => {
    const messages = [
      message({ id: 'oldest', order_index: 1, role: 'user', content: 'Первое' }),
      message({ id: 'newest', order_index: 4, role: 'assistant', content: 'Четвертое' }),
      message({ id: 'middle-2', order_index: 3, role: 'user', content: 'Третье' }),
      message({ id: 'middle-1', order_index: 2, role: 'assistant', content: 'Второе' }),
    ];

    const window = buildRecentMessageWindow(messages, { maxMessages: 3 });

    expect(window.map((row) => row.id)).toEqual(['middle-1', 'middle-2', 'newest']);
  });

  it('filters out empty, streaming, and error rows', () => {
    const messages = [
      message({ id: 'empty', order_index: 1, content: '   ' }),
      message({ id: 'streaming', order_index: 2, role: 'assistant', status: 'streaming' }),
      message({ id: 'error', order_index: 3, role: 'assistant', status: 'error' }),
      message({ id: 'tool', order_index: 4, role: 'tool', content: 'hidden tool result' }),
      message({ id: 'complete-user', order_index: 5, role: 'user', content: 'Готовый вопрос' }),
      message({
        id: 'complete-assistant',
        order_index: 6,
        role: 'assistant',
        content: 'Готовый ответ',
      }),
    ];

    const window = buildRecentMessageWindow(messages, { maxMessages: 10 });

    expect(window.map((row) => row.id)).toEqual(['complete-user', 'complete-assistant']);
  });

  it('uses created_at as secondary sort when order_index values tie', () => {
    const messages = [
      message({
        id: 'same-order-newer',
        order_index: 1,
        role: 'assistant',
        content: 'Поздний ответ',
        created_at: '2026-05-18T09:00:03.000Z',
      }),
      message({
        id: 'same-order-older',
        order_index: 1,
        role: 'user',
        content: 'Ранний вопрос',
        created_at: '2026-05-18T09:00:01.000Z',
      }),
      message({
        id: 'next-order',
        order_index: 2,
        role: 'assistant',
        content: 'Следующее сообщение',
        created_at: '2026-05-18T09:00:02.000Z',
      }),
    ];

    const window = buildRecentMessageWindow(messages, { maxMessages: 10 });

    expect(window.map((row) => row.id)).toEqual([
      'same-order-older',
      'same-order-newer',
      'next-order',
    ]);
  });

  it('keeps the newest complete messages that fit the token budget', () => {
    const messages = [
      message({ id: 'old', order_index: 1, content: 'o'.repeat(80) }),
      message({ id: 'middle', order_index: 2, content: 'm'.repeat(40) }),
      message({ id: 'new', order_index: 3, content: 'n'.repeat(20) }),
    ];

    const window = buildRecentMessageWindow(messages, { maxMessages: 10, maxTokens: 20 });

    expect(window.map((row) => row.id)).toEqual(['middle', 'new']);
  });
});

describe('toProviderChatMessages', () => {
  it('converts persisted user/assistant rows to provider chat messages', () => {
    const messages = [
      message({ id: 'user-1', order_index: 1, role: 'user', content: 'Привет' }),
      message({ id: 'assistant-1', order_index: 2, role: 'assistant', content: 'Здравствуйте' }),
    ];

    expect(toProviderChatMessages(messages)).toEqual([
      { role: 'user', content: 'Привет' },
      { role: 'assistant', content: 'Здравствуйте' },
    ]);
  });
});

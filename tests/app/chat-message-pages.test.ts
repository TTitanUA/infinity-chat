import type { InfiniteData } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import {
  applyRollbackToMessagePages,
  flattenMessagePages,
  seedMessageWindow,
  upsertMessageIntoPages,
  type MessagePage,
} from '@features/chat/chat-message-pages';
import type { IpcResponse } from '@shared/ipc';

type Message = IpcResponse<'messages:listPage'>['messages'][number];

function message(id: string, orderIndex: number): Message {
  return {
    id,
    projectId: 'project-1',
    sessionId: 'session-1',
    orderIndex,
    role: 'user',
    status: 'complete',
    content: id,
    metadata: {},
    tokenCount: null,
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
  };
}

function page(messages: Message[]): MessagePage {
  return {
    messages,
    pageInfo: {
      oldestOrderIndex: messages[0]?.orderIndex ?? null,
      newestOrderIndex: messages.at(-1)?.orderIndex ?? null,
      hasMoreBefore: false,
      hasMoreAfter: false,
    },
  };
}

describe('chat message pages', () => {
  it('flattens pages into ascending unique messages', () => {
    const data: InfiniteData<MessagePage, number | undefined> = {
      pageParams: [undefined, 75],
      pages: [
        page([message('m2', 2), message('m3', 3)]),
        page([message('m1', 1), message('m2', 2)]),
      ],
    };

    expect(flattenMessagePages(data).map((row) => row.id)).toEqual(['m1', 'm2', 'm3']);
  });

  it('upserts new streamed messages into the latest page', () => {
    const data: InfiniteData<MessagePage, number | undefined> = {
      pageParams: [undefined],
      pages: [page([message('m1', 1)])],
    };

    const next = upsertMessageIntoPages(data, message('m2', 2));

    expect(flattenMessagePages(next).map((row) => row.id)).toEqual(['m1', 'm2']);
  });

  it('replaces an existing message in an older page without duplicating it in the latest page', () => {
    const data: InfiniteData<MessagePage, number | undefined> = {
      pageParams: [undefined, 2],
      pages: [
        page([message('m3', 3), message('m4', 4)]),
        page([message('m1', 1), message('m2', 2)]),
      ],
    };

    const next = upsertMessageIntoPages(data, {
      ...message('m1', 1),
      content: 'edited older message',
    });

    expect(next.pages[0]?.messages.map((row) => row.id)).toEqual(['m3', 'm4']);
    expect(next.pages[1]?.messages).toEqual([
      expect.objectContaining({ id: 'm1', content: 'edited older message' }),
      expect.objectContaining({ id: 'm2', content: 'm2' }),
    ]);
    expect(flattenMessagePages(next).filter((row) => row.id === 'm1')).toEqual([
      expect.objectContaining({ content: 'edited older message' }),
    ]);
  });

  it('seeds an around-message window as a fresh infinite query', () => {
    const seeded = seedMessageWindow(page([message('m10', 10)]));

    expect(seeded.pages).toHaveLength(1);
    expect(seeded.pageParams).toEqual([undefined]);
  });

  it('applies rollback by updating the target user message and removing later messages', () => {
    const data: InfiniteData<MessagePage, number | undefined> = {
      pageParams: [undefined, 2],
      pages: [
        page([message('m3', 3), message('m4', 4)]),
        page([message('m1', 1), message('m2', 2)]),
      ],
    };

    const next = applyRollbackToMessagePages(data, {
      targetUserMessageId: 'm2',
      content: 'rewritten target',
    });

    expect(flattenMessagePages(next).map((row) => row.id)).toEqual(['m1', 'm2']);
    expect(flattenMessagePages(next).find((row) => row.id === 'm2')).toEqual(
      expect.objectContaining({ content: 'rewritten target' }),
    );
    expect(next?.pages[0]?.pageInfo).toEqual({
      oldestOrderIndex: 1,
      newestOrderIndex: 2,
      hasMoreBefore: false,
      hasMoreAfter: false,
    });
  });
});

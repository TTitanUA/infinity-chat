// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { Repositories } from '@main/db/repositories';
import type { MessageRow } from '@main/db/schema';
import { createMessagesService } from '@main/services/messages-service';

const timestamp = '2026-05-20T10:00:00.000Z';

function messageRow(overrides: Partial<MessageRow> = {}): MessageRow {
  return {
    id: 'message-1',
    project_id: 'project-1',
    session_id: 'session-1',
    order_index: 0,
    role: 'user',
    status: 'complete',
    content: 'Edited content',
    metadata_json: {},
    token_count: null,
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

describe('messages service', () => {
  it('resets token count on manual content update because session model context is unavailable', async () => {
    const updateMessageContent = vi.fn(async () => messageRow());
    const repositories = {
      messages: {
        updateMessageContent,
      },
    } as unknown as Repositories;
    const service = createMessagesService(repositories);

    const result = await service.update({
      id: 'message-1',
      sessionId: 'session-1',
      content: 'Edited content',
    });

    expect(updateMessageContent).toHaveBeenCalledWith({
      id: 'message-1',
      sessionId: 'session-1',
      content: 'Edited content',
      tokenCount: null,
    });
    expect(result.tokenCount).toBeNull();
  });
});

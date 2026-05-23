// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { getSessionChatModelId } from '@main/projects/session-configuration';

describe('session configuration helpers', () => {
  it('returns a trimmed chat model id or null for invalid values', () => {
    expect(
      getSessionChatModelId({
        model: {
          chatModelId: '  chat-model-1  ',
        },
      }),
    ).toBe('chat-model-1');
    expect(
      getSessionChatModelId({
        model: {
          chatModelId: '   ',
        },
      }),
    ).toBeNull();
    expect(
      getSessionChatModelId({
        model: {
          chatModelId: 42,
        },
      }),
    ).toBeNull();
    expect(getSessionChatModelId({})).toBeNull();
  });
});

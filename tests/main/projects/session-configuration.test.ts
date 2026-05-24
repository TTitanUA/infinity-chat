// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  getSessionChatModelId,
  mergeSessionStorySettings,
} from '@main/projects/session-configuration';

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

  it('replaces only the story settings branch while preserving prompts, model, and unknown keys', () => {
    expect(
      mergeSessionStorySettings(
        {
          prompts: {
            systemPrompt: 'Existing prompt',
          },
          model: {
            chatModelId: 'model-1',
          },
          custom: {
            keep: true,
          },
          story: {
            phase: 'draft',
            stale: true,
          },
        },
        {
          sessionKind: 'scene',
          phase: 'ready',
          preparationRequired: false,
          readyAt: '2026-05-24T10:00:00.000Z',
        },
      ),
    ).toEqual({
      prompts: {
        systemPrompt: 'Existing prompt',
      },
      model: {
        chatModelId: 'model-1',
      },
      custom: {
        keep: true,
      },
      story: {
        sessionKind: 'scene',
        phase: 'ready',
        preparationRequired: false,
        readyAt: '2026-05-24T10:00:00.000Z',
      },
    });
  });
});

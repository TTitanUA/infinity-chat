import { afterEach, describe, expect, it } from 'vitest';
import {
  selectChatDraft,
  selectIsAttachmentTrayOpen,
  selectIsMessageStreaming,
  useChatUiStore,
} from '@features/chat/state';

describe('useChatUiStore', () => {
  afterEach(() => {
    useChatUiStore.getState().resetChatUiState();
  });

  it('stores composer drafts by session without storing messages', () => {
    useChatUiStore.getState().setDraft('session-1', 'Привет');
    useChatUiStore.getState().setDraft('session-2', 'Другой черновик');

    expect(selectChatDraft('session-1')(useChatUiStore.getState())).toBe('Привет');
    expect(selectChatDraft('session-2')(useChatUiStore.getState())).toBe('Другой черновик');
    expect('messages' in useChatUiStore.getState()).toBe(false);
  });

  it('tracks composer affordances by session', () => {
    useChatUiStore.getState().setAttachmentTrayOpen('session-1', true);
    useChatUiStore.getState().setMacrosOpen('session-1', true);
    useChatUiStore.getState().setSuggestionsOpen('session-2', true);

    expect(selectIsAttachmentTrayOpen('session-1')(useChatUiStore.getState())).toBe(true);
    expect(useChatUiStore.getState().macrosOpenBySessionId['session-1']).toBe(true);
    expect(useChatUiStore.getState().suggestionsOpenBySessionId['session-2']).toBe(true);
  });

  it('tracks transient streaming ids and clears them', () => {
    useChatUiStore.getState().markMessageStreaming('session-1', 'message-1');
    useChatUiStore.getState().markMessageStreaming('session-1', 'message-1');
    useChatUiStore.getState().markMessageStreaming('session-1', 'message-2');

    expect(selectIsMessageStreaming('session-1', 'message-1')(useChatUiStore.getState())).toBe(
      true,
    );
    expect(useChatUiStore.getState().streamingMessageIdsBySessionId['session-1']).toEqual([
      'message-1',
      'message-2',
    ]);

    useChatUiStore.getState().clearMessageStreaming('session-1', 'message-1');

    expect(selectIsMessageStreaming('session-1', 'message-1')(useChatUiStore.getState())).toBe(
      false,
    );
    expect(useChatUiStore.getState().streamingMessageIdsBySessionId['session-1']).toEqual([
      'message-2',
    ]);
  });

  it('resets drafts and focused message id', () => {
    useChatUiStore.getState().setDraft('session-1', 'Привет');
    useChatUiStore.getState().setFocusedMessageId('message-1');
    useChatUiStore.getState().resetChatUiState();

    expect(useChatUiStore.getState().draftsBySessionId).toEqual({});
    expect(useChatUiStore.getState().focusedMessageId).toBeNull();
  });
});

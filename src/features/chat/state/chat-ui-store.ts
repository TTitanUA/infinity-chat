import { create } from 'zustand';

export type ChatUiStoreState = {
  readonly draftsBySessionId: Readonly<Record<string, string>>;
  readonly attachmentTrayOpenBySessionId: Readonly<Record<string, boolean>>;
  readonly macrosOpenBySessionId: Readonly<Record<string, boolean>>;
  readonly suggestionsOpenBySessionId: Readonly<Record<string, boolean>>;
  readonly streamingMessageIdsBySessionId: Readonly<Record<string, readonly string[]>>;
  readonly focusedMessageId: string | null;
  readonly clearDraft: (sessionId: string) => void;
  readonly clearMessageStreaming: (sessionId: string, messageId: string) => void;
  readonly markMessageStreaming: (sessionId: string, messageId: string) => void;
  readonly resetChatUiState: () => void;
  readonly setAttachmentTrayOpen: (sessionId: string, open: boolean) => void;
  readonly setDraft: (sessionId: string, draft: string) => void;
  readonly setFocusedMessageId: (messageId: string | null) => void;
  readonly setMacrosOpen: (sessionId: string, open: boolean) => void;
  readonly setSuggestionsOpen: (sessionId: string, open: boolean) => void;
};

const initialChatUiState = {
  draftsBySessionId: {},
  attachmentTrayOpenBySessionId: {},
  macrosOpenBySessionId: {},
  suggestionsOpenBySessionId: {},
  streamingMessageIdsBySessionId: {},
  focusedMessageId: null,
} satisfies Pick<
  ChatUiStoreState,
  | 'attachmentTrayOpenBySessionId'
  | 'draftsBySessionId'
  | 'focusedMessageId'
  | 'macrosOpenBySessionId'
  | 'streamingMessageIdsBySessionId'
  | 'suggestionsOpenBySessionId'
>;

export const useChatUiStore = create<ChatUiStoreState>()((set) => ({
  ...initialChatUiState,
  clearDraft: (sessionId) =>
    set((state) => {
      const draftsBySessionId = { ...state.draftsBySessionId };
      delete draftsBySessionId[sessionId];

      return { draftsBySessionId };
    }),
  clearMessageStreaming: (sessionId, messageId) =>
    set((state) => ({
      streamingMessageIdsBySessionId: {
        ...state.streamingMessageIdsBySessionId,
        [sessionId]: (state.streamingMessageIdsBySessionId[sessionId] ?? []).filter(
          (streamingMessageId) => streamingMessageId !== messageId,
        ),
      },
    })),
  markMessageStreaming: (sessionId, messageId) =>
    set((state) => {
      const currentMessageIds = state.streamingMessageIdsBySessionId[sessionId] ?? [];

      if (currentMessageIds.includes(messageId)) {
        return {};
      }

      return {
        streamingMessageIdsBySessionId: {
          ...state.streamingMessageIdsBySessionId,
          [sessionId]: [...currentMessageIds, messageId],
        },
      };
    }),
  resetChatUiState: () => set(initialChatUiState),
  setAttachmentTrayOpen: (sessionId, open) =>
    set((state) => ({
      attachmentTrayOpenBySessionId: {
        ...state.attachmentTrayOpenBySessionId,
        [sessionId]: open,
      },
    })),
  setDraft: (sessionId, draft) =>
    set((state) => ({
      draftsBySessionId: {
        ...state.draftsBySessionId,
        [sessionId]: draft,
      },
    })),
  setFocusedMessageId: (focusedMessageId) => set({ focusedMessageId }),
  setMacrosOpen: (sessionId, open) =>
    set((state) => ({
      macrosOpenBySessionId: {
        ...state.macrosOpenBySessionId,
        [sessionId]: open,
      },
    })),
  setSuggestionsOpen: (sessionId, open) =>
    set((state) => ({
      suggestionsOpenBySessionId: {
        ...state.suggestionsOpenBySessionId,
        [sessionId]: open,
      },
    })),
}));

export const selectChatDraft =
  (sessionId: string) =>
  (state: ChatUiStoreState): string =>
    state.draftsBySessionId[sessionId] ?? '';

export const selectIsAttachmentTrayOpen =
  (sessionId: string) =>
  (state: ChatUiStoreState): boolean =>
    state.attachmentTrayOpenBySessionId[sessionId] ?? false;

export const selectIsMessageStreaming =
  (sessionId: string, messageId: string) =>
  (state: ChatUiStoreState): boolean =>
    state.streamingMessageIdsBySessionId[sessionId]?.includes(messageId) ?? false;

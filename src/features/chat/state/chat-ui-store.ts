import { create } from 'zustand';

export type RollbackTarget = {
  readonly messageId: string;
  readonly content: string;
};

export type ChatUiStoreState = {
  readonly draftsBySessionId: Readonly<Record<string, string>>;
  readonly macrosOpenBySessionId: Readonly<Record<string, boolean>>;
  readonly rollbackTargetsBySessionId: Readonly<Record<string, RollbackTarget>>;
  readonly suggestionsOpenBySessionId: Readonly<Record<string, boolean>>;
  readonly streamingMessageIdsBySessionId: Readonly<Record<string, readonly string[]>>;
  readonly focusedMessageId: string | null;
  readonly clearDraft: (sessionId: string) => void;
  readonly clearMessageStreaming: (sessionId: string, messageId: string) => void;
  readonly clearRollbackTarget: (sessionId: string) => void;
  readonly markMessageStreaming: (sessionId: string, messageId: string) => void;
  readonly resetChatUiState: () => void;
  readonly setDraft: (sessionId: string, draft: string) => void;
  readonly setFocusedMessageId: (messageId: string | null) => void;
  readonly setMacrosOpen: (sessionId: string, open: boolean) => void;
  readonly setRollbackTarget: (sessionId: string, target: RollbackTarget) => void;
  readonly setSuggestionsOpen: (sessionId: string, open: boolean) => void;
};

const initialChatUiState = {
  draftsBySessionId: {},
  macrosOpenBySessionId: {},
  rollbackTargetsBySessionId: {},
  suggestionsOpenBySessionId: {},
  streamingMessageIdsBySessionId: {},
  focusedMessageId: null,
} satisfies Pick<
  ChatUiStoreState,
  | 'draftsBySessionId'
  | 'focusedMessageId'
  | 'macrosOpenBySessionId'
  | 'rollbackTargetsBySessionId'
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
  clearRollbackTarget: (sessionId) =>
    set((state) => {
      const rollbackTargetsBySessionId = { ...state.rollbackTargetsBySessionId };
      delete rollbackTargetsBySessionId[sessionId];

      return { rollbackTargetsBySessionId };
    }),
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
  setRollbackTarget: (sessionId, target) =>
    set((state) => ({
      rollbackTargetsBySessionId: {
        ...state.rollbackTargetsBySessionId,
        [sessionId]: target,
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

export const selectIsMessageStreaming =
  (sessionId: string, messageId: string) =>
  (state: ChatUiStoreState): boolean =>
    state.streamingMessageIdsBySessionId[sessionId]?.includes(messageId) ?? false;

export const selectRollbackTarget =
  (sessionId: string) =>
  (state: ChatUiStoreState): RollbackTarget | null =>
    state.rollbackTargetsBySessionId[sessionId] ?? null;

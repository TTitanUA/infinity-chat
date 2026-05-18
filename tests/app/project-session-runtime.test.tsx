import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { useChatUiStore } from '@features/chat/state';
import { ProjectSessionScreen } from '@features/projects/ProjectSessionScreen';
import type { IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type ChatMessage = IpcResponse<'messages:listRecent'>[number];
type ChatMessagePage = IpcResponse<'messages:listPage'>;

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    orderIndex: 0,
    role: 'user',
    status: 'complete',
    content: 'Сохраненное сообщение',
    metadata: {},
    tokenCount: null,
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function renderSession(): ReturnType<typeof render> {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <ProjectSessionScreen projectId="project-1" sessionId="session-1" />
    </QueryClientProvider>,
  );
}

describe('ProjectSessionScreen runtime proof', () => {
  beforeEach(() => {
    useChatUiStore.getState().resetChatUiState();
    const messages = [
      message({ id: 'message-1', role: 'user', content: 'Сохраненный вопрос' }),
      message({
        id: 'message-2',
        role: 'assistant',
        content: 'Сохраненный ответ',
        orderIndex: 1,
      }),
    ];
    const page: ChatMessagePage = {
      messages,
      pageInfo: {
        oldestOrderIndex: 0,
        newestOrderIndex: 1,
        hasMoreBefore: false,
        hasMoreAfter: false,
      },
    };

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        messages: {
          listRecent: vi.fn(async () => messages),
          listPage: vi.fn(async () => page),
        },
        chatRuntime: {
          onStreamEvent: vi.fn(() => () => undefined),
          sendMessage: vi.fn(),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('wraps the chat screen and loads persisted session messages', async () => {
    renderSession();

    expect(await screen.findByText('Сохраненный вопрос')).toBeInTheDocument();
    expect(screen.getByText('Сохраненный ответ')).toBeInTheDocument();
    expect(window.infinity.messages.listPage).toHaveBeenCalledWith({
      sessionId: 'session-1',
      limit: 50,
    });
  });
});

import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { useChatUiStore } from '@features/chat/state';
import { ProjectSessionScreen } from '@features/projects/ProjectSessionScreen';
import type { IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type ChatMessage = IpcResponse<'messages:listRecent'>[number];
type ChatMessagePage = IpcResponse<'messages:listPage'>;
type Project = NonNullable<IpcResponse<'projects:get'>>;
type Session = NonNullable<IpcResponse<'sessions:get'>>;

function project(overrides: Partial<Project> = {}): Project {
  return {
    chatModelId: 'model-chat',
    createdAt: '2026-05-18T07:00:00.000Z',
    embeddingModelId: null,
    id: 'project-1',
    language: 'ru',
    lastOpenedAt: null,
    nsfw: false,
    providerId: 'provider-local',
    status: 'active',
    tags: [],
    title: 'Тестовый проект',
    type: 'chat',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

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

function session(overrides: Partial<Session> = {}): Session {
  return {
    createdAt: '2026-05-18T07:00:00.000Z',
    id: 'session-1',
    lastMessageAt: null,
    projectId: 'project-1',
    settings: {},
    status: 'active',
    title: 'Сцена 1',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function renderSession({
  highlightedMessageId = null,
}: {
  readonly highlightedMessageId?: string | null;
} = {}): ReturnType<typeof render> {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <ProjectSessionScreen
        highlightedMessageId={highlightedMessageId}
        projectId="project-1"
        sessionId="session-1"
      />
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
    const highlightedPage: ChatMessagePage = {
      messages: [
        message({
          id: 'message-before',
          content: 'Контекст перед найденным сообщением',
          orderIndex: 40,
        }),
        message({
          id: 'message-target',
          role: 'assistant',
          content: 'Найденное сообщение из маршрута',
          orderIndex: 41,
        }),
      ],
      pageInfo: {
        oldestOrderIndex: 40,
        newestOrderIndex: 41,
        hasMoreBefore: true,
        hasMoreAfter: false,
      },
    };

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        messages: {
          listRecent: vi.fn(async () => messages),
          listPage: vi.fn(async () => page),
          getAround: vi.fn(async () => highlightedPage),
        },
        chatRuntime: {
          onStreamEvent: vi.fn(() => () => undefined),
          sendMessage: vi.fn(),
        },
        projects: {
          get: vi.fn(async () => project()),
        },
        sessions: {
          get: vi.fn(async () => session()),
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

  it('loads and highlights a routed target message window', async () => {
    renderSession({ highlightedMessageId: 'message-target' });

    await waitFor(() => {
      expect(window.infinity.messages.getAround).toHaveBeenCalledWith({
        messageId: 'message-target',
        beforeLimit: 40,
        afterLimit: 20,
      });
    });

    const target = await screen.findByText('Найденное сообщение из маршрута');

    expect(target.closest('article')?.className).toContain('messageHighlighted');
  });

  it('allows the same routed highlight id to jump again after the prop is cleared', async () => {
    const queryClient = createInfinityQueryClient();
    const view = render(
      <QueryClientProvider client={queryClient}>
        <ProjectSessionScreen
          highlightedMessageId="message-target"
          projectId="project-1"
          sessionId="session-1"
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(window.infinity.messages.getAround).toHaveBeenCalledTimes(1);
    });

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <ProjectSessionScreen
          highlightedMessageId={null}
          projectId="project-1"
          sessionId="session-1"
        />
      </QueryClientProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <ProjectSessionScreen
          highlightedMessageId="message-target"
          projectId="project-1"
          sessionId="session-1"
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(window.infinity.messages.getAround).toHaveBeenCalledTimes(2);
    });
  });

  it('routes story sessions to a preparation placeholder instead of chat runtime', async () => {
    vi.mocked(window.infinity.projects.get).mockResolvedValueOnce(
      project({
        title: 'Тихий двор',
        type: 'interactive-story',
      }),
    );

    renderSession();

    expect(await screen.findByRole('heading', { name: 'Подготовка сцены' })).toBeInTheDocument();
    expect(screen.getByText('Тихий двор')).toBeInTheDocument();
    expect(screen.getByText('Сцена 1')).toBeInTheDocument();
    expect(window.infinity.messages.listPage).not.toHaveBeenCalled();
  });
});

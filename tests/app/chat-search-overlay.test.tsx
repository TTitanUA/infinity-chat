import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { ChatSearchOverlay } from '@features/chat/ChatSearchOverlay';
import { ProjectSearchOverlay } from '@features/projects/ProjectSearchOverlay';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type SearchResult = IpcResponse<'messages:search'>[number];

function message(overrides: Partial<SearchResult['message']> = {}): SearchResult['message'] {
  return {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    orderIndex: 1,
    role: 'assistant',
    status: 'complete',
    content: 'Ответ про луну',
    metadata: {},
    tokenCount: null,
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function searchResult(overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    message: message(),
    rank: -1,
    snippet: 'До \u0002луна\u0003 после',
    contextBefore: [],
    contextAfter: [],
    ...overrides,
  };
}

function renderOverlay({
  onJumpToMessage = vi.fn(),
  searchMessages = vi.fn(async () => [searchResult()]),
}: {
  readonly onJumpToMessage?: (messageId: string, result: SearchResult) => void;
  readonly searchMessages?: (
    input: IpcRequest<'messages:search'>,
  ) => Promise<IpcResponse<'messages:search'>>;
} = {}): ReturnType<typeof render> & {
  readonly onJumpToMessage: (messageId: string, result: SearchResult) => void;
  readonly searchMessages: (
    input: IpcRequest<'messages:search'>,
  ) => Promise<IpcResponse<'messages:search'>>;
} {
  return {
    ...render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <ChatSearchOverlay
          onClose={vi.fn()}
          onJumpToMessage={onJumpToMessage}
          projectId="project-1"
          searchMessages={searchMessages}
          sessionId="session-1"
        />
      </QueryClientProvider>,
    ),
    onJumpToMessage,
    searchMessages,
  };
}

function renderProjectOverlay({
  onJumpToMessage = vi.fn(),
  searchMessages,
}: {
  readonly onJumpToMessage?: (messageId: string, sessionId: string) => void;
  readonly searchMessages: (
    input: IpcRequest<'messages:search'>,
  ) => Promise<IpcResponse<'messages:search'>>;
}): ReturnType<typeof render> & {
  readonly onJumpToMessage: (messageId: string, sessionId: string) => void;
  readonly searchMessages: (
    input: IpcRequest<'messages:search'>,
  ) => Promise<IpcResponse<'messages:search'>>;
} {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      messages: {
        search: searchMessages,
      },
    } satisfies Partial<ElectronBridge>,
  });

  return {
    ...render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <ProjectSearchOverlay
          onClose={vi.fn()}
          onJumpToMessage={onJumpToMessage}
          projectId="project-1"
        />
      </QueryClientProvider>,
    ),
    onJumpToMessage,
    searchMessages,
  };
}

describe('ChatSearchOverlay', () => {
  it('uses the title-only accessible dialog name', () => {
    renderOverlay({ searchMessages: vi.fn(async () => []) });

    expect(screen.getByRole('dialog', { name: 'Поиск по сообщениям' })).toBeInTheDocument();
    expect(
      screen.queryByRole('dialog', {
        name: /Найдите фрагмент в текущей сессии или во всем проекте\./,
      }),
    ).not.toBeInTheDocument();
  });

  it('searches the current session and jumps to a result without rendering unsafe html', async () => {
    const result = searchResult();
    const onJumpToMessage = vi.fn();
    const searchMessages = vi.fn(async () => [result]);
    const view = renderOverlay({ onJumpToMessage, searchMessages });

    fireEvent.change(screen.getByLabelText('Поисковый запрос'), {
      target: { value: 'луна' },
    });

    await waitFor(() => {
      expect(searchMessages).toHaveBeenCalledWith({
        sessionId: 'session-1',
        query: 'луна',
        limit: 20,
        contextLimit: 2,
      });
    });

    expect(await screen.findByText('луна')).toBeInTheDocument();
    expect(view.container.querySelector('mark')).toHaveTextContent('луна');

    fireEvent.click(screen.getByRole('button', { name: /Перейти к сообщению/i }));

    expect(onJumpToMessage).toHaveBeenCalledWith('message-1', result);
  });

  it('supports project-wide role-filtered searches', async () => {
    const searchMessages = vi.fn(async () => [searchResult()]);
    renderOverlay({ searchMessages });

    fireEvent.click(screen.getByRole('tab', { name: 'Проект' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Вы' }));
    fireEvent.change(screen.getByLabelText('Поисковый запрос'), {
      target: { value: 'карта' },
    });

    await waitFor(() => {
      expect(searchMessages).toHaveBeenCalledWith({
        projectId: 'project-1',
        query: 'карта',
        role: 'user',
        limit: 20,
        contextLimit: 2,
      });
    });
  });

  it('does not query for a one-character search term', () => {
    const searchMessages = vi.fn(async () => [searchResult()]);
    renderOverlay({ searchMessages });

    fireEvent.change(screen.getByLabelText('Поисковый запрос'), {
      target: { value: 'л' },
    });

    expect(searchMessages).not.toHaveBeenCalled();
    expect(screen.getByText('Введите минимум два символа.')).toBeInTheDocument();
  });

  it('searches the project without a scope switcher in the project-only overlay', async () => {
    const result = searchResult({
      message: message({
        id: 'message-project',
        sessionId: 'session-project',
      }),
    });
    const searchMessages = vi.fn(async () => [result]);
    const { onJumpToMessage } = renderProjectOverlay({ searchMessages });

    expect(screen.queryByRole('tablist', { name: 'Область поиска' })).not.toBeInTheDocument();
    expect(screen.getByText('Найдите фрагмент во всем проекте.')).toBeInTheDocument();
    expect(
      screen.queryByText('Найдите фрагмент в текущей сессии или во всем проекте.'),
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Поисковый запрос'), {
      target: { value: 'луна' },
    });

    await waitFor(() => {
      expect(searchMessages).toHaveBeenCalledWith({
        projectId: 'project-1',
        query: 'луна',
        limit: 20,
        contextLimit: 2,
      });
    });

    fireEvent.click(await screen.findByRole('button', { name: /Перейти к сообщению/i }));

    expect(onJumpToMessage).toHaveBeenCalledWith('message-project', 'session-project');
  });

  it('normalizes a null session search to project scope without a session tab', async () => {
    const searchMessages = vi.fn(async () => [searchResult()]);

    render(
      <QueryClientProvider client={createInfinityQueryClient()}>
        <ChatSearchOverlay
          onClose={vi.fn()}
          onJumpToMessage={vi.fn()}
          projectId="project-1"
          searchMessages={searchMessages}
          sessionId={null}
        />
      </QueryClientProvider>,
    );

    expect(screen.queryByRole('tablist', { name: 'Область поиска' })).not.toBeInTheDocument();
    expect(screen.getByText('Найдите фрагмент во всем проекте.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Поисковый запрос'), {
      target: { value: 'луна' },
    });

    await waitFor(() => {
      expect(searchMessages).toHaveBeenCalledWith({
        projectId: 'project-1',
        query: 'луна',
        limit: 20,
        contextLimit: 2,
      });
    });
  });
});

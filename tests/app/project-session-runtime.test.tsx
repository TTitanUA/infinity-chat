import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { ChatStreamEvent } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { ProjectSessionScreen } from '@features/projects/ProjectSessionScreen';

describe('ProjectSessionScreen runtime proof', () => {
  beforeEach(() => {
    const listeners = new Set<(event: ChatStreamEvent) => void>();

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        chatRuntime: {
          onStreamEvent: vi.fn((listener: (event: ChatStreamEvent) => void) => {
            listeners.add(listener);

            return () => listeners.delete(listener);
          }),
          sendMessage: vi.fn(async () => {
            for (const listener of listeners) {
              listener({
                type: 'started',
                runId: 'run-1',
                projectId: 'project-1',
                sessionId: 'session-1',
                userMessage: {
                  id: 'message-1',
                  projectId: 'project-1',
                  sessionId: 'session-1',
                  orderIndex: 0,
                  role: 'user',
                  status: 'complete',
                  content: 'Привет',
                  metadata: {},
                  tokenCount: null,
                  createdAt: '2026-05-18T10:00:00.000Z',
                  updatedAt: '2026-05-18T10:00:00.000Z',
                },
                assistantMessage: {
                  id: 'message-2',
                  projectId: 'project-1',
                  sessionId: 'session-1',
                  orderIndex: 1,
                  role: 'assistant',
                  status: 'streaming',
                  content: '',
                  metadata: {},
                  tokenCount: null,
                  createdAt: '2026-05-18T10:00:00.000Z',
                  updatedAt: '2026-05-18T10:00:00.000Z',
                },
              });
              listener({
                type: 'delta',
                runId: 'run-other',
                projectId: 'project-1',
                sessionId: 'session-other',
                assistantMessageId: 'message-other',
                delta: 'Чужой поток',
                content: 'Чужой поток',
              });
              listener({
                type: 'delta',
                runId: 'run-1',
                projectId: 'project-1',
                sessionId: 'session-1',
                assistantMessageId: 'message-2',
                delta: 'Mock ответ',
                content: 'Mock ответ',
              });
              listener({
                type: 'completed',
                runId: 'run-1',
                projectId: 'project-1',
                sessionId: 'session-1',
                assistantMessage: {
                  id: 'message-2',
                  projectId: 'project-1',
                  sessionId: 'session-1',
                  orderIndex: 1,
                  role: 'assistant',
                  status: 'complete',
                  content: 'Mock ответ',
                  metadata: {},
                  tokenCount: null,
                  createdAt: '2026-05-18T10:00:00.000Z',
                  updatedAt: '2026-05-18T10:00:00.000Z',
                },
              });
            }

            return {
              runId: 'run-1',
              userMessage: {
                id: 'message-1',
                projectId: 'project-1',
                sessionId: 'session-1',
                orderIndex: 0,
                role: 'user',
                status: 'complete',
                content: 'Привет',
                metadata: {},
                tokenCount: null,
                createdAt: '2026-05-18T10:00:00.000Z',
                updatedAt: '2026-05-18T10:00:00.000Z',
              },
              assistantMessage: {
                id: 'message-2',
                projectId: 'project-1',
                sessionId: 'session-1',
                orderIndex: 1,
                role: 'assistant',
                status: 'complete',
                content: 'Mock ответ',
                metadata: {},
                tokenCount: null,
                createdAt: '2026-05-18T10:00:00.000Z',
                updatedAt: '2026-05-18T10:00:00.000Z',
              },
            };
          }),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('sends a message and renders streamed mock content', async () => {
    render(<ProjectSessionScreen projectId="project-1" sessionId="session-1" />);

    fireEvent.change(screen.getByLabelText('Напишите сообщение...'), {
      target: { value: 'Привет' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(window.infinity.chatRuntime.sendMessage).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
        content: 'Привет',
      });
    });
    expect(await screen.findByText('Привет')).toBeInTheDocument();
    expect(await screen.findByText('Mock ответ')).toBeInTheDocument();
    expect(screen.queryByText('Чужой поток')).not.toBeInTheDocument();
  });
});

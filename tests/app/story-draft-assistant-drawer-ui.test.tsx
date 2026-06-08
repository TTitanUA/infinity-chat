import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StoryDraftAssistantMessageList } from '@features/story/story-draft-assistant-drawer-ui';
import type { DraftAssistantMessage } from '@features/story/story-draft-assistant-drawer-model';

const timestamp = '2026-06-08T12:00:00.000Z';

describe('story draft assistant drawer UI', () => {
  it('renders quick actions and clear confirmation callbacks', () => {
    const onClearCancel = vi.fn();
    const onClearConfirm = vi.fn();
    const onQuickActionRun = vi.fn();

    render(
      <StoryDraftAssistantMessageList
        assistantSessionReady
        clearRequested
        isRegenerating={false}
        isSending={false}
        latestAssistantMessageId={null}
        loadStatus="loaded"
        messages={[]}
        onClearCancel={onClearCancel}
        onClearConfirm={onClearConfirm}
        onQuickActionRun={onQuickActionRun}
        onRegenerate={() => undefined}
        quickActionRunning={null}
        requestPending={false}
      />,
    );

    const quickActions = screen.getByRole('region', { name: 'Быстрые проверки черновика' });

    fireEvent.click(within(quickActions).getByRole('button', { name: 'Орфография' }));
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    fireEvent.click(screen.getByRole('button', { name: 'Очистить' }));

    expect(onQuickActionRun).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'proofread', kind: 'patch' }),
    );
    expect(onClearCancel).toHaveBeenCalledTimes(1);
    expect(onClearConfirm).toHaveBeenCalledTimes(1);
  });

  it('renders messages, tool proposals and latest assistant regenerate action', () => {
    const onRegenerate = vi.fn();
    const toolMessage = message({
      content: JSON.stringify({
        revisedMarkdown: '# Новый черновик',
        summary: 'Уточнить завязку.',
        tool: 'draft.propose_patch',
      }),
      id: 'assistant-tool',
      orderIndex: 2,
      role: 'assistant',
    });

    render(
      <StoryDraftAssistantMessageList
        assistantSessionReady
        clearRequested={false}
        isRegenerating={false}
        isSending={false}
        latestAssistantMessageId={toolMessage.id}
        loadStatus="loaded"
        messages={[
          message({ content: 'Проверь завязку', id: 'user-1', orderIndex: 0, role: 'user' }),
          message({ content: 'Нужно больше давления.', id: 'assistant-1', orderIndex: 1 }),
          toolMessage,
        ]}
        onClearCancel={() => undefined}
        onClearConfirm={() => undefined}
        onQuickActionRun={() => undefined}
        onRegenerate={onRegenerate}
        quickActionRunning={null}
        requestPending={false}
      />,
    );

    expect(screen.getByText('Вы')).toBeInTheDocument();
    expect(screen.getAllByText('Ассистент')).toHaveLength(2);
    expect(screen.getByText('Проверь завязку')).toBeInTheDocument();
    expect(screen.getByText('Нужно больше давления.')).toBeInTheDocument();
    expect(screen.getByText('Уточнить завязку.')).toBeInTheDocument();
    expect(screen.getByText('Предложены правки в канвасе.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Перегенерировать ответ' }));

    expect(onRegenerate).toHaveBeenCalledWith(toolMessage);
  });

  it('renders pending status while assistant work is in progress', () => {
    render(
      <StoryDraftAssistantMessageList
        assistantSessionReady
        clearRequested={false}
        isRegenerating={false}
        isSending
        latestAssistantMessageId={null}
        loadStatus="loaded"
        messages={[]}
        onClearCancel={() => undefined}
        onClearConfirm={() => undefined}
        onQuickActionRun={() => undefined}
        onRegenerate={() => undefined}
        quickActionRunning={null}
        requestPending
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Ассистент думает...');
    expect(screen.getByRole('button', { name: 'Орфография' })).toBeDisabled();
  });
});

function message(overrides: Partial<DraftAssistantMessage> = {}): DraftAssistantMessage {
  return {
    id: 'assistant-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    orderIndex: 0,
    role: 'assistant',
    status: 'complete',
    content: 'Ответ',
    metadata: {},
    tokenCount: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

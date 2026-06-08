import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StorySceneAssistantMessageList } from '@features/story/story-scene-assistant-drawer-ui';
import type { SceneAssistantMessage } from '@features/story/story-scene-assistant-drawer-model';

const timestamp = '2026-06-08T12:00:00.000Z';

describe('story scene assistant drawer UI', () => {
  it('renders clear confirmation callbacks and empty state', () => {
    const onClearCancel = vi.fn();
    const onClearConfirm = vi.fn();

    render(
      <StorySceneAssistantMessageList
        clearRequested
        isRegenerating={false}
        isSending={false}
        latestAssistantMessageId={null}
        loadStatus="loaded"
        messages={[]}
        onClearCancel={onClearCancel}
        onClearConfirm={onClearConfirm}
        onRegenerate={() => undefined}
        requestPending={false}
      />,
    );

    expect(screen.getByText('История диалога пуста.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    fireEvent.click(screen.getByRole('button', { name: 'Очистить' }));

    expect(onClearCancel).toHaveBeenCalledTimes(1);
    expect(onClearConfirm).toHaveBeenCalledTimes(1);
  });

  it('renders messages, scene tool proposals and latest assistant regenerate action', () => {
    const onRegenerate = vi.fn();
    const toolMessage = message({
      content: JSON.stringify({
        summary: 'Уточнить старт сцены.',
        title: 'Кухонный разговор',
        tool: 'scene.propose_patch',
      }),
      id: 'assistant-tool',
      orderIndex: 2,
      role: 'assistant',
    });

    render(
      <StorySceneAssistantMessageList
        clearRequested={false}
        isRegenerating={false}
        isSending={false}
        latestAssistantMessageId={toolMessage.id}
        loadStatus="loaded"
        messages={[
          message({ content: 'Проверь сцену', id: 'user-1', orderIndex: 0, role: 'user' }),
          message({ content: 'Нужно усилить конфликт.', id: 'assistant-1', orderIndex: 1 }),
          toolMessage,
        ]}
        onClearCancel={() => undefined}
        onClearConfirm={() => undefined}
        onRegenerate={onRegenerate}
        requestPending={false}
      />,
    );

    expect(screen.getByText('Вы')).toBeInTheDocument();
    expect(screen.getAllByText('Ассистент')).toHaveLength(2);
    expect(screen.getByText('Проверь сцену')).toBeInTheDocument();
    expect(screen.getByText('Нужно усилить конфликт.')).toBeInTheDocument();
    expect(screen.getByText('Уточнить старт сцены.')).toBeInTheDocument();
    expect(screen.getByText('Предложены правки в сцене.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Перегенерировать ответ' }));

    expect(onRegenerate).toHaveBeenCalledWith(toolMessage);
  });

  it('renders loading, error and pending states', () => {
    const { rerender } = render(
      <StorySceneAssistantMessageList
        clearRequested={false}
        isRegenerating={false}
        isSending={false}
        latestAssistantMessageId={null}
        loadStatus="loading"
        messages={[]}
        onClearCancel={() => undefined}
        onClearConfirm={() => undefined}
        onRegenerate={() => undefined}
        requestPending={false}
      />,
    );

    expect(screen.getByText('Загружаем...')).toBeInTheDocument();

    rerender(
      <StorySceneAssistantMessageList
        clearRequested={false}
        isRegenerating={false}
        isSending
        latestAssistantMessageId={null}
        loadStatus="error"
        messages={[]}
        onClearCancel={() => undefined}
        onClearConfirm={() => undefined}
        onRegenerate={() => undefined}
        requestPending
      />,
    );

    expect(screen.getByText('Не удалось открыть ассистента.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Ассистент думает...');
  });
});

function message(overrides: Partial<SceneAssistantMessage> = {}): SceneAssistantMessage {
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

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StoryCharacterAssistantMessageList } from '@features/story/story-character-assistant-drawer-ui';
import type { CharacterAssistantMessage } from '@features/story/story-character-assistant-drawer-model';

const timestamp = '2026-06-08T12:00:00.000Z';

describe('story character assistant drawer UI', () => {
  it('renders clear confirmation callbacks and empty state', () => {
    const onClearCancel = vi.fn();
    const onClearConfirm = vi.fn();

    render(
      <StoryCharacterAssistantMessageList
        assistantKind="character"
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

  it('renders messages and the latest assistant regenerate action', () => {
    const onRegenerate = vi.fn();
    const latestMessage = message({
      content: 'Нужно усилить мотивацию.',
      id: 'assistant-2',
      orderIndex: 2,
      role: 'assistant',
    });

    render(
      <StoryCharacterAssistantMessageList
        assistantKind="character"
        clearRequested={false}
        isRegenerating={false}
        isSending={false}
        latestAssistantMessageId={latestMessage.id}
        loadStatus="loaded"
        messages={[
          message({ content: 'Проверь персонажа', id: 'user-1', orderIndex: 0, role: 'user' }),
          message({ content: 'Конфликт понятный.', id: 'assistant-1', orderIndex: 1 }),
          latestMessage,
        ]}
        onClearCancel={() => undefined}
        onClearConfirm={() => undefined}
        onRegenerate={onRegenerate}
        requestPending={false}
      />,
    );

    expect(screen.getByText('Вы')).toBeInTheDocument();
    expect(screen.getAllByText('Ассистент')).toHaveLength(2);
    expect(screen.getByText('Проверь персонажа')).toBeInTheDocument();
    expect(screen.getByText('Конфликт понятный.')).toBeInTheDocument();
    expect(screen.getByText('Нужно усилить мотивацию.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Перегенерировать ответ' }));

    expect(onRegenerate).toHaveBeenCalledWith(latestMessage);
  });

  it.each([
    [
      'character',
      'character.propose_profile_patch',
      'Обновить внешность.',
      'Предложены правки в профиле персонажа.',
    ],
    [
      'group',
      'group.propose_profile_patch',
      'Обновить состав.',
      'Предложены правки в профиле группы.',
    ],
    [
      'location',
      'location.propose_profile_patch',
      'Обновить двор.',
      'Предложены правки в профиле локации.',
    ],
  ] as const)(
    'renders %s tool proposals with entity-specific copy',
    (assistantKind, tool, summary, expectedCopy) => {
      render(
        <StoryCharacterAssistantMessageList
          assistantKind={assistantKind}
          clearRequested={false}
          isRegenerating={false}
          isSending={false}
          latestAssistantMessageId={null}
          loadStatus="loaded"
          messages={[
            message({
              content: JSON.stringify({
                appearance: 'темные волосы',
                members_summary: 'Анна; Игрок',
                summary,
                tool,
                visual: 'старый деревянный забор',
              }),
              id: 'assistant-tool',
              role: 'assistant',
            }),
          ]}
          onClearCancel={() => undefined}
          onClearConfirm={() => undefined}
          onRegenerate={() => undefined}
          requestPending={false}
        />,
      );

      expect(screen.getByText(summary)).toBeInTheDocument();
      expect(screen.getByText(expectedCopy)).toBeInTheDocument();
    },
  );

  it('renders loading, error and pending states', () => {
    const { rerender } = render(
      <StoryCharacterAssistantMessageList
        assistantKind="character"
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
      <StoryCharacterAssistantMessageList
        assistantKind="character"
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

function message(overrides: Partial<CharacterAssistantMessage> = {}): CharacterAssistantMessage {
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

import type { FormEvent } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  StoryCharacterAssistantDrawerView,
  StoryCharacterAssistantMessageList,
} from '@features/story/story-character-assistant-drawer-ui';
import type { CharacterAssistantMessage } from '@features/story/story-character-assistant-drawer-model';

const timestamp = '2026-06-08T12:00:00.000Z';

describe('story character assistant drawer UI', () => {
  it('renders drawer shell, composer and header callbacks', () => {
    const onAssistantInputChange = vi.fn();
    const onClose = vi.fn();
    const onOpenSettings = vi.fn();
    const onRequestClear = vi.fn();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
    });

    render(
      <StoryCharacterAssistantDrawerView
        assistantInput="Привет"
        assistantKind="group"
        assistantKicker="Story group"
        assistantSessionReady
        canSend
        clearRequested={false}
        isRegenerating={false}
        isSending={false}
        latestAssistantMessageId={null}
        loadStatus="loaded"
        messages={[]}
        modelPill={{
          ariaLabel: 'Текущая модель: Local / Gemma',
          modelLabel: 'Gemma',
        }}
        onAssistantInputChange={onAssistantInputChange}
        onClearCancel={() => undefined}
        onClearConfirm={() => undefined}
        onClose={onClose}
        onOpenSettings={onOpenSettings}
        onRegenerate={() => undefined}
        onRequestClear={onRequestClear}
        onSubmit={onSubmit}
        proposalMessageStatuses={{}}
        requestPending={false}
        runtimeError="Не удалось отправить сообщение ассистенту."
        settingsOpen={false}
      />,
    );

    expect(screen.getByRole('complementary', { name: 'AI ассистент' })).toBeInTheDocument();
    expect(screen.getByText('Story group')).toBeInTheDocument();
    expect(screen.getByText('AI ассистент')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Не удалось отправить сообщение');

    fireEvent.click(screen.getByRole('button', { name: 'Очистить чат ассистента' }));
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть AI ассистент' }));
    fireEvent.click(screen.getByRole('button', { name: 'Текущая модель: Local / Gemma' }));
    fireEvent.change(screen.getByLabelText('Сообщение ассистенту'), {
      target: { value: 'Новая реплика' },
    });
    fireEvent.submit(screen.getByLabelText('Сообщение ассистенту').closest('form')!);

    expect(onRequestClear).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(onAssistantInputChange).toHaveBeenCalledWith('Новая реплика');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('disables drawer controls while the assistant is unavailable or busy', () => {
    render(
      <StoryCharacterAssistantDrawerView
        assistantInput=""
        assistantKind="character"
        assistantKicker="Story character"
        assistantSessionReady={false}
        canSend={false}
        clearRequested={false}
        isRegenerating={false}
        isSending
        latestAssistantMessageId={null}
        loadStatus="loading"
        messages={[]}
        modelPill={{
          ariaLabel: 'Текущая модель: Модель',
          modelLabel: 'Модель',
        }}
        onAssistantInputChange={() => undefined}
        onClearCancel={() => undefined}
        onClearConfirm={() => undefined}
        onClose={() => undefined}
        onOpenSettings={() => undefined}
        onRegenerate={() => undefined}
        onRequestClear={() => undefined}
        onSubmit={(event) => event.preventDefault()}
        proposalMessageStatuses={{}}
        requestPending
        runtimeError={null}
        settingsOpen={false}
      />,
    );

    expect(screen.getByRole('button', { name: 'Очистить чат ассистента' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Текущая модель: Модель' })).toBeDisabled();
    expect(screen.getByLabelText('Сообщение ассистенту')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Отправить' })).toBeDisabled();
  });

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
        proposalMessageStatuses={{}}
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
        proposalMessageStatuses={{}}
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
          proposalMessageStatuses={{}}
          requestPending={false}
        />,
      );

      expect(screen.getByText(summary)).toBeInTheDocument();
      expect(screen.getByText(expectedCopy)).toBeInTheDocument();
    },
  );

  it('renders a no-op profile proposal status when the screen has no applicable changes', () => {
    render(
      <StoryCharacterAssistantMessageList
        assistantKind="character"
        clearRequested={false}
        isRegenerating={false}
        isSending={false}
        latestAssistantMessageId={null}
        loadStatus="loaded"
        messages={[
          message({
            content: JSON.stringify({
              name: 'Артем',
              summary: 'Заполнено имя персонажа.',
              tool: 'character.propose_profile_patch',
            }),
            id: 'assistant-noop',
            role: 'assistant',
          }),
        ]}
        onClearCancel={() => undefined}
        onClearConfirm={() => undefined}
        onRegenerate={() => undefined}
        proposalMessageStatuses={{ 'assistant-noop': 'empty' }}
        requestPending={false}
      />,
    );

    expect(screen.getByText('Заполнено имя персонажа.')).toBeInTheDocument();
    expect(screen.getByText('Применимых изменений в текущей карточке нет.')).toBeInTheDocument();
  });

  it('renders character agent tool proposals with separate copy and no-op status', () => {
    const { rerender } = render(
      <StoryCharacterAssistantMessageList
        assistantKind="character"
        clearRequested={false}
        isRegenerating={false}
        isSending={false}
        latestAssistantMessageId={null}
        loadStatus="loaded"
        messages={[
          message({
            content: JSON.stringify({
              publicPersona: 'Говорит коротко и держит сцену.',
              summary: 'Заполнить агента персонажа.',
              tool: 'character.propose_agent_patch',
            }),
            id: 'assistant-agent',
            role: 'assistant',
          }),
        ]}
        onClearCancel={() => undefined}
        onClearConfirm={() => undefined}
        onRegenerate={() => undefined}
        proposalMessageStatuses={{}}
        requestPending={false}
      />,
    );

    expect(screen.getByText('Заполнить агента персонажа.')).toBeInTheDocument();
    expect(screen.getByText('Предложены правки агента персонажа.')).toBeInTheDocument();

    rerender(
      <StoryCharacterAssistantMessageList
        assistantKind="character"
        clearRequested={false}
        isRegenerating={false}
        isSending={false}
        latestAssistantMessageId={null}
        loadStatus="loaded"
        messages={[
          message({
            content: JSON.stringify({
              publicPersona: 'Говорит коротко и держит сцену.',
              summary: 'Заполнить агента персонажа.',
              tool: 'character.propose_agent_patch',
            }),
            id: 'assistant-agent',
            role: 'assistant',
          }),
        ]}
        onClearCancel={() => undefined}
        onClearConfirm={() => undefined}
        onRegenerate={() => undefined}
        proposalMessageStatuses={{ 'assistant-agent': 'empty' }}
        requestPending={false}
      />,
    );

    expect(screen.getByText('Применимых изменений в текущем агенте нет.')).toBeInTheDocument();
  });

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
        proposalMessageStatuses={{}}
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
        proposalMessageStatuses={{}}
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

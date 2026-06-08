import type { FormEvent } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  StoryParametersAssistantDrawerView,
  StoryParametersAssistantMessageList,
} from '@features/story/story-parameters-assistant-drawer-ui';
import type { ParametersAssistantMessage } from '@features/story/story-parameters-assistant-drawer-model';

const timestamp = '2026-06-08T12:00:00.000Z';

describe('story parameters assistant drawer UI', () => {
  it('renders drawer shell, composer and header callbacks', () => {
    const onAssistantInputChange = vi.fn();
    const onClose = vi.fn();
    const onOpenSettings = vi.fn();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
    });

    render(
      <StoryParametersAssistantDrawerView
        assistantInput="Вытащи параметры"
        canSend
        isSending={false}
        loadStatus="loaded"
        messages={[]}
        modelPill={{
          ariaLabel: 'Текущая модель: Local / Gemma',
          modelLabel: 'Gemma',
        }}
        onAssistantInputChange={onAssistantInputChange}
        onClose={onClose}
        onOpenSettings={onOpenSettings}
        onSubmit={onSubmit}
        runtimeError="Не удалось отправить сообщение ассистенту."
        settingsOpen={false}
      />,
    );

    expect(screen.getByRole('complementary', { name: 'AI ассистент' })).toBeInTheDocument();
    expect(screen.getByText('Story parameters')).toBeInTheDocument();
    expect(screen.getByText('AI ассистент')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Не удалось отправить сообщение');

    fireEvent.click(screen.getByRole('button', { name: 'Закрыть AI ассистент' }));
    fireEvent.click(screen.getByRole('button', { name: 'Текущая модель: Local / Gemma' }));
    fireEvent.change(screen.getByLabelText('Сообщение ассистенту'), {
      target: { value: 'Новая просьба' },
    });
    fireEvent.submit(screen.getByLabelText('Сообщение ассистенту').closest('form')!);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(onAssistantInputChange).toHaveBeenCalledWith('Новая просьба');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('disables drawer controls while the assistant is unavailable or busy', () => {
    render(
      <StoryParametersAssistantDrawerView
        assistantInput=""
        canSend={false}
        isSending
        loadStatus="loading"
        messages={[]}
        modelPill={{
          ariaLabel: 'Текущая модель: Модель',
          modelLabel: 'Модель',
        }}
        onAssistantInputChange={() => undefined}
        onClose={() => undefined}
        onOpenSettings={() => undefined}
        onSubmit={(event) => event.preventDefault()}
        runtimeError={null}
        settingsOpen={false}
      />,
    );

    expect(screen.getByRole('button', { name: 'Текущая модель: Модель' })).toBeDisabled();
    expect(screen.getByLabelText('Сообщение ассистенту')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Отправить' })).toBeDisabled();
  });

  it('renders messages and story-parameters tool proposals', () => {
    render(
      <StoryParametersAssistantMessageList
        isSending={false}
        loadStatus="loaded"
        messages={[
          message({ content: 'Проверь параметры', id: 'user-1', orderIndex: 0, role: 'user' }),
          message({ content: 'Похоже на драму.', id: 'assistant-1', orderIndex: 1 }),
          message({
            content: JSON.stringify({
              patch: {
                genres: ['Драма'],
              },
              summary: 'Черновик звучит как камерная драма.',
              tool: 'story_parameters.propose_patch',
            }),
            id: 'assistant-tool',
            orderIndex: 2,
            role: 'assistant',
          }),
        ]}
      />,
    );

    expect(screen.getByText('Вы')).toBeInTheDocument();
    expect(screen.getAllByText('Ассистент')).toHaveLength(2);
    expect(screen.getByText('Проверь параметры')).toBeInTheDocument();
    expect(screen.getByText('Похоже на драму.')).toBeInTheDocument();
    expect(screen.getByText('Черновик звучит как камерная драма.')).toBeInTheDocument();
    expect(screen.getByText('Предложены параметры истории.')).toBeInTheDocument();
  });

  it('renders loading, error, empty and pending states', () => {
    const { rerender } = render(
      <StoryParametersAssistantMessageList isSending={false} loadStatus="loading" messages={[]} />,
    );

    expect(screen.getByText('Загружаем...')).toBeInTheDocument();

    rerender(
      <StoryParametersAssistantMessageList isSending={false} loadStatus="error" messages={[]} />,
    );

    expect(screen.getByText('Не удалось открыть ассистента.')).toBeInTheDocument();

    rerender(
      <StoryParametersAssistantMessageList isSending={false} loadStatus="loaded" messages={[]} />,
    );

    expect(screen.getByText('История диалога пуста.')).toBeInTheDocument();

    rerender(<StoryParametersAssistantMessageList isSending loadStatus="loaded" messages={[]} />);

    expect(screen.getByRole('status')).toHaveTextContent('Ассистент думает...');
  });
});

function message(overrides: Partial<ParametersAssistantMessage> = {}): ParametersAssistantMessage {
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

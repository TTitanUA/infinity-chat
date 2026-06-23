import type { FormEvent } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  StorySceneAssistantDrawerView,
  StorySceneAssistantMessageList,
} from '@features/story/story-scene-assistant-drawer-ui';
import type { SceneAssistantMessage } from '@features/story/story-scene-assistant-drawer-model';

const timestamp = '2026-06-08T12:00:00.000Z';

describe('story scene assistant drawer UI', () => {
  it('renders drawer shell, composer and header callbacks', () => {
    const onAssistantInputChange = vi.fn();
    const onClose = vi.fn();
    const onOpenSettings = vi.fn();
    const onRequestClear = vi.fn();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
    });

    render(
      <StorySceneAssistantDrawerView
        assistantInput="Привет"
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
        requestPending={false}
        runtimeError="Не удалось отправить сообщение ассистенту."
        settingsOpen={false}
      />,
    );

    expect(screen.getByRole('complementary', { name: 'AI ассистент сцены' })).toBeInTheDocument();
    expect(screen.getByText('Story scene')).toBeInTheDocument();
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

  it('disables drawer controls while the scene assistant is unavailable or busy', () => {
    render(
      <StorySceneAssistantDrawerView
        assistantInput=""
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
    expect(screen.getByText('Предложены правки.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Перегенерировать ответ' }));

    expect(onRegenerate).toHaveBeenCalledWith(toolMessage);
  });

  it('keeps the assistant prose visible and hides only the JSON tool-call', () => {
    const proseToolMessage = message({
      content: `Хорошо, отвечаю от лица персонажа.\n\n${JSON.stringify({
        summary: 'Уточнить старт сцены.',
        title: 'Кухонный разговор',
        tool: 'scene.propose_patch',
      })}`,
      id: 'assistant-prose-tool',
      orderIndex: 1,
      role: 'assistant',
    });

    render(
      <StorySceneAssistantMessageList
        clearRequested={false}
        isRegenerating={false}
        isSending={false}
        latestAssistantMessageId={proseToolMessage.id}
        loadStatus="loaded"
        messages={[proseToolMessage]}
        onClearCancel={() => undefined}
        onClearConfirm={() => undefined}
        onRegenerate={() => undefined}
        requestPending={false}
      />,
    );

    expect(screen.getByText('Хорошо, отвечаю от лица персонажа.')).toBeInTheDocument();
    expect(screen.getByText('Уточнить старт сцены.')).toBeInTheDocument();
    expect(screen.getByText('Предложены правки.')).toBeInTheDocument();
    // Сырой JSON tool-call в текст не просочился.
    expect(screen.queryByText(/scene\.propose_patch/u)).not.toBeInTheDocument();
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

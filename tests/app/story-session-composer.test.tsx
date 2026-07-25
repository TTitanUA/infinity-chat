import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StorySessionComposer } from '@features/story/session/StorySessionComposer';
import type { ScenePlayerRoleDraft } from '@features/story/session/story-scene-player-role';

const storySessionScreenCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/story/StorySessionScreen.module.css'),
  'utf8',
);

function playerRole(overrides: Partial<ScenePlayerRoleDraft> = {}): ScenePlayerRoleDraft {
  return {
    playerRoleEntityId: 'anna',
    playerRoleInstructions: 'Игрок решает, что Анна делает открыто.',
    playerRoleLabel: 'Анна',
    playerRoleMode: 'character',
    ...overrides,
  };
}

describe('StorySessionComposer', () => {
  it('renders role-aware input and emits draft and submit callbacks', () => {
    const onDraftChange = vi.fn();
    const onSubmit = vi.fn();

    render(
      <StorySessionComposer
        draft="Я спрашиваю, почему Анна не спит."
        errorMessage={null}
        isReadOnly={false}
        isSending={false}
        onDraftChange={onDraftChange}
        onSubmit={onSubmit}
        playerRole={playerRole()}
      />,
    );

    const input = screen.getByLabelText('Действие игрока');

    expect(input).toHaveAttribute('placeholder', 'Что делает Анна?');

    fireEvent.change(input, {
      target: { value: 'Я ставлю чашку на стол.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить действие' }));
    fireEvent.keyDown(input, { ctrlKey: true, key: 'Enter' });

    expect(onDraftChange).toHaveBeenCalledWith('Я ставлю чашку на стол.');
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('keeps the scene composer surface full-width with actions aligned inside it', () => {
    render(
      <StorySessionComposer
        draft=""
        errorMessage={null}
        isReadOnly={false}
        isSending={false}
        onDraftChange={() => undefined}
        onSubmit={() => undefined}
        playerRole={playerRole()}
      />,
    );

    const input = screen.getByLabelText('Действие игрока');
    const surface = input.parentElement;

    expect(surface?.className).toContain('composerSurface');
    expect(input.className).not.toContain('composerSurface');
    // Класс выравнивания actions живёт на слоте trailingActions (обёртке кнопок), не на самой кнопке.
    expect(
      screen.getByRole('button', { name: 'Отправить действие' }).parentElement?.className,
    ).toContain('composerActions');
    expect(storySessionScreenCss).toMatch(
      /\.composerSurface\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*auto;/s,
    );
  });

  it('swaps Send for a Stop button while a turn streams and emits cancel', () => {
    const onCancel = vi.fn();

    render(
      <StorySessionComposer
        draft="Я делаю шаг вперед."
        errorMessage={null}
        isReadOnly={false}
        isSending
        onCancel={onCancel}
        onDraftChange={() => undefined}
        onSubmit={() => undefined}
        playerRole={playerRole()}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Отправить действие' })).not.toBeInTheDocument();
    const stop = screen.getByRole('button', { name: 'Остановить генерацию' });
    fireEvent.click(stop);

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows the background-extraction status (no Stop) during the finalizing phase', () => {
    render(
      <StorySessionComposer
        draft=""
        errorMessage={null}
        isFinalizing
        isReadOnly={false}
        isSending
        onCancel={() => undefined}
        onDraftChange={() => undefined}
        onSubmit={() => undefined}
        playerRole={playerRole()}
      />,
    );

    expect(screen.getByText('Обновляю состояние сцены…')).toBeInTheDocument();
    // Проза уже дописана — «Стоп» не предлагаем (ход дожимается), и «Отправить» не активируем.
    expect(screen.queryByRole('button', { name: 'Остановить генерацию' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Отправить действие' })).not.toBeInTheDocument();
  });

  it('B4/А1: renders the «переждать» action when the scene has NPC actors and emits advance', () => {
    const onAdvanceScene = vi.fn();

    render(
      <StorySessionComposer
        canAdvanceScene
        draft=""
        errorMessage={null}
        isReadOnly={false}
        isSending={false}
        onAdvanceScene={onAdvanceScene}
        onDraftChange={() => undefined}
        onSubmit={() => undefined}
        playerRole={playerRole()}
      />,
    );

    const advanceButton = screen.getByRole('button', {
      name: 'Переждать — сцена движется сама (НПС действуют по своей повестке)',
    });
    fireEvent.click(advanceButton);

    expect(onAdvanceScene).toHaveBeenCalledTimes(1);
    // Отправка рядом остаётся доступной (у сцены есть и игрок, и НПС).
    expect(screen.getByRole('button', { name: 'Отправить действие' })).toBeInTheDocument();
  });

  it('B4/А3: highlights «переждать» with the boiling-NPC hint label and accent class', () => {
    render(
      <StorySessionComposer
        advanceHintLabel="Дорн"
        canAdvanceScene
        draft=""
        errorMessage={null}
        isReadOnly={false}
        isSending={false}
        onAdvanceScene={() => undefined}
        onDraftChange={() => undefined}
        onSubmit={() => undefined}
        playerRole={playerRole()}
      />,
    );

    const hinted = screen.getByRole('button', {
      name: '«Дорн» рвётся высказаться — переждать (сцена движется сама)',
    });
    expect(hinted).toBeInTheDocument();
    expect(hinted.className).toContain('advanceHinted');
    // Без подсказки лейбл — обычный (проверяется в соседних тестах), а accent-класс не навешивается.
  });

  it('B4/А1: hides «переждать» when the scene has no NPC actors (canAdvanceScene=false)', () => {
    render(
      <StorySessionComposer
        canAdvanceScene={false}
        draft=""
        errorMessage={null}
        isReadOnly={false}
        isSending={false}
        onAdvanceScene={() => undefined}
        onDraftChange={() => undefined}
        onSubmit={() => undefined}
        playerRole={playerRole()}
      />,
    );

    expect(
      screen.queryByRole('button', {
        name: 'Переждать — сцена движется сама (НПС действуют по своей повестке)',
      }),
    ).not.toBeInTheDocument();
  });

  it('B4/А1: shows the ambient status and hides both actions while the scene advances', () => {
    render(
      <StorySessionComposer
        canAdvanceScene
        draft=""
        errorMessage={null}
        isAdvancing
        isReadOnly={false}
        isSending={false}
        onAdvanceScene={() => undefined}
        onDraftChange={() => undefined}
        onSubmit={() => undefined}
        playerRole={playerRole()}
      />,
    );

    expect(screen.getByText('Сцена движется сама…')).toBeInTheDocument();
    // Пока ambient-ход идёт — ни «переждать», ни «отправить», и поле заблокировано.
    expect(
      screen.queryByRole('button', {
        name: 'Переждать — сцена движется сама (НПС действуют по своей повестке)',
      }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Отправить действие' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Действие игрока')).toBeDisabled();
  });

  it('disables the composer and shows the gathering banner with a link to the completion screen while isCompleting', () => {
    const onOpenCompletionReview = vi.fn();

    render(
      <StorySessionComposer
        draft=""
        errorMessage={null}
        isCompleting
        isReadOnly={false}
        isSending={false}
        onDraftChange={() => undefined}
        onOpenCompletionReview={onOpenCompletionReview}
        onSubmit={() => undefined}
        playerRole={playerRole()}
      />,
    );

    expect(screen.getByText('Идёт сбор итогов сцены')).toBeInTheDocument();
    expect(screen.getByLabelText('Действие игрока')).toHaveAttribute(
      'placeholder',
      'Идёт сбор итогов сцены',
    );
    expect(screen.getByLabelText('Действие игрока')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Отправить действие' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Открыть экран завершения' }));
    expect(onOpenCompletionReview).toHaveBeenCalledTimes(1);
  });

  it('opens the @-mention menu and inserts a character name via keyboard and click', () => {
    const onDraftChange = vi.fn();
    const { rerender } = render(
      <StorySessionComposer
        draft=""
        errorMessage={null}
        isReadOnly={false}
        isSending={false}
        mentionNames={['Сайра', 'Морвейн', 'Элидас']}
        onDraftChange={onDraftChange}
        onSubmit={() => undefined}
        playerRole={playerRole()}
      />,
    );

    const input = screen.getByLabelText('Действие игрока') as HTMLTextAreaElement;

    // Печатаем «@С» с кареткой в конце — меню фильтрует имена по префиксу.
    fireEvent.change(input, { target: { value: 'Я вижу @С', selectionStart: 9 } });
    rerender(
      <StorySessionComposer
        draft="Я вижу @С"
        errorMessage={null}
        isReadOnly={false}
        isSending={false}
        mentionNames={['Сайра', 'Морвейн', 'Элидас']}
        onDraftChange={onDraftChange}
        onSubmit={() => undefined}
        playerRole={playerRole()}
      />,
    );

    expect(screen.getByRole('option', { name: 'Сайра' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Морвейн' })).not.toBeInTheDocument();

    // Enter подставляет активный вариант, заменяя «@С» именем плюс пробел.
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onDraftChange).toHaveBeenLastCalledWith('Я вижу Сайра ');

    // Меню также закрывается выбором мышью.
    fireEvent.change(input, { target: { value: '@мор', selectionStart: 4 } });
    rerender(
      <StorySessionComposer
        draft="@мор"
        errorMessage={null}
        isReadOnly={false}
        isSending={false}
        mentionNames={['Сайра', 'Морвейн', 'Элидас']}
        onDraftChange={onDraftChange}
        onSubmit={() => undefined}
        playerRole={playerRole()}
      />,
    );
    fireEvent.click(screen.getByRole('option', { name: 'Морвейн' }));
    expect(onDraftChange).toHaveBeenLastCalledWith('Морвейн ');
  });

  it('does not render the mention menu without character names', () => {
    render(
      <StorySessionComposer
        draft="@С"
        errorMessage={null}
        isReadOnly={false}
        isSending={false}
        onDraftChange={() => undefined}
        onSubmit={() => undefined}
        playerRole={playerRole()}
      />,
    );

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('disables sending blank, pending, and read-only actions while showing runtime errors', () => {
    const onDraftChange = vi.fn();
    const onSubmit = vi.fn();
    const { rerender } = render(
      <StorySessionComposer
        draft="   "
        errorMessage="Не удалось отправить действие."
        isReadOnly={false}
        isSending={false}
        onDraftChange={onDraftChange}
        onSubmit={onSubmit}
        playerRole={playerRole({ playerRoleMode: 'director' })}
      />,
    );

    expect(screen.getByText('Не удалось отправить действие.')).toBeInTheDocument();
    expect(screen.getByLabelText('Действие игрока')).toHaveAttribute(
      'placeholder',
      'Как направить сцену?',
    );
    expect(screen.getByRole('button', { name: 'Отправить действие' })).toBeDisabled();

    rerender(
      <StorySessionComposer
        draft="Я делаю шаг вперед."
        errorMessage={null}
        isReadOnly={false}
        isSending={true}
        onDraftChange={onDraftChange}
        onSubmit={onSubmit}
        playerRole={playerRole()}
      />,
    );

    expect(screen.getByLabelText('Действие игрока')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Отправить действие' })).toBeDisabled();

    rerender(
      <StorySessionComposer
        draft="Я делаю шаг вперед."
        errorMessage={null}
        isReadOnly={true}
        isSending={false}
        onDraftChange={onDraftChange}
        onSubmit={onSubmit}
        playerRole={playerRole()}
      />,
    );

    expect(screen.getByLabelText('Действие игрока')).toHaveAttribute(
      'placeholder',
      'Сцена завершена',
    );
    expect(screen.getByLabelText('Действие игрока')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Отправить действие' })).toBeDisabled();
  });
});

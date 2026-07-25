import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StorySessionResetSceneDialog } from '@features/story/session/StorySessionResetSceneDialog';

// Confirm-модалка отката живой сцены к подготовке (00plans/story-scene-reset-redesign-plan.md):
// презентационный компонент — RPC и чистка кэшей живут в контейнере (StorySessionScreen),
// сюда приходят только колбэки, статус выполнения и ошибка.
describe('StorySessionResetSceneDialog', () => {
  it('renders the confirmation copy and emits confirm/cancel callbacks', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    render(
      <StorySessionResetSceneDialog
        error={null}
        isResetting={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Откатить сцену к подготовке?' });
    // Текст перечисляет удаляемое и предупреждает, что подготовку придётся заново подтвердить.
    expect(dialog).toHaveTextContent(
      'Все ходы сцены будут удалены: сообщения, память сцены, сводки, состояние и применённая по ходам психика.',
    );
    expect(dialog).toHaveTextContent('Подготовка сцены сохранится, но её нужно будет заново подтвердить.');
    expect(dialog).toHaveTextContent('Действие необратимо.');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Откатить' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    // Крестик в шапке — тоже отмена.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Закрыть' }));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('disables both actions and switches the confirm label while resetting', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    render(
      <StorySessionResetSceneDialog
        error={null}
        isResetting
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Откатить сцену к подготовке?' });
    expect(within(dialog).queryByRole('button', { name: 'Откатить' })).not.toBeInTheDocument();

    const confirmButton = within(dialog).getByRole('button', { name: 'Откатываю...' });
    const cancelButton = within(dialog).getByRole('button', { name: 'Отмена' });
    expect(confirmButton).toBeDisabled();
    expect(cancelButton).toBeDisabled();

    fireEvent.click(confirmButton);
    fireEvent.click(cancelButton);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('renders the RPC error as an alert inside the dialog', () => {
    render(
      <StorySessionResetSceneDialog
        error="Идёт сбор итогов — завершите или отмените его на экране завершения."
        isResetting={false}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Откатить сцену к подготовке?' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Идёт сбор итогов — завершите или отмените его на экране завершения.',
    );
  });
});

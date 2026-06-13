import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StorySceneCheckpointDialog } from '@features/story/StorySceneCheckpointDialog';
import { sceneCheckpoint } from './story-session-screen-test-utils';

describe('StorySceneCheckpointDialog', () => {
  it('edits, approves, excludes and regenerates checkpoint summaries', () => {
    const onApprove = vi.fn();
    const onClose = vi.fn();
    const onExclude = vi.fn();
    const onRegenerate = vi.fn();
    const onUpdate = vi.fn();

    render(
      <StorySceneCheckpointDialog
        checkpoints={[sceneCheckpoint()]}
        error={null}
        isLoading={false}
        isRefreshing={false}
        onApprove={onApprove}
        onClose={onClose}
        onExclude={onExclude}
        onRegenerate={onRegenerate}
        onUpdate={onUpdate}
        reviewError={null}
        reviewPendingAction={null}
        reviewPendingCheckpointId={null}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Сводки сцены' });
    expect(within(dialog).getByText('Ходы 1-2')).toBeInTheDocument();
    expect(within(dialog).getByText('Ожидает')).toBeInTheDocument();

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Текст сводки Ходы 1-2' }), {
      target: { value: 'Исправленная сводка сцены.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Принять' }));
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Указания для перегенерации Ходы 1-2' }),
      {
        target: { value: 'Сделай меньше пересказа.' },
      },
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Перегенерировать' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Исключить' }));

    expect(onUpdate).toHaveBeenCalledWith('checkpoint-1', 'Исправленная сводка сцены.');
    expect(onApprove).toHaveBeenCalledWith('checkpoint-1');
    expect(onRegenerate).toHaveBeenCalledWith('checkpoint-1', 'Сделай меньше пересказа.');
    expect(onExclude).toHaveBeenCalledWith('checkpoint-1');
  });
});

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StoryDraftAssistantQuickActions } from '@features/story/StoryDraftAssistantQuickActions';
import {
  draftQuickActions,
  type DraftQuickAction,
} from '@features/story/story-draft-assistant-quick-actions-model';

describe('story draft assistant quick actions', () => {
  it('defines the expected draft quick-action contracts', () => {
    expect(draftQuickActions.map((action) => action.id)).toEqual([
      'proofread',
      'continuity',
      'stray-elements',
      'extractability',
    ]);
    expect(draftQuickActions.map((action) => action.kind)).toEqual([
      'patch',
      'patch',
      'patch',
      'report',
    ]);
    expect(draftQuickActions.find((action) => action.id === 'proofread')?.content).toContain(
      'Исправь орфографию',
    );
    expect(
      draftQuickActions.find((action) => action.id === 'continuity')?.routeInstruction,
    ).toContain('очевидные внутренние нестыковки');
    expect(
      draftQuickActions.find((action) => action.id === 'extractability')?.routeInstruction,
    ).toBeUndefined();
  });

  it('renders quick-action buttons and forwards the selected action', () => {
    const onRun = vi.fn<[DraftQuickAction], void>();

    render(<StoryDraftAssistantQuickActions disabled={false} onRun={onRun} />);

    const quickActions = screen.getByRole('region', { name: 'Быстрые проверки черновика' });

    expect(within(quickActions).getByText('Быстрые проверки')).toBeInTheDocument();
    expect(within(quickActions).getByRole('button', { name: 'Орфография' })).toBeEnabled();
    expect(within(quickActions).getByRole('button', { name: 'Нестыковки' })).toBeEnabled();
    expect(within(quickActions).getByRole('button', { name: 'Лишние элементы' })).toBeEnabled();
    expect(within(quickActions).getByRole('button', { name: 'Извлекаемость' })).toBeEnabled();

    fireEvent.click(within(quickActions).getByRole('button', { name: 'Орфография' }));

    expect(onRun).toHaveBeenCalledTimes(1);
    expect(onRun.mock.calls[0]?.[0]).toMatchObject({
      id: 'proofread',
      kind: 'patch',
      label: 'Орфография',
    });
  });

  it('disables every quick-action button when the assistant is busy', () => {
    render(<StoryDraftAssistantQuickActions disabled onRun={() => undefined} />);

    const quickActions = screen.getByRole('region', { name: 'Быстрые проверки черновика' });

    draftQuickActions.forEach((action) => {
      expect(within(quickActions).getByRole('button', { name: action.label })).toBeDisabled();
    });
  });
});

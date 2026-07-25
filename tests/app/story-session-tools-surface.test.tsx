import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  StorySessionToolsSurface,
  type StorySessionToolsSurfaceProps,
} from '@features/story/session/StorySessionToolsSurface';

function activeProps(
  overrides: Partial<StorySessionToolsSurfaceProps> = {},
): StorySessionToolsSurfaceProps {
  return {
    canCompleteScene: true,
    completionActionDisabled: false,
    completionReviewAvailable: false,
    contextActionDisabled: false,
    contextActionLabel: 'Контекст сцены: 12%',
    isDirectionActionDisabled: false,
    isModelActionDisabled: false,
    isResetSceneActionDisabled: false,
    isRoleActionDisabled: false,
    modelActionLabel: 'Модель A',
    onCompleteScene: vi.fn(),
    onContextOpen: vi.fn(),
    onDirectionOpen: vi.fn(),
    onModelOpen: vi.fn(),
    onOpenCodex: vi.fn(),
    onOpenCompletionReview: vi.fn(),
    onResetSceneOpen: vi.fn(),
    onRoleOpen: vi.fn(),
    onSceneCheckpointsOpen: vi.fn(),
    onSubjectiveProposalInboxOpen: vi.fn(),
    pendingCompletionReviewAvailable: false,
    sceneCheckpointActionLabel: 'Сводки сцены: 1',
    sceneCheckpointReviewCount: 1,
    pendingSubjectiveProposalActionLabel: 'Ревью психики: 2',
    pendingSubjectiveProposalCount: 2,
    playerRoleLabel: 'Анна',
    sceneDirectionLabel: 'не задан',
    ...overrides,
  };
}

describe('StorySessionToolsSurface', () => {
  it('renders active scene tools and emits callbacks', () => {
    const onCompleteScene = vi.fn();
    const onContextOpen = vi.fn();
    const onModelOpen = vi.fn();
    const onOpenCodex = vi.fn();
    const onOpenCompletionReview = vi.fn();
    const onRoleOpen = vi.fn();
    const onSceneCheckpointsOpen = vi.fn();
    const onSubjectiveProposalInboxOpen = vi.fn();

    render(
      <StorySessionToolsSurface
        {...activeProps({
          onCompleteScene,
          onContextOpen,
          onModelOpen,
          onOpenCodex,
          onOpenCompletionReview,
          onRoleOpen,
          onSceneCheckpointsOpen,
          onSubjectiveProposalInboxOpen,
        })}
      />,
    );

    const toolbar = screen.getByRole('toolbar', { name: 'Инструменты сцены' });

    expect(
      within(toolbar).getByRole('button', { name: 'Контекст сцены: 12%' }),
    ).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'Роль: Анна' })).toBeInTheDocument();
    expect(
      within(toolbar).getByRole('button', { name: 'Модель проекта: Модель A' }),
    ).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'Открыть кодекс' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'Сводки сцены: 1' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'Ревью психики: 2' })).toBeInTheDocument();
    expect(within(toolbar).getByText('1')).toBeInTheDocument();
    expect(within(toolbar).getByText('2')).toBeInTheDocument();

    fireEvent.click(within(toolbar).getByRole('button', { name: 'Контекст сцены: 12%' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Роль: Анна' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Модель проекта: Модель A' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Открыть кодекс' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Сводки сцены: 1' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Ревью психики: 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Завершить сцену' }));

    expect(onContextOpen).toHaveBeenCalledTimes(1);
    expect(onRoleOpen).toHaveBeenCalledTimes(1);
    expect(onModelOpen).toHaveBeenCalledTimes(1);
    expect(onOpenCodex).toHaveBeenCalledTimes(1);
    expect(onSceneCheckpointsOpen).toHaveBeenCalledTimes(1);
    expect(onSubjectiveProposalInboxOpen).toHaveBeenCalledTimes(1);
    expect(onCompleteScene).toHaveBeenCalledTimes(1);
    expect(onOpenCompletionReview).not.toHaveBeenCalled();
  });

  it('opens the pending completion review when the review action is enabled', () => {
    const onCompleteScene = vi.fn();
    const onOpenCompletionReview = vi.fn();

    render(
      <StorySessionToolsSurface
        {...activeProps({
          canCompleteScene: false,
          onCompleteScene,
          onOpenCompletionReview,
          pendingCompletionReviewAvailable: true,
        })}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Открыть завершение' }));

    expect(onOpenCompletionReview).toHaveBeenCalledTimes(1);
    expect(onCompleteScene).not.toHaveBeenCalled();
  });

  it('opens the applied completion summary on a finished scene', () => {
    const onCompleteScene = vi.fn();
    const onOpenCompletionReview = vi.fn();

    render(
      <StorySessionToolsSurface
        {...activeProps({
          canCompleteScene: false,
          completionReviewAvailable: true,
          onCompleteScene,
          onOpenCompletionReview,
          pendingCompletionReviewAvailable: false,
        })}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Открыть завершение' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Итог сцены' }));

    expect(onOpenCompletionReview).toHaveBeenCalledTimes(1);
    expect(onCompleteScene).not.toHaveBeenCalled();
  });

  // Откат сцены к подготовке (00plans/story-scene-reset-redesign-plan.md): кнопка в тулбаре
  // открывает confirm-модалку контейнера; дизейбл-гейт (read-only/сбор итогов/ход в полёте/
  // откат в полёте) вычисляется контейнером и приходит одним флагом.
  it('opens the reset-scene dialog from the toolbar action', () => {
    const onResetSceneOpen = vi.fn();

    render(<StorySessionToolsSurface {...activeProps({ onResetSceneOpen })} />);

    const toolbar = screen.getByRole('toolbar', { name: 'Инструменты сцены' });
    const resetButton = within(toolbar).getByRole('button', {
      name: 'Откатить сцену к подготовке',
    });
    expect(resetButton).toBeEnabled();

    fireEvent.click(resetButton);

    expect(onResetSceneOpen).toHaveBeenCalledTimes(1);
  });

  it('disables the reset-scene action when the container gate is closed', () => {
    const onResetSceneOpen = vi.fn();

    render(
      <StorySessionToolsSurface
        {...activeProps({ isResetSceneActionDisabled: true, onResetSceneOpen })}
      />,
    );

    const resetButton = screen.getByRole('button', { name: 'Откатить сцену к подготовке' });
    expect(resetButton).toBeDisabled();

    fireEvent.click(resetButton);

    expect(onResetSceneOpen).not.toHaveBeenCalled();
  });

  it('renders pending review state and honors disabled controls', () => {
    render(
      <StorySessionToolsSurface
        {...activeProps({
          canCompleteScene: false,
          completionActionDisabled: true,
          contextActionDisabled: true,
          isRoleActionDisabled: true,
          pendingCompletionReviewAvailable: true,
          pendingSubjectiveProposalActionLabel: 'Ревью психики: 0',
          pendingSubjectiveProposalCount: 0,
        })}
      />,
    );

    expect(screen.getByRole('button', { name: 'Контекст сцены: 12%' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Роль: Анна' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Открыть завершение' })).toBeDisabled();
  });
});

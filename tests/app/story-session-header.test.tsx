import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StorySessionHeader } from '@features/story/session/StorySessionHeader';
import type { SceneLengthSignals } from '@features/story/story-session-model';

function lengthSignals(overrides: Partial<SceneLengthSignals> = {}): SceneLengthSignals {
  return {
    assistantCharCount: 120,
    assistantWordCount: 18,
    durationMinutes: 5,
    stateDeltaCount: 2,
    status: 'watch',
    targetUnit: 'turns',
    targetValue: 4,
    userTurnCount: 3,
    ...overrides,
  };
}

describe('StorySessionHeader', () => {
  it('renders active scene actions and emits callbacks', () => {
    const onCompleteScene = vi.fn();
    const onContextOpen = vi.fn();
    const onOpenCodex = vi.fn();
    const onOpenCompletionReview = vi.fn();
    const onRoleOpen = vi.fn();
    const onSubjectiveProposalInboxOpen = vi.fn();

    render(
      <StorySessionHeader
        canCompleteScene
        completionActionDisabled={false}
        completionReviewAvailable={false}
        contextActionDisabled={false}
        contextActionLabel="Контекст сцены: 12%"
        isDirectionActionDisabled={false}
        isModelActionDisabled={false}
        isResetSceneActionDisabled={false}
        isRoleActionDisabled={false}
        lengthSignals={lengthSignals()}
        modelActionLabel="Модель A"
        onCompleteScene={onCompleteScene}
        onContextOpen={onContextOpen}
        onDirectionOpen={vi.fn()}
        onModelOpen={vi.fn()}
        onOpenCodex={onOpenCodex}
        onOpenCompletionReview={onOpenCompletionReview}
        onResetSceneOpen={vi.fn()}
        onRoleOpen={onRoleOpen}
        onSubjectiveProposalInboxOpen={onSubjectiveProposalInboxOpen}
        pendingCompletionReviewAvailable={false}
        pendingSubjectiveProposalActionLabel="Ревью психики: 2"
        pendingSubjectiveProposalCount={2}
        playerRoleLabel="Анна"
        sceneDirectionLabel="не задан"
        sessionPhase="playing"
        title="Утро на кухне"
      />,
    );

    expect(screen.getByRole('heading', { name: 'Утро на кухне' })).toBeInTheDocument();
    expect(screen.getByText('Сцена активна')).toBeInTheDocument();
    const titleBlock = screen.getByTestId('story-session-title-block');

    expect(within(titleBlock).getByText('Близко к цели')).toBeInTheDocument();
    expect(within(titleBlock).getByText('Ходов: 3')).toBeInTheDocument();
    const toolbar = screen.getByRole('toolbar', { name: 'Инструменты сцены' });

    expect(within(toolbar).queryByText('Контекст сцены: 12%')).not.toBeInTheDocument();

    fireEvent.click(within(toolbar).getByRole('button', { name: 'Контекст сцены: 12%' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Роль: Анна' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Открыть кодекс' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Ревью психики: 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Завершить сцену' }));

    expect(onContextOpen).toHaveBeenCalledTimes(1);
    expect(onRoleOpen).toHaveBeenCalledTimes(1);
    expect(onOpenCodex).toHaveBeenCalledTimes(1);
    expect(onSubjectiveProposalInboxOpen).toHaveBeenCalledTimes(1);
    expect(onCompleteScene).toHaveBeenCalledTimes(1);
    expect(onOpenCompletionReview).not.toHaveBeenCalled();
  });

  it('renders completed pending-review actions and honors disabled controls', () => {
    const onCompleteScene = vi.fn();
    const onContextOpen = vi.fn();
    const onOpenCodex = vi.fn();
    const onOpenCompletionReview = vi.fn();
    const onRoleOpen = vi.fn();
    const onSubjectiveProposalInboxOpen = vi.fn();

    render(
      <StorySessionHeader
        canCompleteScene={false}
        completionActionDisabled
        completionReviewAvailable={false}
        contextActionDisabled
        contextActionLabel="Контекст сцены: загрузка"
        isDirectionActionDisabled
        isModelActionDisabled
        isResetSceneActionDisabled
        isRoleActionDisabled
        lengthSignals={lengthSignals({ status: 'wrap' })}
        modelActionLabel="Модель A"
        onCompleteScene={onCompleteScene}
        onContextOpen={onContextOpen}
        onDirectionOpen={vi.fn()}
        onModelOpen={vi.fn()}
        onOpenCodex={onOpenCodex}
        onOpenCompletionReview={onOpenCompletionReview}
        onResetSceneOpen={vi.fn()}
        onRoleOpen={onRoleOpen}
        onSubjectiveProposalInboxOpen={onSubjectiveProposalInboxOpen}
        pendingCompletionReviewAvailable
        pendingSubjectiveProposalActionLabel="Ревью психики: 0"
        pendingSubjectiveProposalCount={0}
        playerRoleLabel="Наблюдатель"
        sceneDirectionLabel="не задан"
        sessionPhase="completed"
        title="Финал"
      />,
    );

    expect(screen.getByText('Сцена завершена')).toBeInTheDocument();
    expect(screen.getByText('Можно завершать')).toBeInTheDocument();
    const toolbar = screen.getByRole('toolbar', { name: 'Инструменты сцены' });

    expect(
      within(toolbar).getByRole('button', { name: 'Контекст сцены: загрузка' }),
    ).toBeDisabled();
    expect(within(toolbar).getByRole('button', { name: 'Роль: Наблюдатель' })).toBeDisabled();
    expect(within(toolbar).getByRole('button', { name: 'Открыть завершение' })).toBeDisabled();

    fireEvent.click(within(toolbar).getByRole('button', { name: 'Контекст сцены: загрузка' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Роль: Наблюдатель' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Открыть завершение' }));

    expect(onContextOpen).not.toHaveBeenCalled();
    expect(onRoleOpen).not.toHaveBeenCalled();
    expect(onOpenCompletionReview).not.toHaveBeenCalled();
  });

  it('shows the completing-phase subtitle and hides the completion action (00plans/story-completion-gathering-plan.md)', () => {
    render(
      <StorySessionHeader
        canCompleteScene={false}
        completionActionDisabled={false}
        completionReviewAvailable={false}
        contextActionDisabled={false}
        contextActionLabel="Контекст сцены: 12%"
        isDirectionActionDisabled={false}
        isModelActionDisabled={false}
        isResetSceneActionDisabled={false}
        isRoleActionDisabled={false}
        lengthSignals={lengthSignals()}
        modelActionLabel="Модель A"
        onCompleteScene={vi.fn()}
        onContextOpen={vi.fn()}
        onDirectionOpen={vi.fn()}
        onModelOpen={vi.fn()}
        onOpenCodex={vi.fn()}
        onOpenCompletionReview={vi.fn()}
        onResetSceneOpen={vi.fn()}
        onRoleOpen={vi.fn()}
        onSubjectiveProposalInboxOpen={vi.fn()}
        pendingCompletionReviewAvailable={false}
        pendingSubjectiveProposalActionLabel="Ревью психики: 0"
        pendingSubjectiveProposalCount={0}
        playerRoleLabel="Анна"
        sceneDirectionLabel="не задан"
        sessionPhase="completing"
        title="Утро на кухне"
      />,
    );

    expect(screen.getByText('Идёт сбор итогов')).toBeInTheDocument();
    // Пока сбор идёт, нет ни «Завершить сцену», ни «Открыть завершение»/«Итог сцены» — единственный
    // путь на экран завершения во время сбора — баннер в композере (StorySessionComposer).
    expect(screen.queryByRole('button', { name: 'Завершить сцену' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Открыть завершение' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Итог сцены' })).not.toBeInTheDocument();
  });
});

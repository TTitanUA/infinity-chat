import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createInfinityQueryClient } from '@app/query';
import { StorySceneCompletionReviewScreen } from '@features/story';
import {
  completionReview,
  setupStorySessionScreenTestBridge,
} from './story-session-screen-test-utils';

describe('StorySceneCompletionReviewScreen', () => {
  beforeEach(() => {
    setupStorySessionScreenTestBridge();
  });

  it('loads the completion review on a separate page and applies one group at a time', async () => {
    const onApplied = vi.fn();

    renderCompletionReviewScreen({ onApplied });

    expect(
      await screen.findByRole('heading', { name: 'Завершение сцены' }),
    ).toBeInTheDocument();
    expect(window.infinity.storyScenes.getCompletionReview).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'scene-1',
    });
    expect(await screen.findByText('Память проекта')).toBeInTheDocument();
    expect(screen.getByText('Владелец: проект')).toBeInTheDocument();
    expect(screen.getByText('Тип: состояние проекта')).toBeInTheDocument();
    expect(screen.getByText('Источник: память сцены')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Текст памяти: Анна доверяет герою/u), {
      target: { value: 'Анна доверяет герою записку.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Применить память' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReviewStep).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        step: 'memory-promotions',
        memoryPromotions: [
          expect.objectContaining({
            id: 'memory-proposal-1',
            content: 'Анна доверяет герою записку.',
            decision: 'approved',
          }),
        ],
      });
    });
    expect(window.infinity.storyScenes.applyCompletionReview).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
    expect(await screen.findByText('Память применена')).toBeInTheDocument();
  });

  it('finalizes only after approved groups are already applied', async () => {
    const baseReview = completionReview();

    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReview({
        sceneSummary: {
          ...baseReview.sceneSummary,
          appliedStoryEventId: 'event-scene-summary-1',
        },
        memoryPromotions: [
          {
            ...baseReview.memoryPromotions[0],
            appliedMemoryItemId: 'memory-created-1',
          },
        ],
        canonEvents: [
          {
            ...baseReview.canonEvents[0],
            appliedStoryEventId: 'event-canon-1',
          },
        ],
        applied: {
          memoryItemIds: ['memory-created-1'],
          storyEventIds: ['event-scene-summary-1', 'event-canon-1'],
        },
      }),
    );
    const onApplied = vi.fn();

    renderCompletionReviewScreen({ onApplied });

    const finalizeButton = await screen.findByRole('button', {
      name: 'Завершить применение',
    });

    fireEvent.click(finalizeButton);

    await waitFor(() => {
      expect(window.infinity.storyScenes.finalizeCompletionReview).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
      });
    });
    expect(onApplied).toHaveBeenCalledTimes(1);
  });

  it('allows rejecting the scene summary from the completion review page', async () => {
    renderCompletionReviewScreen();

    await screen.findByDisplayValue('Анна и герой договорились поговорить позже.');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Утвердить итог сцены' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить итог' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReviewStep).toHaveBeenCalledWith(
        expect.objectContaining({
          step: 'scene-summary',
          sceneSummary: {
            text: 'Анна и герой договорились поговорить позже.',
            decision: 'rejected',
          },
        }),
      );
    });
  });

  it('shows an empty state when there is no pending completion review', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValueOnce(null);

    renderCompletionReviewScreen();

    expect(await screen.findByText('Нет ожидающего завершения сцены.')).toBeInTheDocument();
  });
});

function renderCompletionReviewScreen({
  onApplied = vi.fn(),
  onBackToSession = vi.fn(),
}: {
  readonly onApplied?: () => void;
  readonly onBackToSession?: () => void;
} = {}): ReturnType<typeof render> {
  const queryClient = createInfinityQueryClient();

  if (!vi.mocked(window.infinity.storyScenes.getCompletionReview).getMockImplementation()) {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReview(),
    );
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <StorySceneCompletionReviewScreen
        onApplied={onApplied}
        onBackToSession={onBackToSession}
        projectId="project-1"
        sessionId="scene-1"
      />
    </QueryClientProvider>,
  );
}

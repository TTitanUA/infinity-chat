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

  it('loads the completion review on a separate page and applies edited approved proposals', async () => {
    const onApplied = vi.fn();

    renderCompletionReviewScreen({ onApplied });

    expect(
      await screen.findByRole('heading', { name: 'Завершение сцены' }),
    ).toBeInTheDocument();
    expect(window.infinity.storyScenes.getCompletionReview).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'scene-1',
    });

    fireEvent.change(await screen.findByLabelText('Итог сцены'), {
      target: { value: 'Анна решила доверить герою записку.' },
    });
    fireEvent.change(screen.getByLabelText(/Текст памяти: Анна доверяет герою/u), {
      target: { value: 'Анна доверяет герою записку.' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Канон: Анна оставила/u }));
    fireEvent.click(screen.getByRole('button', { name: 'Утвердить выбранное и завершить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReview).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        sceneSummary: {
          text: 'Анна решила доверить герою записку.',
          decision: 'approved',
        },
        memoryPromotions: [
          expect.objectContaining({
            id: 'memory-proposal-1',
            content: 'Анна доверяет герою записку.',
            decision: 'approved',
          }),
        ],
        canonEvents: [
          expect.objectContaining({
            id: 'canon-proposal-1',
            decision: 'rejected',
          }),
        ],
        patchNotes: [],
      });
    });
    expect(onApplied).toHaveBeenCalledTimes(1);
  });

  it('allows rejecting the scene summary from the completion review page', async () => {
    renderCompletionReviewScreen();

    await screen.findByDisplayValue('Анна и герой договорились поговорить позже.');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Утвердить итог сцены' }));
    fireEvent.click(screen.getByRole('button', { name: 'Утвердить выбранное и завершить' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReview).toHaveBeenCalledWith(
        expect.objectContaining({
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

  vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(completionReview());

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

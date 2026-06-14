import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StorySceneCompletionReviewDialog } from '@features/story/StorySceneCompletionReviewDialog';
import type { StoryCompletionReviewPacket } from '@shared/story-completion';

describe('StorySceneCompletionReviewDialog', () => {
  it('groups completion proposals as canon decisions and preserves rejected items on apply', () => {
    const onApply = vi.fn();

    render(
      <StorySceneCompletionReviewDialog
        error={null}
        isApplying={false}
        onApply={onApply}
        onClose={vi.fn()}
        review={completionReview()}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Завершение сцены' });

    expect(
      within(dialog).getByText('Выберите, что станет каноном для следующих сцен.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Итог сцены: 1/1 выбрано')).toBeInTheDocument();
    expect(within(dialog).getByText('Память: 1/2 выбрано')).toBeInTheDocument();
    expect(within(dialog).getByText('Канон: 1/1 выбрано')).toBeInTheDocument();
    expect(within(dialog).getByText('Patch notes: 0/1 выбрано')).toBeInTheDocument();

    expect(
      within(dialog).getByDisplayValue('Анна не готова доверить вторую записку.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByDisplayValue('Оставить спорный слух в черновиках.'),
    ).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText('Итог сцены'), {
      target: { value: 'Анна решает оставить герою проверяемый след.' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Текст памяти: Анна доверяет герою/u), {
      target: { value: 'Анна доверяет герою проверяемую улику.' },
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Утвердить выбранное и завершить' }),
    );

    expect(onApply).toHaveBeenCalledWith({
      sceneSummary: {
        text: 'Анна решает оставить герою проверяемый след.',
        decision: 'approved',
      },
      memoryPromotions: [
        expect.objectContaining({
          id: 'memory-approved',
          content: 'Анна доверяет герою проверяемую улику.',
          decision: 'approved',
        }),
        expect.objectContaining({
          id: 'memory-rejected',
          content: 'Анна не готова доверить вторую записку.',
          decision: 'rejected',
        }),
      ],
      canonEvents: [
        expect.objectContaining({
          id: 'canon-approved',
          summary: 'Анна оставила герою записку.',
          decision: 'approved',
        }),
      ],
      patchNotes: [
        expect.objectContaining({
          id: 'patch-rejected',
          summary: 'Оставить спорный слух в черновиках.',
          decision: 'rejected',
        }),
      ],
    });
  });

  it('disables review decisions and edits while apply is pending', () => {
    render(
      <StorySceneCompletionReviewDialog
        error={null}
        isApplying={true}
        onApply={vi.fn()}
        onClose={vi.fn()}
        review={completionReview()}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Завершение сцены' });

    for (const checkbox of within(dialog).getAllByRole('checkbox')) {
      expect(checkbox).toBeDisabled();
    }

    for (const textbox of within(dialog).getAllByRole('textbox')) {
      expect(textbox).toBeDisabled();
    }

    expect(
      within(dialog).getByRole('button', { name: 'Утвердить выбранное и завершить' }),
    ).toBeDisabled();
  });
});

function completionReview(): StoryCompletionReviewPacket {
  return {
    version: 1,
    id: 'review-1',
    status: 'pending',
    projectId: 'project-1',
    sessionId: 'scene-1',
    createdAt: '2026-05-25T10:00:00.000Z',
    updatedAt: '2026-05-25T10:00:00.000Z',
    completedAt: '2026-05-25T10:00:00.000Z',
    source: {
      lastMessageId: 'assistant-1',
      stateSnapshotId: 'snapshot-1',
      summaryId: null,
    },
    sceneSummary: {
      text: 'Анна и герой договорились проверить записку позже.',
      decision: 'approved',
    },
    memoryPromotions: [
      {
        id: 'memory-approved',
        source: 'session-memory',
        sourceMemoryItemId: 'memory-session-1',
        content: 'Анна доверяет герою чуть больше.',
        type: 'project-state',
        priority: 1,
        pinned: false,
        confidence: 0.8,
        subject: {
          kind: 'character',
          entityId: 'character-anna',
          label: 'Анна',
          refSlug: 'CH_ANNA_1',
        },
        decision: 'approved',
      },
      {
        id: 'memory-rejected',
        source: 'manual',
        content: 'Анна не готова доверить вторую записку.',
        type: 'note',
        priority: 0,
        pinned: false,
        confidence: null,
        subject: {
          kind: 'world',
          entityId: null,
          label: 'мир',
          refSlug: null,
        },
        decision: 'rejected',
      },
    ],
    canonEvents: [
      {
        id: 'canon-approved',
        sourceEventId: 'event-session-1',
        summary: 'Анна оставила герою записку.',
        storyTime: 'утро',
        sceneKey: 'Утро на кухне',
        entityLinks: [],
        decision: 'approved',
      },
    ],
    patchNotes: [
      {
        id: 'patch-rejected',
        summary: 'Оставить спорный слух в черновиках.',
        decision: 'rejected',
      },
    ],
    applied: {
      memoryItemIds: [],
      storyEventIds: [],
    },
  };
}

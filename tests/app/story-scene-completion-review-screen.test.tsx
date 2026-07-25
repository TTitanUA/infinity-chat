import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createInfinityQueryClient } from '@app/query';
import { StorySceneCompletionReviewScreen } from '@features/story';
import type { IpcRequest } from '@shared/ipc';
import {
  type CompletionReview,
  completionGathering,
  completionReview,
  sceneCheckpoint,
  setupStorySessionScreenTestBridge,
  session,
  timestamp,
} from './story-session-screen-test-utils';

describe('StorySceneCompletionReviewScreen', () => {
  beforeEach(() => {
    setupStorySessionScreenTestBridge();
  });

  /**
   * Sections are tabs now (only the active one is mounted), so tests that assert on a
   * non-default section must switch to its tab first. Tab accessible names are
   * "<title> <approved>/<total>", so match by title prefix.
   */
  async function switchToTab(tabTitle: string): Promise<void> {
    const tablist = await screen.findByRole('tablist', { name: 'Разделы завершения сцены' });
    const tab = within(tablist).getByRole('tab', { name: new RegExp(`^${tabTitle}`, 'u') });

    fireEvent.click(tab);
  }

  /**
   * Memory-reflection subject groups default to collapsed with a lazily rendered body, so
   * tests asserting on item content must expand the group first.
   */
  function expandMemoryGroup(container: HTMLElement, subjectLabel: string): void {
    fireEvent.click(
      within(container).getByRole('button', {
        name: new RegExp(`^От лица: ${subjectLabel}`, 'u'),
      }),
    );
  }

  it('loads the completion review on a separate page and applies one group at a time', async () => {
    const onApplied = vi.fn();

    renderCompletionReviewScreen({ onApplied });

    expect(await screen.findByRole('heading', { name: 'Завершение сцены' })).toBeInTheDocument();
    expect(window.infinity.storyScenes.getCompletionReview).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'scene-1',
    });
    await switchToTab('Память');
    expect(await screen.findByText('Память проекта')).toBeInTheDocument();
    expect(screen.getByText('От лица: Анна')).toBeInTheDocument();
    expect(screen.queryByText('Владелец: проект')).not.toBeInTheDocument();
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

  it('renders an applied completion review read-only without apply controls', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithCodexCandidates({ status: 'applied', appliedAt: timestamp }),
    );

    renderCompletionReviewScreen();

    expect(
      await screen.findByText(
        'Сцена завершена. Это итог и принятые записи — только для просмотра.',
      ),
    ).toBeInTheDocument();

    const readonly = screen.getByRole('region', { name: 'Итог завершённой сцены' });
    expect(within(readonly).getByRole('heading', { name: 'Итог сцены' })).toBeInTheDocument();
    expect(
      within(readonly).getByText('Анна и герой договорились поговорить позже.'),
    ).toBeInTheDocument();
    expect(within(readonly).getByRole('heading', { name: 'Факты канона' })).toBeInTheDocument();
    expect(within(readonly).getByText('Тайник под крыльцом')).toBeInTheDocument();
    expect(within(readonly).getByRole('heading', { name: 'Сюжетные линии' })).toBeInTheDocument();
    expect(within(readonly).getByText('Возвращение долга')).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'Применить память' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Применить факты канона' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Завершить применение' }),
    ).not.toBeInTheDocument();
  });

  it('renders memory reflections as the main memory review section', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithMemoryReflections(),
    );

    renderCompletionReviewScreen();
    await switchToTab('Память');

    const memorySection = await screen.findByRole('region', { name: 'Рефлексия памяти' });

    expect(screen.queryByRole('region', { name: 'Память проекта' })).not.toBeInTheDocument();
    expandMemoryGroup(memorySection, 'Алина');
    expect(within(memorySection).getAllByText('От лица: Алина')).toHaveLength(2);
    expect(within(memorySection).getAllByText('Тема: доверие к Артему')).toHaveLength(2);
    expect(within(memorySection).getByText('Связь: уточнение')).toBeInTheDocument();
    expect(within(memorySection).getByText('Действие: объединить')).toBeInTheDocument();
    expect(within(memorySection).getByText('Результат: состояние проекта')).toBeInTheDocument();
    expect(
      within(memorySection).getByText('Алина уже доверяет Артему в бытовых мелочах.'),
    ).toBeInTheDocument();
    expect(within(memorySection).getByText('Из сцены')).toBeInTheDocument();
    expect(
      within(memorySection).getByText('Алина доверяет Артему после разговора в поезде.'),
    ).toBeInTheDocument();
    expect(
      within(memorySection).getByDisplayValue(
        'Алина доверяет Артему больше, но пока проверяет его обещания.',
      ),
    ).toBeInTheDocument();
  });

  it('groups memory reflections by subject and topic headings', async () => {
    const baseReview = completionReviewWithMemoryReflections();
    const alinaSubject = baseReview.memoryReflections[0]!.subject;

    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithMemoryReflections({
        memoryPromotions: [
          ...baseReview.memoryPromotions,
          {
            ...baseReview.memoryPromotions[0]!,
            id: 'memory-candidate-route-1',
            content: 'Алина запомнила запасной путь через служебный коридор.',
            subject: alinaSubject,
          },
        ],
        memoryReflections: [
          ...baseReview.memoryReflections,
          {
            ...baseReview.memoryReflections[0]!,
            id: 'memory-reflection-2',
            topic: 'запасной маршрут',
            candidatePromotionIds: ['memory-candidate-route-1'],
            result: {
              ...baseReview.memoryReflections[0]!.result,
              content: 'Алина знает запасной путь через служебный коридор.',
            },
          },
        ],
      }),
    );

    renderCompletionReviewScreen();
    await switchToTab('Память');

    const memorySection = await screen.findByRole('region', { name: 'Рефлексия памяти' });
    const subjectGroup = within(memorySection).getByRole('region', { name: 'От лица: Алина' });

    expandMemoryGroup(memorySection, 'Алина');

    expect(within(subjectGroup).getByRole('heading', { name: 'От лица: Алина' })).toBeInTheDocument();
    expect(
      within(subjectGroup).getByRole('heading', { name: 'Тема: доверие к Артему' }),
    ).toBeInTheDocument();
    expect(
      within(subjectGroup).getByRole('heading', { name: 'Тема: запасной маршрут' }),
    ).toBeInTheDocument();
  });

  it('applies edited memory reflections instead of raw memory promotions', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithMemoryReflections(),
    );

    renderCompletionReviewScreen();
    await switchToTab('Память');

    const memorySection = await screen.findByRole('region', { name: 'Рефлексия памяти' });

    expandMemoryGroup(memorySection, 'Алина');

    fireEvent.change(
      within(memorySection).getByLabelText(
        'Итоговая память: Алина, доверие к Артему, рефлексия 1',
      ),
      {
        target: {
          value: 'Алина доверяет Артему после поездки, но просит подтверждать слова делом.',
        },
      },
    );
    fireEvent.click(
      within(memorySection).getByRole('checkbox', {
        name: 'Заместить существующую память для Алина, доверие к Артему, рефлексия 1: Алина уже доверяет Артему в бытовых мелочах.',
      }),
    );
    fireEvent.change(
      within(memorySection).getByLabelText(
        'Действие памяти: Алина, доверие к Артему, рефлексия 1',
      ),
      {
        target: { value: 'replace' },
      },
    );
    fireEvent.click(within(memorySection).getByRole('button', { name: 'Применить память' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReviewStep).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        step: 'memory-reflections',
        memoryReflections: [
          {
            id: 'memory-reflection-1',
            decision: 'approved',
            action: 'replace',
            existingMemory: [
              expect.objectContaining({
                id: 'memory-existing-1',
                selectedForSupersede: false,
              }),
            ],
            result: {
              content:
                'Алина доверяет Артему после поездки, но просит подтверждать слова делом.',
              type: 'project-state',
              priority: 2,
              pinned: false,
              confidence: 0.76,
            },
          },
        ],
      });
    });
    expect(
      vi
        .mocked(window.infinity.storyScenes.applyCompletionReviewStep)
        .mock.calls.some(([input]) => input.step === 'memory-promotions'),
    ).toBe(false);
  });

  it('keeps reject-action memory reflection controls editable before apply', async () => {
    const baseReview = completionReviewWithMemoryReflections();

    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithMemoryReflections({
        memoryReflections: [
          {
            ...baseReview.memoryReflections[0],
            action: 'reject',
            decision: 'approved',
          },
        ],
      }),
    );

    renderCompletionReviewScreen();
    await switchToTab('Память');

    const memorySection = await screen.findByRole('region', { name: 'Рефлексия памяти' });

    expandMemoryGroup(memorySection, 'Алина');

    const approvalCheckbox = within(memorySection).getByRole('checkbox', {
      name: 'Утвердить рефлексию памяти: Алина, доверие к Артему, рефлексия 1',
    });
    const actionSelect = within(memorySection).getByLabelText(
      'Действие памяти: Алина, доверие к Артему, рефлексия 1',
    );
    const resultTextarea = within(memorySection).getByLabelText(
      'Итоговая память: Алина, доверие к Артему, рефлексия 1',
    );
    const supersedeCheckbox = within(memorySection).getByRole('checkbox', {
      name: 'Заместить существующую память для Алина, доверие к Артему, рефлексия 1: Алина уже доверяет Артему в бытовых мелочах.',
    });

    expect(approvalCheckbox).toBeEnabled();
    expect(approvalCheckbox).toBeChecked();
    expect(actionSelect).toBeEnabled();
    expect(resultTextarea).toBeEnabled();
    expect(supersedeCheckbox).toBeEnabled();
    expect(
      within(memorySection).getByLabelText(
        'Инструкция для рефлексии памяти: Алина, доверие к Артему, рефлексия 1',
      ),
    ).toBeEnabled();
    expect(
      within(memorySection).getByRole('button', {
        name: 'Перегенерировать рефлексию памяти: Алина, доверие к Артему, рефлексия 1',
      }),
    ).toBeEnabled();

    fireEvent.change(actionSelect, { target: { value: 'merge' } });
    fireEvent.change(resultTextarea, {
      target: { value: 'Алина снова готова доверять Артему после разговора.' },
    });
    fireEvent.click(supersedeCheckbox);
    fireEvent.click(within(memorySection).getByRole('button', { name: 'Применить память' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReviewStep).toHaveBeenCalledWith(
        expect.objectContaining({
          step: 'memory-reflections',
          memoryReflections: [
            expect.objectContaining({
              id: 'memory-reflection-1',
              action: 'merge',
              decision: 'approved',
              existingMemory: [
                expect.objectContaining({
                  id: 'memory-existing-1',
                  selectedForSupersede: false,
                }),
              ],
              result: expect.objectContaining({
                content: 'Алина снова готова доверять Артему после разговора.',
              }),
            }),
          ],
        }),
      );
    });
  });

  it('locks memory reflection controls after a reject-action reflection is applied as no-op', async () => {
    const baseReview = completionReviewWithMemoryReflections();

    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithMemoryReflections({
        memoryReflections: [
          {
            ...baseReview.memoryReflections[0],
            action: 'reject',
            decision: 'rejected',
          },
        ],
      }),
    );

    renderCompletionReviewScreen();
    await switchToTab('Память');

    const memorySection = await screen.findByRole('region', { name: 'Рефлексия памяти' });

    expandMemoryGroup(memorySection, 'Алина');

    expect(
      within(memorySection).getByRole('checkbox', {
        name: 'Утвердить рефлексию памяти: Алина, доверие к Артему, рефлексия 1',
      }),
    ).toBeDisabled();
    expect(
      within(memorySection).getByLabelText(
        'Действие памяти: Алина, доверие к Артему, рефлексия 1',
      ),
    ).toBeDisabled();
    expect(
      within(memorySection).getByLabelText(
        'Итоговая память: Алина, доверие к Артему, рефлексия 1',
      ),
    ).toBeDisabled();
    expect(
      within(memorySection).getByLabelText(
        'Инструкция для рефлексии памяти: Алина, доверие к Артему, рефлексия 1',
      ),
    ).toBeDisabled();
    expect(
      within(memorySection).getByRole('button', {
        name: 'Перегенерировать рефлексию памяти: Алина, доверие к Артему, рефлексия 1',
      }),
    ).toBeDisabled();
    expect(
      within(memorySection).getByRole('checkbox', {
        name: 'Заместить существующую память для Алина, доверие к Артему, рефлексия 1: Алина уже доверяет Артему в бытовых мелочах.',
      }),
    ).toBeDisabled();
  });

  it('regenerates one memory reflection with instructions and displays the updated result', async () => {
    const baseReview = completionReviewWithMemoryReflections();
    const regeneratedReview = completionReviewWithMemoryReflections({
      updatedAt: '2026-05-25T10:07:00.000Z',
      memoryReflections: [
        {
          ...baseReview.memoryReflections[0]!,
          decision: 'approved',
          result: {
            ...baseReview.memoryReflections[0]!.result,
            content:
              'Алина доверяет Артему после поездки больше, но просит подтверждать слова делом.',
          },
        },
      ],
    });

    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(baseReview);
    vi.mocked(window.infinity.storyScenes.regenerateCompletionMemoryReflection).mockResolvedValue({
      session: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completionReview: regeneratedReview,
          },
        },
      }),
      review: regeneratedReview,
      promotedMemory: [],
      approvedCanonEvents: [],
    });

    renderCompletionReviewScreen();
    await switchToTab('Память');

    const memorySection = await screen.findByRole('region', { name: 'Рефлексия памяти' });

    expandMemoryGroup(memorySection, 'Алина');

    fireEvent.change(
      within(memorySection).getByLabelText(
        'Инструкция для рефлексии памяти: Алина, доверие к Артему, рефлексия 1',
      ),
      {
        target: {
          value: 'Убери сомнение про обещания, оставь проверку делами.',
        },
      },
    );
    fireEvent.click(
      within(memorySection).getByRole('button', {
        name: 'Перегенерировать рефлексию памяти: Алина, доверие к Артему, рефлексия 1',
      }),
    );

    await waitFor(() => {
      expect(window.infinity.storyScenes.regenerateCompletionMemoryReflection).toHaveBeenCalledWith(
        {
          projectId: 'project-1',
          sessionId: 'scene-1',
          reviewId: 'review-1',
          reflectionId: 'memory-reflection-1',
          instructions: 'Убери сомнение про обещания, оставь проверку делами.',
        },
      );
    });
    expect(
      await screen.findByDisplayValue(
        'Алина доверяет Артему после поездки больше, но просит подтверждать слова делом.',
      ),
    ).toBeInTheDocument();
  });

  it('requires applying approved reject-action memory reflections before finalize', async () => {
    const baseReview = completionReviewWithMemoryReflections();
    const reviewBeforeApply = completionReviewWithMemoryReflections({
      sceneSummary: {
        ...baseReview.sceneSummary,
        appliedStoryEventId: 'event-scene-summary-1',
      },
      memoryPromotions: [
        {
          ...baseReview.memoryPromotions[0],
          appliedMemoryItemId: undefined,
        },
      ],
      memoryReflections: [
        {
          ...baseReview.memoryReflections[0],
          action: 'reject',
          decision: 'approved',
        },
      ],
      canonEvents: [
        {
          ...baseReview.canonEvents[0],
          appliedStoryEventId: 'event-canon-1',
        },
      ],
      applied: {
        memoryItemIds: [],
        storyEventIds: ['event-scene-summary-1', 'event-canon-1'],
      },
    });
    const reviewAfterApply = completionReviewWithMemoryReflections({
      ...reviewBeforeApply,
      updatedAt: '2026-05-25T10:06:00.000Z',
      memoryReflections: [
        {
          ...reviewBeforeApply.memoryReflections[0],
          decision: 'rejected',
        },
      ],
    });

    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      reviewBeforeApply,
    );
    vi.mocked(window.infinity.storyScenes.applyCompletionReviewStep).mockResolvedValue({
      session: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completionReview: reviewAfterApply,
          },
        },
      }),
      review: reviewAfterApply,
      promotedMemory: [],
      approvedCanonEvents: [],
    });
    const onApplied = vi.fn();

    renderCompletionReviewScreen({ onApplied });
    await switchToTab('Память');

    const memorySection = await screen.findByRole('region', { name: 'Рефлексия памяти' });
    const finalizeButton = screen.getByRole('button', { name: 'Завершить применение' });

    expect(finalizeButton).toBeDisabled();
    expect(within(memorySection).getByRole('button', { name: 'Применить память' })).toBeEnabled();

    fireEvent.click(within(memorySection).getByRole('button', { name: 'Применить память' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReviewStep).toHaveBeenCalledWith(
        expect.objectContaining({
          step: 'memory-reflections',
          memoryReflections: [
            expect.objectContaining({
              id: 'memory-reflection-1',
              action: 'reject',
              decision: 'approved',
            }),
          ],
        }),
      );
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Завершить применение' })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Завершить применение' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.finalizeCompletionReview).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
      });
    });
    expect(onApplied).toHaveBeenCalledTimes(1);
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

  it('allows finalizing applied reflections without applying raw memory promotions', async () => {
    const baseReview = completionReviewWithMemoryReflections();

    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithMemoryReflections({
        sceneSummary: {
          ...baseReview.sceneSummary,
          appliedStoryEventId: 'event-scene-summary-1',
        },
        memoryPromotions: [
          {
            ...baseReview.memoryPromotions[0],
            appliedMemoryItemId: undefined,
          },
        ],
        memoryReflections: [
          {
            ...baseReview.memoryReflections[0],
            appliedMemoryItemId: 'memory-created-from-reflection-1',
          },
        ],
        canonEvents: [
          {
            ...baseReview.canonEvents[0],
            appliedStoryEventId: 'event-canon-1',
          },
        ],
        applied: {
          memoryItemIds: ['memory-created-from-reflection-1'],
          storyEventIds: ['event-scene-summary-1', 'event-canon-1'],
        },
      }),
    );
    const onApplied = vi.fn();

    renderCompletionReviewScreen({ onApplied });

    const finalizeButton = await screen.findByRole('button', {
      name: 'Завершить применение',
    });

    expect(finalizeButton).toBeEnabled();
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

  it('shows checkpoint summaries before the scene summary and regenerates the summary with instructions', async () => {
    vi.mocked(window.infinity.storySceneCheckpoints.list).mockResolvedValue([
      sceneCheckpoint({
        id: 'checkpoint-1',
        content: 'Артем раздражен поездкой, Алина старается говорить мягче.',
      }),
      sceneCheckpoint({
        id: 'checkpoint-2',
        content: 'Алина предлагает временно не спорить до остановки.',
        metadata: {
          ...sceneCheckpoint().metadata,
          turnStart: 3,
          turnEnd: 4,
          reviewStatus: 'approved',
        },
      }),
    ]);
    vi.mocked(window.infinity.storyScenes.regenerateCompletionSummary).mockResolvedValue({
      session: {
        id: 'scene-1',
        projectId: 'project-1',
        title: 'Утро на кухне',
        status: 'active',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
          },
        },
        createdAt: '2026-05-25T10:00:00.000Z',
        updatedAt: '2026-05-25T10:00:00.000Z',
        lastMessageAt: null,
      },
      review: completionReview({
        updatedAt: '2026-05-25T10:05:00.000Z',
        sceneSummary: {
          text: 'Артем и Алина заключили хрупкое перемирие в поезде.',
          decision: 'approved',
        },
      }),
      promotedMemory: [],
      approvedCanonEvents: [],
    });

    renderCompletionReviewScreen();

    const checkpointTextArea = await screen.findByLabelText('Текст чекпоинта Ходы 1-2');
    const checkpointsSection = screen.getByRole('region', { name: 'Сводки чекпоинтов' });
    const summarySection = screen.getByRole('region', { name: 'Итог сцены' });

    expect(checkpointsSection.compareDocumentPosition(summarySection)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    fireEvent.change(checkpointTextArea, {
      target: {
        value: 'Артем раздражен поездкой, но Алина удерживает спокойный тон.',
      },
    });
    fireEvent.click(
      within(checkpointsSection).getByRole('button', {
        name: 'Сохранить чекпоинт Ходы 1-2',
      }),
    );

    await waitFor(() => {
      expect(window.infinity.storySceneCheckpoints.update).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        checkpointId: 'checkpoint-1',
        content: 'Артем раздражен поездкой, но Алина удерживает спокойный тон.',
      });
    });

    fireEvent.change(screen.getByLabelText('Инструкция для итога сцены'), {
      target: { value: 'Сожми до одного предложения, без пересказа по ходам.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Перегенерировать итог' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.regenerateCompletionSummary).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        instructions: 'Сожми до одного предложения, без пересказа по ходам.',
      });
    });
    expect(
      await screen.findByDisplayValue('Артем и Алина заключили хрупкое перемирие в поезде.'),
    ).toBeInTheDocument();
  });

  it('renders canon-fact and storyline sections with existing-vs-proposed cards', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithCodexCandidates(),
    );

    renderCompletionReviewScreen();
    await switchToTab('Канон');

    const canonFactsSection = await screen.findByRole('region', { name: 'Факты канона' });

    expect(
      within(canonFactsSection).getByRole('checkbox', {
        name: 'Утвердить факт канона: Тайник под крыльцом',
      }),
    ).toBeChecked();
    expect(
      within(canonFactsSection).getByRole('checkbox', {
        name: 'Утвердить факт канона: Доверие Анны',
      }),
    ).toBeInTheDocument();
    expect(
      within(canonFactsSection).getByDisplayValue('Под крыльцом спрятан старый ключ от подвала.'),
    ).toBeInTheDocument();
    expect(
      within(canonFactsSection).getByText(/Текущий факт: Анна осторожно доверяет герою\./u),
    ).toBeInTheDocument();

    await switchToTab('Сюжетные линии');

    const storylinesSection = await screen.findByRole('region', { name: 'Сюжетные линии' });

    expect(
      within(storylinesSection).getByRole('checkbox', {
        name: 'Утвердить сюжетную линию: Возвращение долга',
      }),
    ).toBeInTheDocument();
    expect(
      within(storylinesSection).getByDisplayValue('Сдержит ли герой слово?'),
    ).toBeInTheDocument();
  });

  it('edits a canon fact and applies the canon-facts step', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithCodexCandidates(),
    );

    renderCompletionReviewScreen();
    await switchToTab('Канон');

    const canonFactsSection = await screen.findByRole('region', { name: 'Факты канона' });

    fireEvent.change(
      within(canonFactsSection).getByLabelText('Факт — факт канона: Тайник под крыльцом'),
      { target: { value: 'Под крыльцом спрятан ключ и записка.' } },
    );
    fireEvent.change(
      within(canonFactsSection).getByLabelText('Статус — факт канона: Тайник под крыльцом'),
      { target: { value: 'секрет' } },
    );
    fireEvent.change(
      within(canonFactsSection).getByLabelText('Действие — факт канона: Тайник под крыльцом'),
      { target: { value: 'skip' } },
    );
    fireEvent.click(
      within(canonFactsSection).getByRole('checkbox', {
        name: 'Утвердить факт канона: Доверие Анны',
      }),
    );
    fireEvent.click(
      within(canonFactsSection).getByRole('button', { name: 'Применить факты канона' }),
    );

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReviewStep).toHaveBeenCalledWith(
        expect.objectContaining({
          step: 'canon-facts',
          canonFacts: [
            expect.objectContaining({
              id: 'canon-fact-1',
              decision: 'approved',
              action: 'skip',
              result: expect.objectContaining({
                fact: 'Под крыльцом спрятан ключ и записка.',
                status: 'секрет',
              }),
            }),
            expect.objectContaining({ id: 'canon-fact-2', decision: 'rejected' }),
          ],
        }),
      );
    });
  });

  it('applies the storylines step with an edited result field', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithCodexCandidates(),
    );

    renderCompletionReviewScreen();
    await switchToTab('Сюжетные линии');

    const storylinesSection = await screen.findByRole('region', { name: 'Сюжетные линии' });

    fireEvent.change(
      within(storylinesSection).getByLabelText('Состояние — сюжетную линию: Возвращение долга'),
      { target: { value: 'paused' } },
    );
    fireEvent.click(
      within(storylinesSection).getByRole('button', { name: 'Применить сюжетные линии' }),
    );

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReviewStep).toHaveBeenCalledWith(
        expect.objectContaining({
          step: 'storylines',
          storylineUpdates: [
            expect.objectContaining({
              id: 'storyline-1',
              decision: 'approved',
              result: expect.objectContaining({ state: 'paused' }),
            }),
          ],
        }),
      );
    });
  });

  it('regenerates one canon fact with instructions and shows the updated result', async () => {
    const baseReview = completionReviewWithCodexCandidates();
    const firstFact = baseReview.canonFacts[0]!;
    const regeneratedReview = completionReviewWithCodexCandidates({
      updatedAt: '2026-05-25T10:08:00.000Z',
      canonFacts: [
        {
          ...firstFact,
          result: {
            ...firstFact.result,
            fact: 'Под крыльцом спрятан ключ от старого подвала и письмо.',
          },
        },
        baseReview.canonFacts[1]!,
      ],
    });

    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(baseReview);
    vi.mocked(window.infinity.storyScenes.regenerateCompletionCanonFact).mockResolvedValue({
      session: session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completionReview: regeneratedReview,
          },
        },
      }),
      review: regeneratedReview,
      promotedMemory: [],
      approvedCanonEvents: [],
    });

    renderCompletionReviewScreen();
    await switchToTab('Канон');

    const canonFactsSection = await screen.findByRole('region', { name: 'Факты канона' });

    fireEvent.change(
      within(canonFactsSection).getByLabelText('Инструкция — факт канона: Тайник под крыльцом'),
      { target: { value: 'Добавь, что там же лежит письмо.' } },
    );
    fireEvent.click(
      within(canonFactsSection).getByRole('button', {
        name: 'Перегенерировать — факт канона: Тайник под крыльцом',
      }),
    );

    await waitFor(() => {
      expect(window.infinity.storyScenes.regenerateCompletionCanonFact).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        canonFactId: 'canon-fact-1',
        instructions: 'Добавь, что там же лежит письмо.',
      });
    });
    expect(
      await screen.findByDisplayValue('Под крыльцом спрятан ключ от старого подвала и письмо.'),
    ).toBeInTheDocument();
  });

  it('locks an applied canon fact card and blocks regeneration', async () => {
    const baseReview = completionReviewWithCodexCandidates();

    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithCodexCandidates({
        canonFacts: [
          { ...baseReview.canonFacts[0]!, appliedEntityId: 'rule-created-1' },
          baseReview.canonFacts[1]!,
        ],
      }),
    );

    renderCompletionReviewScreen();
    await switchToTab('Канон');

    const canonFactsSection = await screen.findByRole('region', { name: 'Факты канона' });

    expect(
      within(canonFactsSection).getByLabelText('Факт — факт канона: Тайник под крыльцом'),
    ).toBeDisabled();
    expect(
      within(canonFactsSection).getByRole('button', {
        name: 'Перегенерировать — факт канона: Тайник под крыльцом',
      }),
    ).toBeDisabled();
  });

  it('renders one tab per section from buildCompletionReviewSections with approved/total badges', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithCodexCandidates(),
    );

    renderCompletionReviewScreen();

    const tablist = await screen.findByRole('tablist', { name: 'Разделы завершения сцены' });
    const tabs = within(tablist).getAllByRole('tab');

    // One merged "Канон" tab (canon-events + canon-facts): 1 approved event + 2 approved facts = 3/3.
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Итог сцены1/1',
      'Память1/1',
      'Канон3/3',
      'Сюжетные линии1/1',
    ]);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('shows only the active tab section and hides the others when switching tabs', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithCodexCandidates(),
    );

    renderCompletionReviewScreen();

    expect(await screen.findByRole('region', { name: 'Итог сцены' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Факты канона' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Сюжетные линии' })).not.toBeInTheDocument();

    await switchToTab('Канон');

    expect(await screen.findByRole('region', { name: 'Факты канона' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Итог сцены' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Сюжетные линии' })).not.toBeInTheDocument();

    await switchToTab('Сюжетные линии');

    expect(await screen.findByRole('region', { name: 'Сюжетные линии' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Факты канона' })).not.toBeInTheDocument();
  });

  it('renders memory reflection subject groups collapsed by default and expands them on click', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithMemoryReflections(),
    );

    renderCompletionReviewScreen();
    await switchToTab('Память');

    const memorySection = await screen.findByRole('region', { name: 'Рефлексия памяти' });
    const groupToggle = within(memorySection).getByRole('button', {
      name: /^От лица: Алина/u,
    });

    expect(groupToggle).toHaveAttribute('aria-expanded', 'false');
    expect(
      within(memorySection).queryByText('Алина уже доверяет Артему в бытовых мелочах.'),
    ).not.toBeInTheDocument();
    expect(
      within(memorySection).queryByRole('heading', { name: 'Тема: доверие к Артему' }),
    ).not.toBeInTheDocument();

    fireEvent.click(groupToggle);

    expect(groupToggle).toHaveAttribute('aria-expanded', 'true');
    expect(
      within(memorySection).getByRole('heading', { name: 'Тема: доверие к Артему' }),
    ).toBeInTheDocument();
    expect(
      within(memorySection).getByText('Алина уже доверяет Артему в бытовых мелочах.'),
    ).toBeInTheDocument();

    fireEvent.click(groupToggle);

    expect(groupToggle).toHaveAttribute('aria-expanded', 'false');
    expect(
      within(memorySection).queryByRole('heading', { name: 'Тема: доверие к Артему' }),
    ).not.toBeInTheDocument();
  });

  it('merges canon events and canon facts into one "Канон" tab with both sub-blocks', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithCodexCandidates(),
    );

    renderCompletionReviewScreen();

    const tablist = await screen.findByRole('tablist', { name: 'Разделы завершения сцены' });

    // No separate "Факты канона" tab — it lives inside the merged "Канон" tab now.
    expect(
      within(tablist).queryByRole('tab', { name: /^Факты канона/u }),
    ).not.toBeInTheDocument();
    expect(within(tablist).getByRole('tab', { name: /^Канон/u })).toBeInTheDocument();

    await switchToTab('Канон');

    // Both sub-blocks render inside the single canon tab panel.
    expect(await screen.findByRole('region', { name: 'События канона' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Факты канона' })).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: 'Утвердить факт канона: Тайник под крыльцом' }),
    ).toBeInTheDocument();
  });

  // 0049: у события канона появился охват знания. По умолчанию его знают только участники сцены;
  // автор может расширить до мирознаемого — и это должно доехать до apply.
  it('shows the canon-event reach and lets the author widen it to the whole world', async () => {
    const base = completionReview();
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReview({
        canonEvents: [
          {
            ...base.canonEvents[0]!,
            reachJson: { all: false, holders: ['character-anna', 'hero'] },
          },
        ],
      }),
    );

    renderCompletionReviewScreen();
    await switchToTab('Канон');

    const canonSection = await screen.findByRole('region', { name: 'События канона' });
    expect(within(canonSection).getByText('Знают: участники сцены (2)')).toBeInTheDocument();

    const reachSelect = within(canonSection).getByLabelText('Кто узнает о событии');
    expect(reachSelect).toHaveValue('scene');

    fireEvent.change(reachSelect, { target: { value: 'world' } });

    expect(within(canonSection).getByText('Знают: все')).toBeInTheDocument();

    fireEvent.click(within(canonSection).getByRole('button', { name: 'Применить канон' }));

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReviewStep).toHaveBeenCalledWith(
        expect.objectContaining({
          step: 'canon-events',
          canonEvents: [
            expect.objectContaining({
              id: 'canon-proposal-1',
              reachJson: { all: true, holders: [] },
            }),
          ],
        }),
      );
    });
  });

  it('shows the empty-by-design note for canon events inside the merged canon tab', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithCodexCandidates({ canonEvents: [] }),
    );

    renderCompletionReviewScreen();
    await switchToTab('Канон');

    const eventsSection = await screen.findByRole('region', { name: 'События канона' });

    expect(within(eventsSection).getByText(/это нормально/u)).toBeInTheDocument();
  });

  it('labels storylines as narrator-visible canon (transparency), no behavior change', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithCodexCandidates(),
    );

    renderCompletionReviewScreen();
    await switchToTab('Сюжетные линии');

    const storylinesSection = await screen.findByRole('region', { name: 'Сюжетные линии' });

    expect(
      within(storylinesSection).getAllByText('Видно нарратору как канон').length,
    ).toBeGreaterThan(0);
    expect(
      within(storylinesSection).getByText(/добавляются в канонный контекст нарратора/u),
    ).toBeInTheDocument();
  });

  it('splits the durable tab into channel sub-tabs and switches between them', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(
      completionReviewWithDurableChanges(),
    );

    renderCompletionReviewScreen();

    // The durable tab badge must include phantoms: 1 attr + 1 rel + 1 belief + 1 phantom = 4 total,
    // approved = attr + belief + phantom = 3 (the relation is rejected). Regression guard for the
    // phantom-undercount bug.
    const mainTablist = await screen.findByRole('tablist', { name: 'Разделы завершения сцены' });
    expect(
      within(mainTablist).getByRole('tab', { name: /^Живой мир/u }).textContent,
    ).toBe('Живой мир3/4');

    await switchToTab('Живой мир');

    const channelTablist = await screen.findByRole('tablist', { name: 'Каналы живого мира' });
    const channelTabs = within(channelTablist).getAllByRole('tab');

    // Only channels with items appear, ordered attribute → relation → belief → phantom.
    expect(channelTabs.map((tab) => tab.textContent)).toEqual([
      'Атрибуты1/1',
      'Связи0/1',
      'Мнения1/1',
      'Фантомы1/1',
    ]);

    // Attributes channel is active by default (before→after value shown).
    expect(screen.getByText('спокойная → встревоженная')).toBeInTheDocument();
    expect(screen.queryByText('союзник')).not.toBeInTheDocument();

    fireEvent.click(within(channelTablist).getByRole('tab', { name: /^Связи/u }));

    expect(screen.getByText('союзник')).toBeInTheDocument();
    expect(screen.queryByText('спокойная → встревоженная')).not.toBeInTheDocument();

    // Phantoms channel badges a false impression against the truth snapshot.
    fireEvent.click(within(channelTablist).getByRole('tab', { name: /^Фантомы/u }));

    const phantomItem = screen.getByText(/Узнал: Бен · роль/u).closest('article');
    expect(phantomItem).not.toBeNull();
    expect(within(phantomItem as HTMLElement).getByText('неверно')).toBeInTheDocument();
  });

  it('shows the neutral empty state for a scene phase where gathering makes no sense (no review, no active scene)', async () => {
    vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValueOnce(null);
    vi.mocked(window.infinity.sessions.get).mockResolvedValueOnce(
      session({
        settings: { story: { sessionKind: 'scene', phase: 'draft', preparationRequired: true } },
      }),
    );

    renderCompletionReviewScreen();

    expect(await screen.findByText('Нет ожидающего завершения сцены.')).toBeInTheDocument();
  });

  describe('completion gathering (00plans/story-completion-gathering-plan.md)', () => {
    beforeEach(() => {
      vi.mocked(window.infinity.storyScenes.getCompletionReview).mockResolvedValue(null);
    });

    it('renders the intro panel for a playable scene with no review yet, and "Собрать итоги сцены" starts it', async () => {
      renderCompletionReviewScreen();

      expect(await screen.findByRole('heading', { name: 'Сбор итогов сцены' })).toBeInTheDocument();
      expect(
        screen.getByText(/Сбор прогонит 9 секций извлечения/u),
      ).toBeInTheDocument();

      // Замораживаем первую секцию, чтобы понаблюдать промежуточное состояние списка (стейтфульные
      // дефолты бриджа иначе долетают до авто-финала быстрее, чем успевает сработать проверка).
      vi.mocked(window.infinity.storyScenes.runCompletionSection).mockImplementation(
        () => new Promise(() => {}),
      );

      fireEvent.click(screen.getByRole('button', { name: 'Собрать итоги сцены' }));

      await waitFor(() => {
        expect(window.infinity.storyScenes.startCompletionGathering).toHaveBeenCalledWith({
          projectId: 'project-1',
          sessionId: 'scene-1',
        });
      });
      expect(await screen.findByText('Чекпоинт хвоста')).toBeInTheDocument();
      expect(screen.getByText('выполняется…')).toBeInTheDocument();
    });

    it('drives every wave automatically and auto-finalizes into the step editor once all 9 sections settle', async () => {
      // По умолчанию setupStorySessionScreenTestBridge даёт СТАТЕФУЛЬНЫЕ start/runCompletionSection
      // (мёржат прогресс, как read-merge-write на сервере) — реального оркестратора можно гонять
      // до конца без ручных моков.
      renderCompletionReviewScreen();

      fireEvent.click(await screen.findByRole('button', { name: 'Собрать итоги сцены' }));

      expect(
        await screen.findByRole('heading', { name: 'Итог сцены' }, { timeout: 5000 }),
      ).toBeInTheDocument();
      expect(window.infinity.storyScenes.runCompletionSection).toHaveBeenCalledTimes(9);
      expect(window.infinity.storyScenes.finalizeCompletionGathering).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
      });
    });

    it('shows a failed section with its error and a retry action that re-runs just that section', async () => {
      const nearlyDone = completionGathering({
        sections: {
          'tail-checkpoint': { status: 'done', updatedAt: timestamp },
          'scene-summary': { status: 'done', updatedAt: timestamp },
          'canon-events': { status: 'done', updatedAt: timestamp },
          'canon-facts': { status: 'failed', error: 'Модель недоступна.', updatedAt: timestamp },
          storylines: { status: 'done', updatedAt: timestamp },
          relations: { status: 'done', updatedAt: timestamp },
          attributes: { status: 'done', updatedAt: timestamp },
          beliefs: { status: 'done', updatedAt: timestamp },
          phantoms: { status: 'done', updatedAt: timestamp },
        },
        partials: { sceneSummary: 'Итог сцены.' },
      });

      vi.mocked(window.infinity.sessions.get).mockResolvedValue(
        session({
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'completing',
              preparationRequired: false,
              completionGathering: nearlyDone,
            },
          },
        }),
      );
      vi.mocked(window.infinity.storyScenes.runCompletionSection).mockImplementation(
        async (input: IpcRequest<'storyScenes:runCompletionSection'>) => {
          const updated = {
            ...nearlyDone,
            sections: {
              ...nearlyDone.sections,
              [input.section]: { status: 'done' as const, updatedAt: timestamp },
            },
          };

          return {
            gathering: updated,
            session: session({
              settings: {
                story: {
                  sessionKind: 'scene',
                  phase: 'completing',
                  preparationRequired: false,
                  completionGathering: updated,
                },
              },
            }),
          };
        },
      );

      renderCompletionReviewScreen();

      expect(await screen.findByText(/ошибка.*Модель недоступна\./u)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Завершить с пропусками' }),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Повторить секцию «Факты канона»' }));

      await waitFor(() => {
        expect(window.infinity.storyScenes.runCompletionSection).toHaveBeenCalledWith({
          projectId: 'project-1',
          sessionId: 'scene-1',
          section: 'canon-facts',
        });
      });
      // Всё разрешилось после ретрая — сбор авто-финализируется и открывает степ-редактор.
      expect(
        await screen.findByRole('heading', { name: 'Итог сцены' }, { timeout: 5000 }),
      ).toBeInTheDocument();
    });

    it('finalizes with gaps when nothing is pending but some sections failed', async () => {
      const doneWithOneFailure = completionGathering({
        sections: {
          'tail-checkpoint': { status: 'done', updatedAt: timestamp },
          'scene-summary': { status: 'done', updatedAt: timestamp },
          'canon-events': { status: 'done', updatedAt: timestamp },
          'canon-facts': { status: 'done', updatedAt: timestamp },
          storylines: { status: 'done', updatedAt: timestamp },
          relations: { status: 'failed', error: 'Ошибка сети.', updatedAt: timestamp },
          attributes: { status: 'done', updatedAt: timestamp },
          beliefs: { status: 'done', updatedAt: timestamp },
          phantoms: { status: 'skipped', updatedAt: timestamp },
        },
        partials: { sceneSummary: 'Итог сцены.' },
      });

      vi.mocked(window.infinity.sessions.get).mockResolvedValue(
        session({
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'completing',
              preparationRequired: false,
              completionGathering: doneWithOneFailure,
            },
          },
        }),
      );

      renderCompletionReviewScreen();

      fireEvent.click(
        await screen.findByRole('button', { name: 'Завершить с пропусками' }),
      );

      await waitFor(() => {
        expect(window.infinity.storyScenes.finalizeCompletionGathering).toHaveBeenCalledWith({
          projectId: 'project-1',
          sessionId: 'scene-1',
        });
      });
      expect(await screen.findByRole('heading', { name: 'Итог сцены' })).toBeInTheDocument();
    });

    it('cancels the gathering and navigates back to the scene without finalizing', async () => {
      vi.mocked(window.infinity.sessions.get).mockResolvedValue(
        session({
          settings: {
            story: {
              sessionKind: 'scene',
              phase: 'completing',
              preparationRequired: false,
              completionGathering: completionGathering({
                sections: {
                  ...completionGathering().sections,
                  'tail-checkpoint': { status: 'done', updatedAt: timestamp },
                },
              }),
            },
          },
        }),
      );
      const onBackToSession = vi.fn();

      renderCompletionReviewScreen({ onBackToSession });

      fireEvent.click(await screen.findByRole('button', { name: 'Отменить сбор' }));

      await waitFor(() => {
        expect(window.infinity.storyScenes.cancelCompletionGathering).toHaveBeenCalledWith({
          projectId: 'project-1',
          sessionId: 'scene-1',
        });
      });
      expect(onBackToSession).toHaveBeenCalledTimes(1);
      expect(window.infinity.storyScenes.finalizeCompletionGathering).not.toHaveBeenCalled();
    });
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

function completionReviewWithCodexCandidates(
  overrides: Partial<CompletionReview> = {},
): CompletionReview {
  return completionReview({
    canonFacts: [
      {
        id: 'canon-fact-1',
        relation: 'new',
        action: 'create',
        existingEntity: null,
        result: {
          name: 'Тайник под крыльцом',
          label: 'Тайник под крыльцом',
          summary: 'Под крыльцом спрятан старый ключ.',
          fact: 'Под крыльцом спрятан старый ключ от подвала.',
          status: 'принято',
          scope: 'локация: дом',
          source: 'сцена на кухне',
          implications: 'Ключ открывает подвал.',
          contradictions: '',
        },
        decision: 'approved',
      },
      {
        id: 'canon-fact-2',
        relation: 'refinement',
        action: 'update',
        existingEntity: {
          id: 'rule-existing-1',
          refSlug: 'RULE_TRUST_1',
          label: 'Доверие Анны',
          name: 'Доверие Анны',
          fact: 'Анна осторожно доверяет герою.',
        },
        result: {
          name: 'Доверие Анны',
          label: 'Доверие Анны',
          summary: '',
          fact: 'Анна доверяет герою после записки.',
          status: 'принято',
          scope: '',
          source: '',
          implications: '',
          contradictions: '',
        },
        decision: 'approved',
      },
    ],
    storylineUpdates: [
      {
        id: 'storyline-1',
        relation: 'new',
        action: 'create',
        existingEntity: null,
        result: {
          name: 'Возвращение долга',
          label: 'Возвращение долга',
          summary: 'Герой обещает вернуть долг Анне.',
          dramatic_question: 'Сдержит ли герой слово?',
          engine: 'чувство вины',
          stakes: 'доверие Анны',
          entry_point: 'разговор на кухне',
          beats: 'обещание; первая попытка; срыв',
          resolution_options: 'вернёт; солжёт; исчезнет',
          related_entities: 'Анна',
          state: 'active',
        },
        decision: 'approved',
      },
    ],
    ...overrides,
  });
}

function completionReviewWithMemoryReflections(
  overrides: Partial<CompletionReview> = {},
): CompletionReview {
  const baseReview = completionReview();
  const alinaSubject = {
    kind: 'character' as const,
    entityId: 'alina',
    label: 'Алина',
    refSlug: 'CH_ALINA_1',
  };

  return completionReview({
    memoryPromotions: [
      {
        ...baseReview.memoryPromotions[0],
        id: 'memory-candidate-trust-1',
        content: 'Алина доверяет Артему после разговора в поезде.',
        subject: alinaSubject,
        type: 'project-state',
      },
    ],
    memoryReflections: [
      {
        id: 'memory-reflection-1',
        subject: alinaSubject,
        topic: 'доверие к Артему',
        relation: 'refinement',
        action: 'merge',
        existingMemory: [
          {
            id: 'memory-existing-1',
            content: 'Алина уже доверяет Артему в бытовых мелочах.',
            type: 'project-state',
            subject: alinaSubject,
            selectedForSupersede: true,
          },
        ],
        candidatePromotionIds: ['memory-candidate-trust-1'],
        result: {
          content: 'Алина доверяет Артему больше, но пока проверяет его обещания.',
          type: 'project-state',
          priority: 2,
          pinned: false,
          confidence: 0.76,
        },
        decision: 'approved',
        supersededMemoryItemIds: [],
      },
    ],
    ...overrides,
  });
}

function completionReviewWithDurableChanges(
  overrides: Partial<CompletionReview> = {},
): CompletionReview {
  return completionReview({
    attributeChanges: [
      {
        id: 'attr-1',
        action: 'update',
        existingAttributeValue: 'спокойная',
        result: {
          entityId: 'anna',
          entityLabel: 'Анна',
          attributeKey: 'mood',
          value: 'встревоженная',
          visibility: 'public',
          note: '',
        },
        decision: 'approved',
      },
    ],
    relationChanges: [
      {
        id: 'rel-1',
        relation: 'new',
        action: 'create',
        existingRelation: null,
        result: {
          sourceEntityId: 'anna',
          targetEntityId: 'ben',
          sourceLabel: 'Анна',
          targetLabel: 'Бен',
          relationType: 'союзник',
          reachJson: { all: true, holders: [] },
          note: '',
        },
        decision: 'rejected',
      },
    ],
    beliefChanges: [
      {
        id: 'belief-1',
        action: 'create',
        result: {
          holderEntityId: 'ben',
          holderLabel: 'Бен',
          targetEntityId: 'anna',
          targetLabel: 'Анна',
          kind: 'sentiment',
          stateKey: 'доверие',
          summary: 'Бен доверяет Анне.',
          confidence: 0.7,
          note: '',
        },
        decision: 'approved',
      },
    ],
    phantomChanges: [
      {
        id: 'phantom-1',
        action: 'create',
        result: {
          holderEntityId: 'anna',
          holderLabel: 'Анна',
          targetEntityId: 'ben',
          targetLabel: 'Бен',
          attributeKey: 'роль',
          attributeLabel: '',
          summary: 'Анна уверена, что Бен — простой матрос.',
          confidence: 0.7,
          note: '',
          truthValue: 'капитан',
        },
        decision: 'approved',
      },
    ],
    ...overrides,
  });
}

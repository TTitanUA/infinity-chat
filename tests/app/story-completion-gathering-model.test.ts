import { describe, expect, it } from 'vitest';
import type { StoryCompletionGathering, StoryCompletionGatheringSectionId } from '@shared/story-completion';
import {
  getCompletionGatheringSectionStatusLabel,
  getCompletionGatheringSectionUiStatus,
  hasGatheringFailures,
  hasGatheringGaps,
  hasGatheringPendingOrFailed,
  isGatheringComplete,
  selectRunnableCompletionSections,
  STORY_COMPLETION_GATHERING_SECTION_LABELS,
} from '@features/story/story-completion-gathering-model';

const timestamp = '2026-07-25T10:00:00.000Z';

type SectionStatus = 'pending' | 'done' | 'failed' | 'skipped';

function gathering(
  overrides: Partial<Record<StoryCompletionGatheringSectionId, SectionStatus>> = {},
  partials: StoryCompletionGathering['partials'] = {},
): StoryCompletionGathering {
  const defaults: Record<StoryCompletionGatheringSectionId, SectionStatus> = {
    'tail-checkpoint': 'pending',
    'scene-summary': 'pending',
    'canon-events': 'pending',
    'canon-facts': 'pending',
    storylines: 'pending',
    relations: 'pending',
    attributes: 'pending',
    beliefs: 'pending',
    phantoms: 'pending',
    ...overrides,
  };

  return {
    version: 1,
    id: 'gathering-1',
    startedAt: timestamp,
    updatedAt: timestamp,
    sourceLastMessageId: 'assistant-1',
    resumePhase: 'playing',
    turnCount: 4,
    sections: Object.fromEntries(
      Object.entries(defaults).map(([section, status]) => [
        section,
        { status, updatedAt: timestamp },
      ]),
    ) as StoryCompletionGathering['sections'],
    partials,
  };
}

describe('selectRunnableCompletionSections', () => {
  it('only offers tail-checkpoint first — every other section is blocked by dependencies', () => {
    const runnable = selectRunnableCompletionSections(gathering(), new Set());

    expect(runnable).toEqual(['tail-checkpoint']);
  });

  it('unblocks scene-summary once tail-checkpoint is done', () => {
    const runnable = selectRunnableCompletionSections(
      gathering({ 'tail-checkpoint': 'done' }),
      new Set(),
    );

    expect(runnable).toEqual(['scene-summary']);
  });

  it('unblocks canon-events and the 4 parallel codex sections once scene-summary is done', () => {
    const runnable = selectRunnableCompletionSections(
      gathering({ 'tail-checkpoint': 'done', 'scene-summary': 'done' }),
      new Set(),
    );

    expect(runnable.sort()).toEqual(
      ['attributes', 'beliefs', 'canon-events', 'phantoms', 'relations', 'storylines'].sort(),
    );
  });

  it('treats a present scene-summary partial as satisfying the dependency even before the status flips', () => {
    const runnable = selectRunnableCompletionSections(
      gathering(
        { 'tail-checkpoint': 'done' },
        { sceneSummary: 'Итог сцены (партиал уже лёг).' },
      ),
      new Set(),
    );

    expect(runnable).toContain('canon-events');
    expect(runnable).toContain('relations');
  });

  it('keeps canon-facts blocked until canon-events is done or skipped', () => {
    const runnable = selectRunnableCompletionSections(
      gathering({ 'tail-checkpoint': 'done', 'scene-summary': 'done' }),
      new Set(),
    );

    expect(runnable).not.toContain('canon-facts');

    const afterCanonEvents = selectRunnableCompletionSections(
      gathering({ 'tail-checkpoint': 'done', 'scene-summary': 'done', 'canon-events': 'skipped' }),
      new Set(),
    );

    expect(afterCanonEvents).toContain('canon-facts');
  });

  it('excludes sections already in flight even when their dependencies are satisfied', () => {
    const runnable = selectRunnableCompletionSections(
      gathering({ 'tail-checkpoint': 'done', 'scene-summary': 'done' }),
      new Set(['relations']),
    );

    expect(runnable).not.toContain('relations');
    expect(runnable).toContain('attributes');
  });

  it('leaves a failed dependency blocking its dependents (canon-facts stays stuck behind failed canon-events)', () => {
    const runnable = selectRunnableCompletionSections(
      gathering({ 'tail-checkpoint': 'done', 'scene-summary': 'done', 'canon-events': 'failed' }),
      new Set(),
    );

    expect(runnable).not.toContain('canon-facts');
  });

  it('returns nothing once every section already landed on a terminal status', () => {
    const runnable = selectRunnableCompletionSections(
      gathering({
        'tail-checkpoint': 'done',
        'scene-summary': 'done',
        'canon-events': 'done',
        'canon-facts': 'done',
        storylines: 'done',
        relations: 'done',
        attributes: 'done',
        beliefs: 'skipped',
        phantoms: 'skipped',
      }),
      new Set(),
    );

    expect(runnable).toEqual([]);
  });
});

describe('isGatheringComplete', () => {
  it('is false while any section is still pending or failed', () => {
    expect(isGatheringComplete(gathering())).toBe(false);
    expect(
      isGatheringComplete(gathering({ 'tail-checkpoint': 'failed' })),
    ).toBe(false);
  });

  it('is true once every section is done or skipped', () => {
    expect(
      isGatheringComplete(
        gathering({
          'tail-checkpoint': 'done',
          'scene-summary': 'done',
          'canon-events': 'done',
          'canon-facts': 'skipped',
          storylines: 'done',
          relations: 'done',
          attributes: 'done',
          beliefs: 'done',
          phantoms: 'skipped',
        }),
      ),
    ).toBe(true);
  });
});

describe('hasGatheringFailures', () => {
  it('detects at least one failed section', () => {
    expect(hasGatheringFailures(gathering())).toBe(false);
    expect(hasGatheringFailures(gathering({ relations: 'failed' }))).toBe(true);
  });
});

describe('hasGatheringPendingOrFailed', () => {
  it('is true when there is still pending or failed work', () => {
    expect(hasGatheringPendingOrFailed(gathering())).toBe(true);
    expect(
      hasGatheringPendingOrFailed(
        gathering({
          'tail-checkpoint': 'done',
          'scene-summary': 'done',
          'canon-events': 'done',
          'canon-facts': 'done',
          storylines: 'done',
          relations: 'failed',
          attributes: 'done',
          beliefs: 'done',
          phantoms: 'done',
        }),
      ),
    ).toBe(true);
  });

  it('is false once nothing is pending or failed', () => {
    expect(
      hasGatheringPendingOrFailed(
        gathering({
          'tail-checkpoint': 'done',
          'scene-summary': 'done',
          'canon-events': 'done',
          'canon-facts': 'done',
          storylines: 'done',
          relations: 'skipped',
          attributes: 'done',
          beliefs: 'done',
          phantoms: 'done',
        }),
      ),
    ).toBe(false);
  });
});

describe('hasGatheringGaps', () => {
  it('is false while sections are still pending — auto-continue should run first', () => {
    expect(hasGatheringGaps(gathering({ relations: 'failed' }))).toBe(false);
  });

  it('is true once nothing is pending but some sections failed or were skipped', () => {
    expect(
      hasGatheringGaps(
        gathering({
          'tail-checkpoint': 'done',
          'scene-summary': 'done',
          'canon-events': 'done',
          'canon-facts': 'done',
          storylines: 'done',
          relations: 'failed',
          attributes: 'done',
          beliefs: 'done',
          phantoms: 'skipped',
        }),
      ),
    ).toBe(true);
  });

  it('is false once every section landed as done (nothing to report)', () => {
    expect(
      hasGatheringGaps(
        gathering({
          'tail-checkpoint': 'done',
          'scene-summary': 'done',
          'canon-events': 'done',
          'canon-facts': 'done',
          storylines: 'done',
          relations: 'done',
          attributes: 'done',
          beliefs: 'done',
          phantoms: 'done',
        }),
      ),
    ).toBe(false);
  });
});

describe('getCompletionGatheringSectionUiStatus', () => {
  it('reports running for an in-flight section regardless of its persisted status', () => {
    const status = getCompletionGatheringSectionUiStatus(
      gathering(),
      'tail-checkpoint',
      new Set(['tail-checkpoint']),
    );

    expect(status).toBe('running');
  });

  it('falls back to the persisted status when the section is not in flight', () => {
    const status = getCompletionGatheringSectionUiStatus(
      gathering({ 'tail-checkpoint': 'done' }),
      'tail-checkpoint',
      new Set(),
    );

    expect(status).toBe('done');
  });
});

describe('section labels', () => {
  it('has a Russian label for all 9 sections', () => {
    const sectionIds = Object.keys(STORY_COMPLETION_GATHERING_SECTION_LABELS);

    expect(sectionIds).toHaveLength(9);
    expect(STORY_COMPLETION_GATHERING_SECTION_LABELS['tail-checkpoint']).toBe('Чекпоинт хвоста');
    expect(STORY_COMPLETION_GATHERING_SECTION_LABELS['scene-summary']).toBe('Итог сцены');
    expect(STORY_COMPLETION_GATHERING_SECTION_LABELS.phantoms).toBe('Фантомы');
  });

  it('has a Russian status label for every ui status', () => {
    expect(getCompletionGatheringSectionStatusLabel('pending')).toBe('ожидает');
    expect(getCompletionGatheringSectionStatusLabel('running')).toBe('выполняется…');
    expect(getCompletionGatheringSectionStatusLabel('done')).toBe('готово');
    expect(getCompletionGatheringSectionStatusLabel('skipped')).toBe(
      'пропущена (модель не настроена)',
    );
    expect(getCompletionGatheringSectionStatusLabel('failed')).toBe('ошибка');
  });
});

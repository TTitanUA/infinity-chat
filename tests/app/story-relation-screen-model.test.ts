import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  canHoldStoryRelationPerspective,
  clampRelationStrength,
  createRelationAttributes,
  createRelationForm,
  createRelationPerspectiveDraft,
  emptyRelationPerspectiveDraft,
  formatStoryEntityRef,
  getRelationDeleteErrorMessage,
  getRelationSaveErrorMessage,
  parseRelationPerspectiveBand,
  relationPerspectiveDraftsEqual,
} from '@features/story/story-relation-screen-model';

type StoryEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryRelation = IpcResponse<'storyCodex:listRelations'>[number];
type StorySubjectiveState = IpcResponse<'storyCodex:listEntityPerspectives'>[number];

const timestamp = '2026-06-08T12:00:00.000Z';

describe('story relation screen model', () => {
  it('normalizes relation row attributes into the editable form draft', () => {
    const form = createRelationForm(
      relation({
        attributes: {
          // Legacy fields the editor no longer surfaces are ignored.
          dynamics: ['старый долг', 'новое доверие'],
          summary: 'Соседи по старому дому.',
        },
        relationType: 'союзники',
        strength: 130,
        visibility: 'private',
      }),
    );

    expect(form).toEqual({
      attributes: {
        summary: 'Соседи по старому дому.',
      },
      relationType: 'союзники',
      sourceEntityId: 'character-anna',
      strength: '130',
      targetEntityId: 'location-house',
    });
  });

  it('saves the trimmed summary and preserves untouched legacy attributes', () => {
    const form = createRelationForm(relation());

    expect(
      createRelationAttributes(
        {
          dynamics: 'old dynamics',
          legacy: 'keep',
          notes: 'remove me',
          summary: 'old summary',
        },
        {
          ...form,
          attributes: { summary: '  доверяют ключу  ' },
        },
      ),
    ).toEqual({
      // Legacy keys stay verbatim — only summary is author-editable now.
      dynamics: 'old dynamics',
      legacy: 'keep',
      notes: 'remove me',
      summary: 'доверяют ключу',
    });
  });

  it('clamps relation strength to the allowed editor range', () => {
    expect(clampRelationStrength(-150)).toBe(-100);
    expect(clampRelationStrength(42)).toBe(42);
    expect(clampRelationStrength(150)).toBe(100);
    expect(clampRelationStrength(Number.NaN)).toBe(0);
  });

  it('formats story entity references with ref slugs', () => {
    expect(formatStoryEntityRef(entity())).toBe('Анна (CH_ANNA_1)');
  });

  it('uses operation-specific fallback error messages', () => {
    expect(getRelationSaveErrorMessage('bad')).toBe('Не удалось сохранить связь.');
    expect(getRelationDeleteErrorMessage('bad')).toBe('Не удалось удалить связь.');
    expect(getRelationSaveErrorMessage(new Error('provider failed'))).toBe('provider failed');
  });

  it('builds a per-direction perspective draft from the authored baseline sentiment', () => {
    const states = [
      // Authored baseline for Anna -> Kolya.
      subjectiveState({
        holderEntityId: 'character-anna',
        targetEntityId: 'character-kolya',
        summary: 'Опекает младшего брата.',
        band: 2,
      }),
      // A play-accumulated sentiment under a different key must be ignored.
      subjectiveState({
        holderEntityId: 'character-anna',
        targetEntityId: 'character-kolya',
        stateKey: 'after-quarrel',
        summary: 'Обиделась.',
        band: -1,
      }),
    ];

    expect(createRelationPerspectiveDraft(states, 'character-anna', 'character-kolya')).toEqual({
      summary: 'Опекает младшего брата.',
      band: 2,
    });
    // No baseline for the reverse direction yet.
    expect(createRelationPerspectiveDraft(states, 'character-kolya', 'character-anna')).toBe(
      emptyRelationPerspectiveDraft,
    );
  });

  it('parses the warmth select value, defaulting blanks to null and clamping range', () => {
    expect(parseRelationPerspectiveBand('')).toBeNull();
    expect(parseRelationPerspectiveBand('   ')).toBeNull();
    expect(parseRelationPerspectiveBand('2')).toBe(2);
    expect(parseRelationPerspectiveBand('-3')).toBe(-3);
    expect(parseRelationPerspectiveBand('9')).toBe(3);
    expect(parseRelationPerspectiveBand('not-a-number')).toBeNull();
  });

  it('only lets characters hold a relation perspective', () => {
    expect(canHoldStoryRelationPerspective('character')).toBe(true);
    expect(canHoldStoryRelationPerspective('location')).toBe(false);
    expect(canHoldStoryRelationPerspective('faction')).toBe(false);
    expect(canHoldStoryRelationPerspective('item')).toBe(false);
    expect(canHoldStoryRelationPerspective(undefined)).toBe(false);
  });

  it('treats whitespace-only summary changes as equal drafts', () => {
    expect(
      relationPerspectiveDraftsEqual({ summary: 'тепло', band: 1 }, { summary: '  тепло  ', band: 1 }),
    ).toBe(true);
    expect(
      relationPerspectiveDraftsEqual({ summary: 'тепло', band: 1 }, { summary: 'тепло', band: 2 }),
    ).toBe(false);
    expect(
      relationPerspectiveDraftsEqual({ summary: 'a', band: null }, { summary: 'b', band: null }),
    ).toBe(false);
  });
});

function entity(overrides: Partial<StoryEntity> = {}): StoryEntity {
  return {
    id: 'character-anna',
    projectId: 'project-1',
    kindId: 'character',
    label: 'Анна',
    summary: 'Соседка.',
    visibility: 'assistant-visible',
    attributes: {},
    refSlug: 'CH_ANNA_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function subjectiveState(
  overrides: Partial<StorySubjectiveState> & {
    readonly summary?: string;
    readonly band?: number | null;
  } = {},
): StorySubjectiveState {
  const { summary, band, ...rest } = overrides;

  return {
    id: 'state-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    holderEntityId: 'character-anna',
    targetEntityId: 'character-kolya',
    kind: 'sentiment',
    stateKey: 'baseline',
    value: {
      summary: summary ?? 'Опекает.',
      evidence: ['Задано автором'],
      confidence: 0.9,
      polarity: 0,
      band: band === undefined ? null : band,
      details: {},
      aboutAttribute: null,
    },
    sourceMessageId: null,
    source: 'manual',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...rest,
  };
}

function relation(overrides: Partial<StoryRelation> = {}): StoryRelation {
  return {
    id: 'relation-1',
    projectId: 'project-1',
    sourceEntityId: 'character-anna',
    targetEntityId: 'location-house',
    relationType: 'живет рядом',
    summary: '',
    visibility: 'assistant-visible',
    attributes: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

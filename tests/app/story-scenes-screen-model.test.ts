import { describe, expect, it } from 'vitest';
import {
  buildStoryScenesListSections,
  resolveStorySceneRowTarget,
} from '@features/story/story-scenes-screen-model';
import type { StoryHubSession } from '@features/story/story-project-hub-map-model';

function scene(overrides: Partial<StoryHubSession> = {}): StoryHubSession {
  return {
    id: 'scene-1',
    projectId: 'project-1',
    title: 'Утро забот',
    status: 'active',
    settings: {
      story: { sessionKind: 'scene', phase: 'draft', preparationRequired: true },
    },
    storyTimeOrdinal: null,
    storyTimeLabel: null,
    createdAt: '2026-07-01T07:00:00.000Z',
    updatedAt: '2026-07-01T07:00:00.000Z',
    lastMessageAt: null,
    ...overrides,
  };
}

function sceneWithPhase(
  id: string,
  phase: 'draft' | 'ready' | 'playing' | 'completed',
  overrides: Partial<StoryHubSession> = {},
): StoryHubSession {
  return scene({
    id,
    settings: { story: { sessionKind: 'scene', phase, preparationRequired: phase === 'draft' } },
    ...overrides,
  });
}

describe('buildStoryScenesListSections', () => {
  it('groups scenes into phase sections ordered playing → completed → ready → draft', () => {
    const sections = buildStoryScenesListSections([
      sceneWithPhase('draft-1', 'draft'),
      sceneWithPhase('ready-1', 'ready'),
      sceneWithPhase('playing-1', 'playing'),
      sceneWithPhase('completed-1', 'completed'),
    ]);

    expect(sections.map((section) => section.id)).toEqual([
      'playing',
      'completed',
      'ready',
      'draft',
    ]);
    expect(sections.map((section) => section.rows.map((row) => row.id))).toEqual([
      ['playing-1'],
      ['completed-1'],
      ['ready-1'],
      ['draft-1'],
    ]);
  });

  it('omits empty sections and ignores non-scene sessions', () => {
    const sections = buildStoryScenesListSections([
      sceneWithPhase('completed-1', 'completed'),
      scene({ id: 'chat-1', settings: {} }),
    ]);

    expect(sections.map((section) => section.id)).toEqual(['completed']);
  });

  it('sorts rows inside a section by last activity, freshest first', () => {
    const sections = buildStoryScenesListSections([
      sceneWithPhase('completed-old', 'completed', {
        updatedAt: '2026-07-01T07:00:00.000Z',
        lastMessageAt: '2026-07-02T07:00:00.000Z',
      }),
      sceneWithPhase('completed-new', 'completed', {
        updatedAt: '2026-07-01T07:00:00.000Z',
        lastMessageAt: '2026-07-05T07:00:00.000Z',
      }),
    ]);

    expect(sections[0]?.rows.map((row) => row.id)).toEqual(['completed-new', 'completed-old']);
  });

  it('flags a completing scene (posectional completion gathering) inside the playing section', () => {
    const sections = buildStoryScenesListSections([
      sceneWithPhase('playing-1', 'playing'),
      scene({
        id: 'completing-1',
        settings: { story: { sessionKind: 'scene', phase: 'completing', preparationRequired: false } },
      }),
    ]);
    const playingSection = sections.find((section) => section.id === 'playing');
    const rowsById = new Map(playingSection?.rows.map((row) => [row.id, row]));

    expect(rowsById.get('playing-1')?.isCompleting).toBe(false);
    expect(rowsById.get('completing-1')?.isCompleting).toBe(true);
  });

  it('flags completed scenes with a pending completion review', () => {
    const sections = buildStoryScenesListSections([
      scene({
        id: 'pending-1',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completionReview: { status: 'pending' },
          },
        },
      }),
      scene({
        id: 'applied-1',
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completionReview: { status: 'applied' },
          },
        },
      }),
    ]);

    const rowsById = new Map(sections[0]?.rows.map((row) => [row.id, row]));

    expect(rowsById.get('pending-1')?.pendingReview).toBe(true);
    expect(rowsById.get('applied-1')?.pendingReview).toBe(false);
  });

  it('labels rows with the last activity date (lastMessageAt over updatedAt)', () => {
    const sections = buildStoryScenesListSections([
      sceneWithPhase('playing-1', 'playing', {
        updatedAt: '2026-07-01T07:00:00.000Z',
        lastMessageAt: '2026-07-05T07:00:00.000Z',
      }),
    ]);

    expect(sections[0]?.rows[0]?.updatedLabel).toBe('Обновлена 5 июля 2026 г.');
  });

  it('falls back to a neutral label for an unparsable timestamp and sorts it last', () => {
    const sections = buildStoryScenesListSections([
      sceneWithPhase('broken-1', 'ready', { updatedAt: 'не дата', lastMessageAt: null }),
      sceneWithPhase('fresh-1', 'ready', {
        updatedAt: '2026-07-05T07:00:00.000Z',
        lastMessageAt: null,
      }),
    ]);

    expect(sections[0]?.rows.map((row) => row.id)).toEqual(['fresh-1', 'broken-1']);
    expect(sections[0]?.rows[1]?.updatedLabel).toBe('Обновлена недавно');
  });
});

describe('resolveStorySceneRowTarget', () => {
  it('routes draft and ready scenes to preparation, playing and completed to the session', () => {
    expect(resolveStorySceneRowTarget('draft')).toBe('preparation');
    expect(resolveStorySceneRowTarget('ready')).toBe('preparation');
    expect(resolveStorySceneRowTarget('playing')).toBe('session');
    expect(resolveStorySceneRowTarget('completed')).toBe('session');
  });
});

// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { StoryEntityRow } from '@main/db/schema';
import {
  matchStoryCodexDirectoryEntry,
  pickExtractionArray,
  projectStoryCodexDirectory,
  resolveCodexCandidateClassification,
  type StorySceneCodexDirectoryEntry,
} from '@main/story/story-scene-codex-extraction';

const timestamp = '2026-06-14T10:00:00.000Z';

describe('story scene codex extraction helpers', () => {
  describe('projectStoryCodexDirectory', () => {
    it('reads narrative name and the requested detail attribute', () => {
      const directory = projectStoryCodexDirectory(
        [
          entityRow({
            id: 'rule-1',
            ref_slug: 'CN_RITUAL_1',
            label: 'Обряд',
            attributes_json: { name: 'Цель обряда', fact: 'Обряд привязывает Алину.' },
          }),
        ],
        'fact',
      );

      expect(directory).toEqual([
        {
          id: 'rule-1',
          refSlug: 'CN_RITUAL_1',
          label: 'Обряд',
          name: 'Цель обряда',
          detail: 'Обряд привязывает Алину.',
        },
      ]);
    });

    it('falls back to null refSlug and empty detail when missing', () => {
      const directory = projectStoryCodexDirectory(
        [entityRow({ id: 'quest-1', ref_slug: '   ', attributes_json: {} })],
        'state',
      );

      expect(directory[0]).toMatchObject({ refSlug: null, name: '', detail: '' });
    });
  });

  describe('matchStoryCodexDirectoryEntry', () => {
    const directory: StorySceneCodexDirectoryEntry[] = [
      { id: 'rule-1', refSlug: 'CN_RITUAL_1', label: 'Обряд', name: 'Цель обряда', detail: '' },
      { id: 'rule-2', refSlug: 'CN_OATH_1', label: 'Клятва', name: 'Клятва молчания', detail: '' },
    ];

    it('matches by refSlug first, case-insensitively', () => {
      const matched = matchStoryCodexDirectoryEntry({
        directory,
        refSlugHint: 'cn_oath_1',
        nameHint: 'Цель обряда',
        candidateName: 'неважно',
      });

      expect(matched?.id).toBe('rule-2');
    });

    it('matches by name hint when refSlug is absent', () => {
      const matched = matchStoryCodexDirectoryEntry({
        directory,
        refSlugHint: null,
        nameHint: 'цель обряда',
        candidateName: 'неважно',
      });

      expect(matched?.id).toBe('rule-1');
    });

    it('falls back to the candidate name', () => {
      const matched = matchStoryCodexDirectoryEntry({
        directory,
        refSlugHint: null,
        nameHint: null,
        candidateName: 'Клятва',
      });

      expect(matched?.id).toBe('rule-2');
    });

    it('returns null when nothing matches', () => {
      const matched = matchStoryCodexDirectoryEntry({
        directory,
        refSlugHint: 'CN_UNKNOWN',
        nameHint: 'Новый факт',
        candidateName: 'Новый факт',
      });

      expect(matched).toBeNull();
    });
  });

  describe('resolveCodexCandidateClassification', () => {
    it('creates new candidates when nothing matched', () => {
      expect(
        resolveCodexCandidateClassification({ modelRelation: 'new', matched: false, kind: 'canon' }),
      ).toEqual({ relation: 'new', action: 'create' });
      expect(
        resolveCodexCandidateClassification({
          modelRelation: undefined,
          matched: false,
          kind: 'storyline',
        }),
      ).toEqual({ relation: 'new', action: 'create' });
    });

    it('keeps a standalone conflict as skip when unmatched', () => {
      expect(
        resolveCodexCandidateClassification({
          modelRelation: 'conflict',
          matched: false,
          kind: 'canon',
        }),
      ).toEqual({ relation: 'conflict', action: 'skip' });
    });

    it('updates matched refinements and skips duplicates and conflicts', () => {
      expect(
        resolveCodexCandidateClassification({
          modelRelation: 'refinement',
          matched: true,
          kind: 'canon',
        }),
      ).toEqual({ relation: 'refinement', action: 'update' });
      expect(
        resolveCodexCandidateClassification({
          modelRelation: 'duplicate',
          matched: true,
          kind: 'canon',
        }),
      ).toEqual({ relation: 'duplicate', action: 'skip' });
      expect(
        resolveCodexCandidateClassification({
          modelRelation: 'conflict',
          matched: true,
          kind: 'storyline',
        }),
      ).toEqual({ relation: 'conflict', action: 'skip' });
    });

    it('treats a matched "new" relation as a refinement', () => {
      expect(
        resolveCodexCandidateClassification({ modelRelation: 'new', matched: true, kind: 'canon' }),
      ).toEqual({ relation: 'refinement', action: 'update' });
    });

    it('downgrades evolution to refinement for canon but keeps it for storylines', () => {
      expect(
        resolveCodexCandidateClassification({
          modelRelation: 'evolution',
          matched: true,
          kind: 'canon',
        }),
      ).toEqual({ relation: 'refinement', action: 'update' });
      expect(
        resolveCodexCandidateClassification({
          modelRelation: 'evolution',
          matched: true,
          kind: 'storyline',
        }),
      ).toEqual({ relation: 'evolution', action: 'update' });
    });
  });

  describe('pickExtractionArray', () => {
    it('returns the array itself', () => {
      expect(pickExtractionArray([1, 2], ['facts'])).toEqual([1, 2]);
    });

    it('reads the first matching key', () => {
      expect(pickExtractionArray({ candidates: ['a'] }, ['facts', 'candidates'])).toEqual(['a']);
    });

    it('returns an empty array when no key matches', () => {
      expect(pickExtractionArray({ other: 1 }, ['facts'])).toEqual([]);
      expect(pickExtractionArray('nope', ['facts'])).toEqual([]);
    });
  });
});

function entityRow(overrides: Partial<StoryEntityRow>): StoryEntityRow {
  return {
    id: 'entity-1',
    project_id: 'story-project-1',
    kind_id: 'rule',
    label: 'Сущность',
    ref_slug: 'CN_ENTITY_1',
    summary: '',
    visibility: 'assistant-visible',
    status: 'active',
    attributes_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  } as StoryEntityRow;
}

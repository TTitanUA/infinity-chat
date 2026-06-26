import { describe, expect, it } from 'vitest';
import {
  buildStoryConditionConsolidationDeltas,
  normalizeStoryConditionComparisonTag,
  selectStoryConditionKeepDrops,
  selectStoryConditionSubstringDrops,
} from '@shared/story-condition-consolidation';
import type { StorySceneCondition } from '@shared/story-state';

function cond(tag: string, since = 1): StorySceneCondition {
  return { tag, since };
}

describe('normalizeStoryConditionComparisonTag', () => {
  it('lowercases, folds ё→е, strips trailing punctuation and collapses spaces', () => {
    expect(normalizeStoryConditionComparisonTag('  Испуган.  ')).toBe('испуган');
    expect(normalizeStoryConditionComparisonTag('Слёзы   радости!')).toBe('слезы радости');
  });
});

describe('selectStoryConditionSubstringDrops', () => {
  it('drops a tag that is fully contained in a longer one (more specific wins)', () => {
    const drops = selectStoryConditionSubstringDrops([
      cond('застывшее оцепенение'),
      cond('застывшее оцепенение с лихорадочным любопытством'),
    ]);

    expect(drops).toEqual(['застывшее оцепенение']);
  });

  it('keeps genuinely distinct tags (no containment)', () => {
    const drops = selectStoryConditionSubstringDrops([
      cond('ранен'),
      cond('отравлен'),
      cond('лихорадочное любопытство'),
    ]);

    expect(drops).toEqual([]);
  });

  it('does not drop equal-length near-duplicates (that is the semantic LLM step)', () => {
    // Ни один не строго длиннее другого → детерминированный шаг их не трогает.
    const drops = selectStoryConditionSubstringDrops([
      cond('жгучее любопытство'),
      cond('дикое любопытство!!'),
    ]);

    expect(drops).toEqual([]);
  });
});

describe('selectStoryConditionKeepDrops', () => {
  it('drops everything not in the keep-set and counts matched survivors', () => {
    const conditions = [cond('A'), cond('B'), cond('C')];
    const result = selectStoryConditionKeepDrops(conditions, ['A']);

    expect(result.drops).toEqual(['B', 'C']);
    expect(result.keptMatched).toBe(1);
  });

  it('matches keep tags case/ё-insensitively', () => {
    const result = selectStoryConditionKeepDrops([cond('Зол'), cond('Устал')], ['зол']);

    expect(result.drops).toEqual(['Устал']);
    expect(result.keptMatched).toBe(1);
  });

  it('reports zero matches when the model paraphrased every keep tag (caller must ignore)', () => {
    const conditions = [cond('застывшее оцепенение'), cond('лихорадочное любопытство')];
    const result = selectStoryConditionKeepDrops(conditions, ['оцепенелое волнение']);

    // keptMatched === 0 ⇒ ни один реальный тег не совпал; решение модели применять нельзя.
    expect(result.keptMatched).toBe(0);
    expect(result.drops).toEqual(['застывшее оцепенение', 'лихорадочное любопытство']);
  });
});

describe('buildStoryConditionConsolidationDeltas', () => {
  it('builds clear deltas per entity, deduped by normalized tag', () => {
    const deltas = buildStoryConditionConsolidationDeltas(
      new Map([
        ['e1', ['застывшее оцепенение', 'Застывшее Оцепенение.', 'жгучее любопытство']],
        ['e2', ['ранен']],
      ]),
    );

    expect(deltas).toEqual([
      { entityId: 'e1', op: 'clear', tag: 'застывшее оцепенение' },
      { entityId: 'e1', op: 'clear', tag: 'жгучее любопытство' },
      { entityId: 'e2', op: 'clear', tag: 'ранен' },
    ]);
  });

  it('returns an empty list for an empty map', () => {
    expect(buildStoryConditionConsolidationDeltas(new Map())).toEqual([]);
  });
});

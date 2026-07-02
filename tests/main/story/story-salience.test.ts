// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import {
  buildStorySalienceInterests,
  scoreStorySalience,
  splitStorySalienceSecretText,
  STORY_SALIENCE_MAX_INTERESTS_PER_NPC,
  type StorySalienceInterest,
} from '@main/story/story-salience';
import type { StoryReranker, StoryRerankerSelection } from '@main/story/story-reranker';

const SELECTION: StoryRerankerSelection = {
  modelId: 'r',
  endpoint: 'https://rerank.test',
  model: 'bge',
};

// Фейк реранкера со скорами по тексту документа: ранжирует по убыванию (как настоящий сервер),
// проставляет relevance_score из карты. Нет в карте → −10 (нерелевантный документ — глубоко
// отрицательный логит, как реальный bge-reranker-v2-m3). topK режет как в проде.
function scoringReranker(scoreByText: Record<string, number>): StoryReranker {
  return {
    rerank: vi.fn(async (input) => {
      const ranked = [...input.candidates]
        .map((candidate) => ({ candidate, score: scoreByText[candidate.text] ?? -10 }))
        .sort((left, right) => right.score - left.score)
        .slice(0, input.topK);

      return {
        selected: ranked,
        debug: {
          modelId: 'r',
          query: input.query,
          candidateCount: input.candidates.length,
          topK: input.topK,
          ranked: ranked.map((entry) => ({ id: entry.candidate.id, score: entry.score })),
        },
      };
    }),
  };
}

// Фейк без скоров вовсе (некоторые реранкеры отдают только порядок) — салиентность должна деградировать.
function scorelessReranker(): StoryReranker {
  return {
    rerank: vi.fn(async (input) => ({
      selected: input.candidates.slice(0, input.topK).map((candidate) => ({ candidate })),
      debug: {
        modelId: 'r',
        query: input.query,
        candidateCount: input.candidates.length,
        topK: input.topK,
        ranked: input.candidates.map((candidate) => ({ id: candidate.id })),
      },
    })),
  };
}

function throwingReranker(): StoryReranker {
  return { rerank: vi.fn(async () => Promise.reject(new Error('reranker down'))) };
}

describe('splitStorySalienceSecretText', () => {
  it('splits by newline, trims, drops empties', () => {
    expect(splitStorySalienceSecretText('он вор\n\n  прячет золото  \n')).toEqual([
      'он вор',
      'прячет золото',
    ]);
  });

  it('returns empty for a blank string', () => {
    expect(splitStorySalienceSecretText('   \n  ')).toEqual([]);
  });
});

describe('buildStorySalienceInterests', () => {
  it('flattens goals and secrets per NPC, tagging owner and kind', () => {
    const interests = buildStorySalienceInterests([
      { entityId: 'anna', goals: ['выгородить брата'], secrets: ['она отравительница'] },
      { entityId: 'max', goals: ['найти клад'], secrets: [] },
    ]);

    expect(interests).toEqual<StorySalienceInterest[]>([
      { entityId: 'anna', kind: 'goal', text: 'выгородить брата' },
      { entityId: 'anna', kind: 'secret', text: 'она отравительница' },
      { entityId: 'max', kind: 'goal', text: 'найти клад' },
    ]);
  });

  it('dedupes within an NPC by normalized text, keeping the goal (considered first)', () => {
    const interests = buildStorySalienceInterests([
      { entityId: 'anna', goals: ['Тайна двери'], secrets: ['тайна двери'] },
    ]);

    expect(interests).toEqual<StorySalienceInterest[]>([
      { entityId: 'anna', kind: 'goal', text: 'Тайна двери' },
    ]);
  });

  it('drops blank interests', () => {
    const interests = buildStorySalienceInterests([
      { entityId: 'anna', goals: ['   ', ''], secrets: ['\n'] },
    ]);

    expect(interests).toEqual([]);
  });

  it('caps interests per NPC', () => {
    const many = Array.from({ length: 10 }, (_unused, index) => `цель ${index}`);
    const interests = buildStorySalienceInterests([{ entityId: 'anna', goals: many, secrets: [] }]);

    expect(interests).toHaveLength(STORY_SALIENCE_MAX_INTERESTS_PER_NPC);
  });
});

describe('scoreStorySalience', () => {
  const interests: StorySalienceInterest[] = [
    { entityId: 'anna', kind: 'goal', text: 'выгородить брата' },
    { entityId: 'anna', kind: 'secret', text: 'она отравительница' },
    { entityId: 'max', kind: 'goal', text: 'найти клад' },
  ];

  it('tags the above-floor best interest per NPC with its kind', async () => {
    const reranker = scoringReranker({
      'она отравительница': 1.2,
      'выгородить брата': 0.4,
      'найти клад': -8,
    });

    const tags = await scoreStorySalience({
      reranker,
      selection: SELECTION,
      query: 'кто-то подсыпал яд в котёл',
      interests,
    });

    // anna: лучший интерес — секрет (1.2 > 0.4), берётся он; max ниже порога (−8) → без ярлыка.
    expect(tags.get('anna')).toEqual({ kind: 'secret', text: 'она отравительница' });
    expect(tags.has('max')).toBe(false);
  });

  it('does not tag when every interest is below the floor', async () => {
    const reranker = scoringReranker({ 'выгородить брата': -6, 'найти клад': -7 });

    const tags = await scoreStorySalience({
      reranker,
      selection: SELECTION,
      query: 'о погоде',
      interests,
    });

    expect(tags.size).toBe(0);
  });

  it('keeps only the top-N most salient NPCs (maxTagged)', async () => {
    const wide: StorySalienceInterest[] = [
      { entityId: 'a', kind: 'goal', text: 'ga' },
      { entityId: 'b', kind: 'goal', text: 'gb' },
      { entityId: 'c', kind: 'goal', text: 'gc' },
    ];
    const reranker = scoringReranker({ ga: 1.5, gb: 1.0, gc: 0.5 });

    const tags = await scoreStorySalience({
      reranker,
      selection: SELECTION,
      query: 'q',
      interests: wide,
      maxTagged: 2,
    });

    expect([...tags.keys()].sort()).toEqual(['a', 'b']);
  });

  it('honors a custom minScore', async () => {
    const reranker = scoringReranker({ 'найти клад': 0.55 });

    const tags = await scoreStorySalience({
      reranker,
      selection: SELECTION,
      query: 'клад',
      interests,
      minScore: 0.7,
    });

    expect(tags.size).toBe(0);
  });

  it('firewall: a high-scoring interest tags only its own owner', async () => {
    const reranker = scoringReranker({ 'она отравительница': 1.3 });

    const tags = await scoreStorySalience({
      reranker,
      selection: SELECTION,
      query: 'яд',
      interests,
    });

    expect(tags.has('anna')).toBe(true);
    expect(tags.has('max')).toBe(false);
  });

  it('degrades to no-op when the reranker returns no scores', async () => {
    const tags = await scoreStorySalience({
      reranker: scorelessReranker(),
      selection: SELECTION,
      query: 'яд',
      interests,
    });

    expect(tags.size).toBe(0);
  });

  it('degrades to no-op when the reranker throws (fail-soft)', async () => {
    const tags = await scoreStorySalience({
      reranker: throwingReranker(),
      selection: SELECTION,
      query: 'яд',
      interests,
    });

    expect(tags.size).toBe(0);
  });

  it('skips the reranker call for an empty query or no interests', async () => {
    const reranker = scoringReranker({});

    expect(
      (await scoreStorySalience({ reranker, selection: SELECTION, query: '  ', interests })).size,
    ).toBe(0);
    expect(
      (await scoreStorySalience({ reranker, selection: SELECTION, query: 'q', interests: [] })).size,
    ).toBe(0);
    expect(reranker.rerank).not.toHaveBeenCalled();
  });
});

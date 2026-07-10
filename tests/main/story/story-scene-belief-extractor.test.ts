import { describe, expect, it } from 'vitest';
import {
  parseStorySceneBeliefExtraction,
  parseStorySceneBeliefRegeneration,
} from '@main/story/story-scene-belief-extractor';
import type { StorySceneCodexDirectoryEntry } from '@main/story/story-scene-codex-extraction';
import type { StoryCompletionBeliefChange } from '@shared/story-completion';

const directory: StorySceneCodexDirectoryEntry[] = [
  { id: 'anna', refSlug: 'CH_ANNA', label: 'Anna', name: 'Анна', detail: '' },
  { id: 'ben', refSlug: 'CH_BEN', label: 'Ben', name: 'Бен', detail: '' },
];

describe('parseStorySceneBeliefExtraction', () => {
  it('resolves holder/target and keeps an explicit sentiment', () => {
    const raw = JSON.stringify({
      beliefs: [
        {
          holder: 'Анна',
          target: 'Бен',
          kind: 'sentiment',
          stateKey: 'доверие',
          summary: 'Анна доверяет Бену после боя.',
          confidence: 0.8,
        },
      ],
    });

    const changes = parseStorySceneBeliefExtraction(raw, directory);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      action: 'create',
      result: {
        holderEntityId: 'anna',
        targetEntityId: 'ben',
        kind: 'sentiment',
        stateKey: 'доверие',
        summary: 'Анна доверяет Бену после боя.',
        confidence: 0.8,
      },
    });
  });

  it('derives a state key, defaults kind to belief, and honours duplicate as skip', () => {
    const raw = JSON.stringify({
      beliefs: [
        { holder: 'CH_ANNA', target: 'CH_BEN', summary: 'Анна считает Бена надёжным.', relation: 'duplicate' },
      ],
    });

    const changes = parseStorySceneBeliefExtraction(raw, directory);

    expect(changes[0]).toMatchObject({
      action: 'skip',
      result: { kind: 'belief', stateKey: 'about-ch-ben' },
    });
  });

  it('drops beliefs whose holder or target do not resolve', () => {
    const raw = JSON.stringify({
      beliefs: [{ holder: 'Анна', target: 'Тень', summary: 'Анна боится тени.' }],
    });

    expect(parseStorySceneBeliefExtraction(raw, directory)).toEqual([]);
  });

  it('replaces a parroted example stateKey with the deterministic fallback for the actual target', () => {
    const raw = JSON.stringify({
      beliefs: [
        {
          holder: 'Анна',
          target: 'Бен',
          kind: 'belief',
          stateKey: 'about-player',
          summary: 'Анна считает Бена надёжным.',
        },
      ],
    });

    const changes = parseStorySceneBeliefExtraction(raw, directory);

    expect(changes[0]).toMatchObject({ result: { stateKey: 'about-ch-ben' } });
  });

  it('keeps a model-provided about-<refSlug> key that already matches the target', () => {
    const raw = JSON.stringify({
      beliefs: [
        {
          holder: 'Анна',
          target: 'Бен',
          kind: 'belief',
          stateKey: 'about-ch-ben',
          summary: 'Анна считает Бена надёжным.',
        },
      ],
    });

    const changes = parseStorySceneBeliefExtraction(raw, directory);

    expect(changes[0]).toMatchObject({ result: { stateKey: 'about-ch-ben' } });
  });

  it('keeps a thematic stateKey without the about- prefix', () => {
    const raw = JSON.stringify({
      beliefs: [
        {
          holder: 'Анна',
          target: 'Бен',
          kind: 'sentiment',
          stateKey: 'доверие',
          summary: 'Анна доверяет Бену.',
        },
      ],
    });

    const changes = parseStorySceneBeliefExtraction(raw, directory);

    expect(changes[0]).toMatchObject({ result: { stateKey: 'доверие' } });
  });

  it('null in optional fields (kind, stateKey, note, relation) does not kill the item (nullish, not optional)', () => {
    const raw = JSON.stringify({
      beliefs: [
        {
          holder: 'Анна',
          target: 'Бен',
          kind: null,
          stateKey: null,
          summary: 'Анна считает Бена надёжным.',
          note: null,
          relation: null,
        },
      ],
    });

    const changes = parseStorySceneBeliefExtraction(raw, directory);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      action: 'create',
      result: {
        holderEntityId: 'anna',
        targetEntityId: 'ben',
        kind: 'belief',
        stateKey: 'about-ch-ben',
        summary: 'Анна считает Бена надёжным.',
        note: '',
      },
    });
  });
});

describe('parseStorySceneBeliefRegeneration', () => {
  it('rewrites prose/kind/confidence and keeps the fixed holder and target', () => {
    const raw = JSON.stringify({
      change: {
        kind: 'sentiment',
        stateKey: 'неприязнь',
        summary: 'Анна теперь сторонится Бена.',
        confidence: 0.4,
        note: 'После ссоры.',
      },
    });

    const regenerated = parseStorySceneBeliefRegeneration(raw, beliefCandidate());

    expect(regenerated).toMatchObject({
      action: 'create',
      result: {
        holderEntityId: 'anna',
        targetEntityId: 'ben',
        kind: 'sentiment',
        stateKey: 'неприязнь',
        summary: 'Анна теперь сторонится Бена.',
        confidence: 0.4,
        note: 'После ссоры.',
      },
    });
  });

  it('honours duplicate as skip and falls back to the draft on unusable JSON', () => {
    expect(
      parseStorySceneBeliefRegeneration(
        JSON.stringify({ change: { relation: 'duplicate' } }),
        beliefCandidate(),
      ).action,
    ).toBe('skip');

    const fallback = parseStorySceneBeliefRegeneration('not json {', beliefCandidate());

    expect(fallback.result.summary).toBe('Анна считает Бена надёжным.');
    expect(fallback.action).toBe('create');
  });

  it('rejects a parroted about-player stateKey and keeps the candidate stateKey computed for its target', () => {
    const raw = JSON.stringify({
      change: {
        kind: 'belief',
        stateKey: 'about-player',
        summary: 'Анна снова считает Бена надёжным.',
        confidence: 0.5,
      },
    });

    const regenerated = parseStorySceneBeliefRegeneration(raw, beliefCandidate());

    expect(regenerated.result.stateKey).toBe('about-ch-ben');
  });
});

function beliefCandidate(): StoryCompletionBeliefChange {
  return {
    id: 'belief-change-1',
    action: 'create',
    result: {
      holderEntityId: 'anna',
      holderLabel: 'Анна',
      targetEntityId: 'ben',
      targetLabel: 'Бен',
      kind: 'belief',
      stateKey: 'about-ch-ben',
      summary: 'Анна считает Бена надёжным.',
      confidence: 0.6,
      note: '',
    },
    decision: 'approved',
  };
}

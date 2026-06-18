import { describe, expect, it } from 'vitest';
import { parseStorySceneBeliefExtraction } from '@main/story/story-scene-belief-extractor';
import type { StorySceneCodexDirectoryEntry } from '@main/story/story-scene-codex-extraction';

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
});

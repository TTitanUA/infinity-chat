import { describe, expect, it } from 'vitest';
import type { JsonValue } from '@main/db/schema';
import { parseStorySceneAttributeExtraction } from '@main/story/story-scene-attribute-extractor';
import type { StorySceneCodexDirectoryEntry } from '@main/story/story-scene-codex-extraction';

const directory: StorySceneCodexDirectoryEntry[] = [
  { id: 'anna', refSlug: 'CH_ANNA', label: 'Anna', name: 'Анна', detail: '' },
];

const attributesById = new Map<string, Record<string, JsonValue>>([
  ['anna', { mood: 'спокойная' }],
]);

describe('parseStorySceneAttributeExtraction', () => {
  it('resolves the entity and records the prior value for a changed attribute', () => {
    const raw = JSON.stringify({
      changes: [
        { entity: 'Анна', attributeKey: 'mood', value: 'встревоженная', visibility: 'public' },
      ],
    });

    const changes = parseStorySceneAttributeExtraction(raw, directory, attributesById);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      action: 'update',
      existingAttributeValue: 'спокойная',
      result: {
        entityId: 'anna',
        attributeKey: 'mood',
        value: 'встревоженная',
        visibility: 'public',
      },
    });
  });

  it('marks an unchanged value as skip and drops unknown entities', () => {
    const raw = JSON.stringify({
      changes: [
        { entity: 'CH_ANNA', attributeKey: 'mood', value: 'спокойная' },
        { entity: 'Незнакомец', attributeKey: 'mood', value: 'злой' },
      ],
    });

    const changes = parseStorySceneAttributeExtraction(raw, directory, attributesById);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ action: 'skip', result: { entityId: 'anna' } });
  });
});

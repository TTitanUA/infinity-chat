import { describe, expect, it } from 'vitest';
import type { JsonValue } from '@main/db/schema';
import {
  parseStorySceneAttributeExtraction,
  parseStorySceneAttributeRegeneration,
} from '@main/story/story-scene-attribute-extractor';
import type { StorySceneCodexDirectoryEntry } from '@main/story/story-scene-codex-extraction';
import type { StoryCompletionAttributeChange } from '@shared/story-completion';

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

describe('parseStorySceneAttributeRegeneration', () => {
  it('rewrites value/visibility, keeps the entity, and recomputes update vs prior value', () => {
    const raw = JSON.stringify({
      change: { value: 'подавленная', visibility: 'private', note: 'После ссоры.' },
    });

    const regenerated = parseStorySceneAttributeRegeneration(raw, attributeCandidate());

    expect(regenerated).toMatchObject({
      action: 'update',
      result: {
        entityId: 'anna',
        attributeKey: 'mood',
        value: 'подавленная',
        visibility: 'private',
        note: 'После ссоры.',
      },
    });
  });

  it('marks a value matching the prior attribute as skip', () => {
    const raw = JSON.stringify({ change: { value: 'спокойная' } });

    const regenerated = parseStorySceneAttributeRegeneration(raw, attributeCandidate());

    expect(regenerated.action).toBe('skip');
  });

  it('falls back to the candidate draft when JSON is unusable', () => {
    const regenerated = parseStorySceneAttributeRegeneration('not json {', attributeCandidate());

    expect(regenerated.result.value).toBe('встревоженная');
    expect(regenerated.action).toBe('update');
  });
});

function attributeCandidate(): StoryCompletionAttributeChange {
  return {
    id: 'attr-change-1',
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
  };
}

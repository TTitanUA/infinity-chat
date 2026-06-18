import { describe, expect, it } from 'vitest';
import type { StoryRelationRow } from '@main/db/schema';
import { parseStorySceneRelationExtraction } from '@main/story/story-scene-relation-extractor';
import type { StorySceneCodexDirectoryEntry } from '@main/story/story-scene-codex-extraction';

const directory: StorySceneCodexDirectoryEntry[] = [
  { id: 'anna', refSlug: 'CH_ANNA', label: 'Anna', name: 'Анна', detail: '' },
  { id: 'ben', refSlug: 'CH_BEN', label: 'Ben', name: 'Бен', detail: '' },
];

describe('parseStorySceneRelationExtraction', () => {
  it('resolves endpoints and classifies a new relation', () => {
    const raw = JSON.stringify({
      relations: [
        {
          source: 'Анна',
          target: 'Бен',
          relationType: 'союзник',
          strength: 3,
          visibility: 'assistant-visible',
          note: 'Сражались бок о бок.',
          relation: 'new',
        },
      ],
    });

    const changes = parseStorySceneRelationExtraction(raw, directory, []);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      relation: 'new',
      action: 'create',
      existingRelation: null,
      result: {
        sourceEntityId: 'anna',
        targetEntityId: 'ben',
        relationType: 'союзник',
        strength: 3,
        visibility: 'assistant-visible',
        note: 'Сражались бок о бок.',
      },
    });
  });

  it('matches an existing relation by source→target→type and classifies as update', () => {
    const existing: StoryRelationRow[] = [
      relationRow({
        id: 'rel-1',
        source_entity_id: 'anna',
        target_entity_id: 'ben',
        relation_type: 'союзник',
        strength: 2,
      }),
    ];
    const raw = JSON.stringify({
      relations: [{ source: 'CH_ANNA', target: 'CH_BEN', relationType: 'Союзник', strength: 5 }],
    });

    const changes = parseStorySceneRelationExtraction(raw, directory, existing);

    expect(changes[0]).toMatchObject({
      relation: 'refinement',
      action: 'update',
      existingRelation: { id: 'rel-1', relationType: 'союзник', strength: 2 },
      result: { sourceEntityId: 'anna', targetEntityId: 'ben', strength: 5 },
    });
  });

  it('skips relations whose endpoints do not resolve to known entities', () => {
    const raw = JSON.stringify({
      relations: [
        { source: 'Анна', target: 'Призрак', relationType: 'боится', relation: 'new' },
        { source: 'Анна', target: 'Анна', relationType: 'сам с собой', relation: 'new' },
      ],
    });

    expect(parseStorySceneRelationExtraction(raw, directory, [])).toEqual([]);
  });
});

function relationRow(overrides: Partial<StoryRelationRow>): StoryRelationRow {
  return {
    id: 'rel-x',
    project_id: 'project-1',
    source_entity_id: 'anna',
    target_entity_id: 'ben',
    relation_type: 'союзник',
    strength: 0,
    status: 'active',
    visibility: 'assistant-visible',
    attributes_json: {},
    created_at: '2026-06-18T10:00:00.000Z',
    updated_at: '2026-06-18T10:00:00.000Z',
    ...overrides,
  } as StoryRelationRow;
}

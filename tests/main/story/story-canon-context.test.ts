// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProjectRow, SessionRow, StoryEntityRow, StoryRelationRow } from '@main/db/schema';
import { buildStoryCanonContext } from '@main/story/story-canon-context';

const timestamp = '2026-06-21T10:00:00.000Z';

function storyEntity(overrides: Partial<StoryEntityRow> = {}): StoryEntityRow {
  return {
    attributes_json: {},
    attribute_visibility_json: {},
    created_at: timestamp,
    id: 'entity',
    kind_id: 'character',
    label: 'Entity',
    project_id: 'project-1',
    ref_slug: 'CH_X_1',
    status: 'active',
    summary: '',
    updated_at: timestamp,
    visibility: 'assistant-visible',
    ...overrides,
  };
}

function relation(overrides: Partial<StoryRelationRow> = {}): StoryRelationRow {
  return {
    attributes_json: {},
    created_at: timestamp,
    id: 'rel',
    project_id: 'project-1',
    relation_type: 'союзник',
    source_entity_id: 'anna',
    status: 'active',
    strength: 3,
    target_entity_id: 'max',
    updated_at: timestamp,
    visibility: 'assistant-visible',
    ...overrides,
  };
}

function repositoriesWith(input: {
  readonly entities: readonly StoryEntityRow[];
  readonly relations: readonly StoryRelationRow[];
}) {
  return {
    storyCodex: {
      listEntities: vi.fn(async () => input.entities),
      listEvents: vi.fn(async () => []),
      listRelations: vi.fn(async () => input.relations),
    },
  } as never;
}

describe('buildStoryCanonContext relation theme-entity guard', () => {
  it('excludes relations whose endpoint is a rule/quest theme entity, keeps actor relations', async () => {
    const entities = [
      storyEntity({ id: 'anna', label: 'Анна', ref_slug: 'CH_ANNA_1' }),
      storyEntity({ id: 'max', label: 'Макс', ref_slug: 'CH_MAX_1' }),
      storyEntity({
        id: 'rule-1',
        kind_id: 'rule',
        label: 'Жанр истории — психологический реализм',
        ref_slug: 'CN_GENRE_1',
      }),
    ];
    const relations = [
      relation({ id: 'r-ok', source_entity_id: 'anna', target_entity_id: 'max' }),
      relation({
        id: 'r-leak',
        source_entity_id: 'rule-1',
        target_entity_id: 'max',
        relation_type: 'определение природы',
      }),
    ];

    const context = await buildStoryCanonContext({
      repositories: repositoriesWith({ entities, relations }),
      project: { id: 'project-1' } as ProjectRow,
      session: { id: 'session-1' } as SessionRow,
      entities,
    });

    expect(context.relationCount).toBe(1);
    const content = context.message?.content ?? '';
    expect(content).toContain('Анна');
    expect(content).toContain('союзник');
    // The rule-targeted relation never reaches the writer's "Связи:" block.
    expect(content).not.toContain('определение природы');
    expect(content).not.toContain('психологический реализм → ');
  });
});

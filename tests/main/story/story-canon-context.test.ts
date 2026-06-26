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
    reach_json: { all: true, holders: [] },
    relation_type: 'союзник',
    source_entity_id: 'anna',
    status: 'active',
    target_entity_id: 'max',
    updated_at: timestamp,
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

describe('buildStoryCanonContext', () => {
  it('keeps relations out of the canon block (Ф2: relations are per-holder, off-canon)', async () => {
    const entities = [
      storyEntity({ id: 'anna', label: 'Анна', ref_slug: 'CH_ANNA_1' }),
      storyEntity({ id: 'max', label: 'Макс', ref_slug: 'CH_MAX_1' }),
    ];
    const relations = [
      relation({ id: 'r-ok', source_entity_id: 'anna', target_entity_id: 'max' }),
    ];

    const context = await buildStoryCanonContext({
      repositories: repositoriesWith({ entities, relations }),
      project: { id: 'project-1' } as ProjectRow,
      session: { id: 'session-1' } as SessionRow,
      entities,
    });

    const content = context.message?.content ?? '';
    // Сущности в каноне есть...
    expect(content).toContain('Анна');
    // ...а связи — нет: канон = плоские мирознаемые факты, связи живут per-holder (Ф2/П5).
    expect(content).not.toContain('Связи:');
    expect(content).not.toContain('союзник');
    expect(content).not.toContain('->');
  });

  it('excludes private (non-world-known) entities — canon is the reach=all slice (Ф3)', async () => {
    const entities = [
      storyEntity({ id: 'anna', label: 'Анна', ref_slug: 'CH_ANNA_1', visibility: 'user-visible' }),
      // Приватная сущность = reach НЕ «все» → не канон, в мирознаемый блок не попадает.
      storyEntity({ id: 'ghost', label: 'Призрак', ref_slug: 'CH_GHOST_1', visibility: 'private' }),
    ];

    const context = await buildStoryCanonContext({
      repositories: repositoriesWith({ entities, relations: [] }),
      project: { id: 'project-1' } as ProjectRow,
      session: { id: 'session-1' } as SessionRow,
      entities,
    });

    const content = context.message?.content ?? '';
    expect(content).toContain('Анна');
    expect(content).not.toContain('Призрак');
    expect(context.entityCount).toBe(1);
  });
});

// @vitest-environment node

import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Repositories } from '@main/db/repositories';
import type { StoryCodexEventWithLinks } from '@main/db/repositories/story-codex';
import type { StoryEntityRow } from '@main/db/schema';
import { createStoryCanonSemanticReindexer } from '@main/story/story-canon-semantic-reindexer';

const timestamp = '2026-05-25T10:00:00.000Z';

function entityRow(overrides: Partial<StoryEntityRow> = {}): StoryEntityRow {
  return {
    id: randomUUID(),
    project_id: 'project-1',
    kind_id: 'character',
    label: 'Анна',
    ref_slug: 'CH_ANNA_1',
    summary: 'Соседка у фонтана.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

function eventRow(overrides: Partial<StoryCodexEventWithLinks> = {}): StoryCodexEventWithLinks {
  return {
    id: randomUUID(),
    project_id: 'project-1',
    session_id: null,
    scene_key: 'Двор',
    story_time: 'утро',
    status: 'canon',
    summary: 'Анна нашла воду у старого фонтана.',
    source_message_id: null,
    attributes_json: {},
    created_at: timestamp,
    entity_links: [],
    ...overrides,
  };
}

describe('story canon semantic reindexer', () => {
  it('reindexes story entities and events under the project indexing lock', async () => {
    const entity = entityRow();
    const event = eventRow();
    const projects = {
      withProjectIndexingLock: vi.fn(
        async (_projectId: string, operation: () => Promise<unknown>) => operation(),
      ),
    };
    const storyCodex = {
      listEntities: vi.fn(async () => [entity]),
      listEvents: vi.fn(async () => [event]),
    };
    const storyCanonSemanticIndexer = {
      upsertEntity: vi.fn(async () => undefined),
      upsertEvent: vi.fn(async () => undefined),
    };
    const reindexer = createStoryCanonSemanticReindexer({
      repositories: { projects, storyCodex } as unknown as Pick<
        Repositories,
        'projects' | 'storyCodex'
      >,
      storyCanonSemanticIndexer,
    });

    await expect(reindexer.reindexProject('project-1')).resolves.toEqual({
      projectId: 'project-1',
      entityRows: 1,
      eventRows: 1,
      skipped: false,
    });

    expect(projects.withProjectIndexingLock).toHaveBeenCalledWith(
      'project-1',
      expect.any(Function),
    );
    expect(storyCodex.listEntities).toHaveBeenCalledWith({
      projectId: 'project-1',
      includeArchived: true,
    });
    expect(storyCodex.listEvents).toHaveBeenCalledWith({
      projectId: 'project-1',
      includeArchived: true,
    });
    expect(storyCanonSemanticIndexer.upsertEntity).toHaveBeenCalledWith(entity);
    expect(storyCanonSemanticIndexer.upsertEvent).toHaveBeenCalledWith(event);
  });

  it('skips reindexing when the project was deleted before the lock is acquired', async () => {
    const projects = {
      withProjectIndexingLock: vi.fn(async () => null),
    };
    const storyCodex = {
      listEntities: vi.fn(),
      listEvents: vi.fn(),
    };
    const storyCanonSemanticIndexer = {
      upsertEntity: vi.fn(),
      upsertEvent: vi.fn(),
    };
    const reindexer = createStoryCanonSemanticReindexer({
      repositories: { projects, storyCodex } as unknown as Pick<
        Repositories,
        'projects' | 'storyCodex'
      >,
      storyCanonSemanticIndexer,
    });

    await expect(reindexer.reindexProject('project-1')).resolves.toEqual({
      projectId: 'project-1',
      entityRows: 0,
      eventRows: 0,
      skipped: true,
    });

    expect(storyCodex.listEntities).not.toHaveBeenCalled();
    expect(storyCodex.listEvents).not.toHaveBeenCalled();
    expect(storyCanonSemanticIndexer.upsertEntity).not.toHaveBeenCalled();
    expect(storyCanonSemanticIndexer.upsertEvent).not.toHaveBeenCalled();
  });
});

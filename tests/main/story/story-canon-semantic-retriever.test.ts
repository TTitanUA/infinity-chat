// @vitest-environment node

import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Repositories } from '@main/db/repositories';
import type { StoryEntityRow } from '@main/db/schema';
import type { StoryCodexEventWithLinks } from '@main/db/repositories/story-codex';
import { createStoryCanonSemanticRetriever } from '@main/story/story-canon-semantic-retriever';
import type { EmbeddingRuntime } from '@main/rag/embedding-runtime';
import { qdrantCollections } from '@main/rag/qdrant-collections';

const timestamp = '2026-05-25T10:00:00.000Z';

function embeddingRuntimeFixture(): EmbeddingRuntime {
  return {
    dimensions: 3,
    metadata: {
      kind: 'hash-fallback',
      model: 'local-hash',
      name: 'local-hash-v1',
      version: '1',
      dimensions: 3,
      localOnly: true,
    },
    name: 'local-hash-v1',
    version: '1',
    isFallback: true,
    embed: vi.fn(async () => [[0.1, 0.2, 0.3]]),
  };
}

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

describe('story canon semantic retriever', () => {
  it('hydrates semantic hits and rechecks story canon status from Postgres', async () => {
    const visibleEntity = entityRow({ label: 'VISIBLE_ENTITY', ref_slug: 'CH_VISIBLE_ENTITY_1' });
    // Легаси-поле visibility='private' в БД (снос entity-visibility, миграций нет) больше НЕ
    // влияет на результат — active-сущность всегда мирознаема, только status решает членство.
    const legacyPrivateEntity = entityRow({
      label: 'LEGACY_PRIVATE_ENTITY_VISIBLE',
      ref_slug: 'CH_LEGACY_PRIVATE_ENTITY_VISIBLE_1',
      visibility: 'private',
    });
    const archivedEntity = entityRow({
      label: 'ARCHIVED_ENTITY_SECRET',
      ref_slug: 'CH_ARCHIVED_ENTITY_SECRET_1',
      status: 'archived',
    });
    const otherProjectEntity = entityRow({
      label: 'OTHER_PROJECT_ENTITY_SECRET',
      ref_slug: 'CH_OTHER_PROJECT_ENTITY_SECRET_1',
      project_id: 'project-2',
    });
    const projectEvent = eventRow({ summary: 'VISIBLE_PROJECT_EVENT', session_id: null });
    const currentSessionEvent = eventRow({
      summary: 'VISIBLE_CURRENT_SESSION_EVENT',
      session_id: 'session-1',
    });
    const otherSessionEvent = eventRow({
      summary: 'OTHER_SESSION_EVENT_SECRET',
      session_id: 'session-2',
    });
    const draftEvent = eventRow({ summary: 'DRAFT_EVENT_SECRET', status: 'draft' });
    const repositories = {
      storyCodex: {
        listEntities: vi.fn(async () => [
          visibleEntity,
          legacyPrivateEntity,
          archivedEntity,
          otherProjectEntity,
        ]),
        listEvents: vi.fn(async () => [
          projectEvent,
          currentSessionEvent,
          otherSessionEvent,
          draftEvent,
        ]),
      },
    } as unknown as Repositories;
    const embeddingRuntime = embeddingRuntimeFixture();
    const semanticIndex = {
      upsert: vi.fn(),
      search: vi
        .fn()
        .mockResolvedValueOnce([
          { id: legacyPrivateEntity.id, score: 0.99 },
          { id: visibleEntity.id, score: 0.91 },
          { id: archivedEntity.id, score: 0.89 },
          { id: otherProjectEntity.id, score: 0.88 },
        ])
        .mockResolvedValueOnce([
          { id: otherSessionEvent.id, score: 0.95 },
          { id: currentSessionEvent.id, score: 0.93 },
          { id: draftEvent.id, score: 0.9 },
          { id: projectEvent.id, score: 0.87 },
        ]),
      deleteByIds: vi.fn(),
    };
    const ensureCollections = vi.fn(async () => undefined);
    const retriever = createStoryCanonSemanticRetriever({
      repositories,
      embeddingRuntime,
      semanticIndex,
      ensureCollections,
    });

    const result = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'фонтан Анны',
    });

    expect(embeddingRuntime.embed).toHaveBeenCalledWith(['фонтан Анны']);
    expect(ensureCollections.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY).toBeLessThan(
      semanticIndex.search.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
    expect(semanticIndex.search).toHaveBeenCalledWith(qdrantCollections.narrativeEntities, {
      vector: [0.1, 0.2, 0.3],
      limit: expect.any(Number),
      filter: { projectId: 'project-1' },
    });
    expect(semanticIndex.search).toHaveBeenCalledWith(qdrantCollections.narrativeEvents, {
      vector: [0.1, 0.2, 0.3],
      limit: expect.any(Number),
      filter: { projectId: 'project-1' },
    });
    // Порядок по убыванию score: legacy-private (0.99) теперь ВКЛЮЧЕНА (снос entity-visibility),
    // архивная и чужого проекта — по-прежнему исключены. result несёт только id (не лейблы),
    // поэтому позитивная проверка присутствия идёт через entityIds, а не через JSON.stringify.
    expect(result.entityIds).toEqual([legacyPrivateEntity.id, visibleEntity.id]);
    expect(result.eventIds).toEqual([currentSessionEvent.id, projectEvent.id]);
    expect(JSON.stringify(result)).not.toContain('ARCHIVED_ENTITY_SECRET');
    expect(JSON.stringify(result)).not.toContain('OTHER_PROJECT_ENTITY_SECRET');
    expect(JSON.stringify(result)).not.toContain('OTHER_SESSION_EVENT_SECRET');
    expect(JSON.stringify(result)).not.toContain('DRAFT_EVENT_SECRET');
  });

  it('runs a project reindex retry once even when some story canon rows already have semantic hits', async () => {
    const visibleEntity = entityRow({
      label: 'VISIBLE_REINDEXED_ENTITY',
      ref_slug: 'CH_VISIBLE_REINDEXED_ENTITY_1',
    });
    const visibleEvent = eventRow({ summary: 'VISIBLE_REINDEXED_EVENT', session_id: null });
    const repositories = {
      storyCodex: {
        listEntities: vi.fn(async () => [visibleEntity]),
        listEvents: vi.fn(async () => [visibleEvent]),
      },
    } as unknown as Repositories;
    const embeddingRuntime = embeddingRuntimeFixture();
    const semanticIndex = {
      upsert: vi.fn(),
      search: vi
        .fn(async () => [])
        .mockResolvedValueOnce([{ id: visibleEntity.id, score: 0.91 }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: visibleEntity.id, score: 0.91 }])
        .mockResolvedValueOnce([{ id: visibleEvent.id, score: 0.89 }]),
      deleteByIds: vi.fn(),
    };
    const storyCanonSemanticReindexer = {
      reindexProject: vi.fn(async () => ({
        projectId: 'project-1',
        entityRows: 1,
        eventRows: 1,
        skipped: false,
      })),
    };
    const retriever = createStoryCanonSemanticRetriever({
      repositories,
      embeddingRuntime,
      semanticIndex,
      storyCanonSemanticReindexer,
    });

    const result = await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'старый канон',
    });

    expect(storyCanonSemanticReindexer.reindexProject).toHaveBeenCalledWith('project-1');
    expect(semanticIndex.search).toHaveBeenCalledTimes(4);
    expect(result.entityIds).toEqual([visibleEntity.id]);
    expect(result.eventIds).toEqual([visibleEvent.id]);

    await retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'старый канон снова',
    });

    expect(storyCanonSemanticReindexer.reindexProject).toHaveBeenCalledTimes(1);
  });

  it('coalesces concurrent project reindex retries', async () => {
    let resolveReindex: ((value: unknown) => void) | undefined;
    const reindexGate = new Promise((resolve) => {
      resolveReindex = resolve;
    });
    const repositories = {
      storyCodex: {
        listEntities: vi.fn(async () => []),
        listEvents: vi.fn(async () => []),
      },
    } as unknown as Repositories;
    const semanticIndex = {
      upsert: vi.fn(),
      search: vi.fn(async () => []),
      deleteByIds: vi.fn(),
    };
    const storyCanonSemanticReindexer = {
      reindexProject: vi.fn(async () => {
        await reindexGate;

        return {
          projectId: 'project-1',
          entityRows: 0,
          eventRows: 0,
          skipped: false,
        };
      }),
    };
    const retriever = createStoryCanonSemanticRetriever({
      repositories,
      embeddingRuntime: embeddingRuntimeFixture(),
      semanticIndex,
      storyCanonSemanticReindexer,
    });

    const first = retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'старый канон',
    });
    await vi.waitFor(() => {
      expect(storyCanonSemanticReindexer.reindexProject).toHaveBeenCalledTimes(1);
    });

    const second = retriever.retrieve({
      projectId: 'project-1',
      sessionId: 'session-1',
      query: 'старый канон параллельно',
    });
    await Promise.resolve();

    expect(storyCanonSemanticReindexer.reindexProject).toHaveBeenCalledTimes(1);

    resolveReindex?.(undefined);
    await Promise.all([first, second]);

    expect(storyCanonSemanticReindexer.reindexProject).toHaveBeenCalledTimes(1);
  });
});

# Infinity Chat v1.1 Stage 0 Scope Semantics And Runtime Observability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Follow TDD: write or update the failing test first, run it red, implement, then run it green.

**Goal:** make chat memory scope inclusion deterministic and make every memory record that enters a provider request inspectable through safe journal metadata.

**Architecture:** keep Postgres as the canonical visibility authority and Qdrant as a rebuildable candidate source. Repository queries decide which memory rows are visible to a project/session, semantic retrieval searches only the necessary Qdrant slices, and chat runtime journals ids/scope/source metadata without raw memory content.

**Tech Stack:** Electron main process, TypeScript, Kysely/Postgres, Qdrant semantic index abstraction, local embedding runtime, typed IPC/Zod, Vitest.

---

## Product Decisions

- `user` memory is truly global in v1.1.
- New `user` memory items and candidates must not carry `projectId`, `sessionId`, or `sourceFileId`.
- `project` memory requires `projectId`.
- `session` memory requires `projectId` and `sessionId`.
- `file` memory requires `sourceFileId` and should carry `projectId` for new repository writes; repository project lists must still find file memory whose project is only inferable from `source_file_id`.
- Project memory settings remain an inclusion filter. If `selectedMemoryIds` is non-empty, it is a whitelist across all enabled scopes and types.
- Semantic retrieval must include global `user` memory when the project configuration allows `user` scope.
- Runtime journal entries may include memory ids, scope types, memory types, source types, pinned flags, priority, confidence, and summary ids.
- Runtime journal entries must not include raw `memory_items.content`, summary content, provider settings secrets, local file paths, storage keys, hashes, or Qdrant vector ids.

## Current Baseline

- `src/main/db/repositories/memory.ts` already validates required scope fields for project/session/file memory, but it does not encode that `user` memory is global.
- `listProjectMemory()` includes `user`, `project`, and requested `session` memory, but it currently hard-codes active-only `user` rows and does not include `file` scope.
- `src/main/chat/memory-context-retriever.ts` first loads visible Postgres memory, then asks Qdrant for semantic ids, then rechecks canonical rows before composing provider messages.
- Semantic retrieval currently searches Qdrant with `{ projectId, status: 'active' }`, which excludes global `user` memory points because the memory point mapper omits `projectId` when the row has no `project_id`.
- `src/main/services/chat-runtime-service.ts` already redacts memory context messages from `provider.chat.request` journal payloads.
- The current `chat.memory_context.retrieved` journal payload only includes pinned and relevant memory ids; it does not include scope or source metadata.

## Target Scope Matrix

| Scope | Required persisted refs | Forbidden new repository refs | Runtime visibility |
| --- | --- | --- | --- |
| `user` | none | `projectId`, `sessionId`, `sourceFileId` | visible to every project when `user` scope and type are enabled, unless selected id whitelist excludes it |
| `project` | `projectId` | none | visible only to that project |
| `session` | `projectId`, `sessionId` | none | visible only to that project and session |
| `file` | `sourceFileId`; `projectId` for new repository writes | none | visible only to the source file project; session scoping remains stored but broad runtime does not require it in Stage 0 |

## File Structure

- Modify: `src/main/db/repositories/memory.ts`
  - Owns repository-level scope validation and project/session/file visibility queries.
- Modify: `src/main/chat/memory-context-retriever.ts`
  - Owns memory inclusion, semantic search slice selection, canonical row revalidation, and provider memory messages.
- Modify: `src/main/services/chat-runtime-service.ts`
  - Owns safe runtime journal payloads for memory context and provider request redaction.
- Modify: `src/main/projects/project-configuration.ts`
  - Owns the default memory filters; only comments and tests should change unless the implementation reveals a normalization bug.
- Modify: `tests/main/db/memory-repository.test.ts`
  - Documents repository semantics for global user memory, file memory, archived visibility, and invalid scope refs.
- Modify: `tests/main/chat/memory-context-retriever.test.ts`
  - Documents which memory ids enter pinned and relevant provider context under default, filtered, and selected-id configurations.
- Modify: `tests/main/services/chat-runtime-service.test.ts`
  - Documents safe journal/debug payload shape and proves raw memory content is not persisted to provider request journal payloads.

## Task 1: Repository Scope Semantics Tests

**Files:**
- Modify: `tests/main/db/memory-repository.test.ts`

- [ ] **Step 1: Add failing test for global user memory**

Add this test inside `describe('memory repository lifecycle', ...)`:

```ts
it('treats user memory as global and keeps archived visibility controlled by includeArchived', async () => {
  const { cleanup, repos } = await createMigratedRepositories();

  try {
    const projectA = await repos.projects.createProject({
      title: 'Global User Memory Project A',
      type: 'chat',
      tags: [],
    });
    const projectB = await repos.projects.createProject({
      title: 'Global User Memory Project B',
      type: 'chat',
      tags: [],
    });
    const activeUser = await repos.memory.createMemoryItem({
      scopeType: 'user',
      type: 'preference',
      content: 'User prefers concise answers.',
      pinned: true,
    });
    const archivedUserSource = await repos.memory.createMemoryItem({
      scopeType: 'user',
      type: 'note',
      content: 'Archived global user memory.',
    });
    const archivedUser = await repos.memory.updateMemoryItem({
      id: archivedUserSource.id,
      status: 'archived',
    });

    const projectAActive = await repos.memory.listProjectMemory({ projectId: projectA.id });
    const projectBActive = await repos.memory.listProjectMemory({ projectId: projectB.id });
    const projectAWithArchived = await repos.memory.listProjectMemory({
      projectId: projectA.id,
      includeArchived: true,
    });

    expect(activeUser.project_id).toBeNull();
    expect(activeUser.session_id).toBeNull();
    expect(activeUser.source_file_id).toBeNull();
    expect(projectAActive.map((row) => row.id)).toContain(activeUser.id);
    expect(projectBActive.map((row) => row.id)).toContain(activeUser.id);
    expect(projectAActive.map((row) => row.id)).not.toContain(archivedUser.id);
    expect(projectAWithArchived.map((row) => row.id)).toContain(archivedUser.id);
  } finally {
    await cleanup();
  }
});
```

- [ ] **Step 2: Add failing test for invalid project-associated user memory**

Add this test:

```ts
it('rejects new user memory and candidates that carry project, session, or file refs', async () => {
  const { cleanup, repos } = await createMigratedRepositories();

  try {
    const project = await repos.projects.createProject({
      title: 'Invalid User Scope Project',
      type: 'chat',
      tags: [],
    });
    const session = await repos.sessions.createSession({
      projectId: project.id,
      title: 'Invalid User Scope Session',
    });
    const file = await repos.files.registerFile({
      projectId: project.id,
      originalName: 'user-scope-source.txt',
      mimeType: 'text/plain',
      filePath: 'F:\\uploads\\user-scope-source.txt',
      sha256: 'user-scope-source',
      sizeBytes: 1,
    });

    await expect(
      repos.memory.createMemoryItem({
        scopeType: 'user',
        projectId: project.id,
        type: 'note',
        content: 'Project-associated user memory must fail.',
      }),
    ).rejects.toThrow(/global/i);
    await expect(
      repos.memory.createMemoryItem({
        scopeType: 'user',
        sessionId: session.id,
        type: 'note',
        content: 'Session-associated user memory must fail.',
      }),
    ).rejects.toThrow(/global/i);
    await expect(
      repos.memory.createMemoryCandidate({
        scopeType: 'user',
        sourceFileId: file.id,
        type: 'note',
        content: 'File-associated user candidate must fail.',
      }),
    ).rejects.toThrow(/global/i);
  } finally {
    await cleanup();
  }
});
```

- [ ] **Step 3: Add failing test for file memory project visibility**

Add this test:

```ts
it('includes file memory only for the project that owns the source file', async () => {
  const { cleanup, repos } = await createMigratedRepositories();

  try {
    const projectA = await repos.projects.createProject({
      title: 'File Memory Project A',
      type: 'chat',
      tags: [],
    });
    const projectB = await repos.projects.createProject({
      title: 'File Memory Project B',
      type: 'chat',
      tags: [],
    });
    const fileA = await repos.files.registerFile({
      projectId: projectA.id,
      originalName: 'file-a.md',
      mimeType: 'text/markdown',
      filePath: 'F:\\uploads\\file-a.md',
      sha256: 'file-a-project-memory',
      sizeBytes: 1,
    });
    const fileB = await repos.files.registerFile({
      projectId: projectB.id,
      originalName: 'file-b.md',
      mimeType: 'text/markdown',
      filePath: 'F:\\uploads\\file-b.md',
      sha256: 'file-b-project-memory',
      sizeBytes: 1,
    });
    const memoryA = await repos.memory.createMemoryItem({
      scopeType: 'file',
      projectId: projectA.id,
      sourceFileId: fileA.id,
      type: 'fact',
      content: 'File A approved memory.',
    });
    await repos.memory.createMemoryItem({
      scopeType: 'file',
      projectId: projectB.id,
      sourceFileId: fileB.id,
      type: 'fact',
      content: 'File B approved memory.',
    });

    const projectAMemory = await repos.memory.listProjectMemory({ projectId: projectA.id });

    expect(projectAMemory.map((row) => row.id)).toContain(memoryA.id);
    expect(projectAMemory.map((row) => row.content)).not.toContain('File B approved memory.');
  } finally {
    await cleanup();
  }
});
```

- [ ] **Step 4: Run red**

Run:

```powershell
npm test -- tests/main/db/memory-repository.test.ts
```

Expected: FAIL because `user` scope accepts project/file refs, archived user rows are not returned with `includeArchived`, and `file` scope is not included by `listProjectMemory()`.

## Task 2: Implement Repository Scope Semantics

**Files:**
- Modify: `src/main/db/repositories/memory.ts`
- Modify: `tests/main/db/memory-repository.test.ts`

- [ ] **Step 1: Harden `validateMemoryScope()`**

Update `validateMemoryScope()` so it encodes the scope matrix:

```ts
function validateMemoryScope(input: MemoryScopeInput): void {
  if (!input.scopeType) {
    throw new Error('Memory scopeType is required.');
  }

  if (input.scopeType === 'user') {
    if (input.projectId || input.sessionId || input.sourceFileId) {
      throw new Error('User memory scope is global and must not include projectId, sessionId, or sourceFileId.');
    }

    return;
  }

  if (input.scopeType === 'project' && !input.projectId) {
    throw new Error('Project memory scope requires projectId.');
  }

  if (input.scopeType === 'session') {
    if (!input.projectId) {
      throw new Error('Session memory scope requires projectId.');
    }

    if (!input.sessionId) {
      throw new Error('Session memory scope requires sessionId.');
    }
  }

  if (input.scopeType === 'file' && !input.sourceFileId) {
    throw new Error('File memory scope requires sourceFileId.');
  }
}
```

Keep the `file` rule at repository level compatible with existing rows whose project is inferable from `sourceFileId`. New service-level calls should still pass `projectId` for file memory when available.

- [ ] **Step 2: Include file memory in `listProjectMemory()`**

Change the scope predicate so it relies on the top-level `statuses` filter for every scope and includes file memory by direct project id or source file ownership:

```ts
.where((eb) => {
  const scopes = [
    eb('scope_type', '=', 'user'),
    eb.and([eb('scope_type', '=', 'project'), eb('project_id', '=', input.projectId)]),
    eb.and([
      eb('scope_type', '=', 'file'),
      eb.or([
        eb('project_id', '=', input.projectId),
        sql<boolean>`EXISTS (
          SELECT 1
          FROM files
          WHERE files.id = memory_items.source_file_id
            AND files.project_id = ${input.projectId}
        )`,
      ]),
    ]),
  ];

  if (input.sessionId) {
    scopes.push(
      eb.and([
        eb('scope_type', '=', 'session'),
        eb('project_id', '=', input.projectId),
        eb('session_id', '=', input.sessionId),
      ]),
    );
  }

  return eb.or(scopes);
});
```

Preserve ordering:

```ts
.orderBy('pinned', 'desc')
.orderBy('priority', 'desc')
.orderBy('updated_at', 'desc')
.orderBy('id', 'desc')
```

- [ ] **Step 3: Update any repository test setup that creates file memory without projectId**

In repository tests that create new file memory for project-specific behavior, pass both `projectId` and `sourceFileId`:

```ts
await repos.memory.createMemoryItem({
  scopeType: 'file',
  projectId: project.id,
  sourceFileId: file.id,
  type: 'fact',
  content: 'File A memory',
});
```

Keep one compatibility assertion through `listProjectMemory()` for rows whose project is inferable from `sourceFileId` only by inserting through the lower-level DB connection if that behavior needs explicit coverage.

- [ ] **Step 4: Run green**

Run:

```powershell
npm test -- tests/main/db/memory-repository.test.ts tests/main/db/repositories.test.ts
```

Expected: PASS.

## Task 3: Memory Retriever Semantic Scope Tests

**Files:**
- Modify: `tests/main/chat/memory-context-retriever.test.ts`

- [ ] **Step 1: Make the test semantic index respond to filters**

Update `createDependencies()` so tests can inspect per-call filters:

```ts
function createDependencies(input: {
  readonly visibleMemory?: readonly MemoryItemRow[];
  readonly byIds?: readonly MemoryItemRow[];
  readonly summary?: SummaryRow | null;
  readonly searchIds?: readonly string[];
  readonly searchByFilter?: (
    input: { readonly filter?: Record<string, string | number | boolean> },
  ) => readonly string[];
}) {
  return {
    repositories: {
      memory: {
        listProjectMemory: vi.fn(async () => [...(input.visibleMemory ?? [])]),
        listMemoryItemsByIds: vi.fn(async () => [...(input.byIds ?? [])]),
      },
      summaries: {
        getActiveSessionSummary: vi.fn(async () => input.summary ?? null),
      },
    },
    embeddingRuntime: {
      dimensions: 2,
      embed: vi.fn(async () => [[0.3, 0.7]]),
    },
    semanticIndex: {
      upsert: vi.fn(),
      deleteByIds: vi.fn(),
      search: vi.fn(async (_collection, searchInput) =>
        (input.searchByFilter?.(searchInput) ?? input.searchIds ?? [])
          .slice(0, searchInput.limit)
          .map((id, index) => ({ id, score: 1 - index / 10 })),
      ),
    },
  };
}
```

- [ ] **Step 2: Add failing test for global user semantic retrieval**

Add this test:

```ts
it('includes global user memory from semantic retrieval when user scope is enabled', async () => {
  const userRelevant = memoryRow({
    scope_type: 'user',
    project_id: null,
    session_id: null,
    type: 'preference',
    content: 'User prefers direct answers.',
  });
  const projectRelevant = memoryRow({
    scope_type: 'project',
    project_id: 'project-1',
    content: 'Project uses Infinity Chat.',
  });
  const deps = createDependencies({
    visibleMemory: [userRelevant, projectRelevant],
    byIds: [userRelevant, projectRelevant],
    searchByFilter: ({ filter }) => {
      if (filter?.scopeType === 'user') {
        return [userRelevant.id];
      }

      if (filter?.projectId === 'project-1') {
        return [projectRelevant.id];
      }

      return [];
    },
  });
  const retriever = createMemoryContextRetriever(deps);

  const context = await retriever.retrieve({
    projectId: 'project-1',
    sessionId: 'session-1',
    query: 'Как отвечать?',
    enabled: true,
  });

  expect(deps.semanticIndex.search).toHaveBeenCalledWith(
    qdrantCollections.memories,
    expect.objectContaining({ filter: { scopeType: 'user', status: 'active' } }),
  );
  expect(deps.semanticIndex.search).toHaveBeenCalledWith(
    qdrantCollections.memories,
    expect.objectContaining({ filter: { projectId: 'project-1', status: 'active' } }),
  );
  expect(context.relevantItems.map((item) => item.id)).toEqual([
    userRelevant.id,
    projectRelevant.id,
  ]);
});
```

- [ ] **Step 3: Add failing test for disabled user scope**

Add this test:

```ts
it('does not search or include global user memory when project filters disable user scope', async () => {
  const userRelevant = memoryRow({
    scope_type: 'user',
    project_id: null,
    session_id: null,
    type: 'preference',
    content: 'Disabled user memory.',
  });
  const projectRelevant = memoryRow({
    id: 'memory-project-enabled',
    scope_type: 'project',
    project_id: 'project-1',
    type: 'fact',
    content: 'Enabled project memory.',
  });
  const deps = createDependencies({
    visibleMemory: [userRelevant, projectRelevant],
    byIds: [userRelevant, projectRelevant],
    searchByFilter: ({ filter }) => {
      if (filter?.scopeType === 'user') {
        return [userRelevant.id];
      }

      if (filter?.projectId === 'project-1') {
        return [projectRelevant.id];
      }

      return [];
    },
  });
  const retriever = createMemoryContextRetriever(deps);

  const context = await retriever.retrieve({
    projectId: 'project-1',
    sessionId: 'session-1',
    query: 'Какая память включена?',
    enabled: true,
    filters: {
      scopes: ['project'],
      types: ['fact', 'preference', 'rule', 'note', 'project-state', 'session-state'],
      selectedMemoryIds: [],
    },
  });

  expect(deps.semanticIndex.search).not.toHaveBeenCalledWith(
    qdrantCollections.memories,
    expect.objectContaining({ filter: { scopeType: 'user', status: 'active' } }),
  );
  expect(context.relevantItems.map((item) => item.id)).toEqual([projectRelevant.id]);
});
```

- [ ] **Step 4: Add failing test for selected id whitelist across scopes**

Add this test:

```ts
it('uses selectedMemoryIds as a whitelist across user and project scopes', async () => {
  const selectedUser = memoryRow({
    id: 'memory-selected-user',
    scope_type: 'user',
    project_id: null,
    session_id: null,
    type: 'preference',
    pinned: true,
    content: 'Selected global user memory.',
  });
  const unselectedProject = memoryRow({
    id: 'memory-unselected-project',
    scope_type: 'project',
    project_id: 'project-1',
    type: 'fact',
    pinned: true,
    content: 'Unselected project memory.',
  });
  const deps = createDependencies({
    visibleMemory: [selectedUser, unselectedProject],
    byIds: [selectedUser, unselectedProject],
    searchIds: [selectedUser.id, unselectedProject.id],
  });
  const retriever = createMemoryContextRetriever(deps);

  const context = await retriever.retrieve({
    projectId: 'project-1',
    sessionId: 'session-1',
    query: 'Что выбрано?',
    enabled: true,
    filters: {
      scopes: ['user', 'project'],
      types: ['preference', 'fact'],
      selectedMemoryIds: ['memory-selected-user'],
    },
  });

  expect(context.pinnedItems.map((item) => item.id)).toEqual(['memory-selected-user']);
  expect(context.messages.map((message) => message.content).join('\n')).toContain(
    'Selected global user memory.',
  );
  expect(context.messages.map((message) => message.content).join('\n')).not.toContain(
    'Unselected project memory.',
  );
});
```

- [ ] **Step 5: Run red**

Run:

```powershell
npm test -- tests/main/chat/memory-context-retriever.test.ts
```

Expected: FAIL because semantic retrieval only searches by `projectId` and does not issue a global `user` scope search.

## Task 4: Implement Semantic Scope Retrieval

**Files:**
- Modify: `src/main/chat/memory-context-retriever.ts`
- Modify: `tests/main/chat/memory-context-retriever.test.ts`

- [ ] **Step 1: Add semantic hit merge helpers**

Add local helper types and functions near `retrieveRelevantItems()`:

```ts
type SemanticMemoryHit = {
  readonly id: string;
  readonly score: number;
};

function mergeSemanticMemoryHits(hitGroups: readonly (readonly SemanticMemoryHit[])[]): SemanticMemoryHit[] {
  const byId = new Map<string, SemanticMemoryHit>();

  for (const hit of hitGroups.flat()) {
    const existing = byId.get(hit.id);

    if (existing === undefined || hit.score > existing.score) {
      byId.set(hit.id, hit);
    }
  }

  return [...byId.values()].sort((left, right) => right.score - left.score);
}
```

- [ ] **Step 2: Search visible Qdrant slices instead of only projectId**

Replace the single semantic search call with slice searches derived from `visibleMemory`:

```ts
async function searchVisibleMemoryHits(
  dependencies: MemoryContextRetrieverDependencies,
  input: RetrieveMemoryContextInput,
  visibleMemory: readonly MemoryItemRow[],
  vector: readonly number[],
): Promise<SemanticMemoryHit[]> {
  const hasGlobalUserMemory = visibleMemory.some((item) => item.scope_type === 'user');
  const hasProjectLinkedMemory = visibleMemory.some(
    (item) => item.scope_type === 'project' || item.scope_type === 'session' || item.project_id !== null,
  );
  const hasLegacyFileMemory = visibleMemory.some(
    (item) => item.scope_type === 'file' && item.project_id === null,
  );
  const searches: Promise<readonly SemanticMemoryHit[]>[] = [];

  if (hasGlobalUserMemory) {
    searches.push(
      dependencies.semanticIndex.search(qdrantCollections.memories, {
        vector,
        limit: SEARCH_LIMIT,
        filter: { scopeType: 'user', status: 'active' },
      }),
    );
  }

  if (hasProjectLinkedMemory) {
    searches.push(
      dependencies.semanticIndex.search(qdrantCollections.memories, {
        vector,
        limit: SEARCH_LIMIT,
        filter: { projectId: input.projectId, status: 'active' },
      }),
    );
  }

  if (hasLegacyFileMemory) {
    searches.push(
      dependencies.semanticIndex.search(qdrantCollections.memories, {
        vector,
        limit: SEARCH_LIMIT,
        filter: { scopeType: 'file', status: 'active' },
      }),
    );
  }

  return mergeSemanticMemoryHits(await Promise.all(searches));
}
```

Use `searchVisibleMemoryHits()` from `retrieveRelevantItems()` and keep canonical Postgres revalidation:

```ts
const hits = await searchVisibleMemoryHits(dependencies, input, visibleMemory, vector);
```

- [ ] **Step 3: Keep canonical filtering as the final authority**

Do not loosen this guard:

```ts
if (
  row.status !== 'active' ||
  pinnedIds.has(row.id) ||
  !visibleIds.has(row.id) ||
  !isVisibleToSession(row, input)
) {
  continue;
}
```

This guarantees Qdrant cannot widen the scope beyond the Postgres-visible memory rows.

- [ ] **Step 4: Update existing search filter expectations**

In tests that currently expect exactly one Qdrant call with `{ projectId, status: 'active' }`, keep that assertion for cases where only project-linked visible memory exists. In tests with global user memory, assert both `{ scopeType: 'user', status: 'active' }` and `{ projectId, status: 'active' }`.

- [ ] **Step 5: Run green**

Run:

```powershell
npm test -- tests/main/chat/memory-context-retriever.test.ts
```

Expected: PASS.

## Task 5: Runtime Memory Debug Journal Tests

**Files:**
- Modify: `tests/main/services/chat-runtime-service.test.ts`

- [ ] **Step 1: Add local memory row helper to runtime tests**

Add a helper near the top of `tests/main/services/chat-runtime-service.test.ts`:

```ts
const timestamp = '2026-05-20T10:00:00.000Z';

function memoryRow(overrides: Partial<MemoryItemRow> = {}): MemoryItemRow {
  return {
    id: crypto.randomUUID(),
    scope_type: 'project',
    project_id: 'project-1',
    session_id: null,
    type: 'fact',
    status: 'active',
    priority: 0,
    content: 'Runtime memory.',
    source_type: 'manual',
    source_message_id: null,
    source_file_id: null,
    pinned: false,
    confidence: null,
    metadata_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}
```

Add the import:

```ts
import type { MemoryItemRow } from '@main/db/schema';
```

- [ ] **Step 2: Update the existing memory runtime journal test**

In `adds retrieved memory context to provider messages and journals selected memory ids`, replace the mock `pinnedItems` and `relevantItems` with full rows:

```ts
const pinnedMemory = memoryRow({
  id: 'memory-pinned-1',
  scope_type: 'user',
  project_id: null,
  type: 'preference',
  priority: 5,
  pinned: true,
  content: 'DISTINCTIVE_PINNED_MEMORY_SECRET пользователь любит краткость.',
});
const relevantMemory = memoryRow({
  id: 'memory-relevant-1',
  scope_type: 'project',
  project_id: project.project.id,
  type: 'fact',
  source_type: 'message',
  source_message_id: 'message-source-1',
  confidence: 0.82,
  content: 'DISTINCTIVE_RELEVANT_MEMORY_SECRET проект: Infinity Chat.',
});
```

Return these rows from the mock retriever:

```ts
pinnedItems: [pinnedMemory],
relevantItems: [relevantMemory],
summary: {
  id: 'summary-1',
  project_id: project.project.id,
  session_id: project.defaultSession.id,
  kind: 'session',
  status: 'active',
  content: 'DISTINCTIVE_SUMMARY_MEMORY_SECRET работа над Stage 10.',
  range_start_message_id: null,
  range_end_message_id: null,
  metadata_json: {},
  created_at: timestamp,
  updated_at: timestamp,
},
```

- [ ] **Step 3: Expect safe debug metadata**

Replace the old journal payload expectation with:

```ts
expect(journal.record).toHaveBeenCalledWith(
  expect.objectContaining({
    level: 'debug',
    source: 'qdrant',
    area: 'chat',
    event: 'chat.memory_context.retrieved',
    projectId: project.project.id,
    sessionId: project.defaultSession.id,
    runId: result.runId,
    details: expect.objectContaining({
      enabled: true,
      pinnedCount: 1,
      relevantCount: 1,
      summaryId: 'summary-1',
      debugVersion: 1,
    }),
    payload: {
      memoryContext: {
        pinned: [
          {
            id: 'memory-pinned-1',
            scopeType: 'user',
            type: 'preference',
            sourceType: 'manual',
            sourceMessageId: null,
            sourceFileId: null,
            pinned: true,
            priority: 5,
            confidence: null,
          },
        ],
        relevant: [
          {
            id: 'memory-relevant-1',
            scopeType: 'project',
            type: 'fact',
            sourceType: 'message',
            sourceMessageId: 'message-source-1',
            sourceFileId: null,
            pinned: false,
            priority: 0,
            confidence: 0.82,
          },
        ],
        summary: {
          id: 'summary-1',
          kind: 'session',
          status: 'active',
        },
      },
    },
  }),
);
```

- [ ] **Step 4: Assert journal payloads do not store raw memory content**

Add these assertions after the provider request redaction assertions:

```ts
const memoryContextCall = journal.record.mock.calls.find(
  ([entry]) => entry.event === 'chat.memory_context.retrieved',
);
const memoryContextJournalJson = JSON.stringify(memoryContextCall?.[0]);

expect(memoryContextJournalJson).toContain('memory-pinned-1');
expect(memoryContextJournalJson).toContain('memory-relevant-1');
expect(memoryContextJournalJson).not.toContain('DISTINCTIVE_PINNED_MEMORY_SECRET');
expect(memoryContextJournalJson).not.toContain('DISTINCTIVE_RELEVANT_MEMORY_SECRET');
expect(memoryContextJournalJson).not.toContain('DISTINCTIVE_SUMMARY_MEMORY_SECRET');
```

- [ ] **Step 5: Update disabled-memory journal expectation**

For `passes enabled false to memory retriever, skips memory messages, and journals the skip`, expect the same payload shape with empty arrays:

```ts
payload: {
  memoryContext: {
    pinned: [],
    relevant: [],
    summary: null,
  },
},
```

- [ ] **Step 6: Run red**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts
```

Expected: FAIL because runtime journal payload still uses `pinnedMemoryIds` and `relevantMemoryIds` only.

## Task 6: Implement Runtime Memory Debug Payload

**Files:**
- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `tests/main/services/chat-runtime-service.test.ts`

- [ ] **Step 1: Add safe debug payload helpers**

Add helpers near `redactMemoryContextMessages()`:

```ts
function buildMemoryContextJournalPayload(memoryContext: RetrievedMemoryContext) {
  return {
    memoryContext: {
      pinned: memoryContext.pinnedItems.map(toJournalMemoryRef),
      relevant: memoryContext.relevantItems.map(toJournalMemoryRef),
      summary:
        memoryContext.summary === null
          ? null
          : {
              id: memoryContext.summary.id,
              kind: memoryContext.summary.kind,
              status: memoryContext.summary.status,
            },
    },
  };
}

function toJournalMemoryRef(item: RetrievedMemoryContext['pinnedItems'][number]) {
  return {
    id: item.id,
    scopeType: item.scope_type,
    type: item.type,
    sourceType: item.source_type,
    sourceMessageId: item.source_message_id,
    sourceFileId: item.source_file_id,
    pinned: item.pinned,
    priority: item.priority,
    confidence: item.confidence,
  };
}
```

This helper intentionally excludes `content`, `metadata_json`, local file paths, storage keys, hashes, and vector ids.

- [ ] **Step 2: Use the helper in `chat.memory_context.retrieved`**

Change the journal record after memory retrieval to:

```ts
await recordJournalSafely(journal, {
  level: 'debug',
  source: 'qdrant',
  area: 'chat',
  event: 'chat.memory_context.retrieved',
  message: memoryEnabled
    ? 'Retrieved memory context for chat request.'
    : 'Memory context retrieval skipped because memory is disabled.',
  projectId: project.id,
  sessionId: session.id,
  runId,
  details: {
    enabled: memoryEnabled,
    pinnedCount: memoryContext.pinnedItems.length,
    relevantCount: memoryContext.relevantItems.length,
    summaryId: memoryContext.summary?.id ?? null,
    debugVersion: 1,
    ...(memoryFilters === null ? {} : { filters: memoryFilters }),
  },
  payload: buildMemoryContextJournalPayload(memoryContext),
});
```

- [ ] **Step 3: Keep provider request memory redaction unchanged**

Do not change this behavior:

```ts
messages: redactMemoryContextMessages(messages, memoryContext),
```

Provider request journal entries must still show `[redacted:memory-context]` for pinned, relevant, and summary system messages.

- [ ] **Step 4: Run green**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts
```

Expected: PASS.

## Task 7: Provider Request Inclusion Proof

**Files:**
- Modify: `tests/main/chat/memory-context-retriever.test.ts`
- Modify: `tests/main/services/chat-runtime-service.test.ts`

- [ ] **Step 1: Add a retriever test proving pinned and relevant ids map to messages**

Add this assertion to an existing context composition test or a new focused test:

```ts
expect(context.pinnedItems.map((item) => item.id)).toEqual([pinned.id]);
expect(context.relevantItems.map((item) => item.id)).toEqual([relevant.id]);
expect(context.pinnedMessage?.content).toContain(pinned.content);
expect(context.relevantMessage?.content).toContain(relevant.content);
```

- [ ] **Step 2: Add a runtime test proving the same content reaches the adapter but not journal raw payloads**

The existing `adds retrieved memory context to provider messages and journals selected memory ids` test should now prove three things:

```ts
expect(capturedMessages[0]?.map((message) => message.content).join('\n')).toContain(
  'DISTINCTIVE_PINNED_MEMORY_SECRET',
);
expect(capturedMessages[0]?.map((message) => message.content).join('\n')).toContain(
  'DISTINCTIVE_RELEVANT_MEMORY_SECRET',
);
expect(JSON.stringify(journal.record.mock.calls)).not.toContain(
  'DISTINCTIVE_PINNED_MEMORY_SECRET',
);
```

Keep the existing provider request journal redaction assertions that check for `[redacted:memory-context]`.

- [ ] **Step 3: Run targeted proof tests**

Run:

```powershell
npm test -- tests/main/chat/memory-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts
```

Expected: PASS.

## Task 8: Final Verification

**Files:**
- Modify: `00plans/v1-1-stage-0-scope-semantics-runtime-observability-plan.md` only if execution reveals a missing acceptance criterion.
- Modify: `00docs/development-rules-v1.md` only if a durable new project rule is discovered.

- [ ] **Step 1: Run targeted Stage 0 verification**

Run:

```powershell
npm test -- tests/main/chat/memory-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/db/memory-repository.test.ts tests/main/db/repositories.test.ts
```

Expected: all listed test files pass.

- [ ] **Step 2: Run project-required verification**

Run:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
git diff --check
```

Expected: all commands exit with code 0 and `git diff --check` prints nothing.

- [ ] **Step 3: Inspect the final diff**

Run:

```powershell
git diff -- src/main/db/repositories/memory.ts src/main/chat/memory-context-retriever.ts src/main/services/chat-runtime-service.ts tests/main/db/memory-repository.test.ts tests/main/chat/memory-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts
```

Expected: diff is limited to Stage 0 scope semantics, semantic retrieval, safe journal debug payloads, and tests.

## Acceptance Checklist

- [ ] Global `user` memory is represented by rows with `project_id`, `session_id`, and `source_file_id` set to `null`.
- [ ] New repository writes reject project-associated `user` memory items and candidates.
- [ ] `listProjectMemory()` returns active global user memory for every project and returns archived global user memory only when `includeArchived` is true.
- [ ] `listProjectMemory()` includes `file` memory only for the project that owns the source file.
- [ ] Pinned memory obeys scope, type, and selected-id filters before provider context is composed.
- [ ] Relevant semantic memory can include global `user` memory when the project configuration allows `user` scope.
- [ ] Relevant semantic memory does not include global `user` memory when project filters exclude `user` scope.
- [ ] Qdrant search results are still revalidated against canonical Postgres rows before inclusion.
- [ ] `chat.memory_context.retrieved` journal entries show memory ids, scope types, memory types, source types, summary id, and counts.
- [ ] Journal payloads do not contain raw memory item content or summary content.
- [ ] `provider.chat.request` journal payload continues to redact memory context messages.

## Not In This Stage

- User-facing memory debug UI.
- Automatic summary refresh.
- Automatic candidate extraction policy.
- Candidate editing improvements.
- Real local embedding replacement for `local-hash-v1`.
- Token-aware retrieval budget and reranking.
- File ingestion that produces file memory candidates.
- Raw memory content in journal debug payloads.

## Self-Review Notes

- Spec coverage: this plan covers every Stage 0 rough-plan item: scope audit/fix, explicit `user` semantics, semantic retrieval for global user memory, safe runtime debug journal payloads, and tests proving provider request inclusion.
- Placeholder scan: no implementation step depends on an unspecified file, command, or acceptance rule.
- Type consistency: scope names match `memoryScopeSchema`; row fields match `MemoryItemRow` and `SummaryRow`; journal fields match the existing `RecordJournalEntryInput` shape.
- Risk: broad `scopeType: 'file'` semantic fallback for legacy file rows can over-fetch if many legacy file memory points exist. Canonical Postgres filtering keeps correctness intact; Stage 6 can optimize retrieval budgets and scoring.

# Infinity Chat v1.1 Stage 5 Real Local Embedding Runtime Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Follow TDD: write or update the failing test first, run it red, implement, then run it green.

**Goal:** add a real local embedding runtime boundary for memory retrieval while keeping the deterministic hash runtime as the fallback/test runtime and adding a rebuild path for memory vectors.

**Architecture:** introduce a shared embedding runtime contract under `src/main/rag`, backed by a hash fallback runtime and a local-only Transformers.js runtime. Memory and file indexing both store runtime metadata in Qdrant payloads; memory indexing can be rebuilt from canonical Postgres rows by a durable `memory.reindex` worker. No external provider embeddings are used in Basic flow.

**Tech Stack:** Electron main process, TypeScript, Kysely/Postgres, Qdrant, `@huggingface/transformers`, durable Postgres jobs, Vitest.

---

## Product Decisions

- Work stays in the current branch `v1.1-chat-memory`.
- Use `@huggingface/transformers` for the real local embedding implementation, based on the current Transformers.js feature-extraction API: `pipeline('feature-extraction', model, ...)`, mean pooling, and normalized output.
- The real runtime is local-only: set `env.allowRemoteModels = false` and point `env.localModelPath` / `env.cacheDir` at local paths. This stage must not silently download model weights.
- Default runtime remains `local-hash-v1` unless `INFINITY_EMBEDDING_RUNTIME=transformers` is set. This keeps Basic flow working without bundled model assets and makes the fallback explicit.
- Default real model id is `Xenova/all-MiniLM-L6-v2` with `384` dimensions. `INFINITY_LOCAL_EMBEDDING_MODEL` and `INFINITY_LOCAL_EMBEDDING_MODEL_PATH` can override model id/path for local installs.
- Runtime metadata is allow-listed scalar payload data only: `embeddingRuntimeName`, `embeddingRuntimeVersion`, `embeddingRuntimeKind`, `embeddingRuntimeModel`, `embeddingRuntimeDimensions`.
- Reindexing memory is a backend durable worker concern. Stage 5 adds `memory.reindex` claiming/running and backend runner wiring, but no settings UI or IPC button. Stage 8 can expose the action.
- This stage does not recreate Qdrant collections automatically when dimensions change. Fresh installs create collections with the configured runtime dimension; existing incompatible collections should fail visibly until an operator recreates/reindexes them.

## Current Baseline

- `src/main/rag/local-embedding-runtime.ts` implements a deterministic 64-dimensional hash runtime named `local-hash-v1`.
- `EmbeddingRuntime` is currently defined inside `src/main/files/file-ingestion-pipeline.ts`, which couples a generic RAG concept to file ingestion.
- Memory semantic indexing defines a narrower `MemoryEmbeddingRuntime` type without runtime name/version metadata.
- File chunk rows already store embedding runtime metadata in Postgres chunk metadata.
- Qdrant memory/file point payloads do not include embedding runtime metadata.
- `createBackendServices()` always builds `createLocalHashEmbeddingRuntime()` when local services are configured.
- There is no `memory.reindex` worker or runner.

## File Structure

- Create: `src/main/rag/embedding-runtime.ts`
  - Shared runtime types, metadata helpers, hash/transformers runtime factories, and runtime selection.
- Modify: `src/main/rag/local-embedding-runtime.ts`
  - Keep compatibility export for `createLocalHashEmbeddingRuntime()` by delegating to the shared module.
- Modify: `src/main/files/file-ingestion-pipeline.ts`
  - Import shared `EmbeddingRuntime`; include runtime metadata in Qdrant file point payloads.
- Modify: `src/main/memory/memory-semantic-indexer.ts`
  - Use shared `EmbeddingRuntime`; validate dimensions; pass runtime metadata to memory point mapper.
- Modify: `src/main/memory/semantic-memory-index.ts`
  - Add safe runtime metadata fields to memory point payloads.
- Modify: `src/main/db/repositories/memory.ts`
  - Add active-memory listing for reindex.
- Modify: `src/main/db/repositories/index.ts`
  - Export the new repository input type.
- Create: `src/main/memory/memory-reindex-worker.ts`
  - Claim `memory.reindex` jobs and rebuild memory Qdrant points from Postgres.
- Create: `src/main/memory/memory-reindex-runner.ts`
  - Periodically runs the worker and serializes concurrent runs.
- Modify: `src/main/services/index.ts`
  - Select configured embedding runtime, wire memory reindex runner, and use shared metadata.
- Modify: `src/main/backend.ts`
  - Start and stop the memory reindex runner.
- Modify: `package.json`, `package-lock.json`
  - Add exact dependency `@huggingface/transformers`.
- Test: `tests/main/rag/local-embedding-runtime.test.ts`
- Test: `tests/main/memory/memory-semantic-indexer.test.ts`
- Test: `tests/main/files/file-ingestion-pipeline.test.ts`
- Test: `tests/main/db/memory-repository.test.ts`
- Test: `tests/main/memory/memory-reindex-worker.test.ts`
- Test: `tests/main/memory/memory-reindex-runner.test.ts`
- Test: `tests/main/services/backend-services.test.ts`

## Task 1: Shared Embedding Runtime Boundary

**Files:**

- Create: `src/main/rag/embedding-runtime.ts`
- Modify: `src/main/rag/local-embedding-runtime.ts`
- Modify: `tests/main/rag/local-embedding-runtime.test.ts`
- Modify: `package.json`
- Modify: `package-lock.json`
- Modify: `00plans/v1-1-stage-5-real-local-embedding-runtime-plan.md`

- [x] **Step 1: Install exact Transformers.js dependency**

Run:

```powershell
npm install @huggingface/transformers --save-exact
```

Expected: `package.json` and `package-lock.json` record the dependency.

- [x] **Step 2: Add failing runtime metadata tests**

Update `tests/main/rag/local-embedding-runtime.test.ts` to cover fallback metadata and a mocked local Transformers runtime:

```ts
it('marks hash embeddings as fallback runtime metadata', async () => {
  const runtime = createLocalHashEmbeddingRuntime();
  const [vector] = await runtime.embed(['same text']);

  expect(runtime.metadata).toEqual({
    kind: 'hash-fallback',
    model: 'local-hash',
    name: 'local-hash-v1',
    version: '1',
    dimensions: 64,
    localOnly: true,
  });
  expect(runtime.isFallback).toBe(true);
  expect(vector).toHaveLength(64);
});

it('creates normalized vectors through a local-only Transformers feature extractor', async () => {
  const env: Record<string, unknown> = {};
  const extractor = vi.fn(async (texts: readonly string[]) => ({
    tolist: () => texts.map(() => [0.6, 0.8, 0]),
  }));
  const pipeline = vi.fn(async () => extractor);
  const runtime = createTransformersLocalEmbeddingRuntime({
    dimensions: 3,
    loadTransformers: async () => ({ env, pipeline }),
    model: 'local/test-embedder',
    localModelPath: 'F:\\models\\embeddings',
    cacheDir: 'F:\\models\\cache',
  });

  await expect(runtime.embed(['alpha', 'beta'])).resolves.toEqual([
    [0.6, 0.8, 0],
    [0.6, 0.8, 0],
  ]);
  expect(env).toMatchObject({
    allowRemoteModels: false,
    localModelPath: 'F:\\models\\embeddings',
    cacheDir: 'F:\\models\\cache',
  });
  expect(pipeline).toHaveBeenCalledWith('feature-extraction', 'local/test-embedder', {
    dtype: 'fp32',
  });
  expect(extractor).toHaveBeenCalledWith(['alpha', 'beta'], {
    pooling: 'mean',
    normalize: true,
  });
  expect(runtime.metadata).toMatchObject({
    kind: 'transformers-local',
    model: 'local/test-embedder',
    dimensions: 3,
    localOnly: true,
  });
  expect(runtime.isFallback).toBe(false);
});
```

- [x] **Step 3: Run red runtime tests**

Run:

```powershell
npm test -- tests/main/rag/local-embedding-runtime.test.ts
```

Expected: FAIL because `metadata`, `isFallback`, and `createTransformersLocalEmbeddingRuntime()` do not exist yet.

- [x] **Step 4: Implement shared runtime contract**

Create `src/main/rag/embedding-runtime.ts` with these exported types and factories:

```ts
export type EmbeddingRuntimeKind = 'hash-fallback' | 'transformers-local';

export type EmbeddingRuntimeMetadata = {
  readonly kind: EmbeddingRuntimeKind;
  readonly model: string;
  readonly name: string;
  readonly version: string;
  readonly dimensions: number;
  readonly localOnly: boolean;
};

export type EmbeddingRuntime = {
  readonly name: string;
  readonly version: string;
  readonly dimensions: number;
  readonly metadata: EmbeddingRuntimeMetadata;
  readonly isFallback: boolean;
  readonly embed: (texts: readonly string[]) => Promise<readonly (readonly number[])[]>;
};

export function createLocalHashEmbeddingRuntime(): EmbeddingRuntime;
export function createTransformersLocalEmbeddingRuntime(
  options?: CreateTransformersLocalEmbeddingRuntimeOptions,
): EmbeddingRuntime;
export function createConfiguredEmbeddingRuntime(input?: {
  readonly cacheDir?: string;
  readonly localModelPath?: string;
}): EmbeddingRuntime;
export function embeddingRuntimePayload(
  runtime: EmbeddingRuntime,
): Record<string, string | number | boolean>;
export function assertEmbeddingBatchDimensions(
  vectors: readonly (readonly number[])[],
  expectedCount: number,
  dimensions: number,
): void;
```

`createConfiguredEmbeddingRuntime()` should return the Transformers runtime only when `process.env.INFINITY_EMBEDDING_RUNTIME === 'transformers'`; otherwise return `createLocalHashEmbeddingRuntime()`.

- [x] **Step 5: Preserve compatibility import**

Change `src/main/rag/local-embedding-runtime.ts` to re-export the shared implementation:

```ts
export { createLocalHashEmbeddingRuntime } from './embedding-runtime';
export type { EmbeddingRuntime, EmbeddingRuntimeMetadata } from './embedding-runtime';
```

- [x] **Step 6: Run green runtime tests**

Run:

```powershell
npm test -- tests/main/rag/local-embedding-runtime.test.ts
```

Expected: PASS.

## Task 2: Runtime Metadata In Memory And File Points

**Files:**

- Modify: `src/main/files/file-ingestion-pipeline.ts`
- Modify: `src/main/memory/memory-semantic-indexer.ts`
- Modify: `src/main/memory/semantic-memory-index.ts`
- Modify: `tests/main/files/file-ingestion-pipeline.test.ts`
- Modify: `tests/main/memory/memory-semantic-indexer.test.ts`
- Modify: `00plans/v1-1-stage-5-real-local-embedding-runtime-plan.md`

- [x] **Step 1: Add failing memory point metadata test**

Extend `tests/main/memory/memory-semantic-indexer.test.ts` first test to expect:

```ts
embeddingRuntime: {
  dimensions: 3,
  metadata: {
    kind: 'transformers-local',
    model: 'local/test-embedder',
    name: 'local-transformers-v1',
    version: '1',
    dimensions: 3,
    localOnly: true,
  },
  name: 'local-transformers-v1',
  version: '1',
  isFallback: false,
  embed: vi.fn(async () => [[0.1, 0.2, 0.3]]),
},
```

and payload fields:

```ts
payload: expect.objectContaining({
  embeddingRuntimeName: 'local-transformers-v1',
  embeddingRuntimeVersion: '1',
  embeddingRuntimeKind: 'transformers-local',
  embeddingRuntimeModel: 'local/test-embedder',
  embeddingRuntimeDimensions: 3,
}),
```

- [x] **Step 2: Add failing file point metadata test**

In `tests/main/files/file-ingestion-pipeline.test.ts`, update the first Qdrant point expectation:

```ts
payload: expect.objectContaining({
  fileId: 'fixture-file',
  projectId: 'project-1',
  sessionId: 'session-1',
  sourceType: 'file',
  embeddingRuntimeName: 'local-hash-v1',
  embeddingRuntimeKind: 'hash-fallback',
  embeddingRuntimeDimensions: 64,
}),
```

- [x] **Step 3: Run red metadata tests**

Run:

```powershell
npm test -- tests/main/memory/memory-semantic-indexer.test.ts tests/main/files/file-ingestion-pipeline.test.ts
```

Expected: FAIL because Qdrant point payloads do not include runtime metadata.

- [x] **Step 4: Use shared runtime type and dimension assertion**

In `src/main/files/file-ingestion-pipeline.ts`, remove the local `EmbeddingRuntime` type and import it:

```ts
import type { EmbeddingRuntime } from '@main/rag/embedding-runtime';
import { assertEmbeddingBatchDimensions, embeddingRuntimePayload } from '@main/rag/embedding-runtime';
```

Use `assertEmbeddingBatchDimensions()` instead of the local assertion helper.

In `src/main/memory/memory-semantic-indexer.ts`, replace `MemoryEmbeddingRuntime` with the shared `EmbeddingRuntime` type and validate:

```ts
assertEmbeddingBatchDimensions([vector], 1, dependencies.embeddingRuntime.dimensions);
const mapped = toMemoryItemPoint(item, vector, dependencies.embeddingRuntime.metadata);
```

- [x] **Step 5: Add runtime metadata to Qdrant payloads**

In `src/main/files/file-ingestion-pipeline.ts`, merge `embeddingRuntimePayload(embeddingRuntime)` into file point payloads.

In `src/main/memory/semantic-memory-index.ts`, change:

```ts
export function toMemoryItemPoint(
  row: MemoryItemRow,
  vector: readonly number[],
  runtimeMetadata?: EmbeddingRuntimeMetadata,
): SemanticIndexedPoint
```

and include `embeddingRuntimePayloadFromMetadata(runtimeMetadata)` only when metadata is provided.

- [x] **Step 6: Run green metadata tests**

Run:

```powershell
npm test -- tests/main/memory/memory-semantic-indexer.test.ts tests/main/files/file-ingestion-pipeline.test.ts
```

Expected: PASS.

## Task 3: Active Memory Listing For Reindex

**Files:**

- Modify: `src/main/db/repositories/memory.ts`
- Modify: `src/main/db/repositories/index.ts`
- Modify: `tests/main/db/memory-repository.test.ts`
- Modify: `00plans/v1-1-stage-5-real-local-embedding-runtime-plan.md`

- [x] **Step 1: Add failing repository reindex listing test**

Add to `tests/main/db/memory-repository.test.ts`:

```ts
it('lists active memory rows for semantic reindex without archived or deleted rows', async () => {
  const { cleanup, repos } = await createMigratedRepositories();

  try {
    const project = await repos.projects.createProject({
      title: 'Memory Reindex Project',
      type: 'chat',
      tags: [],
    });
    const active = await repos.memory.createMemoryItem({
      scopeType: 'project',
      projectId: project.id,
      type: 'fact',
      content: 'Active memory should be reindexed.',
    });
    const archivedSource = await repos.memory.createMemoryItem({
      scopeType: 'project',
      projectId: project.id,
      type: 'fact',
      content: 'Archived memory should not be reindexed.',
    });
    await repos.memory.updateMemoryItem({ id: archivedSource.id, status: 'archived' });

    const rows = await repos.memory.listMemoryItemsForReindex({ projectId: project.id });

    expect(rows.map((row) => row.id)).toEqual([active.id]);
  } finally {
    await cleanup();
  }
});
```

- [x] **Step 2: Run red repository test**

Run:

```powershell
npm test -- tests/main/db/memory-repository.test.ts
```

Expected: FAIL because `listMemoryItemsForReindex()` is missing.

- [x] **Step 3: Implement repository method**

Add types:

```ts
export type ListMemoryItemsForReindexInput = {
  readonly projectId?: string | null;
  readonly limit?: number;
};
```

Add to `MemoryRepository`:

```ts
listMemoryItemsForReindex(input?: ListMemoryItemsForReindexInput): Promise<MemoryItemRow[]>;
```

Implementation:

```ts
listMemoryItemsForReindex(input = {}) {
  let query = db
    .selectFrom('memory_items')
    .selectAll()
    .where('status', '=', 'active');

  if (input.projectId !== undefined && input.projectId !== null) {
    const projectId = input.projectId;
    query = query.where((eb) =>
      eb.or([
        eb('scope_type', '=', 'user'),
        eb('project_id', '=', projectId),
        sql<boolean>`EXISTS (
          SELECT 1
          FROM files
          WHERE files.id = memory_items.source_file_id
            AND files.project_id = ${projectId}
        )`,
      ]),
    );
  }

  query = query.orderBy('updated_at', 'asc').orderBy('id', 'asc');

  if (input.limit !== undefined) {
    query = query.limit(input.limit);
  }

  return query.execute();
}
```

Export the input type from `src/main/db/repositories/index.ts`.

- [x] **Step 4: Run green repository test**

Run:

```powershell
npm test -- tests/main/db/memory-repository.test.ts
```

Expected: PASS.

## Task 4: Memory Reindex Worker And Runner

**Files:**

- Create: `src/main/memory/memory-reindex-worker.ts`
- Create: `src/main/memory/memory-reindex-runner.ts`
- Create: `tests/main/memory/memory-reindex-worker.test.ts`
- Create: `tests/main/memory/memory-reindex-runner.test.ts`
- Modify: `00plans/v1-1-stage-5-real-local-embedding-runtime-plan.md`

- [x] **Step 1: Add failing worker tests**

Create `tests/main/memory/memory-reindex-worker.test.ts` covering:

```ts
it('claims memory.reindex jobs and upserts active memory through the memory indexer', async () => {
  const items = [memoryRow({ id: crypto.randomUUID() }), memoryRow({ id: crypto.randomUUID() })];
  const jobQueue = {
    claimNext: vi.fn(async () => jobRow({ id: 'job-1', type: 'memory.reindex', project_id: 'project-1' })),
    updateProgress: vi.fn(async () => jobRow({ id: 'job-1', status: 'running' })),
    complete: vi.fn(async () => jobRow({ id: 'job-1', status: 'succeeded' })),
    fail: vi.fn(),
  };
  const repositories = {
    memory: {
      listMemoryItemsForReindex: vi.fn(async () => items),
    },
  };
  const memoryIndex = {
    upsertItem: vi.fn(async () => undefined),
    deleteItem: vi.fn(),
  };

  await expect(
    claimAndRunMemoryReindexJob({
      repositories: repositories as never,
      jobQueue: jobQueue as never,
      memoryIndex,
      embeddingRuntimeMetadata: {
        kind: 'transformers-local',
        model: 'local/test-embedder',
        name: 'local-transformers-v1',
        version: '1',
        dimensions: 384,
        localOnly: true,
      },
    }),
  ).resolves.toEqual({
    jobId: 'job-1',
    reindexedCount: 2,
    runtime: expect.objectContaining({ name: 'local-transformers-v1' }),
  });

  expect(jobQueue.claimNext).toHaveBeenCalledWith(['memory.reindex']);
  expect(repositories.memory.listMemoryItemsForReindex).toHaveBeenCalledWith({
    projectId: 'project-1',
  });
  expect(memoryIndex.upsertItem).toHaveBeenCalledTimes(2);
  expect(jobQueue.complete).toHaveBeenCalledWith('job-1', {
    reindexedCount: 2,
    runtime: expect.objectContaining({ name: 'local-transformers-v1' }),
  });
});

it('returns null when there is no queued reindex job', async () => {
  const jobQueue = { claimNext: vi.fn(async () => null) };

  await expect(
    claimAndRunMemoryReindexJob({
      repositories: { memory: { listMemoryItemsForReindex: vi.fn() } } as never,
      jobQueue: jobQueue as never,
      memoryIndex: { upsertItem: vi.fn(), deleteItem: vi.fn() },
      embeddingRuntimeMetadata: createHashMetadataFixture(),
    }),
  ).resolves.toBeNull();
});
```

Include a failure test proving `jobQueue.fail(job.id, error)` is called when indexing throws.

- [x] **Step 2: Add failing runner tests**

Create `tests/main/memory/memory-reindex-runner.test.ts` similar to extraction/summary runners:

```ts
it('serializes concurrent runOnce calls', async () => {
  let resolves!: () => void;
  const claimAndRun = vi.fn(
    () =>
      new Promise((resolve) => {
        resolves = () => resolve(null);
      }),
  );
  const runner = createMemoryReindexRunner({ claimAndRun, intervalMs: 10 });

  const first = runner.runOnce();
  const second = runner.runOnce();
  resolves();
  await Promise.all([first, second]);

  expect(claimAndRun).toHaveBeenCalledTimes(1);
});
```

- [x] **Step 3: Run red worker/runner tests**

Run:

```powershell
npm test -- tests/main/memory/memory-reindex-worker.test.ts tests/main/memory/memory-reindex-runner.test.ts
```

Expected: FAIL because files do not exist.

- [x] **Step 4: Implement worker**

`claimAndRunMemoryReindexJob()` should:

1. `claimNext(['memory.reindex'])`.
2. Return `null` if no job.
3. Read active memory via `repositories.memory.listMemoryItemsForReindex({ projectId })` when `job.project_id` is present, otherwise without a project filter.
4. Call `jobQueue.updateProgress()` before indexing and during batches.
5. Call `memoryIndex.upsertItem(item)` for every row. Non-active rows are already filtered by repository.
6. Complete with `{ reindexedCount, runtime }`.
7. Fail the job and rethrow on errors.

- [x] **Step 5: Implement runner**

`createMemoryReindexRunner()` should mirror `createMemoryExtractionRunner()` with `start()`, `stop()`, `runOnce()`, and `isRunning()`.

- [x] **Step 6: Run green worker/runner tests**

Run:

```powershell
npm test -- tests/main/memory/memory-reindex-worker.test.ts tests/main/memory/memory-reindex-runner.test.ts
```

Expected: PASS.

## Task 5: Backend Wiring

**Files:**

- Modify: `src/main/services/index.ts`
- Modify: `src/main/backend.ts`
- Modify: `tests/main/services/backend-services.test.ts`
- Modify: `00plans/v1-1-stage-5-real-local-embedding-runtime-plan.md`

- [x] **Step 1: Add failing backend wiring test**

In `tests/main/services/backend-services.test.ts`, extend `constructs memory service with the real extraction queue` or add:

```ts
it('constructs the memory reindex runner with the configured embedding runtime', async () => {
  const fixture = await createBackendFixture();

  try {
    expect(fixture.backend.services.memoryReindexRunner).toBeDefined();
    expect(fixture.backend.services.memoryReindexRunner?.isRunning()).toBe(true);
  } finally {
    await fixture.cleanup();
  }
});
```

Extend the dispose test to assert the runner stops.

- [x] **Step 2: Run red backend wiring test**

Run:

```powershell
npm test -- tests/main/services/backend-services.test.ts
```

Expected: FAIL because `memoryReindexRunner` is not exposed/wired.

- [x] **Step 3: Wire configured runtime and runner**

In `src/main/services/index.ts`:

```ts
import { createConfiguredEmbeddingRuntime } from '@main/rag/embedding-runtime';
import { createMemoryReindexRunner, type MemoryReindexRunner } from '@main/memory/memory-reindex-runner';
import { claimAndRunMemoryReindexJob } from '@main/memory/memory-reindex-worker';
```

Create runtime:

```ts
const embeddingRuntime =
  localServicesConfig === undefined
    ? undefined
    : createConfiguredEmbeddingRuntime({
        cacheDir: join(paths.dataDir, 'models', 'embedding-cache'),
        localModelPath: process.env.INFINITY_LOCAL_EMBEDDING_MODEL_PATH ?? join(paths.dataDir, 'models', 'embeddings'),
      });
```

Create runner only when `memorySemanticIndexer` and runtime exist:

```ts
const memoryReindexRunner =
  memorySemanticIndexer === undefined || embeddingRuntime === undefined
    ? undefined
    : createMemoryReindexRunner({
        claimAndRun: () =>
          claimAndRunMemoryReindexJob({
            repositories,
            jobQueue,
            memoryIndex: memorySemanticIndexer,
            embeddingRuntimeMetadata: embeddingRuntime.metadata,
          }),
        onError: (error) => { ...journal memory.reindex.runner.failed... },
      });
```

Add `memoryReindexRunner?: MemoryReindexRunner` to `BackendServices`.

In `src/main/backend.ts`, start and stop it beside other background runners.

- [x] **Step 4: Run green backend wiring test**

Run:

```powershell
npm test -- tests/main/services/backend-services.test.ts
```

Expected: PASS.

## Task 6: Targeted And Project Verification

**Files:**

- Modify: `00plans/v1-1-stage-5-real-local-embedding-runtime-plan.md`

- [x] **Step 1: Run targeted Stage 5 verification**

Run:

```powershell
npm test -- tests/main/rag/local-embedding-runtime.test.ts tests/main/memory/memory-semantic-indexer.test.ts tests/main/files/file-ingestion-pipeline.test.ts tests/main/db/memory-repository.test.ts tests/main/memory/memory-reindex-worker.test.ts tests/main/memory/memory-reindex-runner.test.ts tests/main/services/backend-services.test.ts
```

Expected: all listed tests pass.

- [x] **Step 2: Run project-required verification**

Run:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
git diff --check
```

Expected: all commands exit with code 0 and `git diff --check` prints nothing.

- [x] **Step 3: Inspect final diff**

Run:

```powershell
git diff -- package.json package-lock.json src/main/rag/embedding-runtime.ts src/main/rag/local-embedding-runtime.ts src/main/files/file-ingestion-pipeline.ts src/main/memory/memory-semantic-indexer.ts src/main/memory/semantic-memory-index.ts src/main/db/repositories/memory.ts src/main/db/repositories/index.ts src/main/memory/memory-reindex-worker.ts src/main/memory/memory-reindex-runner.ts src/main/services/index.ts src/main/backend.ts tests/main/rag/local-embedding-runtime.test.ts tests/main/memory/memory-semantic-indexer.test.ts tests/main/files/file-ingestion-pipeline.test.ts tests/main/db/memory-repository.test.ts tests/main/memory/memory-reindex-worker.test.ts tests/main/memory/memory-reindex-runner.test.ts tests/main/services/backend-services.test.ts 00plans/v1-1-stage-5-real-local-embedding-runtime-plan.md
```

Expected: diff is limited to Stage 5 runtime, metadata, reindex worker/runner, tests, dependency lockfile, and this plan.

- [x] **Step 4: Commit**

After verification passes, stage and commit:

```powershell
git status --short
git add package.json package-lock.json src/main/rag/embedding-runtime.ts src/main/rag/local-embedding-runtime.ts src/main/files/file-ingestion-pipeline.ts src/main/memory/memory-semantic-indexer.ts src/main/memory/semantic-memory-index.ts src/main/db/repositories/memory.ts src/main/db/repositories/index.ts src/main/memory/memory-reindex-worker.ts src/main/memory/memory-reindex-runner.ts src/main/services/index.ts src/main/backend.ts tests/main/rag/local-embedding-runtime.test.ts tests/main/memory/memory-semantic-indexer.test.ts tests/main/files/file-ingestion-pipeline.test.ts tests/main/db/memory-repository.test.ts tests/main/memory/memory-reindex-worker.test.ts tests/main/memory/memory-reindex-runner.test.ts tests/main/services/backend-services.test.ts 00plans/v1-1-stage-5-real-local-embedding-runtime-plan.md
git commit -m "feat: add local memory embedding runtime"
```

## Acceptance Checklist

- [x] Shared embedding runtime type is no longer owned by file ingestion.
- [x] Hash runtime remains deterministic and marked as `hash-fallback`.
- [x] Transformers.js runtime exists and is marked as `transformers-local`.
- [x] Transformers.js runtime sets local-only model loading (`allowRemoteModels: false`).
- [x] Runtime selection can distinguish fallback from real local embeddings.
- [x] Basic flow does not use external provider embeddings.
- [x] Memory Qdrant points include safe embedding runtime metadata.
- [x] File Qdrant points include safe embedding runtime metadata.
- [x] Memory indexing validates embedding count and dimensions.
- [x] File ingestion keeps deterministic test embeddings.
- [x] Repository can list active memory rows for reindex.
- [x] `memory.reindex` worker can rebuild memory Qdrant points from Postgres.
- [x] Reindex worker records progress, completion result, and failure state.
- [x] Reindex runner is wired into backend start/stop lifecycle.
- [x] Targeted Stage 5 tests pass.
- [x] Project-required `typecheck`, `lint`, `test`, `build`, and `git diff --check` pass.

## Not In This Stage

- Bundling or downloading model weights.
- UI for selecting or installing local embedding models.
- IPC endpoint for triggering reindex.
- Automatic Qdrant collection recreation on dimension mismatch.
- File chunk reindex worker.
- Retrieval budget/reranking changes.
- External provider-backed embeddings.
- Changing project embedding model settings semantics.

## Critical Analysis

- The rough plan says "real local embedding runtime", but the repo does not contain model assets. Enabling Transformers.js by default would break fresh installs or silently download weights. The conservative implementation adds the real runtime boundary now, makes it local-only, and leaves fallback as the default until model asset packaging/settings exist.
- A model dimension switch from 64 to 384 requires compatible Qdrant collections. This plan intentionally avoids automatic collection deletion because file vectors also live in Qdrant and file reindexing is not part of Stage 5. The reindex worker rebuilds memory points once collection compatibility is handled.
- Runtime metadata in Qdrant payloads is useful for debugging and future reindex decisions, but it must not include local paths or cache directories.
- Tests should mock the Transformers.js loader rather than loading a real model. That keeps CI deterministic and does not require network or local weights.

## Verification Notes

- Context7 docs check: `/huggingface/transformers.js` documents importing `pipeline` from `@huggingface/transformers`, using `feature-extraction`, `{ pooling: 'mean', normalize: true }`, setting `env.localModelPath`, and disabling remote model loading with `env.allowRemoteModels = false`.
- Task 1 red test: `npm test -- tests/main/rag/local-embedding-runtime.test.ts` failed because `@main/rag/embedding-runtime` did not exist yet after adding the metadata and mocked Transformers runtime tests.
- Task 1 green test: `npm test -- tests/main/rag/local-embedding-runtime.test.ts` passed with 3 tests after adding the shared runtime boundary.
- Task 1 typecheck: `npm run typecheck` passed.
- Task 2 red tests: `npm test -- tests/main/memory/memory-semantic-indexer.test.ts tests/main/files/file-ingestion-pipeline.test.ts` failed in the first memory and file ingestion tests because Qdrant point payloads did not include embedding runtime metadata.
- Task 2 green tests: `npm test -- tests/main/memory/memory-semantic-indexer.test.ts tests/main/files/file-ingestion-pipeline.test.ts` passed with 11 tests after adding shared runtime metadata payloads.
- Task 2 typecheck: `npm run typecheck` passed.
- Task 2 diff check: `git diff --check` passed.
- Task 3 red test: `npm test -- tests/main/db/memory-repository.test.ts` failed because `repos.memory.listMemoryItemsForReindex` was not a function after adding the repository reindex listing test.
- Task 3 green test: `npm test -- tests/main/db/memory-repository.test.ts` passed with 21 tests after adding active memory listing for reindex.
- Task 3 typecheck: `npm run typecheck` passed.
- Task 3 diff check: `git diff --check` passed.
- Task 3 review red test: `npm test -- tests/main/db/memory-repository.test.ts` failed after adding project isolation, legacy file-owned memory, and no-default-limit assertions. The failures showed project reindex rows were missing legacy file-owned memory (`expected length 3, got 2`) and omitted `limit` still capped results at 1000 (`expected length 1001, got 1000`).
- Task 3 review green test: `npm test -- tests/main/db/memory-repository.test.ts` passed with 22 tests after including file-owned legacy rows and applying `limit` only when provided.
- Task 3 review typecheck: `npm run typecheck` passed.
- Task 3 review diff check: `git diff --check` passed.
- Task 4 red test: `npm test -- tests/main/memory/memory-reindex-worker.test.ts tests/main/memory/memory-reindex-runner.test.ts` failed because `@main/memory/memory-reindex-worker` and `@main/memory/memory-reindex-runner` did not exist yet after adding the worker and runner tests.
- Task 4 green test: `npm test -- tests/main/memory/memory-reindex-worker.test.ts tests/main/memory/memory-reindex-runner.test.ts` passed with 7 tests after adding the memory reindex worker and polling runner.
- Task 4 typecheck: `npm run typecheck` passed.
- Task 4 diff check: `git diff --check` passed.
- Task 4 review red test: `npm test -- tests/main/memory/memory-reindex-worker.test.ts` failed after adding a malformed `scope_type: 'project', project_id: null` regression test because the worker completed the job and reindexed all active memory instead of failing it.
- Task 4 review green test: `npm test -- tests/main/memory/memory-reindex-worker.test.ts tests/main/memory/memory-reindex-runner.test.ts` passed with 8 tests after requiring explicit app scope for app-wide reindex and failing null-project project-like jobs.
- Task 4 review typecheck: `npm run typecheck` passed.
- Task 4 review diff check: `git diff --check` passed.
- Task 5 red test: `npm test -- tests/main/services/backend-services.test.ts` failed after adding backend wiring assertions because `fixture.backend.services.memoryReindexRunner` was `undefined` in service construction and dispose coverage.
- Task 5 green test: `npm test -- tests/main/services/backend-services.test.ts` passed with 23 tests after wiring `createConfiguredEmbeddingRuntime()`, `createMemoryReindexRunner()`, and backend start/stop lifecycle.
- Task 5 focused worker/runner test: `npm test -- tests/main/memory/memory-reindex-worker.test.ts tests/main/memory/memory-reindex-runner.test.ts` passed with 8 tests.
- Task 5 typecheck: `npm run typecheck` passed.
- Task 5 diff check: `git diff --check` passed.
- Task 5 addresses the earlier aggregate reviewer wiring finding: the memory reindex runner is now exposed through backend services and started/stopped with the backend lifecycle.
- Task 5 review red test: `npm test -- tests/main/services/backend-services.test.ts` failed after adding a real queued `memory.reindex` backend wiring test because the wired runner did not create the `memories` Qdrant collection before indexing (`expected qdrantCollectionNames.has('memories') to be true`, got `false`).
- Task 5 review green test: `npm test -- tests/main/services/backend-services.test.ts` passed with 24 tests after moving semantic collection readiness into shared backend service wiring and awaiting it before `claimAndRunMemoryReindexJob()`. The first green attempt exposed a test fetch shim method-handling issue, which was fixed before the passing rerun.
- Task 5 review focused worker/runner test: `npm test -- tests/main/memory/memory-reindex-worker.test.ts tests/main/memory/memory-reindex-runner.test.ts` passed with 8 tests.
- Task 5 review typecheck: `npm run typecheck` passed.
- Task 5 review diff check: `git diff --check` passed.
- Task 5 final fix review: independent reviewer checked `f586e34..fc2f94f`, found no Critical, Important, or Minor issues, and verified backend-services, worker/runner, file-ingestion-runner, qdrant-collections, diff-check, and typecheck.
- Task 6 targeted verification: `npm test -- tests/main/rag/local-embedding-runtime.test.ts tests/main/memory/memory-semantic-indexer.test.ts tests/main/files/file-ingestion-pipeline.test.ts tests/main/db/memory-repository.test.ts tests/main/memory/memory-reindex-worker.test.ts tests/main/memory/memory-reindex-runner.test.ts tests/main/services/backend-services.test.ts` passed with 7 test files and 68 tests.
- Task 6 typecheck: `npm run typecheck` passed.
- Task 6 lint: `npm run lint` passed with `--max-warnings=0`.
- Task 6 full test: `npm run test` passed with 100 test files and 729 tests. Node emitted the existing experimental SQLite warning.
- Task 6 build: `npm run build` passed, including its internal typecheck and Electron/Vite main, preload, and renderer builds.
- Task 6 diff check: `git diff --check` passed with no output.

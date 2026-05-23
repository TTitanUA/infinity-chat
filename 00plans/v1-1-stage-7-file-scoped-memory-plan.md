# Infinity Chat v1.1 Stage 7 File-Scoped Memory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Follow TDD: write or update the failing test first, run it red, implement, then run it green.

**Goal:** make file-scoped memory real by producing user-reviewed file memory candidates during text-file ingestion, hardening file-memory ownership reads, and allowing explicit chat file ids to retrieve only matching approved file memory.

**Architecture:** keep Postgres as the source of truth for memory candidates/items and keep Qdrant as a rebuildable semantic index. File ingestion will create pending `file` scope candidates from parsed chunks through the existing memory repository. Chat runtime will accept optional explicit `referencedFileIds`, validate they belong to the current project, and pass them into file and memory retrievers. Renderer memory DTOs stay safe because existing mappers expose only `sourceFileId` and redacted metadata.

**Tech Stack:** Electron main process, TypeScript, Kysely/Postgres, Qdrant semantic search, local embedding runtime, typed IPC/Zod, Vitest.

---

## Product Decisions

- Work stays in the current branch `v1.1-chat-memory`.
- This stage does not build a new renderer `@file` picker or mention autocomplete. Current composer sends only text and the files overlay only registers/uploads files. The backend contract will accept typed `referencedFileIds?: string[]`; a later UI slice can wire actual mention selection into that existing field.
- File memory candidates are created from parsed text chunks, not filenames, local paths, storage keys, hashes, Qdrant vector ids, or vault ids.
- File memory candidate metadata is limited to safe extraction/debug facts: `extractor`, `chunkIndex`, `charStart`, `charEnd`, and `tokenEstimate`.
- Candidate creation is optional only when the pipeline is called without a memory repository dependency. In production worker wiring, full repositories are available, so text ingestion should create candidates.
- Approved file memory is not included in chat memory context unless the request has explicit, project-owned file ids.
- Existing broad file RAG remains available when no explicit file ids are supplied. When explicit file ids are supplied, file chunk retrieval may narrow semantic search to those files.
- `memory:listActive` file-scope reads must prove project ownership with `projectId`; `sourceFileId` alone is not enough.
- No new DB migration is expected. Existing `memory_items.source_file_id`, `memory_candidates.source_file_id`, and Postgres ownership triggers are sufficient.

## Current Baseline

- `src/main/files/file-ingestion-pipeline.ts` parses text, chunks it, embeds chunks, writes Qdrant knowledge points, and replaces Postgres `file_chunks`.
- `src/main/files/file-ingestion-worker.ts` already receives full `Repositories`, so it can pass `repositories.memory` into the pipeline without new service wiring.
- `src/main/db/repositories/memory.ts` supports `scopeType: 'file'`, `sourceFileId`, candidate approval, idempotent extraction persistence, and ownership triggers.
- `createMemoryCandidatesFromExtraction()` currently calls `validateMemoryScope(input)` before reuse lookup; file candidates without `projectId` can reach the lookup path and should be tightened to `validateMemoryWriteScope(input)`.
- `listActiveMemory()` currently allows `{ scopeType: 'file', sourceFileId }` without `projectId`; this is too weak for renderer-facing reads.
- `src/main/chat/memory-context-retriever.ts` can see file memory through project memory listing and legacy semantic searches, but it has no explicit file id allow-list.
- `src/main/chat/file-context-retriever.ts` does broad project file chunk retrieval and has no explicit file id filter.
- `src/shared/ipc/contracts.ts` `chatRuntime:sendMessage` accepts only `projectId`, `sessionId`, and `content`.
- `src/main/services/mappers.ts` redacts memory metadata and omits file paths/storage keys from file DTOs, but file DTOs currently expose `sha256`. Stage 7 does not expand file DTO exposure.

## File Structure

- Modify: `src/main/files/file-ingestion-pipeline.ts`
  - Add optional memory repository dependency and create file memory candidates from chunks.
- Modify: `src/main/files/file-ingestion-worker.ts`
  - Pass full repositories, including memory, into the pipeline.
- Modify: `src/main/db/repositories/memory.ts`
  - Harden file-scope candidate extraction validation and file-scope active reads.
- Modify: `src/shared/ipc/contracts.ts`
  - Add optional `referencedFileIds` to chat send input and require `projectId` for file-scope `memory:listActive`.
- Modify: `src/main/chat/memory-context-retriever.ts`
  - Add `referencedFileIds` input and require explicit file ids for file memory context.
- Modify: `src/main/chat/file-context-retriever.ts`
  - Add optional `referencedFileIds` input and narrow chunk searches when supplied.
- Modify: `src/main/services/chat-runtime-service.ts`
  - Validate referenced file ids against project ownership and pass them into both retrievers.
- Test: `tests/main/files/file-ingestion-pipeline.test.ts`
- Test: `tests/main/files/file-ingestion-worker.test.ts`
- Test: `tests/main/chat/memory-context-retriever.test.ts`
- Test: `tests/main/chat/file-context-retriever.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`
- Test: `tests/main/db/memory-repository.test.ts`
- Test: `tests/main/db/repositories.test.ts`
- Test: `tests/main/services/memory-service.test.ts`
- Test: `tests/shared/ipc-contracts.test.ts`

## Task 1: File Ingestion Produces File Memory Candidates

**Files:**

- Modify: `src/main/files/file-ingestion-pipeline.ts`
- Modify: `src/main/files/file-ingestion-worker.ts`
- Modify: `tests/main/files/file-ingestion-pipeline.test.ts`
- Modify: `tests/main/files/file-ingestion-worker.test.ts`
- Modify: `00plans/v1-1-stage-7-file-scoped-memory-plan.md`

- [x] **Step 1: Add failing pipeline candidate test**

Add a test in `tests/main/files/file-ingestion-pipeline.test.ts` proving a text ingestion run calls `repositories.memory.createMemoryCandidatesFromExtraction()` with file-scoped chunk candidates:

```ts
it('creates file-scoped memory candidates from parsed chunks without unsafe internals', async () => {
  const fixture = createFixture();
  const memory = {
    createMemoryCandidatesFromExtraction: vi.fn(async (inputs) => ({
      candidates: [],
      matchedCount: inputs.length,
      createdCount: inputs.length,
      reusedCount: 0,
    })),
  };

  await runFileIngestionPipeline({
    fileId: 'fixture-file',
    projectId: 'project-1',
    sessionId: 'session-1',
    originalName: 'notes.md',
    text: '# Notes\n\nFile memory should become review candidates.',
    embeddingRuntime: createHashEmbeddingRuntimeFixture(2, [0.1, 0.9]),
    repositories: {
      ...fixture.repositories,
      memory,
    },
    semanticIndex: fixture.semanticIndex,
    collectionName: 'knowledge_chunks',
  });

  expect(memory.createMemoryCandidatesFromExtraction).toHaveBeenCalledWith([
    expect.objectContaining({
      scopeType: 'file',
      projectId: 'project-1',
      sessionId: 'session-1',
      type: 'fact',
      content: '# Notes\n\nFile memory should become review candidates.',
      confidence: 0.64,
      sourceType: 'file',
      sourceFileId: 'fixture-file',
      metadata: expect.objectContaining({
        extractor: 'file-ingestion-chunk-v0',
        chunkIndex: 0,
        charStart: 0,
        tokenEstimate: expect.any(Number),
      }),
    }),
  ]);
  const candidate = memory.createMemoryCandidatesFromExtraction.mock.calls[0]?.[0][0];
  expect(JSON.stringify(candidate)).not.toContain('vault-storage-key');
  expect(JSON.stringify(candidate)).not.toContain('vault-file-id');
  expect(JSON.stringify(candidate)).not.toContain('filePath');
  expect(JSON.stringify(candidate)).not.toContain('storageKey');
  expect(JSON.stringify(candidate)).not.toContain('sha256');
  expect(JSON.stringify(candidate)).not.toContain('vectorId');
});
```

- [x] **Step 2: Run red pipeline test**

Run:

```powershell
npm test -- tests/main/files/file-ingestion-pipeline.test.ts
```

Expected: FAIL because the pipeline has no memory repository dependency and does not create candidates.

- [x] **Step 3: Implement candidate creation helper**

In `src/main/files/file-ingestion-pipeline.ts`:

1. Import `CreateMemoryCandidateInput`.
2. Extend `FileIngestionRepositories`:

```ts
readonly memory?: {
  readonly createMemoryCandidatesFromExtraction: (
    inputs: readonly CreateMemoryCandidateInput[],
  ) => Promise<unknown>;
};
```

3. Add a helper that maps chunks:

```ts
function createFileMemoryCandidates(
  context: FileContext,
  chunks: ReturnType<typeof chunkText>,
): CreateMemoryCandidateInput[] {
  return chunks.map((chunk) => ({
    scopeType: 'file',
    projectId: context.projectId,
    sessionId: context.sessionId,
    type: 'fact',
    content: chunk.content,
    confidence: 0.64,
    sourceType: 'file',
    sourceFileId: context.fileId,
    metadata: {
      extractor: 'file-ingestion-chunk-v0',
      chunkIndex: chunk.chunkIndex,
      charStart: chunk.charStart,
      charEnd: chunk.charEnd,
      tokenEstimate: chunk.tokenEstimate,
    },
  }));
}
```

4. After `replaceFileChunks()` succeeds and before final `indexed` status, call the optional memory repository when present.
5. Extend `FileIngestionPipelineResult` with `memoryCandidateCount`, `memoryCandidateCreatedCount`, and `memoryCandidateReusedCount` when the repository returns these fields.

- [x] **Step 4: Add failing worker forwarding test**

Add a successful job test in `tests/main/files/file-ingestion-worker.test.ts` with mocked repositories, file vault, embedding runtime, and semantic index. Assert `repositories.memory.createMemoryCandidatesFromExtraction` is called and the result is returned for a claimed `file.ingest` job.

- [x] **Step 5: Run red worker test**

Run:

```powershell
npm test -- tests/main/files/file-ingestion-worker.test.ts
```

Expected: FAIL until `file-ingestion-worker.ts` passes full repositories through.

- [x] **Step 6: Pass memory repository from worker**

In `src/main/files/file-ingestion-worker.ts`, keep passing `repositories: dependencies.repositories`; after the pipeline type includes optional `memory`, the full repository object satisfies the dependency and candidate creation runs in production.

- [x] **Step 7: Run green ingestion tests**

Run:

```powershell
npm test -- tests/main/files/file-ingestion-pipeline.test.ts tests/main/files/file-ingestion-worker.test.ts
```

Expected: PASS.

## Task 2: Repository And IPC File-Scope Ownership Hardening

**Files:**

- Modify: `src/main/db/repositories/memory.ts`
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `tests/main/db/memory-repository.test.ts`
- Modify: `tests/main/db/repositories.test.ts`
- Modify: `tests/main/services/memory-service.test.ts`
- Modify: `tests/shared/ipc-contracts.test.ts`
- Modify: `00plans/v1-1-stage-7-file-scoped-memory-plan.md`

- [x] **Step 1: Add failing repository active-read ownership tests**

In `tests/main/db/memory-repository.test.ts`, add a test that:

1. Creates project A and project B.
2. Creates file A in project A and file B in project B.
3. Creates active file memory for both files.
4. Inserts a legacy file memory row for file A with `project_id = null`.
5. Expects `listActiveMemory({ scopeType: 'file', projectId: projectA.id, sourceFileId: fileA.id })` to include both project A new and legacy rows.
6. Expects project B with `sourceFileId: fileA.id` to return no rows.
7. Expects `listActiveMemory({ scopeType: 'file', sourceFileId: fileA.id })` to reject with `/projectId/i`.

- [x] **Step 2: Update broad repository test**

In `tests/main/db/repositories.test.ts`, update `isolates active file memory by source file` to pass `projectId`, and add a cross-project assertion that another project cannot list the same `sourceFileId`.

- [x] **Step 3: Add failing extraction validation test**

In `tests/main/db/memory-repository.test.ts`, add a test that `createMemoryCandidatesFromExtraction()` rejects a file-scoped candidate missing `projectId`, even when `sourceFileId` is present.

- [x] **Step 4: Add failing IPC contract tests**

In `tests/shared/ipc-contracts.test.ts`, add assertions:

```ts
expect(
  ipcContracts['memory:listActive'].input.safeParse({
    scopeType: 'file',
    sourceFileId: 'file-1',
  }).success,
).toBe(false);

expect(
  ipcContracts['memory:listActive'].input.parse({
    scopeType: 'file',
    projectId: 'project-1',
    sourceFileId: 'file-1',
  }),
).toEqual({
  scopeType: 'file',
  projectId: 'project-1',
  sourceFileId: 'file-1',
});
```

- [x] **Step 5: Add failing memory service listActive safety test**

In `tests/main/services/memory-service.test.ts`, add a test that `service.listActive({ scopeType: 'file', projectId, sourceFileId })` forwards both `projectId` and `sourceFileId`, and returned unsafe metadata is redacted.

- [x] **Step 6: Run red repository/IPC tests**

Run:

```powershell
npm test -- tests/main/db/memory-repository.test.ts tests/main/db/repositories.test.ts tests/main/services/memory-service.test.ts tests/shared/ipc-contracts.test.ts
```

Expected: FAIL on missing project ownership hardening and IPC validation.

- [x] **Step 7: Harden repository read/write validation**

In `src/main/db/repositories/memory.ts`:

1. Add a `validateActiveMemoryReadScope()` helper.
2. Require `projectId` when `scopeType === 'file'` or `sourceFileId` is provided.
3. Reject `sourceFileId` for non-file scope.
4. In `createMemoryCandidatesFromExtraction()`, call `validateMemoryWriteScope(input)` before reuse lookup.
5. In `listActiveMemory()`, when file scope is requested, filter through an `EXISTS files` ownership check:

```ts
query = query.where(sql<boolean>`EXISTS (
  SELECT 1
  FROM files
  WHERE files.id = memory_items.source_file_id
    AND files.project_id = ${input.projectId}
)`);
```

This preserves legacy file memory rows where `memory_items.project_id` is null but the source file belongs to the requested project.

- [x] **Step 8: Harden IPC validation**

In `src/shared/ipc/contracts.ts`, add `.superRefine()` to `listActiveMemoryInputSchema`:

1. If `scopeType === 'file'`, require `projectId`.
2. If `sourceFileId` is supplied and `scopeType !== 'file'`, reject.
3. If `sourceFileId` is supplied, require `projectId`.

- [x] **Step 9: Run green repository/IPC tests**

Run:

```powershell
npm test -- tests/main/db/memory-repository.test.ts tests/main/db/repositories.test.ts tests/main/services/memory-service.test.ts tests/shared/ipc-contracts.test.ts
```

Expected: PASS.

## Task 3: Explicit File IDs In Memory And File Context Retrieval

**Files:**

- Modify: `src/main/chat/memory-context-retriever.ts`
- Modify: `src/main/chat/file-context-retriever.ts`
- Modify: `tests/main/chat/memory-context-retriever.test.ts`
- Modify: `tests/main/chat/file-context-retriever.test.ts`
- Modify: `00plans/v1-1-stage-7-file-scoped-memory-plan.md`

- [x] **Step 1: Add failing memory retriever tests**

In `tests/main/chat/memory-context-retriever.test.ts`, add tests proving:

1. File memory is excluded when no `referencedFileIds` are supplied, even if pinned.
2. File memory is included when `referencedFileIds` contains its `source_file_id`.
3. File memory for unreferenced files is not selected or searched via broad file fallback.
4. Project memory filters still apply to file memory.

Update existing file-memory tests to pass `referencedFileIds: ['file-1']` when they expect file memory to enter context.

- [x] **Step 2: Add failing file context retriever tests**

In `tests/main/chat/file-context-retriever.test.ts`, add a test that passes `referencedFileIds: ['file-1']` and expects semantic searches to use:

```ts
filter: { projectId: 'project-1', sourceType: 'file', fileId: 'file-1' }
```

The returned chunks should still be filtered by session and capped by the existing context limits.

- [x] **Step 3: Run red retriever tests**

Run:

```powershell
npm test -- tests/main/chat/memory-context-retriever.test.ts tests/main/chat/file-context-retriever.test.ts
```

Expected: FAIL because retriever inputs do not support `referencedFileIds`.

- [x] **Step 4: Implement explicit file memory filtering**

In `src/main/chat/memory-context-retriever.ts`:

1. Add `referencedFileIds?: readonly string[]` to `RetrieveMemoryContextInput`.
2. Normalize it to a `Set<string>`.
3. After project memory settings filtering, remove all `scope_type === 'file'` rows whose `source_file_id` is not in the set. If the set is empty, remove all file memory rows.
4. Ensure pinned file memory follows the same allow-list.
5. Replace broad file semantic fallback with per-referenced-file searches:
   - `{ scopeType: 'file', projectId: input.projectId, sourceFileId, status: 'active' }`;
   - `{ scopeType: 'file', sourceFileId, status: 'active' }` for legacy null-project rows.
6. Keep semantic result rows gated by `visibleIds` and session visibility before selection.

- [x] **Step 5: Implement explicit file chunk filtering**

In `src/main/chat/file-context-retriever.ts`:

1. Add `referencedFileIds?: readonly string[]` to `RetrieveFileContextInput`.
2. If no ids are supplied, preserve current broad search:
   - `{ projectId: input.projectId, sourceType: 'file' }`.
3. If ids are supplied, run one search per id with:
   - `{ projectId: input.projectId, sourceType: 'file', fileId }`.
4. Merge hits by vector id, keep the highest score, sort by score desc, then apply the existing limit before loading chunks.

- [x] **Step 6: Run green retriever tests**

Run:

```powershell
npm test -- tests/main/chat/memory-context-retriever.test.ts tests/main/chat/file-context-retriever.test.ts
```

Expected: PASS.

## Task 4: Chat Runtime Explicit File ID Contract And Validation

**Files:**

- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `tests/shared/ipc-contracts.test.ts`
- Modify: `tests/main/services/chat-runtime-service.test.ts`
- Modify: `00plans/v1-1-stage-7-file-scoped-memory-plan.md`

- [x] **Step 1: Add failing chat send contract test**

In `tests/shared/ipc-contracts.test.ts`, extend chat runtime contract coverage:

```ts
expect(
  ipcContracts['chatRuntime:sendMessage'].input.parse({
    projectId: 'project-1',
    sessionId: 'session-1',
    content: 'Use this file',
    referencedFileIds: ['file-1', 'file-1', 'file-2'],
  }),
).toEqual({
  projectId: 'project-1',
  sessionId: 'session-1',
  content: 'Use this file',
  referencedFileIds: ['file-1', 'file-1', 'file-2'],
});
```

Also add a failure for more than 20 file ids.

- [x] **Step 2: Add failing runtime forwarding test**

In `tests/main/services/chat-runtime-service.test.ts`, add a test where `sendMessage()` includes `referencedFileIds: [file.id]`, and assert both `fileContextRetriever.retrieve()` and `memoryContextRetriever.retrieve()` receive `referencedFileIds: [file.id]`.

- [x] **Step 3: Add failing runtime ownership test**

In `tests/main/services/chat-runtime-service.test.ts`, add a test where the project attempts to reference a file from another project. Expect `sendMessage()` to reject with `RangeError('Файл недоступен.')`, and expect retrievers/adapters not to be called.

- [x] **Step 4: Run red runtime tests**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/services/chat-runtime-service.test.ts
```

Expected: FAIL because the chat send input and runtime validation do not support referenced file ids.

- [x] **Step 5: Add typed request field**

In `src/shared/ipc/contracts.ts`, update `sendChatMessageInputSchema`:

```ts
referencedFileIds: z.array(entityIdSchema).max(20).optional(),
```

Do not default it to `[]`, so existing callers and tests keep the old parsed shape.

- [x] **Step 6: Validate and forward referenced file ids**

In `src/main/services/chat-runtime-service.ts`:

1. Add `referencedFileIds?: readonly string[]` to both retriever dependency input types.
2. After project/session validation, normalize request ids with a small dedupe helper.
3. For each id, call `repositories.files.getFile(id)` and require `file.project_id === project.id`.
4. If any id is missing or unowned, throw `new RangeError('Файл недоступен.')`.
5. Only include `referencedFileIds` in retriever calls when the normalized list is non-empty, preserving existing broad file context behavior and existing tests.

- [x] **Step 7: Run green runtime tests**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/services/chat-runtime-service.test.ts
```

Expected: PASS.

## Task 5: Targeted And Project Verification

**Files:**

- Modify: `00plans/v1-1-stage-7-file-scoped-memory-plan.md`

- [x] **Step 1: Run targeted Stage 7 verification**

Run:

```powershell
npm test -- tests/main/files/file-ingestion-pipeline.test.ts tests/main/files/file-ingestion-worker.test.ts tests/main/chat/memory-context-retriever.test.ts tests/main/chat/file-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/db/memory-repository.test.ts tests/main/db/repositories.test.ts tests/main/services/memory-service.test.ts tests/shared/ipc-contracts.test.ts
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
git diff -- src/main/files/file-ingestion-pipeline.ts src/main/files/file-ingestion-worker.ts src/main/db/repositories/memory.ts src/shared/ipc/contracts.ts src/main/chat/memory-context-retriever.ts src/main/chat/file-context-retriever.ts src/main/services/chat-runtime-service.ts tests/main/files/file-ingestion-pipeline.test.ts tests/main/files/file-ingestion-worker.test.ts tests/main/chat/memory-context-retriever.test.ts tests/main/chat/file-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/db/memory-repository.test.ts tests/main/db/repositories.test.ts tests/main/services/memory-service.test.ts tests/shared/ipc-contracts.test.ts 00plans/v1-1-stage-7-file-scoped-memory-plan.md
```

Expected: diff is limited to Stage 7 file-scoped memory code, focused tests, and this plan.

- [x] **Step 4: Commit**

After verification passes, stage and commit:

```powershell
git status --short
git add src/main/files/file-ingestion-pipeline.ts src/main/files/file-ingestion-worker.ts src/main/db/repositories/memory.ts src/shared/ipc/contracts.ts src/main/chat/memory-context-retriever.ts src/main/chat/file-context-retriever.ts src/main/services/chat-runtime-service.ts tests/main/files/file-ingestion-pipeline.test.ts tests/main/files/file-ingestion-worker.test.ts tests/main/chat/memory-context-retriever.test.ts tests/main/chat/file-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/db/memory-repository.test.ts tests/main/db/repositories.test.ts tests/main/services/memory-service.test.ts tests/shared/ipc-contracts.test.ts 00plans/v1-1-stage-7-file-scoped-memory-plan.md
git commit -m "feat: add file-scoped memory"
```

## Acceptance Checklist

- [x] Indexed text files can produce pending file memory candidates.
- [x] File memory candidates reference `source_file_id`.
- [x] Candidate creation remains user-reviewed; no automatic canonical file memory writes are added.
- [x] Approved file memory is scoped to its source file and project ownership.
- [x] Chat with explicit project-owned file ids can include matching approved file memory.
- [x] File memory is not included in chat without explicit file ids.
- [x] `memory:listActive` file-scope reads require `projectId` and do not leak cross-project file memory.
- [x] Unsafe file internals are not added to candidate metadata, Qdrant payloads, IPC DTOs, or memory events.
- [x] Existing broad file RAG behavior remains available when no explicit file ids are supplied.
- [x] Targeted Stage 7 tests pass.
- [x] Project-required `typecheck`, `lint`, `test`, `build`, and `git diff --check` pass.

## Not In This Stage

- New renderer `@file` autocomplete, mention chips, or file selection UX in `ChatComposer`.
- Automatic approval of file memory into canonical memory.
- A smarter local model that extracts high-level facts from file contents.
- Changing file DTO `sha256` exposure. It exists today and is outside this stage unless later product/security review decides it is unsafe.
- A new DB schema or migration.

## Critical Analysis

- The rough plan mentions explicit `@file` references, but the current renderer and IPC do not have a mention path. Building a polished mention UI would expand this stage into frontend workflow work. The conservative slice is to add a typed backend contract (`referencedFileIds`) and validated retrieval semantics now, so UI can be wired later without changing backend behavior.
- Creating one candidate per chunk is deterministic and testable, but it may be noisy for large files. This is acceptable for v1.1 because canonical writes still require human review. A later extractor can summarize or rank candidates before persistence.
- Candidate content comes directly from the uploaded file. That means if the file text itself contains local paths or secrets, those may appear in review candidates. Stage 7 prevents leaking storage internals it controls, not user-authored content inside the file.
- File memory semantic search must avoid broad file fallback. Otherwise a same-project query could surface unrelated file memory ids in debug/drop metadata even when content is not exposed.
- `listActiveMemory()` is renderer-facing through IPC and must not allow source-file probing by id alone. Requiring `projectId` matches the rest of project-scoped memory APIs and still supports legacy null-project file memory via source file ownership.

## Verification Notes

- `npm test -- tests/shared/ipc-contracts.test.ts tests/main/services/chat-runtime-service.test.ts` passed after adding runtime validation and forwarding.
- Code review found two privacy hardening gaps; fixed with regression coverage:
  - memory semantic search now uses scope-specific project/session filters so unreferenced file memory ids do not enter dropped debug metadata through broad project search;
  - file context hydration now filters rows by Postgres `project_id` and explicit referenced file ids after Qdrant returns vector hits.
- `npm test -- tests/main/files/file-ingestion-pipeline.test.ts tests/main/files/file-ingestion-worker.test.ts tests/main/chat/memory-context-retriever.test.ts tests/main/chat/file-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/db/memory-repository.test.ts tests/main/db/repositories.test.ts tests/main/services/memory-service.test.ts tests/shared/ipc-contracts.test.ts` passed after review fixes: 9 files, 171 tests.
- `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build`, and `git diff --check` passed after review fixes. Full test suite: 100 files, 763 tests.
- Final diff inspected before commit; changes are limited to Stage 7 code, focused tests, and this plan.
- Committed on current branch with message `feat: add file-scoped memory`.

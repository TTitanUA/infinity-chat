# Infinity Chat v1.1 Chat Memory Rough Implementation Plan

> **For agentic workers:** this is a rough stage-based roadmap. Before implementing any stage, expand it into a detailed implementation plan with exact tests, files, acceptance criteria, and verification commands. All detailed plans must stay in `00plans`.

**Goal:** turn the existing v1 memory baseline into reliable, useful chat memory: correct scope semantics, observable runtime context, automatic summaries/extraction, better retrieval, file-scoped memory, and user-facing review controls.

**Architecture:** build on the existing v1 baseline. Postgres remains the canonical source for memory items, candidates, events, summaries, messages, files, and project configuration. Qdrant remains a rebuildable semantic index. Renderer state stays transient and must go through typed preload IPC plus TanStack Query.

**Tech Stack:** Electron, React, TypeScript, Kysely/Postgres, Qdrant, local embedding runtime, durable Postgres jobs, typed IPC/Zod, TanStack Query, Zustand for UI-only state, Vitest, React Testing Library, Playwright Electron smoke.

---

## Current Baseline

Already implemented:

- Postgres tables for `memory_items`, `memory_events`, `memory_candidates`, and `summaries`.
- Memory repository and service lifecycle: manual create/update/delete, pin/unpin, candidate approve/reject, candidate extraction job enqueue.
- Qdrant semantic indexing for canonical memory items.
- Chat runtime retrieval for pinned memory, relevant memory, active session summary, file context, and recent messages.
- Right-side global memory drawer with records, candidates, events, search, create/edit/delete/pin, approve/reject, extraction trigger, and selected-record filtering.
- Project-level memory controls for enabled flag, memory types, and selected memory ids.

Known gaps:

- User/global memory scope semantics need hardening, especially semantic retrieval with `projectId` filters.
- Active summary is read by runtime, but there is no automatic summary refresh worker.
- Candidate extraction is marker-based v0 and manual-triggered.
- File memory exists in schema but is not produced by file ingestion.
- Retrieval uses `local-hash-v1`, not a real semantic embedding model.
- There is no user-visible/debuggable "what memory entered this request" surface.
- Settings memory tab is intentionally a placeholder.

## Priority Principles

1. Correctness before intelligence: memory scope and runtime visibility must be predictable before adding better extraction.
2. Observability before automation: every automatic memory action must be auditable and visible.
3. Human review before canonical writes: extraction should create candidates unless a later explicit policy says otherwise.
4. Local-first safety: no external provider embeddings or hidden memory analysis in Basic flow.
5. Small stages: each stage should ship useful behavior and have focused tests.

---

## Stage 0: Scope Semantics And Runtime Observability

**Goal:** make memory inclusion deterministic and inspectable before adding more automation.

### Work

- Audit and fix scope visibility for:
  - `user` memory;
  - `project` memory;
  - `session` memory;
  - `file` memory.
- Decide and encode whether `user` memory is truly global or project-associated in v1.1.
- Fix semantic retrieval so global `user` memory can be included when intended.
- Add a runtime memory debug payload to journal entries without exposing full sensitive content by default.
- Add tests that prove which memory ids enter the provider request.

### Likely Files

- Modify: `src/main/chat/memory-context-retriever.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `src/main/db/repositories/memory.ts`
- Modify: `src/main/projects/project-configuration.ts`
- Test: `tests/main/chat/memory-context-retriever.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`
- Test: `tests/main/db/memory-repository.test.ts`

### Acceptance

- Global/user memory behavior is explicitly documented in code tests.
- Pinned memory and selected memory ids are honored consistently.
- Journal/debug data shows memory ids, scopes, and source types used for the request.
- No raw memory content is written to journal unless an explicit debug mode is later introduced.

### Verification

```powershell
npm test -- tests/main/chat/memory-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/db/memory-repository.test.ts
```

---

## Stage 1: Memory Context Debug UX

**Goal:** let a developer or advanced user see why memory affected a chat answer.

### Work

- Add a read-only "context/debug" view in the memory drawer or journal flow.
- Show:
  - last run id;
  - pinned memory ids;
  - relevant memory ids;
  - active summary id;
  - file context count;
  - retrieval failures if any.
- Keep content previews short and safe.
- Avoid adding canonical state to Zustand; source data should come from journal/backend IPC.

### Likely Files

- Modify: `src/features/memory/MemoryReviewDrawer.tsx`
- Modify: `src/features/memory/memory-review-model.ts`
- Modify: `src/features/memory/MemoryReviewOverlay.module.css`
- Modify or create: `src/main/services/memory-service.ts` if a dedicated memory debug endpoint is chosen.
- Modify: `src/shared/ipc/contracts.ts` if a new typed endpoint is needed.
- Test: `tests/app/memory-review-overlay.test.tsx`
- Test: `tests/app/memory-review-model.test.ts`
- Test: `tests/shared/ipc-contracts.test.ts` if IPC changes.

### Acceptance

- User can inspect which memory records were considered for recent chat context.
- UI does not display internal paths, Qdrant vector ids, provider settings, tokens, or raw backend-only payloads.
- Drawer remains a right global surface and does not regress into a centered modal.

### Verification

```powershell
npm test -- tests/app/memory-review-overlay.test.tsx tests/app/memory-review-model.test.ts
```

---

## Stage 2: Summary Refresh Pipeline

**Goal:** make `summaries` an active memory layer, not only a stored table read by runtime.

### Work

- Add durable job type `summary.refresh`.
- Implement a summary worker that:
  - claims session-scoped summary jobs;
  - reads older completed messages outside the recent window;
  - creates or updates one active session summary;
  - archives/stales previous summaries when replaced;
  - records summary events or journal entries.
- Add a trigger policy:
  - manual first, or automatic after message count threshold;
  - do not call external providers implicitly in Basic flow.
- Keep summary generation pluggable:
  - initial implementation can use mock/local summarizer boundary;
  - later implementation can use a selected local model.

### Likely Files

- Create: `src/main/memory/summary-refresh-worker.ts`
- Create: `src/main/memory/summary-refresh-runner.ts`
- Modify: `src/main/services/index.ts`
- Modify: `src/main/db/repositories/summaries.ts`
- Modify: `src/main/jobs/postgres-job-queue.ts` only if job behavior needs extension.
- Modify: `src/main/services/memory-service.ts` if manual summary refresh IPC is exposed through memory.
- Modify: `src/shared/ipc/contracts.ts` if manual refresh endpoint is added.
- Test: `tests/main/memory/summary-refresh-worker.test.ts`
- Test: `tests/main/memory/summary-refresh-runner.test.ts`
- Test: `tests/main/db/repositories.test.ts`
- Test: `tests/main/services/backend-services.test.ts`

### Acceptance

- A queued `summary.refresh` job produces an active session summary.
- Chat runtime includes the latest active summary through existing context assembly.
- Re-running summary refresh does not create multiple conflicting active session summaries.
- Failed summary refresh jobs fail visibly without breaking chat send.

### Verification

```powershell
npm test -- tests/main/memory/summary-refresh-worker.test.ts tests/main/memory/summary-refresh-runner.test.ts tests/main/services/backend-services.test.ts tests/main/chat/memory-context-retriever.test.ts
```

---

## Stage 3: Automatic Candidate Extraction Policy

**Goal:** move from manual-only extraction to predictable background candidate discovery.

### Work

- Add extraction trigger policy after assistant response completion.
- Debounce or coalesce jobs so every message does not create duplicate extraction work.
- Keep extraction as candidates, not canonical memory.
- Add project settings for auto extraction only after the backend policy is stable.
- Extend extractor beyond explicit markers:
  - keep marker extractor as deterministic v0;
  - add a pluggable extractor interface;
  - add a local/mock extractor implementation for tests;
  - later wire a real local model.

### Likely Files

- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `src/main/memory/memory-extraction-worker.ts`
- Modify: `src/main/memory/memory-candidate-extractor.ts`
- Create: `src/main/memory/memory-extraction-policy.ts`
- Modify: `src/main/db/repositories/memory.ts`
- Modify: `src/features/chat/ProjectSettingsOverlay.tsx` only when exposing auto-extraction settings.
- Test: `tests/main/services/chat-runtime-service.test.ts`
- Test: `tests/main/memory/memory-extraction-worker.test.ts`
- Test: `tests/main/memory/memory-candidate-extractor.test.ts`
- Test: `tests/main/memory/memory-extraction-policy.test.ts`

### Acceptance

- Chat completion can enqueue extraction according to policy.
- Duplicate extraction jobs are avoided or harmless.
- Existing manual "Найти кандидаты" still works.
- Candidate creation remains idempotent.

### Verification

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts tests/main/memory/memory-extraction-worker.test.ts tests/main/memory/memory-candidate-extractor.test.ts tests/main/memory/memory-extraction-policy.test.ts
```

---

## Stage 4: Candidate Review Improvements

**Goal:** make candidate approval safe and usable enough for daily memory use.

### Work

- Allow editing candidate content/type/priority/pinned before approval.
- Show candidate provenance:
  - source type;
  - source message id or safe source label;
  - confidence;
  - extractor name;
  - created time.
- Add reject reason UI.
- Add candidate search/filter by source/type/confidence.
- Keep internal metadata redaction in service mappers.

### Likely Files

- Modify: `src/features/memory/MemoryReviewDrawer.tsx`
- Modify: `src/features/memory/memory-review-model.ts`
- Modify: `src/features/memory/MemoryReviewOverlay.module.css`
- Modify: `src/main/services/memory-service.ts`
- Modify: `src/shared/ipc/contracts.ts` only if additional candidate update endpoint is needed.
- Test: `tests/app/memory-review-overlay.test.tsx`
- Test: `tests/app/memory-review-model.test.ts`
- Test: `tests/main/services/memory-service.test.ts`

### Acceptance

- User can approve an edited candidate into canonical memory.
- User can reject with a reason.
- UI never displays redacted/internal candidate metadata.
- Pending mutations disable conflicting row actions.

### Verification

```powershell
npm test -- tests/app/memory-review-overlay.test.tsx tests/app/memory-review-model.test.ts tests/main/services/memory-service.test.ts
```

---

## Stage 5: Real Local Embedding Runtime For Memory

**Goal:** improve semantic retrieval quality beyond `local-hash-v1`.

### Work

- Define local embedding runtime boundary for production-grade embeddings.
- Keep current hash runtime as test/fallback runtime.
- Add runtime metadata to indexed memory points/chunks where useful.
- Add reindex job plan for existing memory items after embedding runtime changes.
- Keep external provider embeddings out of Basic flow.

### Likely Files

- Modify: `src/main/rag/local-embedding-runtime.ts`
- Create or modify: `src/main/rag/embedding-runtime.ts`
- Modify: `src/main/memory/memory-semantic-indexer.ts`
- Modify: `src/main/files/file-ingestion-pipeline.ts`
- Create: `src/main/memory/memory-reindex-worker.ts`
- Test: `tests/main/rag/local-embedding-runtime.test.ts`
- Test: `tests/main/memory/memory-semantic-indexer.test.ts`
- Test: `tests/main/memory/memory-reindex-worker.test.ts`

### Acceptance

- Runtime can distinguish fallback hash embeddings from real local embeddings.
- Memory indexing and retrieval stay deterministic in tests.
- Reindex job can rebuild memory Qdrant points from Postgres.

### Verification

```powershell
npm test -- tests/main/rag/local-embedding-runtime.test.ts tests/main/memory/memory-semantic-indexer.test.ts tests/main/memory/memory-reindex-worker.test.ts
```

---

## Stage 6: Retrieval Budget And Reranking

**Goal:** make memory context assembly model-aware and less noisy.

### Work

- Replace fixed character-only budget with a token-estimate budget tied to selected chat model context window.
- Reserve budget for:
  - system prompt;
  - project settings;
  - pinned memory;
  - active summary;
  - recent window;
  - file context;
  - relevant memory.
- Add optional reranker hook when a local reranker is configured.
- Journal selected and dropped memory ids with reasons.

### Likely Files

- Modify: `src/main/chat/memory-context-retriever.ts`
- Modify: `src/main/chat/context-assembler.ts`
- Modify: `src/main/chat/recent-window.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `src/main/projects/project-configuration.ts`
- Test: `tests/main/chat/memory-context-retriever.test.ts`
- Test: `tests/main/chat/context-assembler.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`

### Acceptance

- Context assembly respects selected model context window.
- Pinned memory has stronger priority than relevant memory.
- Retrieval logs explain why memory was included or dropped.
- Existing broad file RAG behavior does not regress.

### Verification

```powershell
npm test -- tests/main/chat/memory-context-retriever.test.ts tests/main/chat/context-assembler.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/chat/file-context-retriever.test.ts
```

---

## Stage 7: File-Scoped Memory

**Goal:** make `file` memory real, not just schema support.

### Work

- Extend file ingestion to optionally create file memory candidates.
- File memory candidates should reference `source_file_id`.
- Keep canonical file memory approval user-reviewed.
- Connect explicit `@file` references from v1.1 file-aware chat to file memory retrieval.
- Ensure file memory never leaks local paths, storage keys, file-vault tokens, hashes unless explicitly safe.

### Likely Files

- Modify: `src/main/files/file-ingestion-pipeline.ts`
- Modify: `src/main/files/file-ingestion-worker.ts`
- Modify: `src/main/db/repositories/memory.ts`
- Modify: `src/main/chat/memory-context-retriever.ts`
- Modify: `src/main/chat/file-context-retriever.ts`
- Test: `tests/main/files/file-ingestion-pipeline.test.ts`
- Test: `tests/main/files/file-ingestion-worker.test.ts`
- Test: `tests/main/chat/memory-context-retriever.test.ts`
- Test: `tests/main/db/memory-repository.test.ts`

### Acceptance

- Indexed text files can produce pending file memory candidates.
- Approved file memory is scoped to its source file.
- Chat with explicit file ids can include matching file memory.
- Unsafe file internals remain hidden from IPC and UI.

### Verification

```powershell
npm test -- tests/main/files/file-ingestion-pipeline.test.ts tests/main/files/file-ingestion-worker.test.ts tests/main/chat/memory-context-retriever.test.ts tests/main/db/memory-repository.test.ts
```

---

## Stage 8: Memory Settings Surface

**Goal:** replace the placeholder memory settings with useful controls after backend behavior exists.

### Work

- Add settings for:
  - automatic extraction enabled;
  - summary refresh enabled;
  - memory retrieval budget level;
  - candidate review strictness;
  - reindex action for advanced/expert mode.
- Keep project-specific controls in project settings and app-wide defaults in Settings.
- Use shared UI primitives.

### Likely Files

- Modify: `src/features/settings/settings-panels.tsx`
- Modify: `src/features/settings/SettingsScreen.module.css`
- Modify: `src/main/services/app-settings-service.ts`
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/settings-surface.test.tsx`
- Test: `tests/app/settings-state.test.tsx`
- Test: `tests/shared/ipc-contracts.test.ts`

### Acceptance

- Settings -> Memory is no longer a placeholder.
- Basic mode remains calm and does not expose expert internals.
- Advanced/expert controls do not bypass review safeguards.

### Verification

```powershell
npm test -- tests/app/settings-surface.test.tsx tests/app/settings-state.test.tsx tests/shared/ipc-contracts.test.ts
```

---

## Stage 9: End-To-End Memory Smoke

**Goal:** verify memory works as a user-visible chat loop.

### Work

- Add Playwright Electron smoke that:
  - creates or opens a chat project;
  - creates pinned memory manually;
  - sends a message through mock provider;
  - verifies provider/mock response path sees memory context via journal or deterministic mock behavior;
  - triggers extraction;
  - approves a candidate;
  - sends another message and verifies approved memory can affect context.
- Keep smoke stable and avoid dependence on real external providers.

### Likely Files

- Create: `tests/e2e/chat-memory-smoke.spec.ts`
- Modify: `tests/e2e/support/electron-test.ts`
- Modify: `tests/e2e/support/services.ts`
- Modify: `tests/main/providers/mock-provider-adapter.test.ts` if mock provider needs memory-aware assertions.
- Modify: `00docs/v1-ready-functionality.md` after the smoke is passing.

### Acceptance

- Memory has a tested user-facing loop from create/extract/review to runtime context.
- E2E does not require external network providers.
- Docs accurately distinguish v1 baseline from v1.1 memory completion.

### Verification

```powershell
npm test -- tests/main/providers/mock-provider-adapter.test.ts
npm run test:e2e -- tests/e2e/chat-memory-smoke.spec.ts
```

---

## Suggested Implementation Order

1. Stage 0: Scope Semantics And Runtime Observability.
2. Stage 1: Memory Context Debug UX.
3. Stage 2: Summary Refresh Pipeline.
4. Stage 3: Automatic Candidate Extraction Policy.
5. Stage 4: Candidate Review Improvements.
6. Stage 6: Retrieval Budget And Reranking.
7. Stage 7: File-Scoped Memory.
8. Stage 5: Real Local Embedding Runtime For Memory.
9. Stage 8: Memory Settings Surface.
10. Stage 9: End-To-End Memory Smoke.

Stage 5 can move earlier if a concrete local embedding runtime is already chosen. Without that decision, Stage 0-4 are safer because they improve correctness and UX without blocking on model packaging.

## Not In This Plan

- Full graph memory.
- Full agentic memory manager.
- Multi-user memory namespaces.
- External provider-backed embeddings in Basic flow.
- Full AI Interactive Story or AI Roleplay memory system.
- Automatic canonical memory writes without user review.

## Documentation Updates

Update docs only after stages are implemented and verified:

- `00docs/v1-ready-functionality.md` for completed v1.1 memory capabilities.
- `00docs/technical-spec-v1.md` only if architecture decisions change.
- `00docs/backlog.md` for deferred memory ideas.
- Stage-specific detailed plans in `00plans`.

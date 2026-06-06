# Story Runtime Narrator Diagnostics Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story narrator trace and journal helpers out of the large narrator response pipeline file.

**Architecture:** Keep `src/main/story/story-runtime-narrator-response.ts` as the narrator orchestration
use case. Add `story-runtime-narrator-trace.ts` for trace graph node recording, Story canon trace redaction,
and safe trace persistence. Add `story-runtime-narrator-journal.ts` for safe journal writes, context assembly
journal entries, and memory extraction failure entries.

**Tech Stack:** Electron main process, TypeScript, Vitest, Story runtime, message trace recorder, observability
journal service.

---

## Task 1: Narrator Trace Module

**Files:**

- Create: `src/main/story/story-runtime-narrator-trace.ts`
- Create: `tests/main/story/story-runtime-narrator-trace.test.ts`
- Modify: `src/main/story/story-runtime-narrator-response.ts`

- [x] Add a failing unit test that imports `createStoryNarratorTraceRecorder`,
      `recordStoryTraceContextAssembly`, `recordStoryTraceProviderRequest`,
      `recordStoryTraceProviderResponse`, and `recordStoryTraceProviderError`.
- [x] Assert that development-mode traces include narrator edges/nodes, redact provider settings secrets,
      replace Story canon provider message content with `[redacted:story-canon]`, and keep provider errors as
      structured trace nodes.
- [x] Run `npm test -- tests/main/story/story-runtime-narrator-trace.test.ts` and confirm it fails because
      the module does not exist.
- [x] Move trace helper implementation from `story-runtime-narrator-response.ts` into the new module.
- [x] Replace local helper calls in `story-runtime-narrator-response.ts` with imports from the new module.

## Task 2: Narrator Journal Module

**Files:**

- Create: `src/main/story/story-runtime-narrator-journal.ts`
- Create: `tests/main/story/story-runtime-narrator-journal.test.ts`
- Modify: `src/main/story/story-runtime-narrator-response.ts`

- [x] Add a failing unit test that imports `recordStoryContextAssemblyJournal` and
      `recordStoryMemoryExtractionPolicyFailureJournal`.
- [x] Assert that context assembly journal entries include Story canon counts, model ids, token totals, and
      the raw context assembly report as payload.
- [x] Assert that memory extraction failure entries serialize `Error` objects safely and swallow journal
      write failures.
- [x] Run `npm test -- tests/main/story/story-runtime-narrator-journal.test.ts` and confirm it fails because
      the module does not exist.
- [x] Move `StoryRuntimeJournal`, safe journal write, context assembly journal, and error serialization into
      the new module.
- [x] Keep `StoryRuntimeJournal` re-exported from `story-runtime-narrator-response.ts` so existing service
      imports do not change.

## Task 3: Verification And Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Update KB project bucket: `infinity-chat`

- [x] Update docs/backlog to record that narrator trace/journal helpers now live in focused modules.
- [x] Update KB narrator response ownership with the new diagnostics modules.
- [x] Run `npm test -- tests/main/story/story-runtime-narrator-trace.test.ts`.
- [x] Run `npm test -- tests/main/story/story-runtime-narrator-journal.test.ts`.
- [x] Run `npm test -- tests/main/services/story-runtime-service.context-canon.test.ts`.
- [x] Run `npm test -- tests/main/services/story-runtime-service.errors-context.test.ts`.
- [x] Run `npm run test:story:runtime`.
- [x] Run `npm run test:story`.
- [x] Run `npm run audit:story-files`.
- [x] Run `npm run typecheck`.
- [x] Run `npm run lint`.
- [x] Run `npm run build`.
- [x] Run `npm exec prettier -- --check 00plans/story-runtime-narrator-diagnostics-extraction.md
00plans/domain-architecture-test-scope-foundation.md 00docs/domain-architecture-and-test-scope.md
src/main/story/story-runtime-narrator-response.ts src/main/story/story-runtime-narrator-trace.ts
src/main/story/story-runtime-narrator-journal.ts tests/main/story/story-runtime-narrator-trace.test.ts
tests/main/story/story-runtime-narrator-journal.test.ts`.
- [x] Run `git diff --check`.
- [x] Commit with message `Extract Story narrator diagnostics helpers`.

# Story Runtime Narrator Response Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the Story narrator response pipeline out of `story-runtime-service.ts` into a focused Story domain module.

**Architecture:** Keep `createStoryRuntimeService` as the IPC facade that parses requests and prepares send/rollback/regenerate turns. Add `src/main/story/story-runtime-narrator-response.ts` to own narrator assistant message creation, context assembly, provider streaming, trace/journal writes, agentic writer metadata, subjective proposal extraction metadata, and story memory policy dispatch. Keep `storyRuntime:getContextState` in the service for this stage.

**Tech Stack:** TypeScript, Vitest, existing Story repositories/test harness, Story runtime setup modules.

---

### Task 1: Narrator Response Domain Test

**Files:**

- Create: `tests/main/story/story-runtime-narrator-response.test.ts`

- [x] **Step 1: Write the failing test**

Create a node-environment test that imports `createStoryNarratorResponse` from `@main/story/story-runtime-narrator-response`. Prepare a ready Story scene with `prepareStorySendTurn`, call the narrator response use case directly, and assert that it streams events, persists the user and assistant messages, returns mapped messages, and keeps Story narrator metadata.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/main/story/story-runtime-narrator-response.test.ts`

Expected: FAIL because `@main/story/story-runtime-narrator-response` does not exist yet.

### Task 2: Narrator Response Use Case

**Files:**

- Create: `src/main/story/story-runtime-narrator-response.ts`
- Modify: `src/main/services/story-runtime-service.ts`

- [x] **Step 1: Move narrator response pipeline**

Move `createNarratorResponse` and the private helper functions it exclusively depends on into `story-runtime-narrator-response.ts`. Export it as `createStoryNarratorResponse`.

- [x] **Step 2: Export domain-facing dependency types**

Define domain-facing types in the new module for the runtime event emitter, context dependencies, and journal dependency. Keep them compatible with the existing service constructor contract.

- [x] **Step 3: Reconnect service facade**

Replace the three service calls to local `createNarratorResponse` with `createStoryNarratorResponse`. Remove imports from `story-runtime-service.ts` that are now only used by the new domain module.

- [x] **Step 4: Keep context-state in service**

Do not move `storyRuntime:getContextState`, `loadLatestStoryContextAssemblyReport`, or `isStoryEntityReferenceRuntimeError` in this stage.

### Task 3: Docs And KB

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Update: kb-mcp project `infinity-chat`

- [x] **Step 1: Update architecture docs**

Record that narrator response now lives in `src/main/story/story-runtime-narrator-response.ts`, while context-state still remains in `story-runtime-service.ts`.

- [x] **Step 2: Remember the boundary**

Create a KB entry that `story-runtime-narrator-response.ts` owns narrator provider streaming, agentic metadata, subjective extraction metadata, traces, journal writes, and memory extraction dispatch.

### Task 4: Verification And Commit

**Files:**

- All changed files

- [x] **Step 1: Run focused verification**

Run:
`npm test -- tests/main/story/story-runtime-narrator-response.test.ts`
`npm test -- tests/main/services/story-runtime-service.turn-memory.test.ts`
`npm test -- tests/main/services/story-runtime-service.agentic.test.ts`
`npm test -- tests/main/services/story-runtime-service.subjective-extraction.test.ts`
`npm test -- tests/main/services/story-runtime-service.context-canon.test.ts`

- [x] **Step 2: Run Story/domain verification**

Run:
`npm run test:story:runtime`
`npm run test:story`
`npm run audit:story-files`

- [x] **Step 3: Run repo gates**

Run:
`npm run typecheck`
`npm run lint`
`npm run build`
`npm exec prettier -- --check <changed files>`
`git diff --check`

- [x] **Step 4: Commit**

Commit message: `Extract Story narrator response pipeline`

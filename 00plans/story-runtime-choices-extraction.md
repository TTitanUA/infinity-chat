# Story Runtime Choices Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move `storyRuntime:generateChoices` domain work out of `story-runtime-service.ts` into `src/main/story`.

**Architecture:** Keep `createStoryRuntimeService` as the IPC facade. Add a Story choices use-case module that validates the target assistant message, assembles the choice-generation context, calls the provider with non-streaming completion, parses choice JSON, and persists assistant metadata. Add a shared Story state helper module so choices and the remaining narrator pipeline do not depend on service-local state snapshot helpers.

**Tech Stack:** TypeScript, Vitest, existing Story repositories/test harness, Story runtime setup/context modules.

---

### Task 1: Choices Domain Test

**Files:**

- Create: `tests/main/story/story-runtime-choices.test.ts`

- [x] **Step 1: Write the failing test**

Create a node-environment test that imports `generateStoryChoices` from `@main/story/story-runtime-choices`.
Use the existing Story runtime service test harness, a fake provider adapter registry with `completeChat`, a
ready scene, one user message, and one complete assistant message with existing mechanics metadata. Assert the
domain use case calls `completeChat`, parses fenced JSON, normalizes `mechanicHooks` to `{}`, keeps assistant
prose unchanged, writes `story.choices` metadata with `sourceAssistantMessageId`, `stateSnapshotId`,
`generatedAt`, `rawText`, and choice ids, and returns the updated assistant message plus choice DTOs.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/main/story/story-runtime-choices.test.ts`

Expected: FAIL because `@main/story/story-runtime-choices` does not exist yet.

### Task 2: Shared Story State Helpers

**Files:**

- Create: `src/main/story/story-runtime-state.ts`
- Modify: `src/main/services/story-runtime-service.ts`

- [x] **Step 1: Extract state helpers**

Move `loadOrCreateCurrentStoryStateSnapshot` and `loadCurrentOrInitialStoryStatePreview` out of
`story-runtime-service.ts` into `story-runtime-state.ts`.

- [x] **Step 2: Reconnect the service**

Import the shared state helpers in `story-runtime-service.ts` and keep narrator response plus context-state
behavior unchanged.

### Task 3: Choices Use Case

**Files:**

- Create: `src/main/story/story-runtime-choices.ts`
- Modify: `src/main/services/story-runtime-service.ts`

- [x] **Step 1: Implement `generateStoryChoices`**

Move choice validation, latest-assistant guard, response plan resolution, provider settings decoding, prepared
scene validation, entity ref validation, state snapshot loading, canon context assembly, provider completion,
JSON parsing, choice DTO creation, and assistant metadata update into `story-runtime-choices.ts`.

- [x] **Step 2: Replace inline `generateChoices` service logic**

After IPC schema parsing, call `generateStoryChoices(...)`. Return `assistantMessage: mapMessage(result.assistantMessage)`
and `choices: result.choices` from the service.

- [x] **Step 3: Keep narrator and subjective code in the service**

Do not move `createNarratorResponse`, agentic narrator stages, subjective proposal operations, or context-state
service logic in this stage.

### Task 4: Docs And KB

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Update: kb-mcp project `infinity-chat`

- [x] **Step 1: Update architecture docs**

Record that choices generation now lives in `src/main/story`, while narrator response and subjective proposal
operations still remain in `story-runtime-service.ts`.

- [x] **Step 2: Remember the boundary**

Create a KB entry that `story-runtime-choices.ts` owns choice generation and `story-runtime-state.ts` owns
shared Story state snapshot helpers.

### Task 5: Verification And Commit

**Files:**

- All changed files

- [x] **Step 1: Run focused verification**

Run:
`npm test -- tests/main/story/story-runtime-choices.test.ts`
`npm test -- tests/main/services/story-runtime-service.choices.test.ts`
`npm test -- tests/main/services/story-runtime-service.context-canon.test.ts`
`npm test -- tests/main/services/story-runtime-service.scene-state.test.ts`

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

Commit message: `Extract Story choices generation`

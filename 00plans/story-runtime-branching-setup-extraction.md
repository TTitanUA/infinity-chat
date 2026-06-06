# Story Runtime Branching Setup Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move `rollbackToMessage` and `regenerateAssistantMessage` setup out of `story-runtime-service.ts` into Story domain modules.

**Architecture:** Keep `createStoryRuntimeService` as the IPC facade and keep `createNarratorResponse` in the service for this stage. Add a shared Story runtime setup module for prepared-scene/model/tokenizer helpers, then add a branching setup module that validates rollback/regenerate targets, mutates message branches, and returns the context required by the existing narrator response pipeline.

**Tech Stack:** TypeScript, Vitest, existing Story repositories/test harness, Story runtime domain modules.

---

### Task 1: Branching Setup Domain Test

**Files:**

- Create: `tests/main/story/story-runtime-branching.test.ts`

- [x] **Step 1: Write the failing test**

Create a node-environment test that imports `prepareStoryRollbackTurn` and `prepareStoryRegenerateAssistantTurn`
from `@main/story/story-runtime-branching`. Use the existing Story runtime service test harness, append a
complete user message, a complete assistant message, and a later branch message. Assert rollback updates the
target user message, counts replacement tokens, deletes later messages, and returns the response plan. Assert
regenerate finds the nearest complete user before the assistant message, deletes the assistant branch, and
returns that user message with a response plan.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/main/story/story-runtime-branching.test.ts`

Expected: FAIL because `@main/story/story-runtime-branching` does not exist yet.

### Task 2: Shared Runtime Setup Helpers

**Files:**

- Create: `src/main/story/story-runtime-setup.ts`
- Modify: `src/main/story/story-runtime-send-turn.ts`

- [x] **Step 1: Extract shared setup helpers**

Move the reusable prepared-scene, response-plan, story-entity-ref, tokenizer-profile, and safe token-counting
helpers from `story-runtime-send-turn.ts` into `story-runtime-setup.ts`.

- [x] **Step 2: Reconnect send-turn setup**

Import the shared helpers in `story-runtime-send-turn.ts` and keep its public `prepareStorySendTurn` behavior
unchanged.

### Task 3: Branching Setup Implementation

**Files:**

- Create: `src/main/story/story-runtime-branching.ts`
- Modify: `src/main/services/story-runtime-service.ts`

- [x] **Step 1: Implement `prepareStoryRollbackTurn`**

Load the prepared scene, validate that the target message belongs to the scene and is a complete user message,
resolve the response plan, count replacement content with the selected tokenizer profile, update the target
message content, delete messages after the updated user message, and return project/session/userMessage/responsePlan.

- [x] **Step 2: Implement `prepareStoryRegenerateAssistantTurn`**

Load the prepared scene, validate that the target assistant message belongs to the scene and is not streaming,
find the nearest complete user message before it, resolve the response plan, delete messages after that user
message, and return project/session/userMessage/responsePlan.

- [x] **Step 3: Replace inline setup in the service**

After IPC schema parsing, call the new domain helpers from `rollbackToMessage` and `regenerateAssistantMessage`,
then pass their returned values into the existing `createNarratorResponse`.

### Task 4: Docs And KB

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Update: kb-mcp project `infinity-chat`

- [x] **Step 1: Update architecture docs**

Record that rollback/regenerate setup now lives in `src/main/story`, while narrator streaming and choices still
remain in `story-runtime-service.ts`.

- [x] **Step 2: Remember the boundary**

Create or update a KB entry that `story-runtime-branching.ts` owns Story branch setup and
`story-runtime-service.ts` still owns IPC parsing plus narrator streaming for this stage.

### Task 5: Verification And Commit

**Files:**

- All changed files

- [x] **Step 1: Run focused verification**

Run:
`npm test -- tests/main/story/story-runtime-branching.test.ts`
`npm test -- tests/main/story/story-runtime-send-turn.test.ts`
`npm test -- tests/main/services/story-runtime-service.agentic.test.ts`
`npm test -- tests/main/services/story-runtime-service.scene-state.test.ts`
`npm test -- tests/main/services/story-runtime-service.errors-context.test.ts`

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

Commit message: `Extract Story branching setup`

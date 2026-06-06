# Story Runtime Send Turn Setup Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the first `storyRuntime:sendTurn` setup responsibility out of `story-runtime-service.ts` into `src/main/story`.

**Architecture:** `createStoryRuntimeService` remains the IPC facade and still owns schema parsing plus narrator response streaming for this stage. The new `prepareStorySendTurn` domain helper owns prepared-scene loading, scene entity validation, response-plan resolution, input split metadata, user-message append, and token counting.

**Tech Stack:** TypeScript, Vitest, existing Story repositories/test harness, Story runtime context validators.

---

### Task 1: Domain Helper Test

**Files:**

- Create: `tests/main/story/story-runtime-send-turn.test.ts`

- [x] **Step 1: Write the failing test**

Create a node-environment test that imports `prepareStorySendTurn` from
`@main/story/story-runtime-send-turn`. Use the existing Story runtime service test harness to create a ready
scene, pass a deterministic tokenizer runtime, and assert that the helper appends a complete user message with
`runId`, `inputSplit`, `selectedChoiceId`, and token count metadata while returning story entity refs and a
response plan.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/main/story/story-runtime-send-turn.test.ts`

Expected: FAIL because `@main/story/story-runtime-send-turn` does not exist yet.

### Task 2: Extract Send Turn Setup

**Files:**

- Create: `src/main/story/story-runtime-send-turn.ts`
- Modify: `src/main/services/story-runtime-service.ts`

- [x] **Step 1: Implement `prepareStorySendTurn`**

Move send-turn setup from `story-runtime-service.ts`: load prepared scene, validate refs, resolve response
plan, choose tokenizer runtime, count user text, split agentic input, create `runId`, append the user message,
and return the context needed by `createNarratorResponse`.

- [x] **Step 2: Replace inline setup in `sendTurn`**

After IPC schema parsing, call `prepareStorySendTurn(...)` and pass the returned values into
`createNarratorResponse(...)`.

- [x] **Step 3: Keep narrator pipeline in the service for now**

Do not move `createNarratorResponse`, rollback, regenerate, subjective metadata, memory extraction, or trace
logic in this stage.

### Task 3: Story Lane Registration

**Files:**

- Modify: `scripts/story-test-suite.mjs`
- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`

- [x] **Step 1: Ensure the new test is covered by Story runtime lane**

The test lives under `tests/main/story`, so it is already included by the Story runtime lane. Add an explicit
packaging expectation for the directory coverage if needed.

### Task 4: Docs And KB

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Update: kb-mcp project `infinity-chat`

- [x] **Step 1: Update architecture docs**

Record that backend extraction has started with send-turn setup while `story-runtime-service.ts` still needs
additional use-case extraction.

- [x] **Step 2: Remember the boundary**

Create a KB entry that `story-runtime-send-turn.ts` owns send-turn setup and `story-runtime-service.ts` still
owns IPC parsing plus narrator streaming for this stage.

### Task 5: Verification And Commit

**Files:**

- All changed files

- [x] **Step 1: Run focused verification**

Run:
`npm test -- tests/main/story/story-runtime-send-turn.test.ts`
`npm test -- tests/main/services/story-runtime-service.turn-memory.test.ts`
`npm test -- tests/main/services/story-runtime-service.agentic.test.ts`
`npm test -- tests/main/packaging/story-dev-workflow-scripts.test.ts`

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

Commit message: `Extract Story send turn setup`

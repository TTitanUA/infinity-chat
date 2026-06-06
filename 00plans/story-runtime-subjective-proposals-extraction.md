# Story Runtime Subjective Proposals Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move subjective proposal review/apply operations out of `story-runtime-service.ts` into Story domain modules.

**Architecture:** Keep `createStoryRuntimeService` as the IPC facade and keep narrator-side subjective extraction in the service for this stage. Add a Story subjective proposal use-case module that validates Story scene context, applies/approves/rejects proposals, lists pending proposals with create/overwrite hints, maps proposal/state DTOs, and returns raw assistant messages for the service mapper. Move the reusable non-prepared Story scene context loader into `story-runtime-setup.ts`.

**Tech Stack:** TypeScript, Vitest, existing Story repositories/test harness, Story runtime setup modules.

---

### Task 1: Subjective Proposals Domain Test

**Files:**

- Create: `tests/main/story/story-runtime-subjective-proposals.test.ts`

- [x] **Step 1: Write the failing test**

Create a node-environment test that imports `applyStorySubjectiveProposal` and
`listPendingStorySubjectiveProposals` from `@main/story/story-runtime-subjective-proposals`. Use the existing
Story runtime service test harness, create a ready Story scene with a holder character, create pending
subjective proposals with assistant metadata, and assert applying a proposal creates/returns state, updates
assistant metadata, and maps DTO fields. Also assert pending list returns `applyHint.effect = "overwrite"` for
an existing state and does not expose current state values.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/main/story/story-runtime-subjective-proposals.test.ts`

Expected: FAIL because `@main/story/story-runtime-subjective-proposals` does not exist yet.

### Task 2: Shared Story Scene Context

**Files:**

- Modify: `src/main/story/story-runtime-setup.ts`
- Modify: `src/main/services/story-runtime-service.ts`

- [x] **Step 1: Add `loadStorySceneContext`**

Add a shared `loadStorySceneContext` helper to `story-runtime-setup.ts` that loads project/session and validates
`validateStorySceneContext`.

- [x] **Step 2: Reconnect the service**

Import `loadStorySceneContext` in `story-runtime-service.ts` and remove the local duplicate helper.

### Task 3: Subjective Proposal Use Case

**Files:**

- Create: `src/main/story/story-runtime-subjective-proposals.ts`
- Modify: `src/main/services/story-runtime-service.ts`

- [x] **Step 1: Implement proposal DTO mapping**

Move proposal/state timestamp mapping, `storySubjectiveValueSchema` parsing, apply-hint mapping, assistant
message validation, applied-state loading, and state/proposal identity matching into
`story-runtime-subjective-proposals.ts`.

- [x] **Step 2: Implement use-case functions**

Implement `applyStorySubjectiveProposal`, `approveStorySubjectiveProposal`, `rejectStorySubjectiveProposal`,
and `listPendingStorySubjectiveProposals`.

- [x] **Step 3: Replace service inline operations**

After IPC schema parsing, call the domain functions from the four subjective proposal service methods and use
`mapMessage` only for returned assistant message rows.

- [x] **Step 4: Keep narrator subjective extraction in the service**

Do not move `updateAssistantSubjectiveProposalMetadata`, proposal extractor calls, or agentic subjective
metadata merging in this stage.

### Task 4: Docs And KB

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Update: kb-mcp project `infinity-chat`

- [x] **Step 1: Update architecture docs**

Record that subjective proposal review/apply operations now live in `src/main/story`, while narrator response
and subjective extraction still remain in `story-runtime-service.ts`.

- [x] **Step 2: Remember the boundary**

Create a KB entry that `story-runtime-subjective-proposals.ts` owns subjective proposal review/apply operations.

### Task 5: Verification And Commit

**Files:**

- All changed files

- [x] **Step 1: Run focused verification**

Run:
`npm test -- tests/main/story/story-runtime-subjective-proposals.test.ts`
`npm test -- tests/main/services/story-runtime-service.subjective.test.ts`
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

Commit message: `Extract Story subjective proposal operations`

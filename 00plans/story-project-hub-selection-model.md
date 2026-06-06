# Story Project Hub Selection Model Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Extract repeated Story Hub extraction candidate/profile selection updates from `StoryProjectHub.tsx`.

**Architecture:** Add a pure TypeScript selection model helper that updates `selectedIds` only when the current
pipeline is in the expected stage. Keep React setters, handler names, pipeline ownership and dialog wiring in
`StoryProjectHub.tsx`.

**Tech Stack:** React, TypeScript, Vitest.

---

### Task 1: Selection Model Helper

**Files:**

- Create: `src/features/story/story-project-hub-selection-model.ts`
- Test: `tests/app/story-project-hub-selection-model.test.ts`

- [x] **Step 1: Write the failing test**

Add tests that import `updateStoryHubSelectedIds` and `updateStoryHubExtractionSelection`, then assert:

- selecting an id appends it without duplicates;
- deselecting an id removes it while preserving the remaining order;
- updating a matching `selecting` stage returns a copy with updated `selectedIds`;
- updating a matching `review` stage returns a copy with updated `selectedIds`;
- passing an `error`/`finding`/`expanding` stage or `null` returns the original value unchanged.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/app/story-project-hub-selection-model.test.ts`

Expected: FAIL because `@features/story/story-project-hub-selection-model` does not exist.

- [x] **Step 3: Implement minimal helper**

Create `updateStoryHubSelectedIds` and `updateStoryHubExtractionSelection`. The helper must not import React,
CSS, `window` or Story Hub UI components.

- [x] **Step 4: Run helper test**

Run: `npm test -- tests/app/story-project-hub-selection-model.test.ts`

Expected: PASS.

### Task 2: Wire Selection Handlers

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`
- Test: `tests/app/project-screen.test.tsx`

- [x] **Step 1: Replace repeated stage guard bodies**

Use `updateStoryHubExtractionSelection` in these handlers:

- `handleCandidateSelectionChange`
- `handleProfileSelectionChange`
- `handleLocationCandidateSelectionChange`
- `handleLocationProfileSelectionChange`
- `handleGroupCandidateSelectionChange`
- `handleGroupProfileSelectionChange`
- `handleCanonCandidateSelectionChange`
- `handleCanonProfileSelectionChange`
- `handleStorylineCandidateSelectionChange`
- `handleStorylineProfileSelectionChange`
- `handleRelationCandidateSelectionChange`
- `handleRelationProfileSelectionChange`

- [x] **Step 2: Keep Hub ownership**

Keep all React state setters, dialog props, close handlers and layer/relation pipeline ownership in
`StoryProjectHub.tsx`.

- [x] **Step 3: Remove local duplicate helper**

Remove the local `updateSelectedIds` function from `StoryProjectHub.tsx` after all handlers use the new helper.

- [x] **Step 4: Run focused UI test**

Run: `npm test -- tests/app/project-screen.test.tsx`

Expected: all tests pass.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Document ownership**

Document that the selection model owns pure selectedIds stage updates, while Hub still owns React state and
pipeline orchestration.

- [x] **Step 2: Run verification**

Run:

```bash
npm test -- tests/app/story-project-hub-selection-model.test.ts
npm test -- tests/app/project-screen.test.tsx
npm run test:story:ui
npm run test:story
npm run typecheck
npm run lint
npm run build
npm run audit:story-files
npx prettier --check 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-selection-model.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-selection-model.ts tests/app/story-project-hub-selection-model.test.ts
git diff --check
```

- [x] **Step 3: Remember reusable architecture note**

Use `kb_remember(project_id="infinity-chat")` if the new boundary remains correct after implementation.

- [x] **Step 4: Commit**

```bash
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-selection-model.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-selection-model.ts tests/app/story-project-hub-selection-model.test.ts
git commit -m "Extract Story hub selection model"
```

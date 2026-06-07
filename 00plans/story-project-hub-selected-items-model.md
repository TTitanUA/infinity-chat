# Story Project Hub Selected Items Model Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Extract repeated Story Hub selected candidate/profile filtering from `StoryProjectHub.tsx`.

**Architecture:** Extend the pure `story-project-hub-selection-model.ts` with selected item derivation helpers.
Keep stage guards, empty-selection error messages, busy flags, pipeline transitions and extraction orchestration
in `StoryProjectHub.tsx`.

**Tech Stack:** React, TypeScript, Vitest.

---

### Task 1: Selected Items Helpers

**Files:**

- Modify: `src/features/story/story-project-hub-selection-model.ts`
- Test: `tests/app/story-project-hub-selection-model.test.ts`

- [x] **Step 1: Write the failing test**

Add tests that import `getStoryHubSelectedCandidates` and `getStoryHubSelectedProfiles`, then assert:

- selected candidates are returned in original candidate order by matching `candidate.id`;
- unknown selected ids are ignored;
- duplicate selected ids do not duplicate returned candidates;
- selected profiles are returned in original profile order by matching `profile.candidateId`;
- unknown selected profile ids are ignored.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/app/story-project-hub-selection-model.test.ts`

Expected: FAIL because the new exports do not exist.

- [x] **Step 3: Implement minimal helper**

Add `getStoryHubSelectedCandidates` and `getStoryHubSelectedProfiles`. The helpers must not import React, CSS,
`window`, IPC or Story Hub UI barrels.

- [x] **Step 4: Run helper test**

Run: `npm test -- tests/app/story-project-hub-selection-model.test.ts`

Expected: PASS.

### Task 2: Wire Selected Item Filtering

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`
- Test: `tests/app/project-screen.test.tsx`

- [x] **Step 1: Replace repeated candidate filtering**

Use `getStoryHubSelectedCandidates` in these handlers:

- `handleContinueCharacterExtraction`
- `handleContinueLocationExtraction`
- `handleContinueGroupExtraction`
- `handleContinueCanonExtraction`
- `handleContinueStorylineExtraction`
- `handleContinueRelationExtraction`

- [x] **Step 2: Replace repeated profile filtering**

Use `getStoryHubSelectedProfiles` in these handlers:

- `handleCreateSelectedCharacterProfiles`
- `handleCreateSelectedLocationProfiles`
- `handleCreateSelectedGroupProfiles`
- `handleCreateSelectedCanonProfiles`
- `handleCreateSelectedStorylineProfiles`
- `handleCreateSelectedRelationProfiles`

- [x] **Step 3: Keep Hub ownership**

Keep all stage guards, empty-selection error messages, `setIsExtracting*`, pipeline error/review updates,
persistence calls and map updates in `StoryProjectHub.tsx`.

- [x] **Step 4: Run focused UI test**

Run: `npm test -- tests/app/project-screen.test.tsx`

Expected: all tests pass.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Document ownership**

Document that the selection model owns pure selectedIds mutation and selected item derivation, while Hub still
owns guards and pipeline orchestration.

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
npx prettier --check 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-selected-items-model.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-selection-model.ts tests/app/story-project-hub-selection-model.test.ts
git diff --check
```

- [x] **Step 3: Remember reusable architecture note**

Use `kb_update(project_id="infinity-chat")` for the existing selection model ownership note.

- [x] **Step 4: Commit**

```bash
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-selected-items-model.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-selection-model.ts tests/app/story-project-hub-selection-model.test.ts
git commit -m "Extract Story hub selected items model"
```

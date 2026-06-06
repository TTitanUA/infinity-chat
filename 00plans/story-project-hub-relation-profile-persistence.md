# Story Project Hub Relation Profile Persistence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Extract repeated Story Hub selected relation profile persistence from `StoryProjectHub.tsx`.

**Architecture:** Add a pure TypeScript helper that consumes selected relation profiles, an injected
`createRelation` side effect and `projectId`. Keep React guards, busy flags, pipeline state, `mapLoadState`
updates and user-facing success/failure state in `StoryProjectHub.tsx`.

**Tech Stack:** React, TypeScript, Vitest, Electron IPC bridge types.

---

### Task 1: Relation Profile Persistence Helper

**Files:**

- Create: `src/features/story/story-project-hub-relation-profile-persistence.ts`
- Test: `tests/app/story-project-hub-relation-profile-persistence.test.ts`

- [x] **Step 1: Write the failing test**

Add tests that import `persistStoryHubRelationProfiles`, pass selected relation profiles and an injected
`createRelation`, then assert:

- the helper calls `createRelation` for each selected relation profile;
- `attributes`, `projectId`, `relationType`, `sourceEntityId`, `strength`, `targetEntityId` and
  `visibility: 'assistant-visible'` are preserved;
- `candidateId`, `label`, `profileProse` and `summary` do not leak into create inputs;
- the helper returns created relations and `Создано связей: ${count}`;
- create errors are not swallowed, so the Hub can keep relation-specific failure state.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/app/story-project-hub-relation-profile-persistence.test.ts`

Expected: FAIL because `@features/story/story-project-hub-relation-profile-persistence` does not exist.

- [x] **Step 3: Implement minimal helper**

Create `persistStoryHubRelationProfiles`. The helper must not import React, CSS or `window`.

- [x] **Step 4: Run helper test**

Run: `npm test -- tests/app/story-project-hub-relation-profile-persistence.test.ts`

Expected: PASS.

### Task 2: Wire Relation Persistence Handler

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`
- Test: `tests/app/project-screen.test.tsx`

- [x] **Step 1: Replace duplicated createRelation body**

Use `persistStoryHubRelationProfiles` in `handleCreateSelectedRelationProfiles`.

- [x] **Step 2: Preserve UI state ownership**

Keep review-stage guards, empty selection guards, busy flags, `setMapLoadState`, pipeline clear/error state and
`setRelationActionStatus` handling in `StoryProjectHub.tsx`.

- [x] **Step 3: Preserve created relation ordering**

Keep new relations prepended to the current map in the same order returned by `Promise.all`.

- [x] **Step 4: Run focused UI test**

Run: `npm test -- tests/app/project-screen.test.tsx`

Expected: all tests pass.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `scripts/story-test-suite.mjs`
- Test: `tests/main/packaging/story-dev-workflow-scripts.test.ts`

- [x] **Step 1: Document ownership**

Document that the relation profile persistence helper owns createRelation input mapping, while Hub still owns
guards, state and map updates.

- [x] **Step 2: Run verification**

Run:

```bash
npm test -- tests/app/story-project-hub-relation-profile-persistence.test.ts
npm test -- tests/app/project-screen.test.tsx
npm run test:story:ui
npm run test:story
npm run typecheck
npm run lint
npm run build
npm run audit:story-files
npx prettier --check 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-relation-profile-persistence.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-relation-profile-persistence.ts tests/app/story-project-hub-relation-profile-persistence.test.ts
git diff --check
```

- [x] **Step 3: Remember reusable architecture note**

Use `kb_remember(project_id="infinity-chat")` if the new boundary remains correct after implementation.

- [x] **Step 4: Commit**

```bash
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-relation-profile-persistence.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-relation-profile-persistence.ts tests/app/story-project-hub-relation-profile-persistence.test.ts
git commit -m "Extract Story hub relation profile persistence"
```

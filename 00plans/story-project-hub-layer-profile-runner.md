# Story Project Hub Layer Profile Runner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract the repeated non-relation Story Hub profile expansion flow from `StoryProjectHub.tsx`.

**Architecture:** Add a pure TypeScript runner that consumes `StoryHubLayerExtractionConfig` and injected side effects for assistant sessions, prompt updates and tool-message sends. Keep React state, selected-candidate guards, pipeline state transitions, profile review state and persistence in `StoryProjectHub.tsx`.

**Tech Stack:** React, TypeScript, Vitest, Electron IPC bridge types.

---

### Task 1: Profile Runner Contract

**Files:**

- Create: `src/features/story/story-project-hub-layer-profile-runner.ts`
- Test: `tests/app/story-project-hub-layer-profile-runner.test.ts`

- [x] **Step 1: Write the failing test**

Add tests that import `runStoryHubLayerProfileExpansion`, pass the group layer config, selected candidates and injected side effects, then assert:

- the runner sends prose and normalization messages;
- progress callback receives selected candidates in order;
- normalization parser receives candidate id/name fallbacks through the config parser;
- result profiles include `candidateId` and `profileProse`;
- invalid normalization returns `{ status: 'empty', message: config.emptyProfilesMessage }`.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/app/story-project-hub-layer-profile-runner.test.ts`

Expected: FAIL because `@features/story/story-project-hub-layer-profile-runner` does not exist.

- [x] **Step 3: Implement minimal runner**

Create `runStoryHubLayerProfileExpansion` with generic session typing. The runner must not import React, CSS or `window`.

- [x] **Step 4: Run runner test**

Run: `npm test -- tests/app/story-project-hub-layer-profile-runner.test.ts`

Expected: PASS.

### Task 2: Wire Hub Continue Handlers

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`
- Test: `tests/app/project-screen.test.tsx`

- [x] **Step 1: Replace duplicated profile expansion body**

Use `runStoryHubLayerProfileExpansion` in `handleContinueCharacterExtraction`, `handleContinueLocationExtraction`, `handleContinueGroupExtraction`, `handleContinueCanonExtraction`, and `handleContinueStorylineExtraction`.

- [x] **Step 2: Preserve UI state ownership**

Keep the selection guard, initial `expanding` state, per-layer error messages for no selected candidates, final `review` state, and busy flag handling in `StoryProjectHub.tsx`.

- [x] **Step 3: Preserve selected candidate identity**

Ensure groups, canon and storylines still pass `candidate.id` and `candidate.name` fallbacks to normalization parsers through the runner.

- [x] **Step 4: Run focused UI test**

Run: `npm test -- tests/app/project-screen.test.tsx`

Expected: all tests pass.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Document ownership**

Document that the profile runner owns non-relation prose/normalization orchestration, while Hub still owns state and persistence.

- [x] **Step 2: Run verification**

Run:

```bash
npm test -- tests/app/story-project-hub-layer-profile-runner.test.ts
npm test -- tests/app/project-screen.test.tsx
npm run test:story:ui
npm run test:story
npm run lint
npm run build
npm run audit:story-files
npx prettier --check 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-layer-profile-runner.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-layer-profile-runner.ts tests/app/story-project-hub-layer-profile-runner.test.ts
git diff --check
```

- [x] **Step 3: Remember reusable architecture note**

Use `kb_remember(project_id="infinity-chat")` if the new boundary remains correct after implementation.

- [x] **Step 4: Commit**

```bash
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-layer-profile-runner.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-layer-profile-runner.ts tests/app/story-project-hub-layer-profile-runner.test.ts
git commit -m "Extract Story hub layer profile runner"
```

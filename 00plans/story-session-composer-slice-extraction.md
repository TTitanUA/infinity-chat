# Story Session Composer Slice Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move Story session composer rendering out of `StorySessionScreen` into a focused session-slice component.

**Architecture:** `StorySessionScreen` remains the owner of draft state, send mutation, runtime errors, and submit guards. `StorySessionComposer` owns only presentational composer UI: runtime-error text display, role-aware placeholder, controlled textarea, Ctrl/Cmd+Enter submit handling, and send button disabled state.

**Tech Stack:** React, Vitest, Testing Library, existing Story session role helpers, shared UI primitives.

---

### Task 1: Composer Component Test

**Files:**

- Create: `tests/app/story-session-composer.test.tsx`

- [x] **Step 1: Write the failing test**

Create a component-level test that imports `StorySessionComposer` from
`@features/story/session/StorySessionComposer`. The test should assert role-aware placeholder text, draft
change callbacks, click submit, Ctrl+Enter submit, runtime error display, and read-only disabled state.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/app/story-session-composer.test.tsx`

Expected: FAIL because `@features/story/session/StorySessionComposer` does not exist yet.

### Task 2: Extract Composer Slice

**Files:**

- Create: `src/features/story/session/StorySessionComposer.tsx`
- Modify: `src/features/story/StorySessionScreen.tsx`

- [x] **Step 1: Implement `StorySessionComposer`**

Move the current composer JSX into the new component. Import `Send`, `ComposerBase`, `IconButton`, styles,
and `getSceneComposerPlaceholder`. Accept controlled props for `draft`, `errorMessage`, `isReadOnly`,
`isSending`, `onDraftChange`, `onSubmit`, and `playerRole`.

- [x] **Step 2: Replace inline composer JSX in `StorySessionScreen`**

Import `StorySessionComposer` and pass `draft`, `runtimeError?.message ?? null`, `isReadOnly`,
`sendMutation.isPending`, `setDraft`, `handleSubmit`, and `playerRole`.

- [x] **Step 3: Keep runtime ownership in the screen**

Do not move `sendMutation`, `handleSubmit`, `runtimeError` state, cache invalidation, or draft reset behavior
out of `StorySessionScreen`.

### Task 3: Story Lane Registration

**Files:**

- Modify: `scripts/story-test-suite.mjs`
- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`

- [x] **Step 1: Add the new app test to `storyTestSuites.app`**

Register `tests/app/story-session-composer.test.tsx`.

- [x] **Step 2: Update packaging workflow expectations**

Assert that the curated Story app suite contains the new composer test.

### Task 4: Docs And KB

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Update: kb-mcp project `infinity-chat`

- [x] **Step 1: Update architecture/test-scope docs**

Refresh the `StorySessionScreen.tsx` row after the extraction and name composer as an extracted slice.

- [x] **Step 2: Remember the slice boundary**

Create a KB entry that `StorySessionComposer.tsx` owns composer presentation while the screen owns draft state,
send mutation, runtime errors, cache updates, and submit guards.

### Task 5: Verification And Commit

**Files:**

- All changed files

- [x] **Step 1: Run focused verification**

Run:
`npm test -- tests/app/story-session-composer.test.tsx`
`npm test -- tests/app/story-session-screen.test.tsx`
`npm test -- tests/main/packaging/story-dev-workflow-scripts.test.ts`

- [x] **Step 2: Run Story/domain verification**

Run:
`npm run test:story:ui`
`npm run test:story`
`npm run audit:story-files`

- [x] **Step 3: Run repo gates**

Run:
`npm run typecheck`
`npm run lint`
`npm run build`
`npm exec prettier -- --check <changed files>`
`git diff --check`

- [ ] **Step 4: Commit**

Commit message: `Extract Story session composer`

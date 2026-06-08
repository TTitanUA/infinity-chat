# Story Relation Screen UI Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story Relation loaded editor UI out of `StoryRelationScreen.tsx` into a focused UI module.

**Architecture:** `StoryRelationScreen.tsx` keeps loading states, React state, IPC-backed save/delete actions,
validation, save/delete status behavior and route callbacks. `story-relation-screen-ui.tsx` owns the loaded
form presentation, relation delete dialog and local summary row helper. The screen passes callback patches
instead of exposing setters.

**Tech Stack:** React, TypeScript, Vitest, React Testing Library, existing Story domain test lane.

---

### Task 1: Relation Loaded UI Boundary

**Files:**

- Create: `src/features/story/story-relation-screen-ui.tsx`
- Create: `tests/app/story-relation-screen-ui.test.tsx`
- Modify: `src/features/story/StoryRelationScreen.tsx`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing UI test**

Add coverage for `DeleteRelationDialog` and `StoryRelationScreenContent` callbacks.

- [x] **Step 2: Verify RED**

Run `npm test -- tests/app/story-relation-screen-ui.test.tsx`.
Expected: fail because `@features/story/story-relation-screen-ui` does not exist yet.

- [x] **Step 3: Extract loaded relation UI**

Move the loaded form branch, delete dialog and local summary row helper into
`src/features/story/story-relation-screen-ui.tsx`. Keep loading messages, state, validation, IPC and
save/delete status behavior in `StoryRelationScreen.tsx`.

- [x] **Step 4: Verify GREEN**

Run focused relation UI/model tests, packaging workflow coverage, `npm run test:story:ui`,
`npm run test:story`, `npm run audit:story-files`, `npm run typecheck`, `npm run lint`,
`npm run build`, and `git diff --check`.

- [x] **Step 5: Review, document and commit**

Update docs/KB with the new UI ownership boundary, run review, then commit this split as one stage.

# Story Relation Screen Model Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move pure Story Relation editor helpers out of `StoryRelationScreen.tsx` into a focused model module.

**Architecture:** Keep `StoryRelationScreen.tsx` responsible for loading, React state, submit/delete handlers,
IPC-backed save/delete actions and JSX. Move relation form normalization, save attribute construction,
entity reference formatting, strength clamping and error-message fallback into
`story-relation-screen-model.ts` with focused app-model coverage.

**Tech Stack:** React, TypeScript, Vitest, existing Story domain test lane.

---

### Task 1: Relation Model Boundary

**Files:**

- Create: `src/features/story/story-relation-screen-model.ts`
- Create: `tests/app/story-relation-screen-model.test.ts`
- Modify: `src/features/story/StoryRelationScreen.tsx`
- Modify: `scripts/story-test-suite.mjs`
- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing model test**

Add coverage for `createRelationForm`, `createRelationAttributes`, `clampRelationStrength` and
`formatStoryEntityRef`.

- [x] **Step 2: Verify RED**

Run `npm test -- tests/app/story-relation-screen-model.test.ts`.
Expected: fail because `@features/story/story-relation-screen-model` does not exist yet.

- [x] **Step 3: Extract pure model helpers**

Move the current pure helpers from `StoryRelationScreen.tsx` into
`src/features/story/story-relation-screen-model.ts` and import them back into the screen.

- [x] **Step 4: Verify GREEN**

Run focused relation model tests, packaging workflow coverage, then `npm run test:story:ui`,
`npm run test:story`, `npm run audit:story-files`, `npm run typecheck`, `npm run lint`, `npm run build`, and
`git diff --check`.

- [x] **Step 5: Review, document and commit**

Update docs/KB with the new ownership boundary, run review, then commit this split as one stage.

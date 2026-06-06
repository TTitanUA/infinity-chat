# Story Project Hub Relation Profile Runner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Extract relation profile expansion orchestration from `StoryProjectHub.tsx`.

**Architecture:** Add a pure TypeScript runner that owns relation profile prose generation, profile
normalization, prompt updates, creative/low-precision runtime use and relation profile parsing. Keep selected
candidate guards, React progress/review state, relation selection and persistence in `StoryProjectHub.tsx`.

**Tech Stack:** React, TypeScript, Vitest, Electron IPC bridge types.

---

### Task 1: Relation Profile Runner Contract

**Files:**

- Create: `src/features/story/story-project-hub-relation-profile-runner.ts`
- Test: `tests/app/story-project-hub-relation-profile-runner.test.ts`

- [x] **Step 1: Write the failing test**

Add tests that import `runStoryHubRelationProfileExpansion`, pass selected relation candidates and injected
side effects, then assert:

- the runner sends prose and normalization messages in order;
- prose uses creative runtime settings and normalization uses low-precision settings;
- progress callback receives selected candidates in order;
- normalization parser preserves fallback source/target entity ids and source node id from the candidate;
- invalid normalization JSON returns `{ status: 'empty', message: 'AI не вернул структурированные карточки связей.' }`.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/app/story-project-hub-relation-profile-runner.test.ts`

Expected: FAIL because `@features/story/story-project-hub-relation-profile-runner` does not exist.

- [x] **Step 3: Implement minimal runner**

Create `runStoryHubRelationProfileExpansion` with generic session typing. The runner must not import React,
CSS or `window`.

- [x] **Step 4: Run runner test**

Run: `npm test -- tests/app/story-project-hub-relation-profile-runner.test.ts`

Expected: PASS.

### Task 2: Wire Hub Relation Profile Expansion

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`
- Test: `tests/app/project-screen.test.tsx`

- [x] **Step 1: Replace relation profile expansion body**

Use `runStoryHubRelationProfileExpansion` in `handleContinueRelationExtraction`.

- [x] **Step 2: Preserve UI state ownership**

Keep selected-candidate guard, initial `expanding` state, per-candidate progress state, empty-profile error,
final `review` state and busy flag handling in `StoryProjectHub.tsx`.

- [x] **Step 3: Preserve relation identity**

Ensure the runner passes the full candidate into `parseRelationProfileNormalizationToolCall` so source/target
ids, labels, strength and `sourceNodeId` remain candidate-derived even if the model returns renamed data.

- [x] **Step 4: Run focused UI test**

Run: `npm test -- tests/app/project-screen.test.tsx`

Expected: all tests pass.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Document ownership**

Document that the relation profile runner owns prose/normalization orchestration, while Hub still owns guards,
state, review and persistence.

- [x] **Step 2: Run verification**

Run:

```bash
npm test -- tests/app/story-project-hub-relation-profile-runner.test.ts
npm test -- tests/app/project-screen.test.tsx
npm run test:story:ui
npm run test:story
npm run typecheck
npm run lint
npm run build
npm run audit:story-files
npx prettier --check 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-relation-profile-runner.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-relation-profile-runner.ts tests/app/story-project-hub-relation-profile-runner.test.ts
git diff --check
```

- [x] **Step 3: Remember reusable architecture note**

Use `kb_remember(project_id="infinity-chat")` if the new boundary remains correct after implementation.

- [x] **Step 4: Commit**

```bash
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-relation-profile-runner.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-relation-profile-runner.ts tests/app/story-project-hub-relation-profile-runner.test.ts
git commit -m "Extract Story hub relation profile runner"
```

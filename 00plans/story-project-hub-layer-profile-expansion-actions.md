# Story Project Hub Layer Profile Expansion Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract repeated non-relation Story Hub profile-expansion orchestration from `StoryProjectHub.tsx` without touching relation extraction or moving browser/IPC globals into the helper module.

**Architecture:** Add a React-free helper module that receives all external side effects as injected functions: session listing, assistant settings loading, profile field loading, session ensure/update, runtime setting builders, tool-message sending and React setters. The helper calls the existing `runStoryHubLayerProfileExpansion` runner and existing extraction action helpers for progress/result/failure pipeline transitions. `StoryProjectHub.tsx` keeps stage guards, selected-candidate start gating, relation profile expansion, map updates, persistence and binding sites.

**Tech Stack:** TypeScript, Vitest, Electron IPC contracts used as types only.

---

### Task 1: Layer Profile Expansion Flow Helper

**Files:**

- Create: `tests/app/story-project-hub-layer-profile-expansion-actions.test.ts`
- Create: `src/features/story/story-project-hub-layer-profile-expansion-actions.ts`

- [x] **Step 1: Write failing tests**

Add RED tests for `runStoryHubLayerProfileExpansionFlow`:

- success path loads sessions, assistant settings and profile fields by config values;
- success path invokes the injected runner with selected candidates and progress handler;
- progress handler applies an `expanding` pipeline state;
- profile result applies `review` pipeline state and `busy:false`;
- thrown runner failure applies config `profileFailureMessage` as error state and `busy:false`.

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-layer-profile-expansion-actions.test.ts`

Expected: FAIL because the helper module does not exist.

- [x] **Step 3: Implement the helper**

Create `src/features/story/story-project-hub-layer-profile-expansion-actions.ts`. Keep it window-free and React-free. Default the runner dependency to `runStoryHubLayerProfileExpansion`, but allow tests to inject a runner.

- [x] **Step 4: Run focused GREEN test**

Run: `npm test -- tests/app/story-project-hub-layer-profile-expansion-actions.test.ts`

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Import helper**

Import `runStoryHubLayerProfileExpansionFlow` and remove direct `runStoryHubLayerProfileExpansion` usage from the Hub.

- [x] **Step 2: Replace five non-relation continue-flow try/catch blocks**

For character, location, group, canon and storyline continue handlers, keep the selecting-stage guard and `startStoryHubExtractionCandidateExpansion`, then delegate the profile-expansion try/catch body to `runStoryHubLayerProfileExpansionFlow`. Do not change relation continue handler.

- [x] **Step 3: Verify relation remains direct**

Run:

```bash
rg -n "runStoryHubLayerProfileExpansion|runStoryHubLayerProfileExpansionFlow|runStoryHubRelationProfileExpansion" src/features/story/StoryProjectHub.tsx
```

Expected: five `runStoryHubLayerProfileExpansionFlow` calls, one `runStoryHubRelationProfileExpansion` call, no direct `runStoryHubLayerProfileExpansion` calls.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-layer-profile-expansion-actions.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count and completed frontend split notes.

- [x] **Step 2: Update KB**

Update or create a KB entry with `project_id="infinity-chat"` documenting that the new module owns non-relation profile-expansion orchestration shell while the runner owns prompt/model passes and the Hub owns relation flow, selected-candidate gates and persistence.

- [x] **Step 3: Run verification**

Run:

```bash
npm test -- tests/app/story-project-hub-layer-profile-expansion-actions.test.ts
npm test -- tests/app/project-screen.test.tsx
npm run test:story:ui
npm run test:story
npm run typecheck
npm run lint
npm run build
git diff --check
```

Expected: all pass.

- [x] **Step 4: Commit**

Run:

```bash
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-layer-profile-expansion-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-layer-profile-expansion-actions.ts tests/app/story-project-hub-layer-profile-expansion-actions.test.ts
git commit -m "Extract Story hub layer profile expansion actions"
```

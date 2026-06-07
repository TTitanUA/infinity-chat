# Story Project Hub Relation Profile Expansion Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract relation profile-expansion action orchestration from `StoryProjectHub.tsx` while leaving relation candidate discovery preflight and relation persistence in the Hub.

**Architecture:** Add a React-free, window-free helper module that receives sessions/settings loaders and runner side effects as injected functions. The helper calls the existing relation profile runner, wires progress through extraction action helpers, and applies result/failure pipeline transitions. `StoryProjectHub.tsx` keeps selected-candidate gating, relation tool preflight, map state, persistence, action status and UI bindings.

**Tech Stack:** TypeScript, Vitest, Electron IPC contracts used as types only.

---

### Task 1: Relation Profile Expansion Flow Helper

**Files:**

- Create: `tests/app/story-project-hub-relation-profile-expansion-actions.test.ts`
- Create: `src/features/story/story-project-hub-relation-profile-expansion-actions.ts`

- [x] **Step 1: Write failing tests**

Add RED tests for `runStoryHubRelationProfileExpansionFlow`:

- success path loads sessions and relation assistant settings;
- success path invokes the injected relation runner with active entities and selected candidates;
- runner progress applies an `expanding` pipeline state;
- profile result applies `review` pipeline state and `busy:false`;
- thrown runner failure applies `Не удалось подготовить профили связей.` as an error pipeline state and `busy:false`.

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-relation-profile-expansion-actions.test.ts`

Expected: FAIL because the helper module does not exist.

- [x] **Step 3: Implement the helper**

Create `src/features/story/story-project-hub-relation-profile-expansion-actions.ts`. Keep it window-free and React-free. Default the runner dependency to `runStoryHubRelationProfileExpansion`, but allow tests to inject a runner.

- [x] **Step 4: Run focused GREEN test**

Run: `npm test -- tests/app/story-project-hub-relation-profile-expansion-actions.test.ts`

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Import helper**

Import `runStoryHubRelationProfileExpansionFlow` and remove direct `runStoryHubRelationProfileExpansion` usage from the Hub.

- [x] **Step 2: Replace relation profile-expansion try/catch block**

In `handleContinueRelationExtraction`, keep the selecting-stage guard and `startStoryHubExtractionCandidateExpansion`, then delegate the runner try/catch body to `runStoryHubRelationProfileExpansionFlow`. Do not change `handleCreateRelationsFromDraft` preflight or candidate discovery.

- [x] **Step 3: Verify relation runner left the Hub**

Run:

```bash
rg -n "runStoryHubRelationProfileExpansion|runStoryHubRelationProfileExpansionFlow" src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-relation-profile-expansion-actions.ts
```

Expected: one Hub call to `runStoryHubRelationProfileExpansionFlow`, direct relation runner only in the new helper.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-relation-profile-expansion-actions.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count and completed frontend split notes.

- [x] **Step 2: Update KB**

Update `story-hub-relation-profile-runner-ownership` with `project_id="infinity-chat"` so it mentions the new action shell and preserves the runner/Hub ownership split.

- [x] **Step 3: Run verification**

Run:

```bash
npm test -- tests/app/story-project-hub-relation-profile-expansion-actions.test.ts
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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-relation-profile-expansion-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-relation-profile-expansion-actions.ts tests/app/story-project-hub-relation-profile-expansion-actions.test.ts
git commit -m "Extract Story hub relation profile expansion actions"
```

# Story Project Hub Extraction Candidate Expansion Start Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Centralize the repeated continue-flow candidate selection plus expansion-start transition while keeping profile expansion runners and async lifecycle ownership in `StoryProjectHub.tsx`.

**Architecture:** Extend the React-free `story-project-hub-extraction-actions.ts` module with a small composition helper that delegates selected-candidate gating to `getStoryHubExtractionSelectedCandidates` and expansion-start state wiring to `startStoryHubExtractionExpansion`. The helper receives caller-owned localized messages and setter functions; `StoryProjectHub.tsx` still owns selecting-stage guards, assistant/runtime loading, runner calls, progress callbacks, result handling, persistence, map updates and action status.

**Tech Stack:** TypeScript, Vitest, React state setters used structurally without importing React.

---

### Task 1: Candidate Expansion Start Action Helper

**Files:**

- Modify: `tests/app/story-project-hub-extraction-actions.test.ts`
- Modify: `src/features/story/story-project-hub-extraction-actions.ts`

- [x] **Step 1: Write failing tests**

Add tests proving `startStoryHubExtractionCandidateExpansion` returns selected candidates and applies `busy:true` plus the existing expanding pipeline state when candidates are selected, and returns `null` with error pipeline state plus `busy:false` when no candidate is selected.

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: FAIL because `startStoryHubExtractionCandidateExpansion` is not exported yet.

- [x] **Step 3: Implement the helper**

Add a `StoryHubExtractionCandidateExpansionSetter` type that accepts either the empty-selection error state or the expanding pipeline state. Implement `startStoryHubExtractionCandidateExpansion` as a composition of `getStoryHubExtractionSelectedCandidates` and `startStoryHubExtractionExpansion`.

- [x] **Step 4: Run focused GREEN test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Import the helper**

Import `startStoryHubExtractionCandidateExpansion` from `story-project-hub-extraction-actions.ts`, and remove direct Hub imports of `getStoryHubExtractionSelectedCandidates` and `startStoryHubExtractionExpansion`.

- [x] **Step 2: Replace repeated continue-flow start blocks**

For character, location, group, canon, storyline and relation continue handlers, replace the repeated selected-candidate gate plus direct expansion start calls with `startStoryHubExtractionCandidateExpansion`. Keep the stage guard, runner call, progress callback, result handling and catch block unchanged.

- [x] **Step 3: Verify direct start blocks left the Hub**

Run:

```bash
rg -n -C 2 "getStoryHubExtractionSelectedCandidates\\(|startStoryHubExtractionExpansion\\(|startStoryHubExtractionCandidateExpansion\\(" src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-actions.ts tests/app/story-project-hub-extraction-actions.test.ts
```

Expected: six Hub matches for `startStoryHubExtractionCandidateExpansion`, direct selected-candidate/expansion calls only in the helper module and tests.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Create: `00plans/story-project-hub-extraction-candidate-expansion-start-actions.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count.

Update the completed frontend split note for `story-project-hub-extraction-actions.ts` so it says the module owns continue-flow selected-candidate expansion-start gating while Hub still owns async runner and persistence lifecycle orchestration.

- [x] **Step 2: Update KB**

Update the `story-hub-extraction-actions-ownership` KB entry with `project_id="infinity-chat"` to mention `startStoryHubExtractionCandidateExpansion`.

- [x] **Step 3: Run verification**

Run:

```bash
npm test -- tests/app/story-project-hub-extraction-actions.test.ts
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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-extraction-candidate-expansion-start-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-actions.ts tests/app/story-project-hub-extraction-actions.test.ts
git commit -m "Extract Story hub extraction candidate expansion start actions"
```

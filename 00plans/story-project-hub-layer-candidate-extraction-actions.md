# Story Project Hub Layer Candidate Extraction Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract repeated non-relation candidate-discovery action orchestration from `StoryProjectHub.tsx` while keeping draft guards, source entity selection and relation discovery in the Hub.

**Architecture:** Add a React-free, window-free helper module that receives sessions/settings loaders, source entities, action/pipeline setters and runner side effects as injected functions. The helper calls the existing non-relation layer candidate runner, wires validation finding messages through extraction action helpers, and applies result/failure transitions. `StoryProjectHub.tsx` keeps `startStoryHubExtractionCandidateDiscovery`, busy gates, entity source selection, relation candidate discovery preflight, map state and UI bindings.

**Tech Stack:** TypeScript, Vitest, Electron IPC contracts used as types only.

---

### Task 1: Layer Candidate Extraction Flow Helper

**Files:**

- Create: `tests/app/story-project-hub-layer-candidate-extraction-actions.test.ts`
- Create: `src/features/story/story-project-hub-layer-candidate-extraction-actions.ts`

- [x] **Step 1: Write failing tests**

Add RED tests for `runStoryHubLayerCandidateExtractionFlow`:

- success path loads sessions and layer assistant settings by config chat key;
- success path invokes the injected candidate runner with caller-provided source entities;
- validation finding callback applies a `finding` pipeline state;
- candidate result applies `selecting` pipeline state and `busy:false`;
- thrown runner failure applies caller-owned danger status, error pipeline state and `busy:false`.

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-layer-candidate-extraction-actions.test.ts`

Expected: FAIL because the helper module does not exist.

- [x] **Step 3: Implement the helper**

Create `src/features/story/story-project-hub-layer-candidate-extraction-actions.ts`. Keep it window-free and React-free. Default the runner dependency to `runStoryHubLayerCandidateExtraction`, but allow tests to inject a runner.

- [x] **Step 4: Run focused GREEN test**

Run: `npm test -- tests/app/story-project-hub-layer-candidate-extraction-actions.test.ts`

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Import helper**

Import `runStoryHubLayerCandidateExtractionFlow` and remove direct `runStoryHubLayerCandidateExtraction` usage from the Hub.

- [x] **Step 2: Replace five non-relation create-from-draft try/catch blocks**

For character, location, group, canon and storyline create handlers, keep the busy guard and `startStoryHubExtractionCandidateDiscovery`, then delegate the runner try/catch body to `runStoryHubLayerCandidateExtractionFlow`. Keep source entity selection unchanged: character/location/group use `mapLoadState.entities`; canon/storylines load fresh entities before calling the helper.

- [x] **Step 3: Verify direct layer candidate runner left the Hub**

Run:

```bash
rg -n "runStoryHubLayerCandidateExtraction|runStoryHubLayerCandidateExtractionFlow" src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-layer-candidate-extraction-actions.ts
```

Expected: five Hub calls to `runStoryHubLayerCandidateExtractionFlow`, direct layer candidate runner only in the new helper.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-layer-candidate-extraction-actions.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count and completed frontend split notes.

- [x] **Step 2: Update KB**

Update `story-hub-layer-candidate-runner-ownership` with `project_id="infinity-chat"` so it mentions the new action shell and preserves the runner/Hub ownership split.

- [x] **Step 3: Run verification**

Run:

```bash
npm test -- tests/app/story-project-hub-layer-candidate-extraction-actions.test.ts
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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-layer-candidate-extraction-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-layer-candidate-extraction-actions.ts tests/app/story-project-hub-layer-candidate-extraction-actions.test.ts
git commit -m "Extract Story hub layer candidate extraction actions"
```

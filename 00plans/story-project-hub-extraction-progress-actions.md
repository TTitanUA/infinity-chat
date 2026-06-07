# Story Project Hub Extraction Progress Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Centralize repeated Story Hub extraction expansion progress wiring while keeping profile expansion runners and async lifecycle ownership in `StoryProjectHub.tsx`.

**Architecture:** Extend the React-free `story-project-hub-extraction-actions.ts` action helper module with a progress handler factory that receives caller-owned expansion state and a pipeline setter, then applies the existing pure `createStoryHubExpandingPipelineState` result for each progress event. `StoryProjectHub.tsx` still owns selected-candidate guards, async continue/create handlers, runner calls, prompt updates, result handling, persistence, map updates and action status.

**Tech Stack:** TypeScript, Vitest, React state setters used structurally without importing React.

---

### Task 1: Progress Action Helper

**Files:**

- Modify: `tests/app/story-project-hub-extraction-actions.test.ts`
- Modify: `src/features/story/story-project-hub-extraction-actions.ts`

- [x] **Step 1: Write failing tests**

Update the import in `tests/app/story-project-hub-extraction-actions.test.ts`:

```ts
import {
  createStoryHubExtractionCloseHandler,
  createStoryHubExtractionProgressHandler,
  getStoryHubExtractionSelectedCandidates,
  getStoryHubExtractionSelectedProfiles,
  resolveStoryHubExtractionSelectionGate,
  startStoryHubExtractionExpansion,
} from '@features/story/story-project-hub-extraction-actions';
```

Append focused tests for progress state updates:

```ts
it('creates a progress handler that applies expansion progress state', () => {
  const state = {
    candidates: [
      { id: 'candidate-1', label: 'Анна' },
      { id: 'candidate-2', label: 'Борис' },
    ],
    selectedIds: ['candidate-1', 'candidate-2'],
  };
  const setPipeline = vi.fn();

  const handleProgress = createStoryHubExtractionProgressHandler(state, setPipeline);

  handleProgress({ candidate: state.candidates[1], done: 1, total: 2 });

  expect(setPipeline).toHaveBeenCalledWith({
    candidates: state.candidates,
    currentLabel: 'Борис',
    done: 1,
    selectedIds: ['candidate-1', 'candidate-2'],
    stage: 'expanding',
    total: 2,
  });
});
```

Add a second test proving the returned handler can be reused for later progress events and the last event wins.

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: FAIL because `createStoryHubExtractionProgressHandler` is not exported yet.

- [x] **Step 3: Implement the helper**

Update `src/features/story/story-project-hub-extraction-actions.ts`:

```ts
type StoryHubExtractionProgressCandidate = StoryHubExtractionExpansionCandidate & {
  readonly label: string;
};
type StoryHubExtractionProgress<
  TCandidate extends StoryHubExtractionProgressCandidate,
> = {
  readonly candidate: TCandidate;
  readonly done: number;
  readonly total: number;
};

export function createStoryHubExtractionProgressHandler<
  TCandidate extends StoryHubExtractionProgressCandidate,
>(
  state: StoryHubExtractionExpansionState<TCandidate>,
  setPipeline: StoryHubExtractionPipelineExpansionSetter<TCandidate>,
): (progress: StoryHubExtractionProgress<TCandidate>) => void {
  return ({ candidate, done, total }): void => {
    setPipeline(
      createStoryHubExpandingPipelineState(state, {
        currentLabel: candidate.label,
        done,
        total,
      }),
    );
  };
}
```

Keep the helper UI/window-free and do not import React.

- [x] **Step 4: Run focused GREEN test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Import the helper**

Update the existing actions import:

```ts
import {
  createStoryHubExtractionCloseHandler,
  createStoryHubExtractionProgressHandler,
  getStoryHubExtractionSelectedCandidates,
  getStoryHubExtractionSelectedProfiles,
  startStoryHubExtractionExpansion,
} from './story-project-hub-extraction-actions';
```

Remove `createStoryHubExpandingPipelineState` from the Hub selection-model import if this slice removes its last direct Hub usage.

- [x] **Step 2: Replace repeated progress callbacks**

For each profile expansion runner call, replace:

```ts
onProgress: ({ candidate, done, total }) => {
  setCharacterExtractionPipeline(
    createStoryHubExpandingPipelineState(characterExtractionPipeline, {
      currentLabel: candidate.label,
      done,
      total,
    }),
  );
},
```

with:

```ts
onProgress: createStoryHubExtractionProgressHandler(
  characterExtractionPipeline,
  setCharacterExtractionPipeline,
),
```

Apply the same pattern to location, group, canon, storyline and relation profile expansion calls. Do not move runner calls, result handling, persistence or map updates in this slice.

- [x] **Step 3: Verify progress callbacks left the Hub**

Run:

```bash
rg -n -C 2 "createStoryHubExpandingPipelineState\\(|onProgress: \\(\\{ candidate, done, total \\}\\)|createStoryHubExtractionProgressHandler" src/features/story/StoryProjectHub.tsx
```

Expected: six `createStoryHubExtractionProgressHandler` matches and no direct `createStoryHubExpandingPipelineState(` or inline `onProgress` matches in `StoryProjectHub.tsx`.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-extraction-progress-actions.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count.

Update the completed frontend split note for `story-project-hub-extraction-actions.ts` so it says the module owns close handler construction, selected-profile/candidate gate handling, expansion-start busy/pipeline wiring and expansion progress pipeline wiring, while Hub still owns setters, binding sites, async continue/create actions, runners, result handling, persistence, map updates and pipeline lifecycle orchestration.

Update `00plans/domain-architecture-test-scope-foundation.md` only in the existing frontend split history paragraph: append the twenty-fourth frontend slice status and the audited `StoryProjectHub.tsx` line count.

- [x] **Step 2: Update KB**

Update the `story-hub-extraction-actions-ownership` KB entry with `project_id="infinity-chat"` to mention `createStoryHubExtractionProgressHandler`.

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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-extraction-progress-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-actions.ts tests/app/story-project-hub-extraction-actions.test.ts
git commit -m "Extract Story hub extraction progress actions"
```

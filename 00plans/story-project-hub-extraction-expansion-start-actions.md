# Story Project Hub Extraction Expansion Start Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Centralize repeated Story Hub extraction expansion-start state wiring while keeping profile expansion runners and async lifecycle ownership in `StoryProjectHub.tsx`.

**Architecture:** Extend the React-free `story-project-hub-extraction-actions.ts` action helper module with a start-expansion helper that sets the busy flag and applies the existing pure `createStoryHubExpandingPipelineState` result. The helper receives caller-owned pipeline state, selected candidates and setter functions; `StoryProjectHub.tsx` still owns stage guards, candidate selection messages, profile expansion runners, progress callbacks, result handling, persistence, map updates and action status.

**Tech Stack:** TypeScript, Vitest, React state setters used structurally without importing React.

---

### Task 1: Expansion Start Action Helper

**Files:**

- Modify: `tests/app/story-project-hub-extraction-actions.test.ts`
- Modify: `src/features/story/story-project-hub-selection-model.ts`
- Modify: `src/features/story/story-project-hub-extraction-actions.ts`

- [x] **Step 1: Write failing tests**

Update the import in `tests/app/story-project-hub-extraction-actions.test.ts`:

```ts
import {
  createStoryHubExtractionCloseHandler,
  getStoryHubExtractionSelectedCandidates,
  getStoryHubExtractionSelectedProfiles,
  resolveStoryHubExtractionSelectionGate,
  startStoryHubExtractionExpansion,
} from '@features/story/story-project-hub-extraction-actions';
```

Append two tests:

```ts
it('starts extraction expansion after setting busy state', () => {
  const calls: string[] = [];
  const state = {
    candidates: [
      { id: 'candidate-1', label: 'Анна' },
      { id: 'candidate-2', label: 'Борис' },
    ],
    selectedIds: ['candidate-1', 'candidate-2'],
  };
  const selectedCandidates = [state.candidates[1]];
  const setPipeline = vi.fn((value: unknown) => {
    calls.push(`pipeline:${JSON.stringify(value)}`);
  });
  const setIsBusy = vi.fn((value: true) => {
    calls.push(`busy:${String(value)}`);
  });

  startStoryHubExtractionExpansion(state, selectedCandidates, setPipeline, setIsBusy);

  expect(setIsBusy).toHaveBeenCalledWith(true);
  expect(setPipeline).toHaveBeenCalledWith({
    candidates: state.candidates,
    currentLabel: 'Борис',
    done: 0,
    selectedIds: ['candidate-1', 'candidate-2'],
    stage: 'expanding',
    total: 1,
  });
  expect(calls[0]).toBe('busy:true');
});

it('uses an empty current label when expansion starts without a candidate label', () => {
  const state = {
    candidates: [{ id: 'candidate-1' }],
    selectedIds: ['candidate-1'],
  };
  const setPipeline = vi.fn();
  const setIsBusy = vi.fn();

  startStoryHubExtractionExpansion(state, [], setPipeline, setIsBusy);

  expect(setPipeline).toHaveBeenCalledWith({
    candidates: state.candidates,
    currentLabel: '',
    done: 0,
    selectedIds: ['candidate-1'],
    stage: 'expanding',
    total: 0,
  });
});
```

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: FAIL because `startStoryHubExtractionExpansion` is not exported yet.

- [x] **Step 3: Implement the helper**

Export `StoryHubExpandingPipelineState` from `src/features/story/story-project-hub-selection-model.ts`, then
update `src/features/story/story-project-hub-extraction-actions.ts`:

```ts
import {
  createStoryHubExpandingPipelineState,
  getStoryHubCandidateSelectionGate,
  getStoryHubProfileSelectionGate,
  type StoryHubExpandingPipelineState,
  type StoryHubSelectionGate,
} from './story-project-hub-selection-model';
```

Add:

```ts
type StoryHubExtractionExpansionCandidate = {
  readonly id: string;
  readonly label?: string;
};
type StoryHubExtractionExpansionState<TCandidate extends StoryHubExtractionExpansionCandidate> = {
  readonly candidates: readonly TCandidate[];
  readonly selectedIds: readonly string[];
};
type StoryHubExtractionPipelineExpansionSetter<
  TCandidate extends StoryHubExtractionExpansionCandidate,
> = (state: StoryHubExpandingPipelineState<TCandidate>) => void;
type StoryHubExtractionBusyStarter = (isBusy: true) => void;

export function startStoryHubExtractionExpansion<
  TCandidate extends StoryHubExtractionExpansionCandidate,
>(
  state: StoryHubExtractionExpansionState<TCandidate>,
  selectedCandidates: readonly TCandidate[],
  setPipeline: StoryHubExtractionPipelineExpansionSetter<TCandidate>,
  setIsBusy: StoryHubExtractionBusyStarter,
): void {
  setIsBusy(true);
  setPipeline(
    createStoryHubExpandingPipelineState(state, {
      currentLabel: selectedCandidates[0]?.label ?? '',
      done: 0,
      total: selectedCandidates.length,
    }),
  );
}
```

Keep existing gate helpers unchanged.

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
  getStoryHubExtractionSelectedCandidates,
  getStoryHubExtractionSelectedProfiles,
  startStoryHubExtractionExpansion,
} from './story-project-hub-extraction-actions';
```

Keep `createStoryHubExpandingPipelineState` imported from `story-project-hub-selection-model` because progress callbacks still use it in this slice.

- [x] **Step 2: Replace repeated expansion-start blocks**

For each continue handler, replace:

```ts
setIsExtractingCharacters(true);
setCharacterExtractionPipeline(
  createStoryHubExpandingPipelineState(characterExtractionPipeline, {
    currentLabel: selectedCandidates[0]?.label ?? '',
    done: 0,
    total: selectedCandidates.length,
  }),
);
```

with:

```ts
startStoryHubExtractionExpansion(
  characterExtractionPipeline,
  selectedCandidates,
  setCharacterExtractionPipeline,
  setIsExtractingCharacters,
);
```

Apply the same pattern to location, group, canon, storyline and relation continue handlers. Do not change `onProgress` callbacks in this slice.

- [x] **Step 3: Verify initial expansion-start blocks left the Hub**

Run:

```bash
rg -n -C 2 "currentLabel: selectedCandidates\\[0\\]\\?\\.label|startStoryHubExtractionExpansion" src/features/story/StoryProjectHub.tsx
```

Expected: six `startStoryHubExtractionExpansion` matches and no `currentLabel: selectedCandidates[0]?.label` matches.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-extraction-expansion-start-actions.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count.

Update the completed frontend split note for `story-project-hub-extraction-actions.ts` so it says the module owns close handler construction, selected-profile/candidate gate handling and expansion-start busy/pipeline state wiring, while Hub still owns setters, binding sites, async continue/create actions, runners, progress callbacks, persistence, map updates and pipeline lifecycle orchestration.

Update `00plans/domain-architecture-test-scope-foundation.md` only in the existing frontend split history paragraph: append the twenty-third frontend slice status and the audited `StoryProjectHub.tsx` line count.

- [x] **Step 2: Update KB**

Update the `story-hub-extraction-actions-ownership` KB entry with `project_id="infinity-chat"` to mention `startStoryHubExtractionExpansion`.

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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-extraction-expansion-start-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-actions.ts src/features/story/story-project-hub-selection-model.ts tests/app/story-project-hub-extraction-actions.test.ts
git commit -m "Extract Story hub extraction expansion start actions"
```

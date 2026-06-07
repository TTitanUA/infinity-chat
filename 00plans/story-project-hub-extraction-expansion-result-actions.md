# Story Project Hub Extraction Expansion Result Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Centralize repeated Story Hub profile-expansion result and failure wiring while keeping runner calls and persistence ownership in `StoryProjectHub.tsx`.

**Architecture:** Extend the React-free `story-project-hub-extraction-actions.ts` helper module with result/failure functions that apply the existing pure pipeline state factories. The helpers receive caller-owned setter functions and runner results; `StoryProjectHub.tsx` still owns async continue handlers, runner invocation, assistant sessions, prompt updates, persistence, map updates and action status.

**Tech Stack:** TypeScript, Vitest, React state setters used structurally without importing React.

---

### Task 1: Expansion Result Helpers

**Files:**

- Modify: `tests/app/story-project-hub-extraction-actions.test.ts`
- Modify: `src/features/story/story-project-hub-selection-model.ts`
- Modify: `src/features/story/story-project-hub-extraction-actions.ts`

- [x] **Step 1: Write failing tests**

Update the import in `tests/app/story-project-hub-extraction-actions.test.ts`:

```ts
import {
  applyStoryHubExtractionExpansionFailure,
  applyStoryHubExtractionExpansionResult,
  createStoryHubExtractionCloseHandler,
  createStoryHubExtractionProgressHandler,
  getStoryHubExtractionSelectedCandidates,
  getStoryHubExtractionSelectedProfiles,
  resolveStoryHubExtractionSelectionGate,
  startStoryHubExtractionExpansion,
} from '@features/story/story-project-hub-extraction-actions';
```

Append three tests:

```ts
it('applies an empty expansion result as an error and clears busy state', () => {
  const calls: string[] = [];
  const setPipeline = vi.fn((value: unknown) => {
    calls.push(`pipeline:${JSON.stringify(value)}`);
  });
  const setIsBusy = vi.fn((value: false) => {
    calls.push(`busy:${String(value)}`);
  });

  applyStoryHubExtractionExpansionResult(
    { message: 'AI не вернул карточки.', status: 'empty' },
    setPipeline,
    setIsBusy,
  );

  expect(setPipeline).toHaveBeenCalledWith({
    message: 'AI не вернул карточки.',
    stage: 'error',
  });
  expect(setIsBusy).toHaveBeenCalledWith(false);
  expect(calls).toEqual(['pipeline:{"message":"AI не вернул карточки.","stage":"error"}', 'busy:false']);
});

it('applies a profile expansion result as review state and clears busy state', () => {
  const profiles = [
    { candidateId: 'profile-1', label: 'Анна' },
    { candidateId: 'profile-2', label: 'Борис' },
  ];
  const setPipeline = vi.fn();
  const setIsBusy = vi.fn();

  applyStoryHubExtractionExpansionResult(
    { profiles, status: 'profiles' },
    setPipeline,
    setIsBusy,
  );

  expect(setPipeline).toHaveBeenCalledWith({
    profiles,
    selectedIds: ['profile-1', 'profile-2'],
    stage: 'review',
  });
  expect(setIsBusy).toHaveBeenCalledWith(false);
});

it('applies an expansion failure message as an error and clears busy state', () => {
  const setPipeline = vi.fn();
  const setIsBusy = vi.fn();

  applyStoryHubExtractionExpansionFailure(
    'Не удалось подготовить профили.',
    setPipeline,
    setIsBusy,
  );

  expect(setPipeline).toHaveBeenCalledWith({
    message: 'Не удалось подготовить профили.',
    stage: 'error',
  });
  expect(setIsBusy).toHaveBeenCalledWith(false);
});
```

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: FAIL because `applyStoryHubExtractionExpansionResult` and `applyStoryHubExtractionExpansionFailure` are not exported yet.

- [x] **Step 3: Implement the helpers**

Export `StoryHubReviewPipelineState` from `src/features/story/story-project-hub-selection-model.ts`, then update `src/features/story/story-project-hub-extraction-actions.ts` imports:

```ts
import {
  createStoryHubErrorPipelineState,
  createStoryHubExpandingPipelineState,
  createStoryHubReviewPipelineState,
  getStoryHubCandidateSelectionGate,
  getStoryHubProfileSelectionGate,
  type StoryHubExpandingPipelineState,
  type StoryHubReviewPipelineState,
  type StoryHubSelectionGate,
} from './story-project-hub-selection-model';
```

Add types and helpers:

```ts
type StoryHubExtractionProfile = {
  readonly candidateId: string;
};
type StoryHubExtractionExpansionResult<TProfile extends StoryHubExtractionProfile> =
  | {
      readonly message: string;
      readonly status: 'empty';
    }
  | {
      readonly profiles: readonly TProfile[];
      readonly status: 'profiles';
    };
type StoryHubExtractionReviewPipelineSetter<TProfile extends StoryHubExtractionProfile> = (
  state: StoryHubExtractionSelectionErrorState<TProfile> | StoryHubReviewPipelineState<TProfile>,
) => void;

export function applyStoryHubExtractionExpansionResult<
  TProfile extends StoryHubExtractionProfile,
>(
  result: StoryHubExtractionExpansionResult<TProfile>,
  setPipeline: StoryHubExtractionReviewPipelineSetter<TProfile>,
  setIsBusy: StoryHubExtractionBusyResetter,
): void {
  if (result.status === 'empty') {
    setPipeline(createStoryHubErrorPipelineState(result.message));
    setIsBusy(false);
    return;
  }

  setPipeline(createStoryHubReviewPipelineState(result.profiles));
  setIsBusy(false);
}

export function applyStoryHubExtractionExpansionFailure<TProfile extends StoryHubExtractionProfile>(
  message: string,
  setPipeline: StoryHubExtractionReviewPipelineSetter<TProfile>,
  setIsBusy: StoryHubExtractionBusyResetter,
): void {
  setPipeline(createStoryHubErrorPipelineState(message));
  setIsBusy(false);
}
```

Keep the helpers UI/window-free and do not import runner modules.

- [x] **Step 4: Run focused GREEN test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Import helpers**

Update the existing actions import:

```ts
import {
  applyStoryHubExtractionExpansionFailure,
  applyStoryHubExtractionExpansionResult,
  createStoryHubExtractionCloseHandler,
  createStoryHubExtractionProgressHandler,
  getStoryHubExtractionSelectedCandidates,
  getStoryHubExtractionSelectedProfiles,
  startStoryHubExtractionExpansion,
} from './story-project-hub-extraction-actions';
```

- [x] **Step 2: Replace expansion result/failure blocks**

For each continue handler, replace:

```ts
if (result.status === 'empty') {
  setCharacterExtractionPipeline(createStoryHubErrorPipelineState(result.message));
  setIsExtractingCharacters(false);
  return;
}

setCharacterExtractionPipeline(createStoryHubReviewPipelineState(result.profiles));
setIsExtractingCharacters(false);
```

with:

```ts
applyStoryHubExtractionExpansionResult(
  result,
  setCharacterExtractionPipeline,
  setIsExtractingCharacters,
);
```

Replace each catch block body:

```ts
setCharacterExtractionPipeline(
  createStoryHubErrorPipelineState(characterExtractionConfig.profileFailureMessage),
);
setIsExtractingCharacters(false);
```

with:

```ts
applyStoryHubExtractionExpansionFailure(
  characterExtractionConfig.profileFailureMessage,
  setCharacterExtractionPipeline,
  setIsExtractingCharacters,
);
```

Apply the same pattern to location, group, canon, storyline and relation continue handlers. Do not change candidate discovery handlers, persistence handlers, map updates or action-status handling in this slice.

- [x] **Step 3: Verify expansion result blocks left the Hub**

Run:

```bash
rg -n -C 2 "createStoryHubReviewPipelineState\\(result\\.profiles\\)|profileFailureMessage\\)|Не удалось подготовить профили связей|applyStoryHubExtractionExpansion(Result|Failure)" src/features/story/StoryProjectHub.tsx
```

Expected: six `applyStoryHubExtractionExpansionResult` matches and six `applyStoryHubExtractionExpansionFailure` matches; no `createStoryHubReviewPipelineState(result.profiles)` matches.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-extraction-expansion-result-actions.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count.

Update the completed frontend split note for `story-project-hub-extraction-actions.ts` so it says the module owns close handler construction, selected-profile/candidate gate handling, expansion-start/progress wiring and expansion result/failure pipeline wiring, while Hub still owns async runner invocation, persistence, map updates and action statuses.

Update `00plans/domain-architecture-test-scope-foundation.md` by appending the twenty-fifth frontend slice status and audited `StoryProjectHub.tsx` line count.

- [x] **Step 2: Update KB**

Update the `story-hub-extraction-actions-ownership` KB entry with `project_id="infinity-chat"` to mention `applyStoryHubExtractionExpansionResult` and `applyStoryHubExtractionExpansionFailure`.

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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-extraction-expansion-result-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-actions.ts src/features/story/story-project-hub-selection-model.ts tests/app/story-project-hub-extraction-actions.test.ts
git commit -m "Extract Story hub extraction expansion result actions"
```

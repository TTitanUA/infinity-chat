# Story Project Hub Extraction Candidate Result Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Centralize repeated Story Hub candidate-discovery result and failure wiring while keeping runner calls, source selection and user-facing text ownership in `StoryProjectHub.tsx`.

**Architecture:** Extend the React-free `story-project-hub-extraction-actions.ts` helper module with candidate result/failure functions that apply action status, pipeline state and busy state in the same order as the existing Hub code. The helpers receive caller-owned messages and setter functions; `StoryProjectHub.tsx` still owns draft guards, initial finding state, runner invocation, source entity selection, relation preflight, persistence, map updates and status text.

**Tech Stack:** TypeScript, Vitest, React state setters used structurally without importing React.

---

### Task 1: Candidate Result Helpers

**Files:**

- Modify: `tests/app/story-project-hub-extraction-actions.test.ts`
- Modify: `src/features/story/story-project-hub-selection-model.ts`
- Modify: `src/features/story/story-project-hub-extraction-actions.ts`

- [x] **Step 1: Write failing tests**

Update the import in `tests/app/story-project-hub-extraction-actions.test.ts`:

```ts
import {
  applyStoryHubExtractionCandidateFailure,
  applyStoryHubExtractionCandidateResult,
  applyStoryHubExtractionExpansionFailure,
  applyStoryHubExtractionExpansionResult,
  createStoryHubExtractionCloseHandler,
  createStoryHubExtractionFindingHandler,
  createStoryHubExtractionProgressHandler,
  getStoryHubExtractionSelectedCandidates,
  getStoryHubExtractionSelectedProfiles,
  resolveStoryHubExtractionSelectionGate,
  startStoryHubExtractionExpansion,
} from '@features/story/story-project-hub-extraction-actions';
```

Append three tests:

```ts
it('applies an empty candidate result as warning status, error state and clears busy state', () => {
  const calls: string[] = [];
  const setPipeline = vi.fn((value: unknown) => {
    calls.push(`pipeline:${JSON.stringify(value)}`);
  });
  const setIsBusy = vi.fn((value: false) => {
    calls.push(`busy:${String(value)}`);
  });
  const setActionStatus = vi.fn((value: unknown) => {
    calls.push(`status:${JSON.stringify(value)}`);
  });

  applyStoryHubExtractionCandidateResult(
    { message: 'AI не нашел кандидатов.', status: 'empty' },
    setPipeline,
    setIsBusy,
    setActionStatus,
  );

  expect(setActionStatus).toHaveBeenCalledWith({
    message: 'AI не нашел кандидатов.',
    tone: 'warning',
  });
  expect(setPipeline).toHaveBeenCalledWith({
    message: 'AI не нашел кандидатов.',
    stage: 'error',
  });
  expect(setIsBusy).toHaveBeenCalledWith(false);
  expect(calls).toEqual([
    'status:{"message":"AI не нашел кандидатов.","tone":"warning"}',
    'pipeline:{"message":"AI не нашел кандидатов.","stage":"error"}',
    'busy:false',
  ]);
});

it('applies a candidates result as selecting state and clears busy state', () => {
  const candidates = [
    { id: 'candidate-1', label: 'Анна' },
    { id: 'candidate-2', label: 'Борис' },
  ];
  const setPipeline = vi.fn();
  const setIsBusy = vi.fn();
  const setActionStatus = vi.fn();

  applyStoryHubExtractionCandidateResult(
    { candidates, status: 'candidates' },
    setPipeline,
    setIsBusy,
    setActionStatus,
  );

  expect(setActionStatus).not.toHaveBeenCalled();
  expect(setPipeline).toHaveBeenCalledWith({
    candidates,
    selectedIds: ['candidate-1', 'candidate-2'],
    stage: 'selecting',
  });
  expect(setIsBusy).toHaveBeenCalledWith(false);
});

it('applies a candidate discovery failure as danger status, error state and clears busy state', () => {
  const calls: string[] = [];
  const setPipeline = vi.fn((value: unknown) => {
    calls.push(`pipeline:${JSON.stringify(value)}`);
  });
  const setIsBusy = vi.fn((value: false) => {
    calls.push(`busy:${String(value)}`);
  });
  const setActionStatus = vi.fn((value: unknown) => {
    calls.push(`status:${JSON.stringify(value)}`);
  });

  applyStoryHubExtractionCandidateFailure(
    'Не удалось создать персонажей из черновика.',
    'Не удалось найти персонажей в черновике.',
    setPipeline,
    setIsBusy,
    setActionStatus,
  );

  expect(setActionStatus).toHaveBeenCalledWith({
    message: 'Не удалось создать персонажей из черновика.',
    tone: 'danger',
  });
  expect(setPipeline).toHaveBeenCalledWith({
    message: 'Не удалось найти персонажей в черновике.',
    stage: 'error',
  });
  expect(setIsBusy).toHaveBeenCalledWith(false);
  expect(calls).toEqual([
    'status:{"message":"Не удалось создать персонажей из черновика.","tone":"danger"}',
    'pipeline:{"message":"Не удалось найти персонажей в черновике.","stage":"error"}',
    'busy:false',
  ]);
});
```

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: FAIL because `applyStoryHubExtractionCandidateResult` and `applyStoryHubExtractionCandidateFailure` are not exported yet.

- [x] **Step 3: Implement the helpers**

Export `StoryHubSelectingPipelineState` from `src/features/story/story-project-hub-selection-model.ts`, then update `src/features/story/story-project-hub-extraction-actions.ts` imports:

```ts
import {
  createStoryHubErrorPipelineState,
  createStoryHubExpandingPipelineState,
  createStoryHubFindingPipelineState,
  createStoryHubReviewPipelineState,
  createStoryHubSelectingPipelineState,
  getStoryHubCandidateSelectionGate,
  getStoryHubProfileSelectionGate,
  type StoryHubExpandingPipelineState,
  type StoryHubReviewPipelineState,
  type StoryHubSelectingPipelineState,
  type StoryHubSelectionGate,
} from './story-project-hub-selection-model';
```

Add types and helpers:

```ts
type StoryHubExtractionActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'warning';
};
type StoryHubExtractionActionStatusSetter = (status: StoryHubExtractionActionStatus) => void;
type StoryHubExtractionCandidateResult<TCandidate extends { readonly id: string }> =
  | {
      readonly candidates: readonly TCandidate[];
      readonly status: 'candidates';
    }
  | {
      readonly message: string;
      readonly status: 'empty';
    };
type StoryHubExtractionCandidatePipelineSetter<TCandidate extends { readonly id: string }> = (
  state:
    | StoryHubExtractionSelectionErrorState<TCandidate>
    | StoryHubSelectingPipelineState<TCandidate>,
) => void;

export function applyStoryHubExtractionCandidateResult<
  TCandidate extends { readonly id: string },
>(
  result: StoryHubExtractionCandidateResult<TCandidate>,
  setPipeline: StoryHubExtractionCandidatePipelineSetter<TCandidate>,
  setIsBusy: StoryHubExtractionBusyResetter,
  setActionStatus: StoryHubExtractionActionStatusSetter,
): void {
  if (result.status === 'empty') {
    setActionStatus({ message: result.message, tone: 'warning' });
    setPipeline(createStoryHubErrorPipelineState(result.message));
    setIsBusy(false);
    return;
  }

  setPipeline(createStoryHubSelectingPipelineState(result.candidates));
  setIsBusy(false);
}

export function applyStoryHubExtractionCandidateFailure<
  TCandidate extends { readonly id: string },
>(
  actionMessage: string,
  pipelineMessage: string,
  setPipeline: StoryHubExtractionCandidatePipelineSetter<TCandidate>,
  setIsBusy: StoryHubExtractionBusyResetter,
  setActionStatus: StoryHubExtractionActionStatusSetter,
): void {
  setActionStatus({ message: actionMessage, tone: 'danger' });
  setPipeline(createStoryHubErrorPipelineState(pipelineMessage));
  setIsBusy(false);
}
```

Keep the helpers UI/window-free and do not import runner modules or sidebar UI types.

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
  applyStoryHubExtractionCandidateFailure,
  applyStoryHubExtractionCandidateResult,
  applyStoryHubExtractionExpansionFailure,
  applyStoryHubExtractionExpansionResult,
  createStoryHubExtractionCloseHandler,
  createStoryHubExtractionFindingHandler,
  createStoryHubExtractionProgressHandler,
  getStoryHubExtractionSelectedCandidates,
  getStoryHubExtractionSelectedProfiles,
  startStoryHubExtractionExpansion,
} from './story-project-hub-extraction-actions';
```

- [x] **Step 2: Replace candidate result/failure blocks**

For each candidate discovery handler, replace:

```ts
if (result.status === 'empty') {
  const message = result.message;
  setLayerActionStatus({ message, tone: 'warning' });
  setCharacterExtractionPipeline(createStoryHubErrorPipelineState(message));
  setIsExtractingCharacters(false);
  return;
}

setCharacterExtractionPipeline(createStoryHubSelectingPipelineState(result.candidates));
setIsExtractingCharacters(false);
```

with:

```ts
applyStoryHubExtractionCandidateResult(
  result,
  setCharacterExtractionPipeline,
  setIsExtractingCharacters,
  setLayerActionStatus,
);
```

Replace each catch block body:

```ts
setLayerActionStatus({
  message: 'Не удалось создать персонажей из черновика.',
  tone: 'danger',
});
setCharacterExtractionPipeline(
  createStoryHubErrorPipelineState('Не удалось найти персонажей в черновике.'),
);
setIsExtractingCharacters(false);
```

with:

```ts
applyStoryHubExtractionCandidateFailure(
  'Не удалось создать персонажей из черновика.',
  'Не удалось найти персонажей в черновике.',
  setCharacterExtractionPipeline,
  setIsExtractingCharacters,
  setLayerActionStatus,
);
```

Apply the same pattern to location, group, canon, storyline and relation candidate discovery. Keep each existing message string unchanged and use `setRelationActionStatus` for the relation handler.

- [x] **Step 3: Verify candidate result blocks left the Hub**

Run:

```bash
rg -n -C 2 "createStoryHubSelectingPipelineState\\(result\\.candidates\\)|applyStoryHubExtractionCandidate(Result|Failure)|set.*ActionStatus\\(\\{ message.*tone: 'warning' \\}\\)" src/features/story/StoryProjectHub.tsx
```

Expected: six `applyStoryHubExtractionCandidateResult` matches and six `applyStoryHubExtractionCandidateFailure` matches; no direct `createStoryHubSelectingPipelineState(result.candidates)` matches.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-extraction-candidate-result-actions.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count.

Update the completed frontend split note for `story-project-hub-extraction-actions.ts` so it says the module owns candidate result/failure action-status and pipeline wiring, while Hub still owns runner invocation, message text, source entity selection, relation preflight, persistence and map updates.

Update `00plans/domain-architecture-test-scope-foundation.md` by appending the twenty-seventh frontend slice status and audited `StoryProjectHub.tsx` line count.

- [x] **Step 2: Update KB**

Update the `story-hub-extraction-actions-ownership` KB entry with `project_id="infinity-chat"` to mention `applyStoryHubExtractionCandidateResult` and `applyStoryHubExtractionCandidateFailure`.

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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-extraction-candidate-result-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-actions.ts src/features/story/story-project-hub-selection-model.ts tests/app/story-project-hub-extraction-actions.test.ts
git commit -m "Extract Story hub extraction candidate result actions"
```

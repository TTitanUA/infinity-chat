# Story Project Hub Extraction Candidate Gate Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Centralize repeated Story Hub extraction candidate-selection gate handling while keeping profile expansion runners and pipeline lifecycle ownership in `StoryProjectHub.tsx`.

**Architecture:** Extend the React-free `story-project-hub-extraction-actions.ts` action helper module with a candidate-selection wrapper that delegates candidate filtering to `story-project-hub-selection-model.ts` and delegates empty/ready handling to the existing gate resolver. `StoryProjectHub.tsx` still owns selecting-stage guards, localized empty messages, busy flags, expanding pipeline state, profile expansion runners, map updates and action status.

**Tech Stack:** TypeScript, Vitest, React state setters used structurally without importing React.

---

### Task 1: Candidate Gate Action Helper

**Files:**

- Modify: `tests/app/story-project-hub-extraction-actions.test.ts`
- Modify: `src/features/story/story-project-hub-extraction-actions.ts`

- [x] **Step 1: Write failing tests**

Update the import in `tests/app/story-project-hub-extraction-actions.test.ts`:

```ts
import {
  createStoryHubExtractionCloseHandler,
  getStoryHubExtractionSelectedCandidates,
  getStoryHubExtractionSelectedProfiles,
  resolveStoryHubExtractionSelectionGate,
} from '@features/story/story-project-hub-extraction-actions';
```

Append two tests:

```ts
it('returns selected candidates through a candidate selection gate', () => {
  const candidates = [
    { id: 'candidate-1', label: 'Анна' },
    { id: 'candidate-2', label: 'Борис' },
  ];
  const setPipeline = vi.fn();
  const setIsBusy = vi.fn();

  const result = getStoryHubExtractionSelectedCandidates(
    {
      candidates,
      selectedIds: ['candidate-2'],
    },
    'Выберите хотя бы одного кандидата.',
    setPipeline,
    setIsBusy,
  );

  expect(result).toEqual([{ id: 'candidate-2', label: 'Борис' }]);
  expect(setPipeline).not.toHaveBeenCalled();
  expect(setIsBusy).not.toHaveBeenCalled();
});

it('applies candidate gate empty state and clears busy state', () => {
  const setPipeline = vi.fn();
  const setIsBusy = vi.fn();

  const result = getStoryHubExtractionSelectedCandidates(
    {
      candidates: [{ id: 'candidate-1', label: 'Анна' }],
      selectedIds: [],
    },
    'Выберите хотя бы одного кандидата.',
    setPipeline,
    setIsBusy,
  );

  expect(result).toBeNull();
  expect(setPipeline).toHaveBeenCalledWith({
    message: 'Выберите хотя бы одного кандидата.',
    stage: 'error',
  });
  expect(setIsBusy).toHaveBeenCalledWith(false);
});
```

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: FAIL because `getStoryHubExtractionSelectedCandidates` is not exported yet.

- [x] **Step 3: Implement the helper**

Update `src/features/story/story-project-hub-extraction-actions.ts`:

```ts
import {
  getStoryHubCandidateSelectionGate,
  getStoryHubProfileSelectionGate,
  type StoryHubSelectionGate,
} from './story-project-hub-selection-model';
```

Add:

```ts
type StoryHubExtractionCandidateSelectionState<TCandidate extends { readonly id: string }> = {
  readonly candidates: readonly TCandidate[];
  readonly selectedIds: readonly string[];
};

export function getStoryHubExtractionSelectedCandidates<TCandidate extends { readonly id: string }>(
  state: StoryHubExtractionCandidateSelectionState<TCandidate>,
  emptyMessage: string,
  setPipeline: StoryHubExtractionPipelineStateSetter<TCandidate>,
  setIsBusy: StoryHubExtractionBusyResetter,
): readonly TCandidate[] | null {
  return resolveStoryHubExtractionSelectionGate(
    getStoryHubCandidateSelectionGate(state, emptyMessage),
    setPipeline,
    setIsBusy,
  );
}
```

Keep `resolveStoryHubExtractionSelectionGate` and `getStoryHubExtractionSelectedProfiles` unchanged except for import ordering/type placement.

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
} from './story-project-hub-extraction-actions';
```

Remove `getStoryHubCandidateSelectionGate` from the `story-project-hub-selection-model` import.

- [x] **Step 2: Replace repeated candidate empty selection blocks**

For each continue handler, replace:

```ts
const selectionGate = getStoryHubCandidateSelectionGate(
  characterExtractionPipeline,
  'Выберите хотя бы одного кандидата.',
);

if (selectionGate.status === 'empty') {
  setCharacterExtractionPipeline(selectionGate.state);
  setIsExtractingCharacters(false);
  return;
}

const selectedCandidates = selectionGate.items;
```

with:

```ts
const selectedCandidates = getStoryHubExtractionSelectedCandidates(
  characterExtractionPipeline,
  'Выберите хотя бы одного кандидата.',
  setCharacterExtractionPipeline,
  setIsExtractingCharacters,
);

if (selectedCandidates === null) {
  return;
}
```

Apply the same pattern to location, group, canon, storyline and relation continue handlers with their matching pipeline and busy setters. Do not move `setIsExtracting*(true)`, `createStoryHubExpandingPipelineState`, runner calls, prompt updates, result handling, map updates or action status.

- [x] **Step 3: Verify direct candidate gate calls left the Hub**

Run:

```bash
rg -n -C 2 "getStoryHubCandidateSelectionGate\\(|const selectedCandidates = selectionGate\\.items" src/features/story/StoryProjectHub.tsx
```

Expected: no matches in `StoryProjectHub.tsx`.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-extraction-candidate-gate-actions.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count.

Update the completed frontend split note for `story-project-hub-extraction-actions.ts` so it says the module owns close handler construction, selected-profile gate handling and selected-candidate gate handling, while Hub still owns setters, binding sites, async continue/create actions, runners, persistence, map updates and pipeline lifecycle orchestration.

Update `00plans/domain-architecture-test-scope-foundation.md` only in the existing frontend split history paragraph: append the twenty-second frontend slice status and the audited `StoryProjectHub.tsx` line count.

- [x] **Step 2: Update KB**

Update the `story-hub-extraction-actions-ownership` KB entry with `project_id="infinity-chat"` to mention `getStoryHubExtractionSelectedCandidates`.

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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-extraction-candidate-gate-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-actions.ts tests/app/story-project-hub-extraction-actions.test.ts
git commit -m "Extract Story hub extraction candidate gate actions"
```

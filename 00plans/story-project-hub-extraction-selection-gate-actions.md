# Story Project Hub Extraction Selection Gate Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Centralize repeated Story Hub extraction selection-gate empty handling while keeping persistence and extraction lifecycle ownership in `StoryProjectHub.tsx`.

**Architecture:** Extend the React-free `story-project-hub-extraction-actions.ts` action helper module with a generic gate resolver and a profile-selection wrapper. The helper returns selected items when ready; for empty gates it applies the existing error pipeline state, clears busy state and returns `null`. `StoryProjectHub.tsx` still owns stage guards, localized empty messages, persistence calls, map updates and action status.

**Tech Stack:** TypeScript, Vitest, React state setters used structurally without importing React.

---

### Task 1: Selection Gate Action Helper

**Files:**

- Modify: `tests/app/story-project-hub-extraction-actions.test.ts`
- Modify: `src/features/story/story-project-hub-extraction-actions.ts`

- [x] **Step 1: Write failing tests**

Append four tests to `tests/app/story-project-hub-extraction-actions.test.ts`:

```ts
it('returns ready gate items without resetting pipeline or busy state', () => {
  const items = [{ candidateId: 'profile-1' }];
  const setPipeline = vi.fn();
  const setIsBusy = vi.fn();

  const result = resolveStoryHubExtractionSelectionGate(
    {
      items,
      status: 'ready',
    },
    setPipeline,
    setIsBusy,
  );

  expect(result).toBe(items);
  expect(setPipeline).not.toHaveBeenCalled();
  expect(setIsBusy).not.toHaveBeenCalled();
});

it('applies empty gate state and clears busy state before returning null', () => {
  const calls: string[] = [];
  const state = {
    message: 'Выберите хотя бы одну карточку.',
    stage: 'error' as const,
  };
  const setPipeline = vi.fn((value: typeof state) => {
    calls.push(`pipeline:${value.message}`);
  });
  const setIsBusy = vi.fn((value: false) => {
    calls.push(`busy:${String(value)}`);
  });

  const result = resolveStoryHubExtractionSelectionGate(
    {
      state,
      status: 'empty',
    },
    setPipeline,
    setIsBusy,
  );

  expect(result).toBeNull();
  expect(setPipeline).toHaveBeenCalledWith(state);
  expect(setIsBusy).toHaveBeenCalledWith(false);
  expect(calls).toEqual(['pipeline:Выберите хотя бы одну карточку.', 'busy:false']);
});
```

Also update the import:

```ts
import {
  createStoryHubExtractionCloseHandler,
  getStoryHubExtractionSelectedProfiles,
  resolveStoryHubExtractionSelectionGate,
} from '@features/story/story-project-hub-extraction-actions';
```

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: FAIL because `resolveStoryHubExtractionSelectionGate` is not exported yet.

- [x] **Step 3: Implement the helper**

Update `src/features/story/story-project-hub-extraction-actions.ts`:

```ts
import {
  getStoryHubProfileSelectionGate,
  type StoryHubSelectionGate,
} from './story-project-hub-selection-model';

type StoryHubExtractionPipelineResetter = (state: null) => void;
type StoryHubExtractionBusyResetter = (isBusy: false) => void;
type StoryHubExtractionSelectionErrorState<TItem> = Extract<
  StoryHubSelectionGate<TItem>,
  { readonly status: 'empty' }
>['state'];
type StoryHubExtractionProfileSelectionState<TProfile extends { readonly candidateId: string }> = {
  readonly profiles: readonly TProfile[];
  readonly selectedIds: readonly string[];
};
type StoryHubExtractionPipelineStateSetter<TItem> = (
  state: StoryHubExtractionSelectionErrorState<TItem>,
) => void;

export function resolveStoryHubExtractionSelectionGate<TItem>(
  selectionGate: StoryHubSelectionGate<TItem>,
  setPipeline: StoryHubExtractionPipelineStateSetter<TItem>,
  setIsBusy: StoryHubExtractionBusyResetter,
): readonly TItem[] | null {
  if (selectionGate.status === 'empty') {
    setPipeline(selectionGate.state);
    setIsBusy(false);
    return null;
  }

  return selectionGate.items;
}

export function getStoryHubExtractionSelectedProfiles<
  TProfile extends { readonly candidateId: string },
>(
  state: StoryHubExtractionProfileSelectionState<TProfile>,
  emptyMessage: string,
  setPipeline: StoryHubExtractionPipelineStateSetter<TProfile>,
  setIsBusy: StoryHubExtractionBusyResetter,
): readonly TProfile[] | null {
  return resolveStoryHubExtractionSelectionGate(
    getStoryHubProfileSelectionGate(state, emptyMessage),
    setPipeline,
    setIsBusy,
  );
}
```

Keep `createStoryHubExtractionCloseHandler` unchanged.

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
  getStoryHubExtractionSelectedProfiles,
} from './story-project-hub-extraction-actions';
```

- [x] **Step 2: Replace repeated empty selection blocks**

For each create-selected handler, replace:

```ts
if (selectionGate.status === 'empty') {
  setCharacterExtractionPipeline(selectionGate.state);
  setIsExtractingCharacters(false);
  return;
}

const selectedProfiles = selectionGate.items;
```

with:

```ts
const selectedProfiles = getStoryHubExtractionSelectedProfiles(
  characterExtractionPipeline,
  'Выберите хотя бы одну карточку.',
  setCharacterExtractionPipeline,
  setIsExtractingCharacters,
);

if (selectedProfiles === null) {
  return;
}
```

Apply the same pattern to location, group, canon, storyline and relation create-selected profile handlers, using their matching pipeline and busy setters. Do not move persistence calls, map updates, action status updates or `try/catch/finally` blocks.

- [x] **Step 3: Verify repeated empty blocks left create-selected handlers**

Run:

```bash
rg -n -C 2 "getStoryHubProfileSelectionGate\\(|const selectedProfiles = selectionGate\\.items|resolveStoryHubExtractionSelectionGate\\(" src/features/story/StoryProjectHub.tsx
```

Expected: no matches in `StoryProjectHub.tsx`. Candidate-selection continue handlers may still have their own `getStoryHubCandidateSelectionGate` empty-selection handling and should not be changed in this slice.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-extraction-selection-gate-actions.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count.

Update the completed frontend split note for `story-project-hub-extraction-actions.ts` so it says the module owns close handler construction and profile selection-gate empty handling, while Hub still owns setters, binding sites, async continue/create actions, persistence, map updates and pipeline lifecycle orchestration.

- [x] **Step 2: Update KB**

Update the `story-hub-extraction-actions-ownership` KB entry with `project_id="infinity-chat"` to mention `resolveStoryHubExtractionSelectionGate` and `getStoryHubExtractionSelectedProfiles`.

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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-extraction-selection-gate-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-actions.ts tests/app/story-project-hub-extraction-actions.test.ts
git commit -m "Extract Story hub extraction selection gate actions"
```

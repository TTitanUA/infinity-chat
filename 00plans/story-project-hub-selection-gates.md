# Story Project Hub Selection Gates And Pipeline States Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move repeated Story Hub empty-selection gate and extraction pipeline state construction into pure, tested helpers while keeping user-facing messages and orchestration in `StoryProjectHub.tsx`.

**Architecture:** Extend `story-project-hub-selection-model.ts` with generic candidate/profile gate helpers plus pure factories for finding, error, selecting, expanding and review pipeline states. `StoryProjectHub.tsx` continues to own React setters, busy flags, dialog wiring, continue/create handlers, and the exact localized messages.

**Tech Stack:** React, TypeScript, Vitest, existing Story Hub domain modules.

---

### Task 1: Selection Gate Model

**Files:**

- Modify: `tests/app/story-project-hub-selection-model.test.ts`
- Modify: `src/features/story/story-project-hub-selection-model.ts`

- [x] **Step 1: Write failing tests for candidate/profile gate helpers**

Add tests that import `getStoryHubCandidateSelectionGate` and `getStoryHubProfileSelectionGate`. The tests must cover:

```ts
const selectingState = {
  candidates: [
    { id: 'candidate-1', label: 'Первый кандидат' },
    { id: 'candidate-2', label: 'Второй кандидат' },
  ],
  selectedIds: ['candidate-2'],
  stage: 'selecting',
} as const;

expect(getStoryHubCandidateSelectionGate(selectingState, 'Выберите кандидата.')).toEqual({
  items: [selectingState.candidates[1]],
  status: 'ready',
});
```

```ts
const selectingState = {
  candidates: [{ id: 'candidate-1', label: 'Первый кандидат' }],
  selectedIds: ['missing-candidate'],
  stage: 'selecting',
} as const;

expect(getStoryHubCandidateSelectionGate(selectingState, 'Выберите кандидата.')).toEqual({
  state: {
    message: 'Выберите кандидата.',
    stage: 'error',
  },
  status: 'empty',
});
```

```ts
const reviewState = {
  profiles: [
    { candidateId: 'profile-1', label: 'Первый профиль' },
    { candidateId: 'profile-2', label: 'Второй профиль' },
  ],
  selectedIds: ['profile-1'],
  stage: 'review',
} as const;

expect(getStoryHubProfileSelectionGate(reviewState, 'Выберите карточку.')).toEqual({
  items: [reviewState.profiles[0]],
  status: 'ready',
});
```

```ts
const reviewState = {
  profiles: [{ candidateId: 'profile-1', label: 'Первый профиль' }],
  selectedIds: [],
  stage: 'review',
} as const;

expect(getStoryHubProfileSelectionGate(reviewState, 'Выберите карточку.')).toEqual({
  state: {
    message: 'Выберите карточку.',
    stage: 'error',
  },
  status: 'empty',
});
```

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-selection-model.test.ts`

Expected: FAIL because `getStoryHubCandidateSelectionGate` and `getStoryHubProfileSelectionGate` are not exported yet.

- [x] **Step 3: Implement pure gate helpers**

In `story-project-hub-selection-model.ts`, add:

```ts
type StoryHubSelectionErrorState = {
  readonly message: string;
  readonly stage: 'error';
};

export type StoryHubSelectionGate<TItem> =
  | {
      readonly items: readonly TItem[];
      readonly status: 'ready';
    }
  | {
      readonly state: StoryHubSelectionErrorState;
      readonly status: 'empty';
    };
```

Add exported helpers:

```ts
export function getStoryHubCandidateSelectionGate<TCandidate extends StoryHubSelectableCandidate>(
  state: StoryHubCandidateSelectionState<TCandidate>,
  emptyMessage: string,
): StoryHubSelectionGate<TCandidate> {
  return createSelectionGate(getStoryHubSelectedPipelineCandidates(state), emptyMessage);
}

export function getStoryHubProfileSelectionGate<TProfile extends StoryHubSelectableProfile>(
  state: StoryHubProfileSelectionState<TProfile>,
  emptyMessage: string,
): StoryHubSelectionGate<TProfile> {
  return createSelectionGate(getStoryHubSelectedPipelineProfiles(state), emptyMessage);
}

function createSelectionGate<TItem>(
  items: readonly TItem[],
  emptyMessage: string,
): StoryHubSelectionGate<TItem> {
  if (items.length > 0) {
    return {
      items,
      status: 'ready',
    };
  }

  return {
    state: {
      message: emptyMessage,
      stage: 'error',
    },
    status: 'empty',
  };
}
```

- [x] **Step 4: Run focused GREEN test**

Run: `npm test -- tests/app/story-project-hub-selection-model.test.ts`

Expected: PASS.

- [x] **Step 5: Write failing tests for pipeline state factories**

Add tests for `createStoryHubFindingPipelineState`, `createStoryHubErrorPipelineState`,
`createStoryHubSelectingPipelineState`, `createStoryHubReviewPipelineState`, and
`createStoryHubExpandingPipelineState`.

Run: `npm test -- tests/app/story-project-hub-selection-model.test.ts`

Expected: FAIL because the factory exports are absent.

- [x] **Step 6: Implement pure pipeline state factories**

Add helpers that preserve caller-owned messages, select all candidates/profiles in source order by `id` /
`candidateId`, and preserve source candidates plus selected ids when building expanding progress state.

Run: `npm test -- tests/app/story-project-hub-selection-model.test.ts`

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Import gate helpers and state factories**

Change the selection-model import to include:

```ts
createStoryHubErrorPipelineState,
createStoryHubExpandingPipelineState,
createStoryHubFindingPipelineState,
createStoryHubReviewPipelineState,
createStoryHubSelectingPipelineState,
getStoryHubCandidateSelectionGate,
getStoryHubProfileSelectionGate,
```

- [x] **Step 2: Replace candidate empty-selection gates**

For each `handleContinue*Extraction`, replace:

```ts
const selectedCandidates = getStoryHubSelectedPipelineCandidates(pipeline);

if (selectedCandidates.length === 0) {
  setPipeline({
    message: '...',
    stage: 'error',
  });
  setIsExtracting...(false);
  return;
}
```

with:

```ts
const selectionGate = getStoryHubCandidateSelectionGate(pipeline, '...');

if (selectionGate.status === 'empty') {
  setPipeline(selectionGate.state);
  setIsExtracting...(false);
  return;
}

const selectedCandidates = selectionGate.items;
```

Apply this to characters, locations, groups, canon, storylines, and relations. Preserve each exact localized message.

- [x] **Step 3: Replace profile empty-selection gates**

For each `handleCreateSelected*Profiles`, replace:

```ts
const selectedProfiles = getStoryHubSelectedPipelineProfiles(pipeline);

if (selectedProfiles.length === 0) {
  setPipeline({
    message: '...',
    stage: 'error',
  });
  setIsExtracting...(false);
  return;
}
```

with:

```ts
const selectionGate = getStoryHubProfileSelectionGate(pipeline, '...');

if (selectionGate.status === 'empty') {
  setPipeline(selectionGate.state);
  setIsExtracting...(false);
  return;
}

const selectedProfiles = selectionGate.items;
```

Apply this to characters, locations, groups, canon, storylines, and relations. Preserve each exact localized message.

- [x] **Step 4: Replace extraction pipeline state literals**

Use the state factories for finding/error/selecting/expanding/review extraction pipeline states in
characters, locations, groups, canon, storylines, and relations. Keep readiness-audit state literals unchanged.

- [x] **Step 5: Verify old inline empty-selection patterns are gone**

Run: `rg "selected(Candidates|Profiles)\\.length === 0|stage: 'error'" src/features/story/StoryProjectHub.tsx`

Expected: no `selectedCandidates.length === 0` or `selectedProfiles.length === 0` matches remain. Other `stage: 'error'` matches may remain for non-selection failure handling.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-selection-gates.md`

- [x] **Step 1: Update docs**

Update the Story Hub hotspot line count after `npm run audit:story-files`.

Update the completed frontend split note so `story-project-hub-selection-model.ts` owns selection ids, selected
item derivation, empty-selection gate result construction, and pure extraction pipeline state factories while
`StoryProjectHub.tsx` still owns messages, setters, busy flags, dialog wiring, and orchestration.

- [x] **Step 2: Update KB**

Update KB entry `story-hub-selection-model-ownership` with `project_id="infinity-chat"` to mention
`getStoryHubCandidateSelectionGate`, `getStoryHubProfileSelectionGate`, and the state factory helpers.

- [x] **Step 3: Run verification**

Run:

```bash
npm test -- tests/app/story-project-hub-selection-model.test.ts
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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-selection-gates.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-selection-model.ts tests/app/story-project-hub-selection-model.test.ts
git commit -m "Extract Story hub pipeline state gates"
```

# Story Project Hub Selection Updater Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove repeated Story Hub extraction selection updater callback bodies from `StoryProjectHub.tsx` without moving handler ownership or async orchestration.

**Architecture:** Extend `story-project-hub-selection-model.ts` with a pure `createStoryHubExtractionSelectionUpdater` helper that returns a React-setter-compatible updater function. `StoryProjectHub.tsx` continues to own handler names, React setters, dialog callback wiring, busy flags, runner/persistence calls and map updates.

**Tech Stack:** React, TypeScript, Vitest, existing Story Hub selection model.

---

### Task 1: Pure Selection Updater

**Files:**

- Modify: `tests/app/story-project-hub-selection-model.test.ts`
- Modify: `src/features/story/story-project-hub-selection-model.ts`

- [x] **Step 1: Write the failing tests**

Add `createStoryHubExtractionSelectionUpdater` to the import list.

Add a test that proves it updates matching stages:

```ts
it('creates a reusable updater for matching extraction selection stages', () => {
  const selectingState: TestPipelineState = {
    candidates: [{ id: 'candidate-1' }, { id: 'candidate-2' }],
    selectedIds: ['candidate-1'],
    stage: 'selecting',
  };
  const reviewState: TestPipelineState = {
    profiles: [{ candidateId: 'profile-1' }, { candidateId: 'profile-2' }],
    selectedIds: ['profile-1', 'profile-2'],
    stage: 'review',
  };

  const selectCandidate = createStoryHubExtractionSelectionUpdater(
    'selecting',
    'candidate-2',
    true,
  );
  const deselectProfile = createStoryHubExtractionSelectionUpdater('review', 'profile-1', false);

  expect(selectCandidate(selectingState)).toEqual({
    ...selectingState,
    selectedIds: ['candidate-1', 'candidate-2'],
  });
  expect(deselectProfile(reviewState)).toEqual({
    ...reviewState,
    selectedIds: ['profile-2'],
  });
});
```

Add a test that proves it keeps null and non-matching stages unchanged:

```ts
it('keeps null and non-matching extraction selection stages unchanged through the updater', () => {
  const findingState: TestPipelineState = {
    message: 'Ищу кандидатов.',
    stage: 'finding',
  };
  const reviewState: TestPipelineState = {
    profiles: [{ candidateId: 'profile-1' }],
    selectedIds: ['profile-1'],
    stage: 'review',
  };
  const selectCandidate = createStoryHubExtractionSelectionUpdater(
    'selecting',
    'candidate-1',
    true,
  );

  expect(selectCandidate(null)).toBeNull();
  expect(selectCandidate(findingState)).toBe(findingState);
  expect(selectCandidate(reviewState)).toBe(reviewState);
});
```

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-selection-model.test.ts`

Expected: FAIL because `createStoryHubExtractionSelectionUpdater` is not exported yet.

- [x] **Step 3: Implement the helper**

In `story-project-hub-selection-model.ts`, add:

```ts
export function createStoryHubExtractionSelectionUpdater(
  expectedStage: StoryHubSelectionStage,
  id: string,
  selected: boolean,
): <TState extends StoryHubStageState | null>(current: TState) => TState {
  return <TState extends StoryHubStageState | null>(current: TState): TState =>
    updateStoryHubExtractionSelection(current, expectedStage, id, selected);
}
```

- [x] **Step 4: Run focused GREEN test**

Run: `npm test -- tests/app/story-project-hub-selection-model.test.ts`

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Replace the import**

Replace `updateStoryHubExtractionSelection` import with `createStoryHubExtractionSelectionUpdater`.

- [x] **Step 2: Replace repeated selection callback bodies**

For each candidate/profile selection handler, replace:

```ts
setCharacterExtractionPipeline((current) =>
  updateStoryHubExtractionSelection(current, 'selecting', candidateId, selected),
);
```

with:

```ts
setCharacterExtractionPipeline(
  createStoryHubExtractionSelectionUpdater('selecting', candidateId, selected),
);
```

Apply the same pattern for character, location, group, canon, storyline and relation candidate/profile handlers.

- [x] **Step 3: Verify direct update calls left the Hub**

Run:

```bash
rg "updateStoryHubExtractionSelection|\\(current\\) =>" src/features/story/StoryProjectHub.tsx
```

Expected: no `updateStoryHubExtractionSelection` matches remain. Other `(current) =>` matches may remain for unrelated state updates.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-selection-updater.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count.

Update the selection model split note so it also owns reusable React-setter-compatible extraction selection updater construction.

- [x] **Step 2: Update KB**

Update KB entry `story-hub-selection-model-ownership` with `project_id="infinity-chat"` to mention `createStoryHubExtractionSelectionUpdater`.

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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-selection-updater.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-selection-model.ts tests/app/story-project-hub-selection-model.test.ts
git commit -m "Extract Story hub selection updater"
```

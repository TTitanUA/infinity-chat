# Story Project Hub Extraction Profile Persistence Completion Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Centralize repeated Story Hub selected-profile persistence success/failure wiring while keeping persistence calls, map updates and busy-finally ownership in `StoryProjectHub.tsx`.

**Architecture:** Extend the React-free `story-project-hub-extraction-actions.ts` helper module with completion helpers that clear the caller-owned pipeline and apply success/error state. `StoryProjectHub.tsx` still owns `persistStoryHubLayerProfiles`, `persistStoryHubRelationProfiles`, `window.infinity.storyCodex`, `setMapLoadState`, localized messages and `finally` busy resets.

**Tech Stack:** TypeScript, Vitest, React setter-compatible structural functions.

---

### Task 1: Persistence Completion Helpers

**Files:**

- Modify: `tests/app/story-project-hub-extraction-actions.test.ts`
- Modify: `src/features/story/story-project-hub-extraction-actions.ts`

- [x] **Step 1: Write failing tests**

Update the actions import:

```ts
import {
  applyStoryHubExtractionCandidateFailure,
  applyStoryHubExtractionCandidateResult,
  applyStoryHubExtractionExpansionFailure,
  applyStoryHubExtractionExpansionResult,
  applyStoryHubExtractionProfilePersistenceFailure,
  applyStoryHubExtractionProfilePersistenceResult,
  createStoryHubExtractionCloseHandler,
  createStoryHubExtractionFindingHandler,
  createStoryHubExtractionProgressHandler,
  getStoryHubExtractionSelectedCandidates,
  getStoryHubExtractionSelectedProfiles,
  resolveStoryHubExtractionSelectionGate,
  startStoryHubExtractionExpansion,
  startStoryHubExtractionProfilePersistence,
} from '@features/story/story-project-hub-extraction-actions';
```

Append two tests:

```ts
it('applies selected profile persistence result as success status after clearing pipeline', () => {
  const calls: string[] = [];
  const setPipeline = vi.fn((value: null) => {
    calls.push(`pipeline:${String(value)}`);
  });
  const setActionStatus = vi.fn((value: unknown) => {
    calls.push(`status:${JSON.stringify(value)}`);
  });

  applyStoryHubExtractionProfilePersistenceResult(
    '2 карточки записаны в кодекс.',
    setPipeline,
    setActionStatus,
  );

  expect(setPipeline).toHaveBeenCalledWith(null);
  expect(setActionStatus).toHaveBeenCalledWith({
    message: '2 карточки записаны в кодекс.',
    tone: 'success',
  });
  expect(calls).toEqual([
    'pipeline:null',
    'status:{"message":"2 карточки записаны в кодекс.","tone":"success"}',
  ]);
});

it('applies selected profile persistence failure as an error pipeline state', () => {
  const setPipeline = vi.fn();

  applyStoryHubExtractionProfilePersistenceFailure(
    'Не удалось записать выбранные карточки в кодекс.',
    setPipeline,
  );

  expect(setPipeline).toHaveBeenCalledWith({
    message: 'Не удалось записать выбранные карточки в кодекс.',
    stage: 'error',
  });
});
```

- [x] **Step 2: Run focused RED test**

Run:

```bash
npm test -- tests/app/story-project-hub-extraction-actions.test.ts
```

Expected: FAIL because `applyStoryHubExtractionProfilePersistenceResult` and `applyStoryHubExtractionProfilePersistenceFailure` are not exported yet.

- [x] **Step 3: Implement helpers**

In `src/features/story/story-project-hub-extraction-actions.ts`, broaden the action tone type to include `success`, then add:

```ts
export function applyStoryHubExtractionProfilePersistenceResult(
  successMessage: string,
  setPipeline: StoryHubExtractionPipelineResetter,
  setActionStatus: StoryHubExtractionActionStatusSetter,
): void {
  setPipeline(null);
  setActionStatus({ message: successMessage, tone: 'success' });
}

export function applyStoryHubExtractionProfilePersistenceFailure<
  TProfile extends StoryHubExtractionProfile,
>(
  message: string,
  setPipeline: StoryHubExtractionReviewPipelineSetter<TProfile>,
): void {
  setPipeline(createStoryHubErrorPipelineState(message));
}
```

Do not clear busy state here; Hub keeps `finally` for persistence actions.

- [x] **Step 4: Run focused GREEN test**

Run:

```bash
npm test -- tests/app/story-project-hub-extraction-actions.test.ts
```

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Import helpers**

Add the two new helpers to the existing extraction actions import.

- [x] **Step 2: Replace persistence completion wiring**

For each non-relation create-selected handler, keep `persistStoryHubLayerProfiles` and `setMapLoadState` in place, then replace:

```ts
setCharacterExtractionPipeline(null);
setLayerActionStatus({
  message: result.successMessage,
  tone: 'success',
});
```

with:

```ts
applyStoryHubExtractionProfilePersistenceResult(
  result.successMessage,
  setCharacterExtractionPipeline,
  setLayerActionStatus,
);
```

Replace each catch body:

```ts
setCharacterExtractionPipeline(
  createStoryHubErrorPipelineState(characterExtractionConfig.persistFailureMessage),
);
```

with:

```ts
applyStoryHubExtractionProfilePersistenceFailure(
  characterExtractionConfig.persistFailureMessage,
  setCharacterExtractionPipeline,
);
```

Apply the same pattern to locations, groups, canon, storylines and relation. For relation, preserve the failure message `Не удалось записать выбранные связи в кодекс.` and use `setRelationActionStatus`.

- [x] **Step 3: Verify old completion snippets left the Hub**

Run:

```bash
rg -n -C 2 "applyStoryHubExtractionProfilePersistence(Result|Failure)|createStoryHubErrorPipelineState\\(|set(Character|Location|Group|Canon|Storyline|Relation)ExtractionPipeline\\(null\\)|tone: 'success'" src/features/story/StoryProjectHub.tsx
```

Expected: selected-profile persistence handlers use the new helpers; `createStoryHubErrorPipelineState` remains only for non-persistence flows such as initial finding state imports if still needed.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-extraction-profile-persistence-completion-actions.md`

- [x] **Step 1: Update docs**

Run:

```bash
npm run audit:story-files
```

Update the `StoryProjectHub.tsx` line count and the extraction actions ownership text to mention selected-profile persistence success/failure wiring. Keep docs explicit that persistence invocation, map updates and busy-finally remain in Hub.

- [x] **Step 2: Update KB**

Update KB entry `story-hub-extraction-actions-ownership` with `project_id="infinity-chat"` to mention the two new helpers.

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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-extraction-profile-persistence-completion-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-actions.ts tests/app/story-project-hub-extraction-actions.test.ts
git commit -m "Extract Story hub extraction profile persistence completion actions"
```

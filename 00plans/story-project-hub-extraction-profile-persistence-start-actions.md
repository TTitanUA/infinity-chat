# Story Project Hub Extraction Profile Persistence Start Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Centralize repeated Story Hub selected-profile persistence start wiring while keeping persistence calls and map updates in `StoryProjectHub.tsx`.

**Architecture:** Extend the React-free `story-project-hub-extraction-actions.ts` helper module with a profile-persistence start helper that reuses the existing selected-profile gate and sets the busy flag only after profiles are ready. `StoryProjectHub.tsx` still owns review-stage guards, persistence invocation, `window.infinity.storyCodex`, map updates, success statuses and failure pipeline messages.

**Tech Stack:** TypeScript, Vitest, React state setters used structurally without importing React.

---

### Task 1: Profile Persistence Start Helper

**Files:**

- Modify: `tests/app/story-project-hub-extraction-actions.test.ts`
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
  startStoryHubExtractionProfilePersistence,
} from '@features/story/story-project-hub-extraction-actions';
```

Append two tests:

```ts
it('starts selected profile persistence after selected profiles are ready', () => {
  const calls: string[] = [];
  const profiles = [
    { candidateId: 'profile-1', label: 'Анна' },
    { candidateId: 'profile-2', label: 'Борис' },
  ];
  const setPipeline = vi.fn();
  const setIsBusy = vi.fn((value: boolean) => {
    calls.push(`busy:${String(value)}`);
  });

  const result = startStoryHubExtractionProfilePersistence(
    {
      profiles,
      selectedIds: ['profile-2'],
    },
    'Выберите хотя бы одну карточку.',
    setPipeline,
    setIsBusy,
  );

  expect(result).toEqual([{ candidateId: 'profile-2', label: 'Борис' }]);
  expect(setPipeline).not.toHaveBeenCalled();
  expect(setIsBusy).toHaveBeenCalledWith(true);
  expect(calls).toEqual(['busy:true']);
});

it('does not start selected profile persistence when no profile is selected', () => {
  const calls: string[] = [];
  const setPipeline = vi.fn((value: unknown) => {
    calls.push(`pipeline:${JSON.stringify(value)}`);
  });
  const setIsBusy = vi.fn((value: boolean) => {
    calls.push(`busy:${String(value)}`);
  });

  const result = startStoryHubExtractionProfilePersistence(
    {
      profiles: [{ candidateId: 'profile-1', label: 'Анна' }],
      selectedIds: [],
    },
    'Выберите хотя бы одну карточку.',
    setPipeline,
    setIsBusy,
  );

  expect(result).toBeNull();
  expect(setPipeline).toHaveBeenCalledWith({
    message: 'Выберите хотя бы одну карточку.',
    stage: 'error',
  });
  expect(calls).toEqual([
    'pipeline:{"message":"Выберите хотя бы одну карточку.","stage":"error"}',
    'busy:false',
  ]);
});
```

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: FAIL because `startStoryHubExtractionProfilePersistence` is not exported yet.

- [x] **Step 3: Implement the helper**

Add the busy starter type and helper to `src/features/story/story-project-hub-extraction-actions.ts`:

```ts
export function startStoryHubExtractionProfilePersistence<
  TProfile extends { readonly candidateId: string },
>(
  state: StoryHubExtractionProfileSelectionState<TProfile>,
  emptyMessage: string,
  setPipeline: StoryHubExtractionPipelineStateSetter<TProfile>,
  setIsBusy: StoryHubExtractionBusyResetter | StoryHubExtractionBusyStarter,
): readonly TProfile[] | null {
  const selectedProfiles = getStoryHubExtractionSelectedProfiles(
    state,
    emptyMessage,
    setPipeline,
    setIsBusy as StoryHubExtractionBusyResetter,
  );

  if (selectedProfiles === null) {
    return null;
  }

  setIsBusy(true);
  return selectedProfiles;
}
```

Keep the helper UI/window-free and do not import persistence modules.

- [x] **Step 4: Run focused GREEN test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Import helper**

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
  startStoryHubExtractionProfilePersistence,
} from './story-project-hub-extraction-actions';
```

- [x] **Step 2: Replace selected-profile persistence start blocks**

For each create-selected handler, replace:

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

setIsExtractingCharacters(true);
```

with:

```ts
const selectedProfiles = startStoryHubExtractionProfilePersistence(
  characterExtractionPipeline,
  'Выберите хотя бы одну карточку.',
  setCharacterExtractionPipeline,
  setIsExtractingCharacters,
);

if (selectedProfiles === null) {
  return;
}
```

Apply the same pattern to location, group, canon, storyline and relation. Keep each existing empty-selection message unchanged.

- [x] **Step 3: Verify old start blocks left the Hub**

Run:

```bash
rg -n -C 2 "getStoryHubExtractionSelectedProfiles\\(|startStoryHubExtractionProfilePersistence\\(|setIsExtracting(Characters|Locations|Groups|Canon|Storylines|Relations)\\(true\\)" src/features/story/StoryProjectHub.tsx
```

Expected: six `startStoryHubExtractionProfilePersistence` matches and no `getStoryHubExtractionSelectedProfiles(` matches in `StoryProjectHub.tsx`; remaining `setIsExtracting*(true)` calls should be candidate-discovery starts, expansion starts via helper and readiness/audit code, not selected-profile persistence starts.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-extraction-profile-persistence-start-actions.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count.

Update the completed frontend split note for `story-project-hub-extraction-actions.ts` so it says the module owns selected-profile persistence start gating and busy start, while Hub still owns persistence invocation, map updates, success statuses and failure messages.

Update `00plans/domain-architecture-test-scope-foundation.md` by appending the twenty-eighth frontend slice status and audited `StoryProjectHub.tsx` line count.

- [x] **Step 2: Update KB**

Update the `story-hub-extraction-actions-ownership` KB entry with `project_id="infinity-chat"` to mention `startStoryHubExtractionProfilePersistence`.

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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-extraction-profile-persistence-start-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-actions.ts tests/app/story-project-hub-extraction-actions.test.ts
git commit -m "Extract Story hub extraction profile persistence start actions"
```

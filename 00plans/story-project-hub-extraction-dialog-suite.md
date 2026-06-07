# Story Project Hub Extraction Dialog Suite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the repeated Story Hub extraction dialog render block out of `StoryProjectHub.tsx` into the existing Story Hub UI slice.

**Architecture:** Add a `StoryProjectHubExtractionDialogs` aggregate component to `story-project-hub-extraction-dialogs.tsx`. The component only renders existing `CharacterExtractionDialog` / `ExtractionDialog` instances from caller-provided state, busy flags and callbacks. `StoryProjectHub.tsx` continues to own all extraction state, close/continue/create handlers, busy flags, runner/persistence calls, map updates and localized callback behavior.

**Tech Stack:** React, TypeScript, Vitest, Testing Library, existing Story Hub UI barrel.

---

### Task 1: Aggregate Dialog Component

**Files:**

- Modify: `tests/app/story-project-hub-ui.test.tsx`
- Create: `src/features/story/story-project-hub-extraction-dialog-model.ts`
- Modify: `src/features/story/story-project-hub-extraction-dialogs.tsx`
- Modify: `src/features/story/story-project-hub-ui.ts`

- [x] **Step 1: Write the failing UI test**

Add `StoryProjectHubExtractionDialogs` to the import list in `tests/app/story-project-hub-ui.test.tsx`.

Add a test:

```tsx
it('renders extraction dialog suite and forwards generic dialog actions', () => {
  const onClose = vi.fn();
  const onContinue = vi.fn();
  const onCreateSelected = vi.fn();
  const onCandidateSelectionChange = vi.fn();
  const onProfileSelectionChange = vi.fn();

  render(
    <StoryProjectHubExtractionDialogs
      canon={{
        isBusy: false,
        onCandidateSelectionChange: () => undefined,
        onClose: () => undefined,
        onContinue: () => undefined,
        onCreateSelected: () => undefined,
        onProfileSelectionChange: () => undefined,
        state: null,
      }}
      character={{
        isBusy: false,
        onCandidateSelectionChange: () => undefined,
        onClose: () => undefined,
        onContinue: () => undefined,
        onCreateSelected: () => undefined,
        onProfileSelectionChange: () => undefined,
        state: null,
      }}
      group={{
        isBusy: false,
        onCandidateSelectionChange: () => undefined,
        onClose: () => undefined,
        onContinue: () => undefined,
        onCreateSelected: () => undefined,
        onProfileSelectionChange: () => undefined,
        state: null,
      }}
      location={{
        isBusy: false,
        onCandidateSelectionChange,
        onClose,
        onContinue,
        onCreateSelected,
        onProfileSelectionChange,
        state: {
          candidates: [
            {
              evidence: 'Черновик описывает дом.',
              id: 'candidate-house',
              label: 'Дом',
              name: 'Дом',
            },
          ],
          selectedIds: ['candidate-house'],
          stage: 'selecting',
        },
      }}
      relation={{
        isBusy: false,
        onCandidateSelectionChange: () => undefined,
        onClose: () => undefined,
        onContinue: () => undefined,
        onCreateSelected: () => undefined,
        onProfileSelectionChange: () => undefined,
        state: null,
      }}
      storyline={{
        isBusy: false,
        onCandidateSelectionChange: () => undefined,
        onClose: () => undefined,
        onContinue: () => undefined,
        onCreateSelected: () => undefined,
        onProfileSelectionChange: () => undefined,
        state: null,
      }}
    />,
  );

  expect(screen.getByRole('dialog', { name: 'Создание локаций из черновика' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('checkbox', { name: 'Добавить Дом' }));
  fireEvent.click(screen.getByRole('button', { name: 'Продолжить с выбранными' }));
  fireEvent.click(screen.getAllByRole('button', { name: 'Закрыть' })[0]);

  expect(onCandidateSelectionChange).toHaveBeenCalledWith('candidate-house', false);
  expect(onContinue).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onCreateSelected).not.toHaveBeenCalled();
  expect(onProfileSelectionChange).not.toHaveBeenCalled();
});
```

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-ui.test.tsx`

Expected: FAIL because `StoryProjectHubExtractionDialogs` is not exported yet.

- [x] **Step 3: Implement the aggregate component**

In `story-project-hub-extraction-dialogs.tsx`, add:

```tsx
type ExtractionDialogBinding<TState> = {
  readonly isBusy: boolean;
  readonly onCandidateSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly onClose: () => void;
  readonly onContinue: () => void;
  readonly onCreateSelected: () => void;
  readonly onProfileSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly state: TState | null;
};

type GenericExtractionDialogBinding = ExtractionDialogBinding<CharacterExtractionPipelineState> & {
  readonly entityNoun: string;
  readonly entityProfileNoun: string;
  readonly title: string;
  readonly titleId: string;
};
```

Add `getStoryHubExtractionDialogCopy` to `story-project-hub-extraction-dialog-model.ts` so
`story-project-hub-extraction-dialogs.tsx` can keep React-refresh-compatible component exports only.

Add `StoryProjectHubExtractionDialogs` that renders:

- `CharacterExtractionDialog` when `character.state` is non-null;
- `ExtractionDialog` for location, group, canon, storyline and relation when each state is non-null;
- nothing for null states.

Export it from `story-project-hub-ui.ts`.

- [x] **Step 4: Run focused GREEN test**

Run: `npm test -- tests/app/story-project-hub-ui.test.tsx`

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Replace direct dialog imports**

Remove `CharacterExtractionDialog` and `ExtractionDialog` from the UI import list. Add `StoryProjectHubExtractionDialogs`.

- [x] **Step 2: Replace the repeated dialog JSX block**

Replace the six direct conditional dialog render blocks with:

```tsx
<StoryProjectHubExtractionDialogs
  canon={{ ... }}
  character={{ ... }}
  group={{ ... }}
  location={{ ... }}
  relation={{ ... }}
  storyline={{ ... }}
/>
```

Each binding must pass the same `state`, `isBusy`, selection handlers, close handler, continue handler and create-selected handler used before. Preserve the existing `void handle...()` wrappers for async callbacks.

- [x] **Step 3: Verify direct dialog render references left the Hub**

Run:

```bash
rg "CharacterExtractionDialog|<ExtractionDialog" src/features/story/StoryProjectHub.tsx
```

Expected: no matches in `StoryProjectHub.tsx`.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-extraction-dialog-suite.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count.

Add a completed frontend split note: extraction dialog suite rendering now lives in `story-project-hub-extraction-dialogs.tsx`; Hub still owns state, callbacks and orchestration.

- [x] **Step 2: Update KB**

Update the existing `story-hub-ui-slice-ownership` KB entry with `project_id="infinity-chat"` to mention `StoryProjectHubExtractionDialogs`.

- [x] **Step 3: Run verification**

Run:

```bash
npm test -- tests/app/story-project-hub-ui.test.tsx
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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-extraction-dialog-suite.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-dialog-model.ts src/features/story/story-project-hub-extraction-dialogs.tsx src/features/story/story-project-hub-ui.ts tests/app/story-project-hub-ui.test.tsx
git commit -m "Extract Story hub extraction dialog suite"
```

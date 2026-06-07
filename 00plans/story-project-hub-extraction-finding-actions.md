# Story Project Hub Extraction Finding Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Centralize repeated Story Hub extraction finding-message callback wiring while keeping candidate discovery orchestration in `StoryProjectHub.tsx`.

**Architecture:** Extend the React-free `story-project-hub-extraction-actions.ts` module with a finding handler factory that turns runner finding messages into the existing pure `createStoryHubFindingPipelineState` result. `StoryProjectHub.tsx` still owns initial finding state, async candidate runner calls, source entity selection, empty/candidate result handling, failure statuses, persistence and map updates.

**Tech Stack:** TypeScript, Vitest, React state setters used structurally without importing React.

---

### Task 1: Finding Handler Helper

**Files:**

- Modify: `tests/app/story-project-hub-extraction-actions.test.ts`
- Modify: `src/features/story/story-project-hub-extraction-actions.ts`

- [x] **Step 1: Write failing tests**

Update the import in `tests/app/story-project-hub-extraction-actions.test.ts`:

```ts
import {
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

Append two tests:

```ts
it('creates a finding handler that applies finding pipeline state', () => {
  const setPipeline = vi.fn();

  const handleFinding = createStoryHubExtractionFindingHandler(setPipeline);

  handleFinding('Проверяю найденных кандидатов.');

  expect(setPipeline).toHaveBeenCalledWith({
    message: 'Проверяю найденных кандидатов.',
    stage: 'finding',
  });
});

it('reuses the finding handler for later finding messages', () => {
  const setPipeline = vi.fn();

  const handleFinding = createStoryHubExtractionFindingHandler(setPipeline);

  handleFinding('Черновой поиск.');
  handleFinding('Валидация результата.');

  expect(setPipeline).toHaveBeenCalledTimes(2);
  expect(setPipeline).toHaveBeenLastCalledWith({
    message: 'Валидация результата.',
    stage: 'finding',
  });
});
```

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: FAIL because `createStoryHubExtractionFindingHandler` is not exported yet.

- [x] **Step 3: Implement the helper**

Update `src/features/story/story-project-hub-extraction-actions.ts` imports:

```ts
import {
  createStoryHubErrorPipelineState,
  createStoryHubExpandingPipelineState,
  createStoryHubFindingPipelineState,
  createStoryHubReviewPipelineState,
  getStoryHubCandidateSelectionGate,
  getStoryHubProfileSelectionGate,
  type StoryHubExpandingPipelineState,
  type StoryHubReviewPipelineState,
  type StoryHubSelectionGate,
} from './story-project-hub-selection-model';
```

Add the setter type and helper:

```ts
type StoryHubExtractionFindingPipelineSetter = (
  state: ReturnType<typeof createStoryHubFindingPipelineState>,
) => void;

export function createStoryHubExtractionFindingHandler(
  setPipeline: StoryHubExtractionFindingPipelineSetter,
): (message: string) => void {
  return (message): void => {
    setPipeline(createStoryHubFindingPipelineState(message));
  };
}
```

Keep the helper UI/window-free and do not import runner modules.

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

- [x] **Step 2: Replace repeated finding callbacks**

For non-relation candidate discovery handlers, replace:

```ts
onValidationFindingMessage: (message) =>
  setCharacterExtractionPipeline(createStoryHubFindingPipelineState(message)),
```

with:

```ts
onValidationFindingMessage: createStoryHubExtractionFindingHandler(
  setCharacterExtractionPipeline,
),
```

Apply the same pattern to location, group, canon and storyline candidate discovery. For relation candidate discovery, replace:

```ts
onFindingMessage: (message) => {
  setRelationExtractionPipeline(createStoryHubFindingPipelineState(message));
},
```

with:

```ts
onFindingMessage: createStoryHubExtractionFindingHandler(setRelationExtractionPipeline),
```

Do not change initial finding state or candidate result/catch handling in this slice.

- [x] **Step 3: Verify finding callbacks left the Hub**

Run:

```bash
rg -n -C 2 "onValidationFindingMessage: \\(message\\)|onFindingMessage: \\(message\\)|createStoryHubExtractionFindingHandler" src/features/story/StoryProjectHub.tsx
```

Expected: six `createStoryHubExtractionFindingHandler` matches and no inline finding callbacks.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-extraction-finding-actions.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count.

Update the completed frontend split note for `story-project-hub-extraction-actions.ts` so it says the module owns close handler construction, selected-profile/candidate gates, finding callback wiring, expansion-start/progress/result/failure pipeline wiring, while Hub still owns async runner invocation, initial finding state, candidate result handling, persistence, map updates and action statuses.

Update `00plans/domain-architecture-test-scope-foundation.md` by appending the twenty-sixth frontend slice status and audited `StoryProjectHub.tsx` line count.

- [x] **Step 2: Update KB**

Update the `story-hub-extraction-actions-ownership` KB entry with `project_id="infinity-chat"` to mention `createStoryHubExtractionFindingHandler`.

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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-extraction-finding-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-actions.ts tests/app/story-project-hub-extraction-actions.test.ts
git commit -m "Extract Story hub extraction finding actions"
```

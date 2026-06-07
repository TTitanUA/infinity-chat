# Story Project Hub Layer Candidate Discovery Start Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Centralize repeated non-relation Story Hub candidate-discovery start wiring.

**Architecture:** Extend `story-project-hub-extraction-actions.ts` with a React-free helper that owns draft-empty warning and busy/finding pipeline start transitions. `StoryProjectHub.tsx` still owns async handlers, runner invocation, source entity selection, assistant settings/session loading, relation preflight and all IPC calls.

**Tech Stack:** TypeScript, Vitest, React setter-compatible structural functions.

---

### Task 1: Candidate Discovery Start Helper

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
  startStoryHubExtractionCandidateDiscovery,
  startStoryHubExtractionExpansion,
  startStoryHubExtractionProfilePersistence,
} from '@features/story/story-project-hub-extraction-actions';
```

Append tests:

```ts
it('does not start candidate discovery when the draft is empty', () => {
  const setPipeline = vi.fn();
  const setIsBusy = vi.fn();
  const setActionStatus = vi.fn();

  const result = startStoryHubExtractionCandidateDiscovery({
    draftMarkdown: '   \n  ',
    emptyDraftMessage: 'Сначала заполните черновик истории.',
    findingMessage: 'Ищу персонажей.',
    setActionStatus,
    setIsBusy,
    setPipeline,
  });

  expect(result).toBe(false);
  expect(setActionStatus).toHaveBeenCalledWith({
    message: 'Сначала заполните черновик истории.',
    tone: 'warning',
  });
  expect(setIsBusy).not.toHaveBeenCalled();
  expect(setPipeline).not.toHaveBeenCalled();
});

it('starts candidate discovery after clearing action status and applying finding state', () => {
  const calls: string[] = [];
  const setPipeline = vi.fn((value: unknown) => {
    calls.push(`pipeline:${JSON.stringify(value)}`);
  });
  const setIsBusy = vi.fn((value: true) => {
    calls.push(`busy:${String(value)}`);
  });
  const setActionStatus = vi.fn((value: unknown) => {
    calls.push(`status:${JSON.stringify(value)}`);
  });

  const result = startStoryHubExtractionCandidateDiscovery({
    draftMarkdown: 'Ника приезжает в дом у маяка.',
    emptyDraftMessage: 'Сначала заполните черновик истории.',
    findingMessage: 'Ищу персонажей.',
    setActionStatus,
    setIsBusy,
    setPipeline,
  });

  expect(result).toBe(true);
  expect(setIsBusy).toHaveBeenCalledWith(true);
  expect(setActionStatus).toHaveBeenCalledWith(null);
  expect(setPipeline).toHaveBeenCalledWith({
    message: 'Ищу персонажей.',
    stage: 'finding',
  });
  expect(calls).toEqual([
    'busy:true',
    'status:null',
    'pipeline:{"message":"Ищу персонажей.","stage":"finding"}',
  ]);
});
```

- [x] **Step 2: Run focused RED test**

Run:

```bash
npm test -- tests/app/story-project-hub-extraction-actions.test.ts
```

Expected: FAIL because `startStoryHubExtractionCandidateDiscovery` is not exported yet.

- [x] **Step 3: Implement helper**

Add a nullable action status setter type and helper:

```ts
type StoryHubExtractionNullableActionStatusSetter = (
  status: StoryHubExtractionActionStatus | null,
) => void;
type StoryHubExtractionCandidateDiscoveryStartInput = {
  readonly draftMarkdown: string;
  readonly emptyDraftMessage: string;
  readonly findingMessage: string;
  readonly setActionStatus: StoryHubExtractionNullableActionStatusSetter;
  readonly setIsBusy: StoryHubExtractionBusyStarter;
  readonly setPipeline: StoryHubExtractionFindingPipelineSetter;
};

export function startStoryHubExtractionCandidateDiscovery({
  draftMarkdown,
  emptyDraftMessage,
  findingMessage,
  setActionStatus,
  setIsBusy,
  setPipeline,
}: StoryHubExtractionCandidateDiscoveryStartInput): boolean {
  if (draftMarkdown.trim().length === 0) {
    setActionStatus({ message: emptyDraftMessage, tone: 'warning' });
    return false;
  }

  setIsBusy(true);
  setActionStatus(null);
  setPipeline(createStoryHubFindingPipelineState(findingMessage));
  return true;
}
```

- [x] **Step 4: Run focused GREEN test**

Run:

```bash
npm test -- tests/app/story-project-hub-extraction-actions.test.ts
```

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Import helper**

Add `startStoryHubExtractionCandidateDiscovery` to the existing extraction actions import.

- [x] **Step 2: Replace five non-relation start blocks**

For each `handleCreate*FromDraft` handler for characters, locations, groups, canon and storylines, replace:

```ts
if (storySetup.draftMarkdown.trim().length === 0) {
  setLayerActionStatus({
    message: 'Сначала заполните черновик истории.',
    tone: 'warning',
  });
  return;
}

setIsExtractingCharacters(true);
setLayerActionStatus(null);
setCharacterExtractionPipeline(
  createStoryHubFindingPipelineState(characterExtractionConfig.findingMessage),
);
```

with:

```ts
if (
  !startStoryHubExtractionCandidateDiscovery({
    draftMarkdown: storySetup.draftMarkdown,
    emptyDraftMessage: 'Сначала заполните черновик истории.',
    findingMessage: characterExtractionConfig.findingMessage,
    setActionStatus: setLayerActionStatus,
    setIsBusy: setIsExtractingCharacters,
    setPipeline: setCharacterExtractionPipeline,
  })
) {
  return;
}
```

Use the corresponding config, busy setter and pipeline setter for locations, groups, canon and storylines.
Do not change `handleCreateRelationsFromDraft` in this stage because it has extra relation preflight.

- [x] **Step 3: Verify scope**

Run:

```bash
rg -n -C 2 "startStoryHubExtractionCandidateDiscovery|createStoryHubFindingPipelineState|storySetup\\.draftMarkdown\\.trim\\(\\)\\.length === 0" src/features/story/StoryProjectHub.tsx
```

Expected: five non-relation helper calls; `createStoryHubFindingPipelineState` and the direct draft-empty guard remain only for relation extraction and unrelated flows.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-layer-candidate-discovery-start-actions.md`

- [x] **Step 1: Update docs**

Run:

```bash
npm run audit:story-files
```

Update the `StoryProjectHub.tsx` line count and extraction actions ownership text to mention candidate-discovery draft guard/start transitions.

- [x] **Step 2: Update KB**

Update `story-hub-extraction-actions-ownership` with `project_id="infinity-chat"` to mention `startStoryHubExtractionCandidateDiscovery`.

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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-layer-candidate-discovery-start-actions.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-actions.ts tests/app/story-project-hub-extraction-actions.test.ts
git commit -m "Extract Story hub layer candidate discovery start actions"
```

# Story Project Hub Extraction Close Handler Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Centralize repeated Story Hub extraction dialog close/reset behavior while keeping extraction lifecycle ownership in `StoryProjectHub.tsx`.

**Architecture:** Add a React-free `story-project-hub-extraction-actions.ts` helper that builds close handlers from caller-owned setter functions. `StoryProjectHub.tsx` will pass the existing pipeline setters and busy setters into this helper when wiring `StoryProjectHubExtractionDialogs`; async continue/create handlers, runner/persistence calls, map updates and localized errors remain in the Hub.

**Tech Stack:** TypeScript, Vitest, React state setters used structurally without importing React.

---

### Task 1: Close Handler Helper

**Files:**

- Create: `tests/app/story-project-hub-extraction-actions.test.ts`
- Create: `src/features/story/story-project-hub-extraction-actions.ts`

- [x] **Step 1: Write the failing test**

Create `tests/app/story-project-hub-extraction-actions.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createStoryHubExtractionCloseHandler } from '@features/story/story-project-hub-extraction-actions';

describe('story-project-hub-extraction-actions', () => {
  it('creates a close handler that clears pipeline state before clearing busy state', () => {
    const calls: string[] = [];
    const setPipeline = vi.fn((value: null) => {
      calls.push(`pipeline:${String(value)}`);
    });
    const setIsBusy = vi.fn((value: false) => {
      calls.push(`busy:${String(value)}`);
    });

    const close = createStoryHubExtractionCloseHandler(setPipeline, setIsBusy);

    close();

    expect(setPipeline).toHaveBeenCalledWith(null);
    expect(setIsBusy).toHaveBeenCalledWith(false);
    expect(calls).toEqual(['pipeline:null', 'busy:false']);
  });
});
```

- [x] **Step 2: Run focused RED test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: FAIL because `story-project-hub-extraction-actions.ts` does not exist yet.

- [x] **Step 3: Implement the helper**

Create `src/features/story/story-project-hub-extraction-actions.ts`:

```ts
type StoryHubExtractionPipelineResetter = (state: null) => void;
type StoryHubExtractionBusyResetter = (isBusy: false) => void;

export function createStoryHubExtractionCloseHandler(
  setPipeline: StoryHubExtractionPipelineResetter,
  setIsBusy: StoryHubExtractionBusyResetter,
): () => void {
  return (): void => {
    setPipeline(null);
    setIsBusy(false);
  };
}
```

- [x] **Step 4: Run focused GREEN test**

Run: `npm test -- tests/app/story-project-hub-extraction-actions.test.ts`

Expected: PASS.

### Task 2: Hub Wiring

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Import the helper**

Add:

```ts
import { createStoryHubExtractionCloseHandler } from './story-project-hub-extraction-actions';
```

- [x] **Step 2: Replace extraction close handlers**

Remove the six `handle*ExtractionClose` functions that only call `set*ExtractionPipeline(null)` and `setIsExtracting*(false)`.

In `StoryProjectHubExtractionDialogs` bindings, replace:

```tsx
onClose: handleCanonExtractionClose,
```

with:

```tsx
onClose: createStoryHubExtractionCloseHandler(setCanonExtractionPipeline, setIsExtractingCanon),
```

Apply to character, location, group, canon, storyline and relation pipelines.

- [x] **Step 3: Verify old close handler functions left the Hub**

Run:

```bash
rg "handle.*ExtractionClose|set.*ExtractionPipeline\\(null\\);" src/features/story/StoryProjectHub.tsx
```

Expected: no matches for removed close handlers. Other `set*ExtractionPipeline(null)` matches may remain in successful create/persist flows and should not be changed.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-project-hub-extraction-close-handler.md`

- [x] **Step 1: Update docs**

Run `npm run audit:story-files` and update the `StoryProjectHub.tsx` line count.

Add a completed frontend split note that `story-project-hub-extraction-actions.ts` owns React-free close handler construction for extraction dialogs while Hub owns setters and lifecycle callbacks.

- [x] **Step 2: Update KB**

Update a relevant KB entry with `project_id="infinity-chat"` to mention `story-project-hub-extraction-actions.ts`.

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
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-extraction-close-handler.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-extraction-actions.ts tests/app/story-project-hub-extraction-actions.test.ts
git commit -m "Extract Story hub extraction close handler"
```

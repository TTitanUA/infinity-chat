# Story Codex Drawer Dialogs Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story Codex draft dialog presentation out of `StoryCodexDrawer.tsx`.

**Architecture:** Keep `StoryCodexDrawer.tsx` responsible for React Query data loading, mutation wiring,
draft state and save-input orchestration. Add a Story-only dialog UI module that renders entity/event/relation
draft forms from prepared drafts and callbacks without touching `window.infinity`.

**Tech Stack:** React, TypeScript, Testing Library, Vitest, Story frontend domain modules.

---

## Task 1: Story Codex Drawer Dialogs

**Files:**

- Create: `src/features/story/story-codex-drawer-dialogs.tsx`
- Create: `tests/app/story-codex-drawer-dialogs.test.tsx`
- Modify: `src/features/story/StoryCodexDrawer.tsx`
- Modify: `scripts/story-test-suite.mjs`
- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing dialog UI test**

Create `tests/app/story-codex-drawer-dialogs.test.tsx` and import the future module:

```ts
import {
  EntityDraftDialog,
  EventDraftDialog,
  RelationDraftDialog,
} from '@features/story/story-codex-drawer-dialogs';
```

Cover:

- entity dialog emits label/summary/visibility changes, disables save for empty labels and submits non-empty
  drafts;
- event dialog emits summary/status/entity-link changes and submits through the existing form footer;
- relation dialog emits source/target/type/strength/visibility changes and submits non-empty drafts.

- [x] **Step 2: Verify RED**

Run:

```text
npm test -- tests/app/story-codex-drawer-dialogs.test.tsx
```

Expected: fail because `@features/story/story-codex-drawer-dialogs` does not exist yet.

- [x] **Step 3: Extract dialog UI**

Create `src/features/story/story-codex-drawer-dialogs.tsx` and move these presentational functions from
`StoryCodexDrawer.tsx`:

- `EntityDraftDialog`;
- `EventDraftDialog`;
- `EventLinksField`;
- `RelationDraftDialog`;
- `EntitySelect`;
- `VisibilityField`;
- `SaveFooter`;
- `CodexModal`.

Keep in `StoryCodexDrawer.tsx`:

- React Query `useQuery` / `useMutation`;
- draft state setters;
- save-input builders;
- mutation calls and cache invalidation;
- list rendering for now.

- [x] **Step 4: Include focused test in Story app suite**

Add `tests/app/story-codex-drawer-dialogs.test.tsx` to `scripts/story-test-suite.mjs` near
`story-codex-drawer.test.tsx` and add the packaging expectation.

- [x] **Step 5: Verify GREEN and Story gates**

Run:

```text
npm test -- tests/app/story-codex-drawer-dialogs.test.tsx
npm test -- tests/app/story-codex-drawer.test.tsx tests/app/story-codex-drawer-model.test.ts
npm test -- tests/main/packaging/story-dev-workflow-scripts.test.ts
npm run test:story:ui
npm run test:story
npm run audit:story-files
npm run typecheck
npm run lint
npm run build
git diff --check
```

- [x] **Step 6: Document and persist the ownership boundary**

Add the completed split to `00docs/domain-architecture-and-test-scope.md` and append the next numbered split
to `00plans/domain-architecture-test-scope-foundation.md`. Save a KB responsibility entry for
`story-codex-drawer-dialogs.tsx` after verification.

- [x] **Step 7: Commit**

Stage the touched files and commit:

```text
git add 00plans/story-codex-drawer-dialogs-slice.md 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md scripts/story-test-suite.mjs tests/main/packaging/story-dev-workflow-scripts.test.ts src/features/story/StoryCodexDrawer.tsx src/features/story/story-codex-drawer-dialogs.tsx tests/app/story-codex-drawer-dialogs.test.tsx
git commit -m "Extract Story codex drawer dialogs"
```

# Story Scene Screen Content Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story scene screen content rendering out of `StorySceneScreen.tsx`.

**Architecture:** Keep `StorySceneScreen.tsx` responsible for loading data, React state, overlay lifecycle,
save/start/delete actions and all `window.infinity` orchestration. Add a Story-only presentational content
module that renders load-state messages, the already-started scene state, editable scene form and sidebar from
prepared props and callbacks.

**Tech Stack:** React, TypeScript, Testing Library, Vitest, Story frontend domain modules.

---

## Task 1: Story Scene Screen Content

**Files:**

- Create: `src/features/story/story-scene-screen-content.tsx`
- Create: `tests/app/story-scene-screen-content.test.tsx`
- Modify: `src/features/story/StorySceneScreen.tsx`
- Modify: `scripts/story-test-suite.mjs`
- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing content UI test**

Create `tests/app/story-scene-screen-content.test.tsx` and import the future module:

```ts
import { StorySceneScreenContent } from '@features/story/story-scene-screen-content';
```

Cover:

- load-state messages for loading/template-required/not-found/error;
- already-started scene state with summary and open-scene callback;
- editable form rendering with proposal preview, inline proposal action, reference checklist, role controls,
  actor controller controls and form submit callback.

- [x] **Step 2: Verify RED**

Run:

```text
npm test -- tests/app/story-scene-screen-content.test.tsx
```

Expected: fail because `@features/story/story-scene-screen-content` does not exist yet.

- [x] **Step 3: Extract content rendering**

Create `src/features/story/story-scene-screen-content.tsx` and move the body of `renderContent()` from
`StorySceneScreen.tsx` into `StorySceneScreenContent`.

The new module owns presentation for:

- loading/template-required/not-found/error content messages;
- the non-editable "scene already started" block;
- editable scene form fields;
- editable sidebar;
- inline proposal rendering via `SceneInlineProposal`.

Keep in `StorySceneScreen.tsx`:

- `window.infinity` calls;
- load/save/start/delete handlers;
- assistant overlay;
- proposal state updates;
- generic form patching and validation-error clearing.

- [x] **Step 4: Include focused test in Story app suite**

Add `tests/app/story-scene-screen-content.test.tsx` to `scripts/story-test-suite.mjs` near
`story-scene-screen-ui.test.tsx` and add the packaging expectation.

- [x] **Step 5: Verify GREEN and Story gates**

Run:

```text
npm test -- tests/app/story-scene-screen-content.test.tsx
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
`story-scene-screen-content.tsx` after verification.

- [x] **Step 7: Commit**

Stage the touched files and commit:

```text
git add 00plans/story-scene-screen-content-slice.md 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md scripts/story-test-suite.mjs tests/main/packaging/story-dev-workflow-scripts.test.ts src/features/story/StorySceneScreen.tsx src/features/story/story-scene-screen-content.tsx tests/app/story-scene-screen-content.test.tsx
git commit -m "Extract Story scene screen content"
```

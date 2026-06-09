# Story Scene Screen Header UI Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move the Story Scene screen header/action presentation out of `StorySceneScreen.tsx` so the screen
drops below the warning threshold without changing behavior.

**Architecture:** Keep `StorySceneScreen.tsx` responsible for project/session loading, React state/effects,
assistant overlay lifecycle, delete/save/start orchestration through `window.infinity`, proposal transitions
and assistant drawer wiring. Extend the existing window-free `story-scene-screen-ui.tsx` module with a
`StorySceneScreenHeader` component that owns the header title block, back/assistant/delete controls, save
status chips, save button and start button. If that does not drop the screen below the warning threshold,
move tiny reusable screen helpers into model/action modules without changing behavior. Reuse
`StoryCharacterScreen.module.css` and existing `@shared/ui` primitives.

**Tech Stack:** React, TypeScript, Vitest, React Testing Library, Story frontend domain modules.

---

## Task 1: Story Scene Screen Header UI

**Files:**

- Modify: `src/features/story/story-scene-screen-ui.tsx`
- Create: `src/features/story/story-scene-screen-actions.ts`
- Modify: `src/features/story/story-scene-screen-model.ts`
- Modify: `src/features/story/StorySceneScreen.tsx`
- Create: `tests/app/story-scene-screen-actions.test.ts`
- Modify: `tests/app/story-scene-screen-ui.test.tsx`
- Modify: `tests/app/story-scene-screen-model.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Modify: `00plans/story-scene-screen-header-ui-slice.md`

- [x] **Step 1: Write the failing header UI test**

Modify `tests/app/story-scene-screen-ui.test.tsx` and import the future export:

```ts
import { StorySceneScreenHeader } from '@features/story/story-scene-screen-ui';
```

Add a focused test that renders `StorySceneScreenHeader` and covers:

- title, project title and `Story scene` kicker rendering;
- back, assistant, delete, save and start callbacks;
- saved and error status chip rendering;
- disabled assistant/delete/save/start controls when `loadStatus !== 'loaded'`, `isEditable === false`,
  `sessionLoaded === false`, `saveStatus === 'saving'`, or `deleteStatus === 'deleting'`.

- [x] **Step 2: Verify RED**

Run:

```text
npm test -- tests/app/story-scene-screen-ui.test.tsx
```

Expected: fail because `StorySceneScreenHeader` is not exported yet.

- [x] **Step 3: Extract the window-free header presentation**

Extend `src/features/story/story-scene-screen-ui.tsx` with `StorySceneScreenHeader`.

Move only the header presentation out of `StorySceneScreen.tsx`:

- title block with `Story scene`, `title` and project title fallback;
- back, assistant and delete icon buttons;
- saved/error status chips;
- save scene and start scene buttons.

The UI component should receive statuses/data/callbacks as props. It must not import `useUiStore`, call
`window.infinity`, load projects/sessions/entities, mutate screen state directly, import
`StorySceneAssistantDrawer`, or render `DeleteSceneDialog`.

Keep `StorySceneScreen.tsx` responsible for:

- `useUiStore` overlay state;
- project/session/entity/agent loading;
- delete request/cancel/confirm state and `window.infinity.sessions.delete`;
- `handleSaveScene`, `handleStartScene`, `saveScene`, and character-agent enabling;
- proposal application;
- assistant drawer and delete dialog rendering.

- [x] **Step 4: Verify GREEN**

Run:

```text
npm test -- tests/app/story-scene-screen-actions.test.ts
npm test -- tests/app/story-scene-screen-ui.test.tsx
npm test -- tests/app/story-scene-screen-content.test.tsx
npm test -- tests/app/story-scene-screen-model.test.ts
```

Expected: all focused tests pass.

Additional RED tests were added because header extraction alone left `StorySceneScreen.tsx` in warning range:

- `tests/app/story-scene-screen-model.test.ts` covers pure `clearStorySceneValidationError`;
- `tests/app/story-scene-screen-actions.test.ts` covers injected `enableMissingSelectedCharacterAgents`.

Result: focused actions, model, UI and content tests passed after the helper extraction.
Review checkpoint minor coverage gaps were closed in the focused UI, action and model tests before the
final gates.

- [x] **Step 5: Run Story UI and quality gates**

Run:

```text
npx prettier --check 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-scene-screen-header-ui-slice.md src/features/story/StorySceneScreen.tsx src/features/story/story-scene-screen-ui.tsx src/features/story/story-scene-screen-model.ts src/features/story/story-scene-screen-actions.ts tests/app/story-scene-screen-ui.test.tsx tests/app/story-scene-screen-model.test.ts tests/app/story-scene-screen-actions.test.ts
git diff --check
npm run test:story:ui
npm run test:story
npm run typecheck
npm run lint
npm run build
npm run audit:story-files
```

Expected: all commands exit `0`, and `StorySceneScreen.tsx` is below the 600-line warning threshold.

Result: targeted Prettier, `git diff --check`, `test:story:ui` (389/389), `test:story` (636/636),
`typecheck`, `lint`, `build` and `audit:story-files` passed. `StorySceneScreen.tsx` is now 597 lines
and reports `ok`.

- [x] **Step 6: Document and persist the ownership boundary**

Update `00docs/domain-architecture-and-test-scope.md` and
`00plans/domain-architecture-test-scope-foundation.md` with the completed split:

- `story-scene-screen-ui.tsx` owns the window-free Story Scene header/actions in addition to its existing
  presentational widgets and delete dialog;
- `StorySceneScreen.tsx` keeps loading, React state/effects, assistant overlay wiring, delete/save/start
  orchestration and proposal transitions.

Update the existing KB responsibility entry for `story-scene-screen-ui-ownership` using
`project_id="infinity-chat"`.

Result: docs and foundation plan now record the header/actions/model split, and KB ownership entries were
updated with explicit `project_id="infinity-chat"`.

- [x] **Step 7: Commit**

Stage the touched files and commit:

```text
git add 00plans/story-scene-screen-header-ui-slice.md 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md src/features/story/StorySceneScreen.tsx src/features/story/story-scene-screen-ui.tsx src/features/story/story-scene-screen-model.ts src/features/story/story-scene-screen-actions.ts tests/app/story-scene-screen-ui.test.tsx tests/app/story-scene-screen-model.test.ts tests/app/story-scene-screen-actions.test.ts
git commit -m "Extract Story scene screen header UI"
```

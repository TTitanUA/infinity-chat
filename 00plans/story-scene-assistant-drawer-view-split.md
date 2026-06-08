# Story Scene Assistant Drawer View Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story Scene Assistant drawer shell/header/composer presentation out of the stateful drawer.

**Architecture:** `StorySceneAssistantDrawer.tsx` keeps state, settings dialog lifecycle, settings persistence,
stream handling, send/regenerate/clear runtime actions and all `window.infinity` orchestration.
`story-scene-assistant-drawer-ui.tsx` owns window-free presentation for the drawer view: aside shell, header
buttons, existing message list, runtime error chip, composer, model pill and submit/settings/close/request-clear
callbacks.

**Tech Stack:** React, TypeScript, Vitest, React Testing Library, existing Story app/domain test lanes.

---

### Task 1: Scene Assistant Drawer View

**Files:**

- Modify: `src/features/story/story-scene-assistant-drawer-ui.tsx`
- Modify: `tests/app/story-scene-assistant-drawer-ui.test.tsx`
- Modify: `src/features/story/StorySceneAssistantDrawer.tsx`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing DrawerView test**

  Add focused coverage for the drawer shell, close/request-clear/settings opener, composer input callback,
  submit callback and runtime-error chip.

- [x] **Step 2: Verify RED**

  Run `npm test -- tests/app/story-scene-assistant-drawer-ui.test.tsx`.
  Expected: fail because `StorySceneAssistantDrawerView` is not exported yet.

- [x] **Step 3: Extract DrawerView presentation**

  Add `StorySceneAssistantDrawerView` to `story-scene-assistant-drawer-ui.tsx` and replace the inline
  aside/form JSX in `StorySceneAssistantDrawer.tsx`. Do not move `StoryAssistantModelSettingsDialog`,
  settings persistence handlers, stream handling or runtime actions.

- [x] **Step 4: Verify GREEN**

  Run focused scene assistant UI/model tests, packaging workflow coverage, `npm run test:story:ui`,
  `npm run test:story`, `npm run audit:story-files`, `npm run typecheck`, `npm run lint`,
  `npm run build`, and `git diff --check`.

- [x] **Step 5: Review, document and commit**

  Update docs/KB with the view ownership boundary, run review, then commit this split as one stage.

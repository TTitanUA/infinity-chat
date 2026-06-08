# Story Scene Assistant Drawer UI Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story Scene Assistant drawer message-list presentation out of the React drawer.

**Architecture:** `StorySceneAssistantDrawer.tsx` keeps header actions, composer state, settings dialog,
settings persistence, stream handling and all `window.infinity` orchestration. `story-scene-assistant-drawer-ui.tsx`
owns the window-free message-list presentation: loading/error/empty states, clear confirmation card, message
cards, tool proposal summary, latest assistant regenerate button and pending status.

**Tech Stack:** React, TypeScript, Vitest, React Testing Library, existing Story app/domain test lanes.

---

### Task 1: Scene Assistant Message List UI

**Files:**

- Create: `src/features/story/story-scene-assistant-drawer-ui.tsx`
- Create: `tests/app/story-scene-assistant-drawer-ui.test.tsx`
- Modify: `src/features/story/StorySceneAssistantDrawer.tsx`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing UI test**

  Add focused coverage for clear confirmation callbacks, message rendering, scene tool proposal rendering,
  latest assistant regeneration and pending status.

- [x] **Step 2: Verify RED**

  Run `npm test -- tests/app/story-scene-assistant-drawer-ui.test.tsx`.
  Expected: fail because `@features/story/story-scene-assistant-drawer-ui` does not exist yet.

- [x] **Step 3: Extract message-list UI**

  Move the message-list JSX and assistant message content rendering into
  `src/features/story/story-scene-assistant-drawer-ui.tsx`. Keep drawer state, header, composer, settings
  dialog, stream handling and runtime actions in `StorySceneAssistantDrawer.tsx`.

- [x] **Step 4: Verify GREEN**

  Run focused scene assistant UI/model tests, packaging workflow coverage, `npm run test:story:ui`,
  `npm run test:story`, `npm run audit:story-files`, `npm run typecheck`, `npm run lint`,
  `npm run build`, and `git diff --check`.

- [x] **Step 5: Review, document and commit**

  Update docs/KB with the UI ownership boundary, run review, then commit this split as one stage.

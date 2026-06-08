# Story Scene Assistant Drawer Model Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story Scene Assistant drawer pure model helpers out of the React drawer.

**Architecture:** `StorySceneAssistantDrawer.tsx` keeps React state, stream handling, settings persistence,
`window.infinity` orchestration and JSX. `story-scene-assistant-drawer-model.ts` owns session marker detection,
session create-input construction, role labels, latest-assistant lookup, regeneration-window replacement and
numeric clamping. Existing prompt/tool modules remain the owners of scene assistant prompt text and tool-call
parsing.

**Tech Stack:** React, TypeScript, Vitest, existing Story app/domain test lanes.

---

### Task 1: Scene Assistant Drawer Model Helpers

**Files:**

- Create: `src/features/story/story-scene-assistant-drawer-model.ts`
- Create: `tests/app/story-scene-assistant-drawer-model.test.ts`
- Modify: `src/features/story/StorySceneAssistantDrawer.tsx`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing model test**

  Add focused coverage for scene assistant session create-input construction, session marker detection, message
  labels, latest-assistant lookup, regenerated message replacement and clamping.

- [x] **Step 2: Verify RED**

  Run `npm test -- tests/app/story-scene-assistant-drawer-model.test.ts`.
  Expected: fail because `@features/story/story-scene-assistant-drawer-model` does not exist yet.

- [x] **Step 3: Extract pure drawer model helpers**

  Move pure helpers out of `StorySceneAssistantDrawer.tsx`. Keep `window.infinity` calls, settings persistence,
  stream event handling and all JSX inside the drawer.

- [x] **Step 4: Verify GREEN**

  Run focused model tests, packaging workflow coverage, `npm run test:story:ui`, `npm run test:story`,
  `npm run audit:story-files`, `npm run typecheck`, `npm run lint`, `npm run build`, and `git diff --check`.

- [x] **Step 5: Review, document and commit**

  Update docs/KB with the model ownership boundary, run review, then commit this split as one stage.

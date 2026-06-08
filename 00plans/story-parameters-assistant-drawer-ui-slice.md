# Story Parameters Assistant Drawer UI Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story parameters assistant drawer presentation out of the React drawer container.

**Architecture:** Add `src/features/story/story-parameters-assistant-drawer-ui.tsx` for the window-free drawer
view, message list, display-only story-parameters tool proposal rendering, runtime error chip, model settings pill
and composer. Keep `StoryParametersAssistantDrawer.tsx` responsible for React state/effects, settings dialog
lifecycle, provider/model loading, settings persistence, stream handling, send action, proposal callback wiring,
session creation and all `window.infinity` orchestration.

**Tech Stack:** React, TypeScript, Vitest, Testing Library, lucide/shared UI primitives.

---

### Task 1: Parameters Assistant Drawer UI

**Files:**

- Create: `tests/app/story-parameters-assistant-drawer-ui.test.tsx`
- Create: `src/features/story/story-parameters-assistant-drawer-ui.tsx`
- Modify: `src/features/story/StoryParametersAssistantDrawer.tsx`

- [x] Add a RED UI test importing `StoryParametersAssistantDrawerView` and
      `StoryParametersAssistantMessageList`, asserting shell/header/composer rendering, close/settings/input/submit
      callbacks, disabled states, empty/loading/error/pending states, normal messages and story-parameters tool
      proposal rendering.
- [x] Run the focused UI test and confirm it fails before the production module exists.
- [x] Implement `StoryParametersAssistantDrawerView` and `StoryParametersAssistantMessageList` in the new UI module.
- [x] Update `StoryParametersAssistantDrawer.tsx` to pass sorted messages, model pill text, callbacks and runtime
      state into the extracted view.
- [x] Keep all `window.infinity`, settings dialog rendering, stream handling and proposal callback orchestration in
      `StoryParametersAssistantDrawer.tsx`.

### Task 2: Notes, Verification And Commit

**Files:**

- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] Add the new UI test to the curated Story app suite expectation.
- [x] Update optimization docs with the new drawer line count and ownership boundary.
- [x] Update KB for the Story parameters assistant drawer UI boundary.
- [x] Run focused UI/model/tool/packaging checks plus Story UI, Story full lane, typecheck, lint, build, audit,
      prettier and diff checks.
- [x] Commit the completed slice.

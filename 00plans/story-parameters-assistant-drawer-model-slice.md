# Story Parameters Assistant Drawer Model Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move pure Story parameters assistant drawer helpers out of the React drawer container.

**Architecture:** Add `src/features/story/story-parameters-assistant-drawer-model.ts` for assistant constants,
typed IPC aliases, session create-input construction, session marker detection, prompt building, draft truncation,
message role labels and numeric clamping. Keep `StoryParametersAssistantDrawer.tsx` responsible for React state,
settings dialog lifecycle, provider/model loading, stream handling, message rendering, proposal callback wiring
and all `window.infinity` orchestration.

**Tech Stack:** React, TypeScript, Vitest, typed IPC DTOs, Story parameter shared contracts.

---

### Task 1: Parameters Assistant Model Helpers

**Files:**

- Create: `tests/app/story-parameters-assistant-drawer-model.test.ts`
- Create: `src/features/story/story-parameters-assistant-drawer-model.ts`
- Modify: `src/features/story/StoryParametersAssistantDrawer.tsx`

- [x] Add a RED model test importing `@features/story/story-parameters-assistant-drawer-model` and asserting
      session create input, marker detection, prompt shaping, draft truncation, role labels and clamp.
- [x] Run the focused model test and confirm it fails before the production module exists.
- [x] Move pure constants, types and helper logic from `StoryParametersAssistantDrawer.tsx` into the new model
      module.
- [x] Update the drawer to import the model helpers and keep only React state, JSX, settings/runtime handlers and
      `window.infinity` calls.
- [x] Keep display-only tool proposal rendering inside the drawer for this slice.

### Task 2: Story Lane Wiring And Notes

**Files:**

- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] Add the new model test to the curated Story app suite expectation.
- [x] Update optimization docs with the new drawer line count and ownership boundary.
- [x] Save a KB entry for the Story parameters assistant drawer model boundary.
- [x] Run focused model/tool/packaging checks plus Story UI, Story full lane, typecheck, lint, build, audit,
      prettier and diff checks.
- [x] Commit the completed slice.

# Story Character Assistant Drawer Model Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move pure Story character/group/location assistant drawer helpers out of the large React drawer
component.

**Architecture:** Add `src/features/story/story-character-assistant-drawer-model.ts` for assistant profile
types, assistant kind/session marker helpers, prompt builders, tool-call routing, message labels/regeneration
helpers and numeric clamping. Keep `StoryCharacterAssistantDrawer.tsx` focused on React state, model settings UI,
stream handling and window-backed assistant orchestration.

**Tech Stack:** React, TypeScript, Vitest, typed IPC DTOs.

---

### Task 1: Character Assistant Model Helpers

**Files:**

- Create: `tests/app/story-character-assistant-drawer-model.test.ts`
- Create: `src/features/story/story-character-assistant-drawer-model.ts`
- Modify: `src/features/story/StoryCharacterAssistantDrawer.tsx`
- Modify imports in existing story screen model files that use assistant profile types.

- [x] Add a RED test importing `@features/story/story-character-assistant-drawer-model` and asserting assistant
      copy/session markers, prompt shaping, field hint formatting, tool-call routing, message helpers and clamp.
- [x] Run `npm test -- tests/app/story-character-assistant-drawer-model.test.ts` and confirm it fails because the
      module does not exist.
- [x] Move pure helper logic from `StoryCharacterAssistantDrawer.tsx` into the new model module.
- [x] Update drawer and dependent model imports to use the extracted model types/helpers.
- [x] Run focused model, drawer and dependent screen model tests.

### Task 2: Story Lane Wiring And Notes

**Files:**

- Modify: `scripts/story-test-suite.mjs`
- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] Add the new model test to the curated Story app suite and packaging expectations.
- [x] Update optimization docs with the new drawer line count and ownership boundary.
- [x] Run `npx prettier --check` for touched files.
- [x] Run `npm run test:story:ui`, `npm run typecheck`, `npm run lint`, `npm run audit:story-files`,
      `npm run test:story`, and `npm run build`.
- [x] Save a KB entry for the Story character assistant drawer model boundary.
- [x] Commit the completed slice.

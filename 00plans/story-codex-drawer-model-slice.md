# Story Codex Drawer Model Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move pure Story Codex drawer draft and IPC input helpers out of the large React drawer component.

**Architecture:** Add `src/features/story/story-codex-drawer-model.ts` for drawer-local model types, empty/edit
draft factories, relation defaults, save-input builders, strength normalization, visibility labels and first
error selection. Keep `StoryCodexDrawer.tsx` focused on React state, query/mutation binding and JSX.

**Tech Stack:** React, TypeScript, Vitest, typed IPC DTOs.

---

### Task 1: Codex Drawer Model Helpers

**Files:**

- Create: `tests/app/story-codex-drawer-model.test.ts`
- Create: `src/features/story/story-codex-drawer-model.ts`
- Modify: `src/features/story/StoryCodexDrawer.tsx`

- [x] Add a RED test importing `@features/story/story-codex-drawer-model` and asserting relation defaults,
      edit draft creation, event link normalization, save-input builders and visibility/error helpers.
- [x] Run `npm test -- tests/app/story-codex-drawer-model.test.ts` and confirm it fails because the module does
      not exist.
- [x] Move pure draft/helper logic from `StoryCodexDrawer.tsx` into the new model module.
- [x] Update `StoryCodexDrawer.tsx` to import model types/helpers and keep only React orchestration.
- [x] Run focused model and drawer tests.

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
- [x] Save a KB entry for the Story Codex drawer model boundary.
- [x] Commit the completed slice.

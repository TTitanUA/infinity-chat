# Story Draft Assistant Quick Actions Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story Draft Assistant quick-action metadata and rendering out of the large drawer component.

**Architecture:** Add `src/features/story/StoryDraftAssistantQuickActions.tsx` to own the quick-action copy,
icons, action type and button grid rendering. Keep `StoryDraftAssistantDrawer.tsx` focused on React state,
assistant pipeline handlers, model settings and stream/window orchestration.

**Tech Stack:** React, TypeScript, Vitest, Testing Library, lucide-react, shared UI buttons.

---

### Task 1: Quick Action Component

**Files:**

- Create: `tests/app/story-draft-assistant-quick-actions.test.tsx`
- Create: `src/features/story/story-draft-assistant-quick-actions-model.ts`
- Create: `src/features/story/StoryDraftAssistantQuickActions.tsx`
- Modify: `src/features/story/StoryDraftAssistantDrawer.tsx`

- [x] Add a RED component/model test importing `@features/story/StoryDraftAssistantQuickActions` and asserting
      quick action ids, action kinds, copy, disabled state and `onRun` behavior.
- [x] Run `npm test -- tests/app/story-draft-assistant-quick-actions.test.tsx` and confirm it fails because the
      module does not exist.
- [x] Move `DraftQuickAction` and `draftQuickActions` into the quick-action model and the quick-action section
      JSX into the new component.
- [x] Update `StoryDraftAssistantDrawer.tsx` to import `StoryDraftAssistantQuickActions` and keep only the
      `handleQuickAction` pipeline handler.
- [x] Run focused quick-action and existing draft assistant model tests.

### Task 2: Story Lane Wiring And Notes

**Files:**

- Modify: `scripts/story-test-suite.mjs`
- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] Add the new quick-action test to the curated Story app suite and packaging expectations.
- [x] Update optimization docs with the new drawer line count and ownership boundary.
- [x] Run `npx prettier --check` for touched files.
- [x] Run `npm run test:story:ui`, `npm run typecheck`, `npm run lint`, `npm run audit:story-files`,
      `npm run test:story`, and `npm run build`.
- [x] Save a KB entry for the Story Draft Assistant quick-action component boundary.
- [x] Commit the completed slice.

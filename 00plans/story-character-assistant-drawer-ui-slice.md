# Story Character Assistant Drawer UI Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story character/group/location assistant message-list presentation out of the React drawer
container.

**Architecture:** Add `src/features/story/story-character-assistant-drawer-ui.tsx` for the assistant message
list, clear confirmation UI, entity tool-proposal rendering and regenerate action. Keep
`StoryCharacterAssistantDrawer.tsx` responsible for React state, model settings, provider/model loading,
stream events, send/regenerate/clear orchestration and all `window.infinity` calls.

**Tech Stack:** React, TypeScript, Vitest, Testing Library, lucide/shared UI primitives.

---

### Task 1: Character Assistant Message List UI

**Files:**

- Create: `tests/app/story-character-assistant-drawer-ui.test.tsx`
- Create: `src/features/story/story-character-assistant-drawer-ui.tsx`
- Modify: `src/features/story/StoryCharacterAssistantDrawer.tsx`

- [x] Add a RED UI test importing `@features/story/story-character-assistant-drawer-ui` and asserting empty,
      loading/error/pending, clear confirmation, entity tool-proposal and latest-assistant regenerate states.
- [x] Run the focused UI test and confirm it fails before production code exists.
- [x] Move message-list JSX and assistant message content rendering into the new UI module.
- [x] Update `StoryCharacterAssistantDrawer.tsx` to pass sorted messages, assistant kind, latest assistant
      message id and callbacks into the extracted message list.
- [x] Keep all `window.infinity` orchestration and settings lifecycle in `StoryCharacterAssistantDrawer.tsx`.

### Task 2: Story Lane Wiring And Notes

**Files:**

- Modify: `tests/main/packaging/story-dev-workflow-scripts.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] Add the new UI test to the curated Story app suite and packaging expectations.
- [x] Update optimization docs with the new drawer line count and ownership boundary.
- [x] Run focused UI/model checks plus Story UI, Story full lane, typecheck, lint, build, audit and diff checks.
- [x] Save a KB entry for the Story character assistant drawer UI boundary.
- [x] Commit the completed slice.

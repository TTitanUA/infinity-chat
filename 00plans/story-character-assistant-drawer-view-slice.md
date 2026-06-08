# Story Character Assistant Drawer View Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story character/group/location assistant drawer shell, header and composer presentation out of
the React drawer container.

**Architecture:** Extend `src/features/story/story-character-assistant-drawer-ui.tsx` with
`StoryCharacterAssistantDrawerView`. The view owns the aside shell, dynamic assistant kicker, clear/close header
buttons, runtime error chip, model settings pill, composer input and send button. `StoryCharacterAssistantDrawer.tsx`
keeps settings dialog lifecycle, provider/model loading, optimistic settings persistence, stream handling,
send/regenerate/clear orchestration, profile proposal callbacks and all `window.infinity` calls.

**Tech Stack:** React, TypeScript, Vitest, Testing Library, lucide/shared UI primitives.

---

### Task 1: Character Assistant Drawer View

**Files:**

- Modify: `tests/app/story-character-assistant-drawer-ui.test.tsx`
- Modify: `src/features/story/story-character-assistant-drawer-ui.tsx`
- Modify: `src/features/story/StoryCharacterAssistantDrawer.tsx`

- [x] Add a RED UI test importing `StoryCharacterAssistantDrawerView` and asserting shell/header/composer
      rendering, dynamic assistant kicker, runtime error chip, settings opener, input change, submit and clear/close
      callbacks.
- [x] Add a disabled-state UI test proving clear, model pill, textarea and send controls stay disabled while the
      assistant is unavailable or busy.
- [x] Run the focused UI test and confirm it fails before the production export exists.
- [x] Implement `StoryCharacterAssistantDrawerView` in the existing UI module and compose
      `StoryCharacterAssistantMessageList` inside it.
- [x] Update `StoryCharacterAssistantDrawer.tsx` to pass model pill text, sorted messages, callback handlers and
      runtime state into the view.
- [x] Keep all `window.infinity` orchestration and settings dialog rendering in `StoryCharacterAssistantDrawer.tsx`.

### Task 2: Notes, Verification And Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] Update optimization docs with the new drawer line count and ownership boundary.
- [x] Update KB for the Story character assistant drawer UI boundary.
- [x] Run focused UI/model/packaging checks plus Story UI, Story full lane, typecheck, lint, build, audit, prettier
      and diff checks.
- [x] Commit the completed slice.

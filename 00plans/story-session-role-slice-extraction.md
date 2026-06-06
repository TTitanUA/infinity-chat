# Story Session Role Slice Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Reduce `StorySessionScreen.tsx` by extracting the player-role model and dialog into the Story
session frontend slice.

**Architecture:** Keep `StorySessionScreen.tsx` as the session orchestrator. Move pure player-role parsing
and placeholder logic into `src/features/story/session/story-scene-player-role.ts`, and move the modal UI
into `src/features/story/session/StoryScenePlayerRoleDialog.tsx`. Do not change IPC payloads or scene
runtime behavior.

**Tech Stack:** React, TypeScript, Vitest, React Testing Library, Electron typed bridge.

---

## Task 1: Player Role Model

**Files:**

- Create: `src/features/story/session/story-scene-player-role.ts`
- Create: `tests/app/story-scene-player-role.test.ts`
- Modify: `src/features/story/StorySessionScreen.tsx`

- [x] Add a red test importing `getScenePlayerRole`, `getSceneComposerPlaceholder`, and
      `getSceneRoleModeLabel` from the new session-slice module.
- [x] Move `ScenePlayerRoleMode`, `ScenePlayerRoleDraft`, `sceneRoleModeOptions`,
      `getScenePlayerRole`, `getSceneRoleModeLabel`, `getSceneComposerPlaceholder`, and their local
      parsing helpers from `StorySessionScreen.tsx` into the new module.
- [x] Import the model helpers back into `StorySessionScreen.tsx`.

## Task 2: Player Role Dialog

**Files:**

- Create: `src/features/story/session/StoryScenePlayerRoleDialog.tsx`
- Modify: `src/features/story/StorySessionScreen.tsx`

- [x] Move `ScenePlayerRoleDialog` into the session-slice component file.
- [x] Keep existing labels, controls, disabled states, and save/cancel behavior unchanged.
- [x] Import the existing `StorySessionScreen.module.css` classes until the larger session CSS split.

## Verification

- [x] `npm test -- tests/app/story-scene-player-role.test.ts`
- [x] `npm test -- tests/app/story-session-screen.test.tsx`
- [x] `npm run test:story:ui`
- [x] `npm run test:story`
- [x] `npm run audit:story-files`
- [x] `npm run typecheck`
- [x] `npm run lint`
- [x] `npm run build`
- [x] `git diff --check`

# Story Group Screen UI Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story Group screen presentational UI out of `StoryGroupScreen.tsx`.

**Architecture:** Keep `StoryGroupScreen.tsx` as the screen controller for loading, React state, assistant
overlay wiring, proposal application and IPC-backed save/delete actions. Put window-free loaded content,
summary, proposal and delete-dialog rendering in `story-group-screen-ui.tsx`, mirroring the already completed
Character and Location screen splits.

**Tech Stack:** React, TypeScript, CSS Modules, Vitest, React Testing Library.

---

## Task 1: Group UI Module

**Files:**

- Create: `src/features/story/story-group-screen-ui.tsx`
- Create: `tests/app/story-group-screen-ui.test.tsx`
- Modify: `src/features/story/StoryGroupScreen.tsx`
- Modify: `scripts/story-test-suite.mjs`

- [x] Add RED component tests for delete dialog callbacks, loaded content callbacks, proposal controls and
      summary data.
- [x] Run the focused test and verify it fails because `story-group-screen-ui.tsx` does not exist.
- [x] Extract loaded content, inline proposal controls, proposal preview, summary sidebar and delete dialog.
- [x] Replace local JSX helpers in `StoryGroupScreen.tsx` with imported UI components.
- [x] Register the UI test in the Story app suite.
- [x] Run focused tests, Story UI lane, full Story lane, audit, typecheck, lint, build and diff checks.

## Acceptance

- `StoryGroupScreen.tsx` keeps only state/orchestration plus loaded-state routing.
- `story-group-screen-ui.tsx` is window-free, store-free and hook-free.
- Existing Group screen copy, classes and callbacks remain unchanged.

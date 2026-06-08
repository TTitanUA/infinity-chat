# Story Profile Fields Screen Model Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move pure Story Profile Fields screen helpers out of `StoryProfileFieldsScreen.tsx`.

**Architecture:** Keep `StoryProfileFieldsScreen.tsx` responsible for loading, React state, create/update IPC
orchestration and JSX. Move kind labels, select options, draft-form factory, key suggestion/validation,
field sorting, display labels and error-message helpers into `story-profile-fields-screen-model.ts`.

**Tech Stack:** React, TypeScript, Vitest, Story app test lane.

---

## Task 1: Profile Fields Screen Model

**Files:**

- Create: `src/features/story/story-profile-fields-screen-model.ts`
- Create: `tests/app/story-profile-fields-screen-model.test.ts`
- Modify: `src/features/story/StoryProfileFieldsScreen.tsx`
- Modify: `scripts/story-test-suite.mjs`

- [x] Add RED tests for kind normalization/labels, empty form defaults, key suggestion/validation, sorting,
      display labels and error messages.
- [x] Run the focused test and verify it fails because `story-profile-fields-screen-model.ts` does not exist.
- [x] Extract pure helpers and constants into the model module.
- [x] Replace local helper definitions/imports in `StoryProfileFieldsScreen.tsx`.
- [x] Register the model test in the Story app suite.
- [x] Run focused tests, Story UI lane, full Story lane, audit, typecheck, lint, build and diff checks.

## Acceptance

- `StoryProfileFieldsScreen.tsx` keeps no pure helper implementation for labels, sorting or key generation.
- The new model module is React-free and window-free.
- Behavior and copy remain unchanged.

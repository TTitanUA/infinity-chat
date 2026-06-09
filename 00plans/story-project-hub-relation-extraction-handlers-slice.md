# Story Project Hub Relation Extraction Handlers Slice

## Goal

Move Story Project Hub relation extraction handler construction out of `src/features/story/StoryProjectHub.tsx`
without changing behavior.

## Boundary

- New module: `src/features/story/story-project-hub-relation-extraction-handlers.ts`
- Hub keeps: React state ownership, `window.infinity` wrappers, current map snapshots, project id, story setup
  draft, overlay binding and render composition.
- New module owns: relation create-from-draft, continue selected candidates and create selected profiles handler
  construction. It delegates to the existing relation candidate/profile/persistence action flows and receives all
  side effects as injected dependencies.

## Checklist

- [x] Add RED coverage for the future relation extraction handler module.
- [x] Extract relation handler construction and wire `StoryProjectHub.tsx` to use it.
- [x] Run focused relation handler and Story Hub extraction smoke tests.
- [x] Run Story gates, update docs/KB and commit.

## Acceptance

- `StoryProjectHub.tsx` line count is reduced without changing user-facing behavior.
- New helpers stay window-free and React-import-free.
- Focused tests cover candidate-flow delegation, profile-expansion delegation, persistence delegation and guarded
  wrong-stage handlers.

# Story Location Screen UI Split Plan

> Required workflow: plan, focused test, narrow extraction, Story lane verification, commit.

## Goal

Move Story Location screen presentational UI out of `StoryLocationScreen.tsx` so the screen keeps loading,
React state, assistant overlay wiring, IPC-backed save/delete actions and form orchestration.

## Scope

- Create `src/features/story/story-location-screen-ui.tsx`.
- Add focused component coverage in `tests/app/story-location-screen-ui.test.tsx`.
- Register the test in `scripts/story-test-suite.mjs`.
- Keep behavior unchanged.

## Tasks

- [x] Add RED component tests for delete dialog, proposal decisions, loaded content callbacks and summary data.
- [x] Extract loaded content, inline proposal controls, proposal preview, summary sidebar and delete dialog.
- [x] Replace local JSX helpers in `StoryLocationScreen.tsx` with imported UI components.
- [x] Update domain architecture docs and KB ownership notes.
- [x] Run focused tests, Story UI lane, full Story lane, audit, typecheck, lint, build and diff checks.

## Acceptance

- `StoryLocationScreen.tsx` stays focused on state/orchestration and drops below the warning threshold.
- New UI module is window-free and React-state-free.
- Existing Story behavior remains unchanged.

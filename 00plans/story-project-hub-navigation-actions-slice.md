# Story Project Hub Navigation Actions Slice

## Goal

Move Story Project Hub route-opening and sidebar-opening action helpers out of
`src/features/story/StoryProjectHub.tsx` without changing behavior.

## Boundary

- New module: `src/features/story/story-project-hub-navigation-actions.ts`
- Hub keeps: React state ownership, `window.infinity` orchestration, extraction flows, map loading/layout,
  relation deletion and render composition.
- New module owns: route action construction, profile-field route guard/warning, relation sidebar open reset and
  layer sidebar open reset.

## Checklist

- [x] Add RED coverage for the future navigation action module.
- [x] Extract route/sidebar helpers and wire `StoryProjectHub.tsx` to use them.
- [x] Run focused navigation/action tests and Story Hub smoke tests.
- [x] Run Story gates, update docs/KB and commit.

## Acceptance

- `StoryProjectHub.tsx` line count is reduced without changing user-facing behavior.
- New helpers stay window-free and React-import-free.
- Focused tests cover route targets and sidebar/profile-field state transitions.

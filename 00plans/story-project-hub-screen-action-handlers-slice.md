# Story Project Hub Screen Action Handlers Slice

## Goal

Move Story Project Hub screen action callback construction out of
`src/features/story/StoryProjectHub.tsx` into a small window-free helper module.

## Boundary

- Add: `src/features/story/story-project-hub-screen-action-handlers.ts`
- Modify: `src/features/story/StoryProjectHub.tsx`
- Hub keeps: React state/effects/refs, current snapshots, `window.infinity` IPC wrappers, route actions, extraction
  handler-set construction, render composition and overlay wiring.
- New helper owns: callback construction for template selection, relation delete request/cancel/confirm, manual
  layer/scenes creation and readiness audit run, delegating behavior to existing action modules through injected
  dependencies.

## Checklist

- [x] Add RED coverage for screen action handler construction.
- [x] Add the helper and wire `StoryProjectHub.tsx` to use it.
- [x] Run focused screen action, relation delete, manual create and readiness audit tests.
- [x] Run Story gates, update docs/KB and commit.

## Acceptance

- `StoryProjectHub.tsx` line count is reduced without changing user-facing behavior.
- New helper stays window-free and React-import-free.
- Focused tests cover template selection, relation deletion callback binding, manual creation and readiness audit
  binding.
- Existing action modules remain the owners of behavior; the new helper only composes injected dependencies into
  callbacks.

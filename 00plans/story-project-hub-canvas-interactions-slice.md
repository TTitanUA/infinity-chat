# Story Project Hub Canvas Interactions Slice

## Goal

Move Story Project Hub canvas interaction callback construction from
`src/features/story/StoryProjectHub.tsx` into a small window-free helper module.

## Boundary

- Add: `src/features/story/story-project-hub-canvas-interactions.ts`
- Modify: `src/features/story/StoryProjectHub.tsx`
- Hub keeps: React refs/state/effects, map loading, IPC-backed layout save wrapper, render composition and
  `window.infinity` bindings.
- Canvas interaction helper owns: layer group focus viewport application, node selection transitions, layer
  selection side effects and React Flow node-change-to-layout-state/persistence decisions.

## Checklist

- [x] Add RED coverage for canvas interaction handler construction.
- [x] Add the helper and wire `StoryProjectHub.tsx` to use it.
- [x] Run focused canvas interaction, flow layout and canvas smoke tests.
- [x] Run Story gates, update docs/KB and commit.

## Acceptance

- `StoryProjectHub.tsx` line count is reduced without changing user-facing behavior.
- New helper stays window-free and React-import-free.
- Focused tests cover focus, node/layer selection and persistence-triggered node changes.
- Existing flow layout and canvas behavior remains covered.

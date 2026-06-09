# Story Project Hub Derived State Slice

## Goal

Move pure Story Project Hub derived-state assembly out of `src/features/story/StoryProjectHub.tsx` without
changing behavior.

## Boundary

- New module: `src/features/story/story-project-hub-derived-state.ts`
- Hub keeps: React state/effects, refs, `window.infinity` orchestration, extraction flows, layout persistence
  scheduling, relation deletion actions and render composition.
- New module owns: empty setup fallback, template-pending boolean, story map nodes/edges, active layer fallback,
  layer stats, active relations, selected node, relation delete target, map signature, canvas layout snapshot and
  initial layout nodes.

## Checklist

- [x] Add RED coverage for the future derived-state module.
- [x] Extract derived-state helpers and wire `StoryProjectHub.tsx` to use them.
- [x] Run focused derived-state and Story Hub smoke tests.
- [x] Run Story gates, update docs/KB and commit.

## Acceptance

- `StoryProjectHub.tsx` line count is reduced without changing user-facing behavior.
- New helpers stay window-free and React-import-free.
- Focused tests cover populated-map derivation and fallback/template-pending derivation.

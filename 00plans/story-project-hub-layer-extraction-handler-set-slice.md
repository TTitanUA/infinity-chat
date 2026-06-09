# Story Project Hub Layer Extraction Handler Set Slice

## Goal

Move repeated non-relation Story Project Hub extraction handler binding out of
`src/features/story/StoryProjectHub.tsx` without changing behavior.

## Boundary

- New module: `src/features/story/story-project-hub-layer-extraction-handler-set.ts`
- Hub keeps: React state ownership, `window.infinity` wrappers, current map snapshots, project id, story setup
  draft, overlay binding and render composition.
- New module owns: characters, locations, groups, canon and storylines handler-set construction. It chooses the
  stable layer extraction configs, layer-specific messages and source entity policy, then delegates each layer to
  `createStoryHubLayerExtractionHandlers`.

## Checklist

- [x] Add RED coverage for the future layer extraction handler-set module.
- [x] Extract handler-set construction and wire `StoryProjectHub.tsx` to use it.
- [x] Run focused layer handler and Story Hub extraction smoke tests.
- [x] Run Story gates, update docs/KB and commit.

## Acceptance

- `StoryProjectHub.tsx` line count is reduced without changing user-facing behavior.
- New helper stays window-free and React-import-free.
- Focused tests cover layer config selection, layer copy/messages, current-vs-fresh entity source policy and
  common dependency propagation.

# Story Project Hub Extraction Dialog Handler Bindings Slice

## Goal

Move repeated Story Project Hub extraction dialog callback binding from `src/features/story/StoryProjectHub.tsx`
into the existing window-free extraction dialog binding helper.

## Boundary

- Modify: `src/features/story/story-project-hub-extraction-dialog-bindings.ts`
- Hub keeps: React state ownership, busy flags, pipeline setters, layer/relation handler-set construction,
  overlay composition and render composition.
- Binding helper owns: mapping layer/relation handler sets to dialog `onContinue` and `onCreateSelected`
  callbacks while preserving existing close and selection behavior.

## Checklist

- [x] Add RED coverage for handler-set based extraction dialog binding construction.
- [x] Add the helper and wire `StoryProjectHub.tsx` to use handler sets directly.
- [x] Run focused extraction dialog and Story Hub overlay smoke tests.
- [x] Run Story gates, update docs/KB and commit.

## Acceptance

- `StoryProjectHub.tsx` line count is reduced without changing user-facing behavior.
- New helper path stays window-free and React-import-free.
- Existing low-level `createStoryProjectHubExtractionDialogBindings` behavior remains covered.
- Focused tests cover handler-set callback mapping plus existing close/selection behavior.

# Story Character Screen Content Split

**Goal:** Move the loaded character editor body out of `StoryCharacterScreen.tsx` into the existing
character UI module, matching the location/group screen split pattern.

**Boundary:** `StoryCharacterScreen.tsx` keeps loading states, React state, assistant overlay
lifecycle, IPC-backed save/delete actions, proposal application and relation-row derivation.
`story-character-screen-ui.tsx` owns the loaded form layout, profile proposal preview placement,
inline proposal buttons, agent form controls and summary sidebar composition.

- [x] Add a RED UI test for `StoryCharacterScreenContent` callbacks.
- [x] Verify the RED test fails because the content export is missing.
- [x] Extract loaded character content into `story-character-screen-ui.tsx`.
- [x] Replace the inline loaded JSX in `StoryCharacterScreen.tsx`.
- [x] Update docs and KB ownership notes.
- [x] Run focused Story checks and review before commit.

# Story Scenes Editor And Player Role Plan

## Goal

Add a dedicated story scene create/edit screen with an AI assistant, and move player role from global story setup into scene-level runtime settings.

## Decisions

- Scene creation/editing lives on a separate Story screen, not inside the Hub sidebar and not in the old chat-style scene preparation screen.
- A scene is still backed by the existing `storyScenes` session infrastructure, so current runtime/completion flow stays usable.
- Player role is stored in the scene setup and can be changed during the scene. The role controls future narrator turns; it does not rewrite earlier turns.
- The first implementation is manual-first: editor fields, assistant with proposed patches, save/confirm/start. AI scene generation can be added after the shape is stable.

## Scene Role Fields

- `playerRoleMode`: `character`, `observer`, `director`, or `custom`.
- `playerRoleEntityId`: selected character id for character mode.
- `playerRoleLabel`: visible label in editor/runtime.
- `playerRoleInstructions`: narrator-facing scope for what the player controls.

## Implementation Slice

1. Extend shared scene schema and old preparation model with scene role fields.
2. Add route `/projects/:projectId/story/scenes/:sceneId`.
3. Add `StorySceneScreen` under `src/features/story`.
4. Add a scene assistant drawer modeled after the entity assistant: chat, model settings, clear/regenerate, and flat JSON patch proposals.
5. Add Hub scene tools:
   - create scene;
   - open existing scene nodes.
6. Include scene role in runtime context and show/change it in `StorySessionScreen`.
7. Cover with tests for schema, service persistence, Hub create/open, editor save/confirm, and runtime role display/update.

## Out Of Scope For This Slice

- AI generation of a full scene from audit/storylines.
- Scene graph layout based on actual story event chronology.
- Complex per-turn role history. The current scene role is enough for the narrator prompt.

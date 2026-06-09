# Story Codex Service DTO Mappers Slice

## Goal

Move Story Codex row-to-IPC DTO mapping out of `src/main/services/story-codex-service.ts` into a focused
Story domain module without changing service behavior.

## Boundary

- New module: `src/main/story/story-codex-dtos.ts`
- Service keeps: IPC parsing, project/session/message/entity validation, repository orchestration and optional
  semantic indexing.
- New module owns: entity-kind, entity, profile-field, event, event-link and relation DTO mapping, timestamp
  coercion, `refSlug` invariant validation and JSON cloning for profile-field settings persistence.

## Checklist

- [x] Add RED coverage for the future DTO mapper module.
- [x] Extract pure DTO helpers and wire the service to import them.
- [x] Run focused mapper and service tests.
- [x] Run Story/backend gates and file-size audit.
- [x] Update architecture docs, foundation plan and KB.
- [x] Commit the completed slice.

## Acceptance

- `story-codex-service.ts` is below the 600-line warning threshold.
- Existing `storyCodex:*` IPC behavior remains unchanged.
- Focused mapper tests cover successful DTO mapping and the empty `refSlug` invariant.

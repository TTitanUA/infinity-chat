# Stage 10 - Scene Completion And Canon Update Implementation Plan

## Goal

Add a manual scene completion flow for AI Interactive Story that creates a user-reviewed completion packet, marks the scene completed/read-only, and promotes only approved outcomes into project memory and durable Story Codex canon.

## Context

- Rough plan: `00plans/ai-interactive-story-rough-plan.md`.
- Development rules: `00docs/development-rules-v1.md`.
- Stage 6 added the dedicated `StorySessionScreen` and completed-scene read-only behavior.
- Stage 8 added manual Story Codex CRUD for entities, events, and relations.
- Stage 9 added Story Codex runtime context; future scenes read project canon events where `session_id IS NULL` and `status = 'canon'`.
- Existing durable storage can support Stage 10 without a migration:
  - `sessions.settings_json.story` for the review packet and completion lifecycle;
  - `memory_items` for approved project memory;
  - `memory_events` for audit trail;
  - `story_events` for approved canon summaries and patch notes.

## Decisions

- Do not add a migration in this stage.
- Store the full review packet in `sessions.settings_json.story.completionReview`.
- Extend `storySceneSessionSettingsSchema` with `completedAt` and `completionReview`.
- Keep scene completion manually triggered only. Advisory length indicators do not auto-complete scenes.
- Completion has two explicit backend steps:
  - `storyScenes:complete` creates or returns a pending review packet and marks the scene `completed`.
  - `storyScenes:applyCompletionReview` persists only approved items and marks the packet `applied`.
- `storyScenes:getCompletionReview` returns the stored packet for reload/debug/UI recovery.
- Marking the scene `completed` happens before applying canon. This makes the scene read-only while the user reviews durable outcomes.
- A completed scene may have a pending review packet. It remains read-only, but the review can still be applied.
- A repeated `storyScenes:complete` call on an already completed scene is idempotent when a completion review exists.
- The renderer cannot send lifecycle fields such as `status`, `completedAt`, `appliedAt`, destination memory ids, or destination event ids.
- Project memory promotion must create new `memory_items` with `scope_type = 'project'` and `session_id = NULL`. Do not use `memory.approveCandidate`, because it preserves candidate scope.
- Durable canon writes must create project-level `story_events` with `session_id = NULL` and `status = 'canon'`.
- Approved scene summaries and lore/file update proposals are saved as reviewed canon/patch-note events first. Stage 10 does not rewrite source lore files.
- Entity and relation proposals remain review text/patch notes in this stage. Automatic entity/relation mutation needs a later merge UI.
- Rejecting or unchecking proposals keeps them session-local inside the packet only.
- Completion must reject if the scene has pending or streaming messages.
- Runtime methods should continue to reject completed scenes through existing prepared-scene validation.
- UI stays on the existing story route. Add a modal/dialog from `StorySessionScreen`; do not add a new route or Story Codex review tab.

## Acceptance Criteria

- Shared schemas accept a structured scene completion review packet stored in story session settings.
- IPC contracts expose typed `storyScenes:complete`, `storyScenes:getCompletionReview`, and `storyScenes:applyCompletionReview`.
- Preload and Electron API bridge expose the new story scene methods.
- Main IPC handlers route the new methods to `StoryScenesService`.
- A ready or playing story scene can be manually completed.
- Draft, unprepared, non-story, wrong-project, and active-stream scenes cannot be completed.
- Completing a scene stores a pending review packet and updates the session phase to `completed`.
- Completed scenes remain readable in `StorySessionScreen` and cannot send turns, regenerate, rollback, or generate choices.
- Applying a review persists only approved memory promotions as project memory.
- Applying a review persists only approved scene summary, canon event, and patch-note proposals as project-level canon story events.
- Applying a review is guarded by the stored pending review id before durable writes, so duplicate/concurrent apply attempts do not create duplicate memory/canon rows.
- Review packet metadata records source session/review ids and created memory/event ids.
- Completing a scene is serialized against story turn message writes and rejects an unanswered latest player action.
- The story screen exposes a `Завершить сцену` action for active scenes.
- The completion dialog lets the user edit summary/proposal text and approve or reject each proposal before applying.
- Successful apply updates the session query so the scene becomes read-only without a route change.
- Wiki documents that durable project memory/canon is promoted only through user-approved completion review.

## Implementation Steps

### 1. Shared completion model and contracts

- [x] Add `src/shared/story-completion.ts` with review packet schemas, apply input schemas, and exported types.
- [x] Include `completionReview` and `completedAt` in `storySceneSessionSettingsSchema`.
- [x] Add IPC schemas/contracts for:
  - `storyScenes:complete`;
  - `storyScenes:getCompletionReview`;
  - `storyScenes:applyCompletionReview`.
- [x] Add contract tests for valid packets, renderer-controlled lifecycle rejection, and duplicate proposal id rejection.

### 2. Backend completion assembly and persistence

- [x] Add a small completion helper in `src/main/story/story-scene-completion.ts`.
- [x] Build review packets from:
  - scene setup;
  - latest completed user/assistant messages;
  - latest story state snapshot if available;
  - session-scoped memory/candidates when available;
  - session-scoped story events when available.
- [x] Add a messages repository method that detects `pending` or `streaming` messages for a session.
- [x] Add repository/service support for creating project memory promotions with audit events.
- [x] Add repository/service support for creating approved project-level canon events.
- [x] Keep generation deterministic and local in this stage; no provider-generated completion JSON until a later extraction stage.

### 3. StoryScenesService API

- [x] Extend `StoryScenesService` with `complete`, `getCompletionReview`, and `applyCompletionReview`.
- [x] Validate project/session scope using existing `loadSession`, `loadStoryProject`, and `requireStorySceneSession`.
- [x] Allow completion from `ready` and `playing` only when preparation is confirmed and no messages are pending/streaming.
- [x] Make `complete` idempotent for already completed scenes with an existing review packet.
- [x] Make `applyCompletionReview` require a matching pending review id and reject duplicate ids.
- [x] Persist approved project memory and canon events, then update the stored packet to `applied`.
- [x] Preserve non-story session settings when updating `sessions.settings_json`.

### 4. IPC, preload, and bridge

- [x] Add the new methods to `src/shared/lib/electron-api.ts`.
- [x] Add preload bridge calls in `src/preload/index.ts`.
- [x] Register handlers in `src/main/ipc/register-ipc-handlers.ts`.
- [x] Add preload and handler tests.

### 5. Story screen review UI

- [x] Add `StorySceneCompletionReviewDialog`.
- [x] Add a `Завершить сцену` button to `StorySessionScreen` for ready/playing scenes.
- [x] Disable completion while a turn/choice generation is pending.
- [x] Call `storyScenes.complete` to create/load a pending packet.
- [x] Let the user edit summary, memory promotion text, canon event text, and patch-note text.
- [x] Use checkboxes/toggles for approval decisions.
- [x] Call `storyScenes.applyCompletionReview` with only editable approval payload fields.
- [x] On success, update/invalidate the session query and story context/codex/memory queries.
- [x] Show generation/apply errors inside the dialog.

### 6. Wiki

- [x] Update `00wiki/ai-interactive-story.md` with the manual completion review flow and durable canon rules.

### 7. Verification and commit

Run targeted checks:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/story-scenes-service.test.ts tests/main/services/story-runtime-service.test.ts tests/app/story-session-screen.test.tsx tests/app/story-session-model.test.ts tests/main/db/story-completion-repository.test.ts -- --runInBand
npm run typecheck
npm run lint
npm exec -- prettier --check 00plans/ai-interactive-story-stage-10-scene-completion-canon-update.md 00wiki/ai-interactive-story.md src/shared/story-completion.ts src/shared/story-settings.ts src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/db/repositories/index.ts src/main/db/repositories/messages.ts src/main/db/repositories/story-completion.ts src/main/story/story-scene-completion.ts src/main/services/story-scenes-service.ts src/main/services/story-runtime-service.ts src/main/ipc/register-ipc-handlers.ts src/features/story/StorySessionScreen.tsx src/features/story/StorySceneCompletionReviewDialog.tsx src/features/story/StorySceneCompletionReviewDialog.module.css src/features/story/story-session-model.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/story-scenes-service.test.ts tests/main/services/story-runtime-service.test.ts tests/main/db/story-completion-repository.test.ts tests/app/story-session-screen.test.tsx tests/app/story-session-model.test.ts --ignore-unknown
git diff --check
```

Then run full required checks:

```powershell
npm run test
npm run build
```

Commit after verification:

```powershell
git add 00plans/ai-interactive-story-stage-10-scene-completion-canon-update.md 00wiki src tests
git commit -m "Add story scene completion review"
```

## Risks

- Scope leakage: approved canon must be project-level only after review; unapproved scene-local notes must not enter future `storyCanon`.
- Partial writes: applying a packet should validate the entire payload before creating memory/canon rows.
- Stale UI: `StorySessionScreen` receives session data from the parent query, so successful completion/apply must update or invalidate that query.
- Privacy: completion review must not expose private character-agent notes or raw trace/provider debug payloads.
- Scope creep: automatic entity/relation merge, lore file rewrites, semantic extraction, and provider-generated JSON are useful later but outside this stage.

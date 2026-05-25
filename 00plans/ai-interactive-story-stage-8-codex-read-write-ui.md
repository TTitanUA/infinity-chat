# Stage 8 - Codex Read/Write UI Implementation Plan

## Goal

Add the first manual Story Codex for AI Interactive Story. A story project can list, create, edit, and archive canon entities, events, and relations through typed backend services and a story-screen drawer, without automatic extraction, semantic retrieval, or scene completion promotion.

## Context

- Rough plan: `00plans/ai-interactive-story-rough-plan.md`.
- Development rules: `00docs/development-rules-v1.md`.
- Existing DB foundation:
  - `migrations/postgres/0005_story_memory_foundations.sql`
  - `src/main/db/schema.ts`
  - `src/main/story/story-repositories.ts`
  - `tests/main/story/story-repositories.test.ts`
- Existing character-agent service already reads `story_entities`:
  - `src/main/db/repositories/story-character-agents.ts`
  - `src/main/services/story-character-agents-service.ts`
- Existing story UI:
  - `src/features/story/StorySessionScreen.tsx`
  - `src/features/story/StorySessionScreen.module.css`
- Existing drawer pattern:
  - `src/features/memory/MemoryReviewDrawer.tsx`
  - `src/features/memory/MemoryReviewOverlay.module.css`
  - `src/app/shell/AppShell.tsx`
  - `src/app/shell/GlobalOverlayHost.tsx`
  - `src/app/state/ui-store.ts`

## Decisions

- No new migration is required. Stage 8 uses the existing `story_entity_kinds`, `story_entities`, `story_events`, `story_event_entities`, and `story_relations` tables.
- Keep old `src/main/story/story-repositories.ts` for existing tests/runtime helpers. Add a service-facing repository under `src/main/db/repositories/story-codex.ts` so the main repository aggregate owns the IPC-backed Codex surface.
- Archive is a status update, not hard delete.
- `includeArchived` is allowed for list calls. Deleted entities/relations stay hidden from renderer lists by default and are not exposed through a new delete flow.
- Event editing is allowed even though `story_events` has no `updated_at`; the DTO keeps `createdAt` only for events.
- Relation source/target can be chosen at create time. Stage 8 edit keeps source/target fixed to avoid accidental graph rewiring.
- Character-agent controls stay compact: character rows show agent status from `storyCharacterAgents:list`; enabling a never-configured character agent may use safe public defaults. Full private-note editing is deferred until a dedicated character detail/agent settings stage or a safe full-config read endpoint exists.
- The drawer is attached to the app overlay host, like memory, and is opened from `StorySessionScreen`. It is not a permanent sidebar.
- Codex data stays in TanStack Query. Zustand stores only the active overlay id.
- Stage 8 does not wire Codex into narrator context. That is Stage 9.
- Stage 8 does not add scene completion review, extraction candidates, or semantic indexing. Those remain future stages.

## Acceptance Criteria

- Shared IPC contracts define renderer-safe DTOs and inputs for story entity kinds, entities, events with entity links, and relations.
- `window.infinity.storyCodex` exposes typed methods through preload.
- Main IPC handlers validate all Codex input before calling services.
- The backend service rejects non-story projects and validates project-scoped entity/event/relation references.
- The backend can list entity kinds, list/create/update/archive entities, list/create/update/archive events, and list/create/update/archive relations.
- Entity/event/relation create and update inputs trim text, reject empty required fields, and default safe visibility/status values.
- Relation and event-link cross-project attempts are rejected by service/DB tests.
- Story sessions show a Codex button in the header.
- Opening Codex renders a right-side drawer with `Персонажи`, `События`, and `Связи` tabs.
- The drawer can create, edit, and archive entities/events/relations through IPC and refreshes its queries after mutations.
- Character rows show compact agent status and can safely enable a never-configured character agent without exposing or overwriting private notes.
- The drawer behaves read/write even for completed scenes because the Codex belongs to the project, not the scene transcript.
- Existing chat/story runtime, preparation, mechanics, choices, and character-agent tests continue to pass.

## Implementation Steps

### 1. Shared Codex contracts

- [x] Add `src/shared/story-codex.ts` with schemas and types for:
  - `storyEntityKindIdSchema`;
  - `storyEntityVisibilitySchema`;
  - `storyEntityStatusSchema`;
  - `storyEventStatusSchema`;
  - `storyRelationStatusSchema`;
  - `storyCodexEntityDtoSchema`;
  - `storyCodexEventEntityLinkDtoSchema`;
  - `storyCodexEventDtoSchema`;
  - `storyCodexRelationDtoSchema`.
- [x] Add IPC input/output schemas and channels in `src/shared/ipc/contracts.ts`:
  - `storyCodex:listEntityKinds`;
  - `storyCodex:listEntities`;
  - `storyCodex:createEntity`;
  - `storyCodex:updateEntity`;
  - `storyCodex:archiveEntity`;
  - `storyCodex:listEvents`;
  - `storyCodex:createEvent`;
  - `storyCodex:updateEvent`;
  - `storyCodex:archiveEvent`;
  - `storyCodex:listRelations`;
  - `storyCodex:createRelation`;
  - `storyCodex:updateRelation`;
  - `storyCodex:archiveRelation`.
- [x] Add/extend tests in `tests/shared/ipc-contracts.test.ts`.

### 2. Codex repository and service

- [x] Add `src/main/db/repositories/story-codex.ts` with project-scoped methods for kinds, entities, events, and relations.
- [x] Wire it into `src/main/db/repositories/index.ts`.
- [x] Add `src/main/services/story-codex-service.ts`:
  - parse through `ipcContracts`;
  - require `projects.type === 'interactive-story'`;
  - map snake_case DB rows to camelCase DTOs;
  - reject relation/event inputs that refer to missing, deleted, or cross-project entities before relying on DB triggers;
  - archive by status only.
- [x] Wire the service into `src/main/services/index.ts`.
- [x] Add repository/service tests:
  - `tests/main/db/story-codex-repository.test.ts`;
  - `tests/main/services/story-codex-service.test.ts`.

### 3. IPC and preload bridge

- [x] Add `StoryCodexBridge` to `src/shared/lib/electron-api.ts`.
- [x] Expose `window.infinity.storyCodex` in `src/preload/index.ts`.
- [x] Register `storyCodex:*` handlers in `src/main/ipc/register-ipc-handlers.ts`.
- [x] Update tests:
  - `tests/preload/domain-api.test.ts`;
  - `tests/main/ipc/register-ipc-handlers.test.ts`.

### 4. App drawer integration

- [x] Add `storyCodex` to `UiOverlay` in `src/app/state/ui-store.ts`.
- [x] Generalize shell drawer state in `src/app/shell/AppShell.tsx` and `src/app/shell/AppShell.module.css` from memory-only to side-drawer-open while preserving memory behavior.
- [x] Render `StoryCodexDrawer` from `src/app/shell/GlobalOverlayHost.tsx` when `activeOverlay === 'storyCodex'` and the route has `/projects/:projectId/sessions/:sessionId`.
- [x] Keep automatic close behavior for Codex outside a session route.
- [x] Update shell tests in `tests/app/shell.test.tsx`.

### 5. Story Codex drawer UI

- [x] Add `src/features/story/story-codex-query-keys.ts`.
- [x] Add `src/features/story/StoryCodexDrawer.tsx`.
- [x] Add `src/features/story/StoryCodexDrawer.module.css`.
- [x] Use shared primitives: `IconButton`, `Button`, `TextInput`, `SegmentedControl`, `StatusChip`, `ModalBackdrop`, `ModalDialog`, `ModalHeader`, `ModalBody`, and `ModalFooter`.
- [x] Drawer tabs:
  - `Персонажи`: entity list filtered to kind `character`, plus create/edit/archive entity flows and compact agent status.
  - `События`: event list, create/edit/archive event flows, entity link roles.
  - `Связи`: relation list, create/edit/archive relation flows using existing active entities as source/target options.
- [x] Keep forms minimal:
  - entity: kind, name, summary, visibility;
  - event: summary, status, story time, scene key, optional entity links;
  - relation: source, target, relation type, strength, visibility.
- [x] After each mutation, invalidate only Codex-related query keys and any character-agent list query touched by safe enable-agent action.
- [x] Add `tests/app/story-codex-drawer.test.tsx`.

### 6. Story screen entry point

- [x] Add a Codex icon button to `StorySessionScreen` header.
- [x] Open `storyCodex` overlay via `useUiStore`.
- [x] Keep the button visible for playing and completed scenes.
- [x] Update `tests/app/story-session-screen.test.tsx`.

### 7. Wiki

- [x] Update `00wiki/ai-interactive-story.md` with the shipped manual Codex behavior.
- [x] Update `00wiki/README.md` or `_Sidebar.md` only if navigation needs a new entry.

### 8. Verification and commit

Run targeted checks:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/db/story-codex-repository.test.ts tests/main/services/story-codex-service.test.ts tests/app/shell.test.tsx tests/app/story-session-screen.test.tsx tests/app/story-codex-drawer.test.tsx
npm run typecheck
npm run lint
npm exec -- prettier --check 00plans/ai-interactive-story-stage-8-codex-read-write-ui.md 00wiki/ai-interactive-story.md src/shared/story-codex.ts src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/db/repositories/index.ts src/main/db/repositories/story-codex.ts src/main/ipc/register-ipc-handlers.ts src/main/services/index.ts src/main/services/story-codex-service.ts src/app/state/ui-store.ts src/app/shell/AppShell.tsx src/app/shell/AppShell.module.css src/app/shell/GlobalOverlayHost.tsx src/features/story/StorySessionScreen.tsx src/features/story/StorySessionScreen.module.css src/features/story/StoryCodexDrawer.tsx src/features/story/StoryCodexDrawer.module.css src/features/story/story-codex-query-keys.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/db/story-codex-repository.test.ts tests/main/services/story-codex-service.test.ts tests/app/shell.test.tsx tests/app/story-session-screen.test.tsx tests/app/story-codex-drawer.test.tsx --ignore-unknown
git diff --check
```

Then run full required checks:

```powershell
npm run test
npm run build
```

Commit after verification:

```powershell
git add 00plans/ai-interactive-story-stage-8-codex-read-write-ui.md 00wiki src tests
git commit -m "Add story codex read write UI"
```

## Risks

- Codex UI can grow into a graph editor. Stage 8 intentionally keeps forms flat and manual.
- Character-agent private notes must not be overwritten by compact controls. Only never-configured agents may be enabled with empty private notes in this stage.
- Existing DB triggers protect project scope, but service tests should cover readable user-facing failures before raw DB errors leak through IPC.
- Shell drawer generalization can regress memory drawer layout. Keep tests for memory behavior while adding Codex behavior.
- Story context is not yet using Codex. Users can edit canon now, but narrator continuity waits for Stage 9.

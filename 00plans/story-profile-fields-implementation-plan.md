# Story Profile Fields Implementation Plan

> **For agentic workers:** implement task-by-task with TDD. Keep this checklist updated as behavior lands.

**Goal:** add project-scoped profile field schemas for story entity kinds, seed character system/template fields, and expose a UI to enable and disable field metadata.

**Architecture:** `story_entities` uses `label` as the universal UI label. Narrative fields such as character `name`, `age`, and `gender` are profile fields backed by `attributes_json`. Profile field definitions live in a dedicated table keyed by `project_id + kind_id + key`; values stay on `story_entities` for now.

**Tech Stack:** Postgres migrations, Kysely repositories, Zod IPC contracts, Electron preload bridge, React screens, Vitest.

---

### Task 1: DB and Contract Shape

**Files:**

- Create: `migrations/postgres/0017_story_profile_fields.sql`
- Modify: `src/main/db/postgres-migrations.ts`
- Modify: `src/main/db/schema.ts`
- Modify: `src/shared/story-codex.ts`
- Modify: `src/shared/ipc/contracts.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/main/db/repositories.test.ts`

- [x] Add failing IPC tests for `storyCodex:listProfileFields` and `storyCodex:updateProfileField`.
- [x] Add failing repository test for profile field upsert/list/update ordering.
- [x] Add migration and schema types for `story_entity_profile_fields`.
- [x] Rename story entity DTO/input contract from `name` to `label`.
- [x] Add field DTO/input schemas with `fieldType`, `valueFormat`, `storagePath`, system/enabled/context/AI flags, order, prompt hint, and settings.
- [x] Run targeted tests and confirm green.

### Task 2: Repository, Service, IPC, Preload

**Files:**

- Create: `src/main/db/repositories/story-profile-fields.ts`
- Modify: `src/main/db/repositories/index.ts`
- Modify: `src/main/services/story-codex-service.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`
- Test: `tests/preload/domain-api.test.ts`

- [x] Add failing service/IPC/preload tests for list/update profile fields.
- [x] Implement repository methods: `listFields`, `upsertFields`, `updateField`.
- [x] Implement service validation: only interactive-story projects, known kind ids, system fields cannot be disabled.
- [x] Wire IPC handlers and preload bridge.
- [x] Run targeted tests and confirm green.

### Task 3: Label Rename Through Story Codex

**Files:**

- Modify: `src/main/db/repositories/story-codex.ts`
- Modify: `src/main/services/story-codex-service.ts`
- Modify: story renderer files using `entity.name`
- Modify: story main runtime files using `row.name`
- Test: `tests/app/project-screen.test.tsx`
- Test: `tests/main/services/backend-services.test.ts`

- [x] Add failing tests showing UI `label` and narrative `attributes.name` are separate.
- [x] Rename DB/repository fields from `name` to `label`.
- [x] Keep narrative `attributes.name` independent from UI `label`.
- [x] Update story entity consumers to use `label` for UI and attributes/profile `name` for narrative character forms.
- [x] Run targeted tests and confirm green.

### Task 4: Seed System and Template Fields

**Files:**

- Create: `src/shared/story-profile-fields.ts`
- Create: `src/main/story/story-profile-field-seeds.ts`
- Modify: `src/main/services/projects-service.ts`
- Test: `tests/main/services/backend-services.test.ts`
- Test: `tests/main/db/repositories.test.ts`

- [x] Add failing tests: new story project gets character system fields only; selecting Slice of life adds template fields without disabling system fields.
- [x] Define system fields for character: `label`, `name`, `age`, `gender`.
- [x] Define Slice of life character fields: `appearance`, `clothing`, `personality`, `manners`, `role`, `goals`, `fears`, `relations_summary`, `extras`.
- [x] Seed system fields in `createStory`; seed template fields in `selectStoryTemplate`.
- [x] Run targeted tests and confirm green.

### Task 5: Profile Field Management Screen

**Files:**

- Create: `src/features/story/StoryProfileFieldsScreen.tsx`
- Create: `src/features/story/StoryProfileFieldsScreen.module.css`
- Modify: `src/app/routing/routePaths.ts`
- Modify: `src/app/routing/routes.tsx`
- Modify: `src/features/story/index.ts`
- Modify: `src/features/story/StoryCharacterScreen.tsx`
- Test: `tests/app/project-screen.test.tsx`

- [x] Add failing UI test for opening character field settings and disabling a non-system field.
- [x] Add route `/projects/:projectId/story/profile-fields/:kindId`.
- [x] Render field cards with enable toggles, label, description, prompt hint, AI/context flags, field type/value format badges.
- [x] Prevent disabling system fields in UI.
- [x] Add entry point from Character Screen.
- [x] Run targeted UI tests and confirm green.

### Task 6: Character Editor Uses Active Schema

**Files:**

- Modify: `src/features/story/StoryCharacterScreen.tsx`
- Modify: `src/features/story/StoryCharacterAssistantDrawer.tsx`
- Test: `tests/app/project-screen.test.tsx`

- [x] Add failing test: disabled fields disappear from character form and assistant proposal UI.
- [x] Load profile field schema for character editor.
- [x] Render enabled fields in schema order.
- [x] Filter assistant profile patch proposals to enabled `aiEditable` fields.
- [x] Include active field descriptions/prompt hints in character assistant prompt.
- [x] Run targeted tests and confirm green.

### Task 7: Final Verification

**Files:**

- All touched files.

- [x] Run `npx prettier --write` on touched supported files. SQL migration skipped by Prettier because no SQL parser is configured.
- [x] Run `git diff --check`.
- [x] Run `npm run lint`.
- [x] Run `npm run typecheck`.
- [x] Run targeted Vitest suites for shared IPC, DB repositories, IPC handlers, preload bridge, backend services, and project screen.
- [x] Update this plan checklist and summarize results.

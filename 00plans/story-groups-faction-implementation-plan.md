# Story Groups / Factions Implementation Plan

## Goal

Add first-class story groups as the next codex entity type after characters and locations. The UI should call the entity type "Группы", while the persisted story entity kind stays `faction`.

Relations remain later work. Groups are social containers: families, friend circles, clubs, institutions, informal communities, and other collective actors.

## Scope

- Seed group profile fields for new Story projects and Slice of life template selection.
- Show and edit group profile fields from the Story Hub.
- Add a dedicated group editor screen with delete, save, field settings, and an AI assistant.
- Add group layer support to the Story Hub canvas, including create-blank and create-from-draft tools.
- Extract groups from draft with the same quality-first multi-pass model workflow used for characters and locations: candidate search, validation, creative prose expansion, strict formatter.
- Keep tool-call payloads flat enough for local models.

## Data Model

Persist groups as `story_entities.kind_id = 'faction'`.

System fields:

- `label`: UI label, stored in `entity.label`, system, required, not AI-editable.
- `name`: narrative group name, stored in `attributes.name`, system, required, AI-editable.

Slice of life fields:

- `type`: family, friend group, village residents, club, institution, etc.
- `members_summary`: who belongs to the group, compactly.
- `role`: why the group matters in the story.
- `dynamics`: internal mood, hierarchy, alliances, pressure.
- `rules`: explicit and unspoken rules.
- `conflicts`: tensions and unresolved issues.
- `relations_summary`: links to characters, locations, scenes, and other groups.
- `extras`: short free-form notes.

## UI

Story Hub:

- Add a "Группы" layer button with its own color/tone and group frame.
- Do not filter other layers away; inactive entities remain faded, following current canvas behavior.
- Layer tools for groups:
  - open profile field settings;
  - create blank group;
  - create groups from draft.
- Node click opens the quick sidebar; deep edit opens the dedicated group screen.

Group editor:

- Route: `/projects/:projectId/story/groups/:groupId`.
- Header actions: back, profile fields, AI assistant, delete, save.
- Fields mirror the character/location editor shape but use group-specific labels and descriptions.
- AI assistant uses the existing story entity assistant drawer with a group-specific prompt/tool parser.

## AI Extraction

Layer tool "Создать группы из черновика":

1. Low-temperature candidate search finds possible groups only when a separate group profile is useful.
2. Low-temperature validation normalizes candidate names and rejects accidental person/location/event candidates.
3. Creative prose expansion builds a richer group profile from draft and profile-field descriptions.
4. Low-temperature strict formatter produces a flat structure for database writes.
5. Modal lets the user select which groups to create.

Prompt guardrails:

- A group is not a single person.
- A grouped mention like "Тёма и Димка" can be a candidate only if the story treats them as a recurring collective unit; otherwise it belongs to relations later.
- Preserve names from the draft. Do not beautify, nickname, gender-swap, or rename candidates.
- Prefer quality over speed or token savings.

## Verification

- App tests for:
  - group layer/profile-fields navigation;
  - blank group creation from layer tools;
  - group draft extraction multi-pass pipeline;
  - dedicated group editor save/delete;
  - group assistant flat tool-call proposal.
- Main service tests for story profile field seeds on project creation/template selection.
- Run:
  - `npm test -- --run tests/app/project-screen.test.tsx`
  - `npm test -- --run tests/main/services/backend-services.test.ts`
  - `npm test -- --run tests/main/db/postgres-migration-runner.test.ts`
  - `npm run typecheck`
  - `npm run lint`


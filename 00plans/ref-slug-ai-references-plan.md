# Ref Slug AI References Rewrite Plan

## Goal

Stop exposing database UUIDs to local models and AI-tool workflows. Story entities keep UUID `id` as the internal database/service key, while AI prompts, tool-call payloads, proposed diffs, and visible reference text use stable per-project `ref_slug` values such as `CH_MAKSIM_1` and `LC_DOM_BABUSHKI_1`.

## Decisions

- Add `ref_slug` to `story_entities`; the API-facing camelCase field is `refSlug`.
- Enforce uniqueness by project: `project_id + ref_slug`.
- Do not update `ref_slug` when `label` changes. Old chats, pending proposals, and saved tool outputs must keep resolving.
- Do not migrate existing data. Existing rows without `ref_slug` are unsupported for this refactor; the local test project will be recreated.
- Keep UUIDs internal for database rows, foreign keys, repository methods, semantic vector ids, jobs, messages, sessions, files, providers, and other non-story-entity ids.
- Use `refSlug` only for story entity references that can appear in model-visible text, tool-call JSON, proposed diffs, or user-entered reference text.
- Keep scene settings persisted with internal ids for `participants`, `npcAgents[].entityId`, `playerRoleEntityId`, and `references.storyEntityIds`; convert at UI/AI boundaries.
- Be forgiving while parsing model output: accept `refSlug` first, then exact label/name only as a fallback. Do not ask the model to use UUIDs.

## Ref Slug Format

Preferred generated shape:

```text
<PREFIX>_<TRANSLITERATED_LABEL>_<N>
```

Initial prefix map:

- `character` -> `CH`
- `location` -> `LC`
- `faction` -> `GR`
- `item` -> `IT`
- `quest` -> `QU`
- `rule` -> `CN`
- `species` -> `SP`
- `magic-system` -> `MG`

Examples:

- `CH_MAKSIM_1`
- `CH_ALINA_1`
- `LC_DOM_BABUSHKI_1`
- `GR_SEMYA_MAKSIMA_1`
- `CN_ZHERTVOPRINOSHENIE_1`

Generation rules:

- transliterate Cyrillic to Latin;
- uppercase;
- replace non-alphanumeric runs with `_`;
- collapse repeated `_`;
- trim leading/trailing `_`;
- use a kind fallback such as `CH_ENTITY` if the label has no usable characters;
- append the first free numeric suffix inside the project;
- never regenerate automatically after creation.

## Affected Areas

- Data model and schema:
  - `migrations/postgres`;
  - `src/main/db/schema.ts`;
  - `src/main/db/repositories/story-codex.ts`;
  - `src/main/db/repositories/story-character-agents.ts`;
  - `src/main/story/story-repositories.ts` if still used by tests/legacy paths.
- Shared DTO and validation:
  - `src/shared/story-codex.ts`;
  - `src/shared/story-character-agents.ts`;
  - `src/shared/story-settings.ts`;
  - `src/shared/ipc/contracts.ts`.
- Story services:
  - `src/main/services/story-codex-service.ts`;
  - `src/main/services/story-scenes-service.ts`;
  - `src/main/services/story-character-agents-service.ts`;
  - `src/main/services/story-runtime-service.ts`.
- Runtime prompts/context:
  - `src/main/story/story-runtime-context.ts`;
  - `src/main/story/story-canon-context.ts`;
  - `src/main/story/story-character-agent-runner.ts`;
  - `src/main/story/story-scene-completion.ts`.
- Renderer AI/tool surfaces:
  - `src/features/projects/story-scene-preparation-model.ts`;
  - `src/features/projects/StoryScenePreparationScreen.tsx`;
  - `src/features/story/StorySceneScreen.tsx`;
  - `src/features/story/StorySceneAssistantDrawer.tsx`;
  - `src/features/story/story-scene-assistant-tools.ts`;
  - `src/features/story/StoryProjectHub.tsx`;
  - `src/features/story/StoryCharacterAssistantDrawer.tsx`;
  - `src/features/story/StoryCharacterScreen.tsx`;
  - `src/features/story/StoryLocationScreen.tsx`;
  - `src/features/story/StoryGroupScreen.tsx`;
  - `src/features/story/StoryCodexDrawer.tsx`.

## Implementation Stages

### 1. Add Stable Entity Slugs

- [x] Add migration `migrations/postgres/0019_story_entity_ref_slug.sql`.
  - Add nullable `story_entities.ref_slug text`.
  - Add unique partial index on `(project_id, ref_slug)` where `ref_slug IS NOT NULL`.
  - Do not backfill existing rows.
- [x] Update `src/main/db/postgres-migrations.ts` and migration runner tests.
- [x] Update `StoryEntitiesTable` with `ref_slug: string | null`.
- [x] Add `src/main/story/story-entity-ref-slugs.ts` with:
  - prefix map;
  - Cyrillic transliteration;
  - `createStoryEntityRefSlugBase(kindId, label)`;
  - `createNextStoryEntityRefSlug({ projectId, kindId, label, existingSlugs })`.
- [x] Update `StoryCodexRepository.createEntity` to generate and persist `ref_slug`.
- [x] Keep `StoryCodexRepository.updateEntity` from touching `ref_slug`.
- [x] Add repository/service tests for:
  - generated slug from Cyrillic label;
  - collision suffixes;
  - uniqueness across project;
  - rename does not change slug;
  - old nullable rows fail with a clear error if listed after this refactor.

### 2. Expose Ref Slugs Through Shared Contracts

- [x] Add `refSlug` to `storyCodexEntityDtoSchema`.
- [x] Add `refSlug` to story character agent list/config DTOs where an agent row represents a character entity.
- [x] Keep existing `id`/`entityId` fields in DTOs for hidden internal actions, but stop rendering them as user/model-facing references.
- [x] Add `src/shared/story-entity-refs.ts` with pure helpers:
  - `formatStoryEntityRef(entity)` -> `Максим (CH_MAKSIM_1)`;
  - `createStoryEntityReferenceIndex(entities)`;
  - `resolveStoryEntityReference(reference, index)`, preferring exact `refSlug`, then exact label/name fallback;
  - `formatStoryEntityReferenceDirectory(entities)`.
- [x] Update IPC contract tests so `storyCodex:listEntities` and character agent DTOs require `refSlug`.
- [x] Update all story test factories to include `refSlug`.

### 3. Rewrite Scene Preparation First

- [x] Keep persisted scene setup internal:
  - `participants: string[]` still stores UUIDs;
  - `npcAgents[].entityId` still stores UUIDs;
  - `playerRoleEntityId` still stores UUID or `null`.
- [x] Change scene preparation drafts and textareas to display and accept slugs:
  - `participantsText` lines are `refSlug`;
  - `npcAgentsText` lines are `refSlug`;
  - selected player role displays `label (refSlug)`.
- [x] Resolve draft refs to UUIDs before calling `storyScenes:updatePreparation`.
- [x] Convert UUIDs back to slugs when deriving a draft from saved scene settings.
- [x] Rename AI-facing scene tool field from `playerRoleEntityId` to `playerRoleRefSlug`.
- [x] Keep parser compatibility for old `playerRoleEntityId` only as a fallback alias, but do not include it in prompts or examples.
- [x] Update `StorySceneAssistantDrawer` prompt to include an entity reference directory and examples using slugs.
- [x] Update scene proposal diff rendering to show `label (refSlug)`, not raw UUIDs.
- [x] Add tests for:
  - draft derivation maps saved UUIDs to slugs;
  - payload build resolves slugs to UUIDs;
  - unknown slug produces a visible validation error;
  - assistant patch with `playerRoleRefSlug` applies correctly;
  - old `playerRoleEntityId` alias is parsed but not prompted.

### 4. Rewrite Runtime And Canon Prompt References

- [x] Load a story entity reference directory for prepared scenes in `story-runtime-service`.
- [x] Pass the directory into `buildStoryRuntimeContext`.
- [x] Format narrator prompt scene references as:
  - `participants: Максим (CH_MAKSIM_1), Алина (CH_ALINA_1)`;
  - `npcAgents: CH_ALINA_1 enabled=true`;
  - `playerRole.refSlug: CH_MAKSIM_1` for character mode;
  - no raw entity UUIDs in model-visible scene setup.
- [x] Update `story-canon-context`:
  - entities list includes `label (refSlug)`;
  - event links use `role=label (refSlug)`;
  - relations use `source label (sourceRefSlug) -> target label (targetRefSlug)`.
- [x] Update character agent prompts:
  - selected NPC lookup remains by internal UUID;
  - model-visible agent identity uses `displayName (refSlug)`;
  - scene participants use formatted refs;
  - sanitized intent storage may keep internal `entityId`, but debug UI should also show `refSlug`.
- [x] Add provider-capture tests ensuring narrator, choices, canon, and character-agent prompts do not contain entity UUIDs and do contain the expected slugs.

### 5. Rewrite Hub Relation AI Tools

- [x] Replace relation validation tool fields:
  - from `sourceEntityId` / `targetEntityId`;
  - to `sourceRefSlug` / `targetRefSlug`.
- [x] Update relation scout and validation prompts in `StoryProjectHub.tsx` to say "use exact refSlug from the entity directory".
- [x] Update tool examples to use `CH_MAKSIM_1`, `LC_DOM_BABUSHKI_1`, etc.
- [x] Update relation candidate parsing:
  - read `sourceRefSlug` / `targetRefSlug` first;
  - accept old `sourceEntityId` / `targetEntityId` only as fallback;
  - resolve to internal UUIDs before candidate dedupe and persistence.
- [x] Update relation candidate UI and diff labels to show `label (refSlug)`.
- [x] Keep saved relations internal:
  - `story_relations.source_entity_id`;
  - `story_relations.target_entity_id`.
- [x] Add tests around `createRelationCandidatesFromToolCall`/related helpers, or extract those helpers into a smaller testable module if `StoryProjectHub.tsx` remains too large.

### 6. Sweep Remaining Story AI Workflows

- [x] Update `StoryCharacterAssistantDrawer`, `StoryLocationScreen`, `StoryGroupScreen`, and related assistant prompts to show the current entity as `label (refSlug)` and avoid raw UUIDs in prompt text.
- [x] Update profile proposal summaries/diffs where they mention related entities or current entity identity.
- [x] Update `StoryCodexDrawer` and relation lists to show slugs next to labels in visible entity references.
- [x] Update story completion review/canon promotion surfaces so event links and relation references render slugs.
- [x] Search for model-visible strings containing `entityId`, `sourceEntityId`, `targetEntityId`, `playerRoleEntityId`, and decide case by case:
  - internal logs/traces can keep UUIDs if not sent to the provider;
  - provider prompts and user-visible proposals must use slugs.
- [x] Update `00wiki/ai-interactive-story.md` after implementation to document entity reference codes.

### 7. Verification

Targeted checks during implementation:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/db/story-codex-repository.test.ts tests/main/services/story-codex-service.test.ts
npm test -- tests/app/story-scene-preparation-screen.test.tsx tests/main/services/story-scenes-service.test.ts
npm test -- tests/main/services/story-runtime-service.test.ts tests/main/services/story-character-agents-service.test.ts
npm test -- tests/app/project-screen.test.tsx tests/main/services/backend-services.test.ts
```

Full checks before commit:

```powershell
npm run lint
npm run typecheck
npm run test
npm run build
git diff --check
```

Final evidence:

- [x] `npm run lint`
- [x] `npm run typecheck`
- [x] `npm test -- tests/shared/story-entity-refs.test.ts tests/main/story/story-entity-ref-slugs.test.ts tests/shared/ipc-contracts.test.ts tests/main/db/story-codex-repository.test.ts tests/main/services/story-codex-service.test.ts tests/app/story-scene-preparation-screen.test.tsx tests/app/project-session-runtime.test.tsx tests/main/services/story-scenes-service.test.ts tests/main/services/story-runtime-service.test.ts tests/main/services/story-character-agents-service.test.ts tests/app/project-screen.test.tsx tests/main/services/backend-services.test.ts tests/app/story-relation-ai-tools.test.ts tests/app/story-session-screen.test.tsx tests/app/story-codex-drawer.test.tsx -- --runInBand`
- [x] `npm run test`
- [x] `npm run build`
- [x] `git diff --check`

Manual/local validation after the old project is deleted:

- create a fresh interactive story project;
- generate/import characters, locations, groups, canon facts, and relations;
- verify new entities get readable slugs;
- rename an entity and verify the slug remains unchanged;
- create/edit a scene using only slugs in participants, NPC agents, and player role;
- ask the scene assistant to patch participant and player role fields;
- run a narrator turn and inspect trace/provider request for absence of entity UUIDs;
- run relation tools and verify tool-call JSON uses `sourceRefSlug`/`targetRefSlug`.

## Acceptance Criteria

- New story entities always receive a stable `refSlug`.
- `refSlug` is unique within a project and not automatically changed on label/name edits.
- Scene assistant prompts and tool examples do not ask for UUIDs.
- Scene tool calls can update participants, NPC agents, and player role through slugs.
- Relation AI tools use `sourceRefSlug` and `targetRefSlug` in prompts and accepted JSON.
- Narrator, choice generation, canon context, and character-agent prompts show entity references as labels plus slugs.
- Proposed diffs and user-visible reference chips show `Максим (CH_MAKSIM_1)` style text.
- Repository/service persistence still uses UUIDs and existing foreign-key integrity.
- Existing non-story ids such as `projectId`, `sessionId`, `messageId`, provider ids, file ids, and vector ids are unchanged.

## Risks

- A broad rename from `entityId` to `refSlug` could accidentally touch internal database contracts. Keep the internal/external boundary explicit.
- Nullable `ref_slug` lets old rows exist, but any old project data can break story UI after the refactor. This is accepted because data migration is intentionally out of scope.
- Label fallback resolution can be ambiguous. It should only be fallback behavior; prompts must require exact `refSlug`.
- `StoryProjectHub.tsx` is large. Extracting relation reference parsing/helpers may be necessary to keep tests and edits reliable.
- Provider traces can still expose prompt text. After this rewrite, trace payloads should be checked for raw story entity UUIDs.

## Out Of Scope

- Migrating/backfilling current story entities.
- Replacing UUIDs for projects, sessions, messages, providers, files, jobs, semantic vector ids, or database foreign keys.
- Making `refSlug` user-editable in the first pass.
- Reworking all IPC field names to remove `entityId`; hidden bridge payloads may keep internal names as long as user/model-facing surfaces use slugs.

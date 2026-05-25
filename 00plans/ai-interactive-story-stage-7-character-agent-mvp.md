# Stage 7 - Character Agent MVP Implementation Plan

## Goal

Add the first manual Character Agent MVP for AI Interactive Story. A story scene can mark selected NPC character entities as agent-controlled during preparation, the runtime asks each enabled character agent for a private intent before the narrator turn, and the narrator receives only sanitized public intents. Agent private context must not leak to other agents, narrator prose, generated choices, or visible debug text.

## Context

- Rough plan: `00plans/ai-interactive-story-rough-plan.md`.
- Stage 6 plan: `00plans/ai-interactive-story-stage-6-story-ui-mvp.md`.
- Development rules: `00docs/development-rules-v1.md`.
- Existing story settings already include scene-level `npcAgents`:
  - `src/shared/story-settings.ts`
  - `src/features/projects/story-scene-preparation-model.ts`
  - `src/features/projects/StoryScenePreparationScreen.tsx`
- Existing story runtime and context:
  - `src/main/services/story-runtime-service.ts`
  - `src/main/story/story-runtime-context.ts`
  - `src/main/story/story-repositories.ts`
  - `src/main/db/schema.ts`
- Existing story UI debug:
  - `src/features/story/StorySessionScreen.tsx`
  - `src/features/story/story-session-model.ts`
- Existing bridge/contracts:
  - `src/shared/ipc/contracts.ts`
  - `src/shared/lib/electron-api.ts`
  - `src/preload/index.ts`
  - `src/main/ipc/register-ipc-handlers.ts`

## Decisions

- Stage 7 keeps agent ownership manual only. Scene preparation continues to decide which NPCs are active for a scene.
- Character agent configuration is stored in a dedicated `story_character_agents` table linked to `story_entities(id)`. Scene setup stores only manual selection in `sceneSetup.npcAgents`.
- Character agent run records are stored in a dedicated `story_character_agent_runs` table linked to the triggering user message and resulting narrator assistant message. Assistant message metadata stores only a sanitized summary for the existing per-turn debug UI.
- Agent outputs are compact JSON intents, not transcript messages.
- Character agents use the same provider/model as the narrator for this version.
- `storyCharacterAgents:list` is a renderer-safe selector endpoint and does not return `privateNotes`. `storyCharacterAgents:update` is the config endpoint that accepts and returns full config data.
- Each agent receives only public scene context plus its own entity summary/config/private notes. It does not receive another character agent's private notes or raw output.
- The narrator receives sanitized intents only: character id/name, public intent, possible speech/action, visible emotion, and public constraints. Private reasoning, secrets, private prompts, and raw provider text stay inside the isolated agent call and must not enter narrator context, message metadata, or visible debug UI.
- If the agent echoes private note fragments in its public JSON fields, Stage 7 redacts those fragments before storing metadata or building narrator context.
- If one agent run fails, the narrator still runs. The failed agent is recorded in metadata with an error, and the narrator context includes only successful sanitized intents.
- The preparation UI remains lightweight. It can select listed characters and auto-enable an unconfigured selected agent with safe public defaults, but it does not build the full codex drawer.

## Acceptance Criteria

- Character agent configuration can persist with enabled state, public persona prompt, private notes, goals, and boundaries in a project-scoped DB table linked to a character entity.
- A service method can list renderer-safe character agent selector data for a project and update a character entity's full agent config through typed IPC/preload.
- Scene preparation can show available configured character agents and persist manual agent selection as `sceneSetup.npcAgents`.
- During `storyRuntime.sendTurn`, `rollbackToMessage`, and `regenerateAssistantMessage`, enabled manual NPC agents from the confirmed scene setup run before the narrator.
- Character agent provider requests include the active scene, recent public transcript, current mechanics state, and only that character's own config/private notes.
- Agent provider requests do not include another character's private notes.
- Narrator provider requests include sanitized agent intents and do not include private notes or raw agent output.
- Assistant message metadata stores character agent debug data with sanitized intents, run ids, status, and errors. It must not store private notes, private prompts, or raw provider text that may contain private notes.
- Story debug modal shows character agent statuses/intents and never exposes private notes, private prompts, or raw agent request context.
- Generated choices continue to be tied to narrator turns and do not include raw/private character agent context.
- Existing chat, story preparation, story runtime, mechanics state, rollback/regenerate, and choice generation tests continue to pass.

## Implementation Steps

### 1. Shared contracts and agent config model

- [x] Add shared schemas in `src/shared/story-settings.ts` or a new focused `src/shared/story-character-agents.ts`:
  - `storyCharacterAgentConfigSchema`
  - `storyCharacterAgentPublicConfigSchema`
  - `storyCharacterAgentIntentSchema`
  - helpers for default/normalization.
- Recommended config fields:
  - `enabled: boolean`
  - `displayName: string`
  - `publicPersona: string`
  - `privateNotes: string`
  - `goals: string[]`
  - `boundaries: string[]`
  - `updatedAt: string | null`
- Recommended sanitized intent fields:
  - `entityId`
  - `displayName`
  - `status: 'ok' | 'error' | 'skipped'`
  - `publicIntent`
  - `speech`
  - `action`
  - `visibleEmotion`
  - `publicConstraints`
  - `error`
- [x] Add IPC DTO schemas in `src/shared/ipc/contracts.ts`:
  - `storyCharacterAgentDtoSchema`
  - `storyCharacterAgentListItemSchema`
  - `listStoryCharacterAgentsInputSchema`
  - `updateStoryCharacterAgentInputSchema`
  - channels `storyCharacterAgents:list` and `storyCharacterAgents:update`.
- [x] Add contract tests in `tests/shared/ipc-contracts.test.ts`.

### 2. Persistence and repository for character agents

- [x] Add migration `migrations/postgres/0015_story_character_agents.sql`.
- [x] Register it in `src/main/db/postgres-migrations.ts`.
- [x] Extend `src/main/db/schema.ts` with:
  - `story_character_agents`;
  - `story_character_agent_runs`.
- `story_character_agents` recommended columns:
  - `id text primary key`;
  - `project_id text not null references projects(id) on delete cascade`;
  - `entity_id text not null references story_entities(id) on delete cascade`;
  - `enabled boolean not null default false`;
  - `display_name text not null default ''`;
  - `public_persona text not null default ''`;
  - `private_notes text not null default ''`;
  - `goals_json jsonb not null default '[]'::jsonb`;
  - `boundaries_json jsonb not null default '[]'::jsonb`;
  - `settings_json jsonb not null default '{}'::jsonb`;
  - `created_at timestamptz not null default now()`;
  - `updated_at timestamptz not null default now()`;
  - unique `entity_id`.
- `story_character_agent_runs` recommended columns:
  - `id text primary key`;
  - `turn_run_id text not null`;
  - `project_id text not null references projects(id) on delete cascade`;
  - `session_id text not null`;
  - `agent_id text not null references story_character_agents(id) on delete cascade`;
  - `entity_id text not null references story_entities(id) on delete cascade`;
  - `user_message_id text not null references messages(id) on delete cascade`;
  - `narrator_assistant_message_id text references messages(id) on delete cascade`;
  - `status text not null check (status in ('ok', 'error', 'skipped'))`;
  - `sanitized_intent_json jsonb not null default '{}'::jsonb`;
  - `trace_json jsonb not null default '{}'::jsonb`;
  - `error_json jsonb`;
  - `created_at timestamptz not null default now()`.
- [x] Add trigger checks:
  - agent config `entity_id` must belong to the same project, be `kind_id = 'character'`, and not be deleted;
  - run `session_id`, `user_message_id`, `narrator_assistant_message_id`, agent, and entity must belong to the same project/session as applicable.
- [x] Add `src/main/db/repositories/story-character-agents.ts` with methods:
  - list active character agents by project;
  - upsert/update one character agent config;
  - list enabled agents by entity ids for a scene;
  - create run records;
  - attach the narrator assistant message id to run records;
  - rely on message FK cascade for rollback/regenerate branch cleanup.
- [x] Wire the repository into `src/main/db/repositories/index.ts`.
- [x] Add `src/main/services/story-character-agents-service.ts`:
  - `listCharacterAgents({ projectId })`
  - `updateCharacterAgent({ projectId, entityId, config })`
- [x] Wire service into `src/main/services/index.ts`.
- [x] Add repository/service tests:
  - migration coverage in `tests/main/db/postgres-migration-runner.test.ts`;
  - `tests/main/db/story-character-agents-repository.test.ts`;
  - `tests/main/services/story-character-agents-service.test.ts`.

### 3. IPC and preload bridge

- [x] Extend `src/shared/lib/electron-api.ts` with `StoryCharacterAgentsBridge`.
- [x] Expose `window.infinity.storyCharacterAgents` in `src/preload/index.ts`.
- [x] Register IPC handlers in `src/main/ipc/register-ipc-handlers.ts`.
- [x] Update tests:
  - `tests/preload/domain-api.test.ts`;
  - `tests/main/ipc/register-ipc-handlers.test.ts`.

### 4. Scene preparation UI manual selection

- [x] Add a project character-agent query in `src/features/projects/StoryScenePreparationScreen.tsx` using `window.infinity.storyCharacterAgents.list({ projectId })`.
- [x] Keep the existing textarea fallback, but add configured character checkboxes/list when data is available:
  - show active character name and enabled/configured state;
  - toggling a character updates `npcAgentsText`;
  - selected agents still persist through `buildStoryScenePreparationPayload`.
- [x] Auto-enable selected disabled/unconfigured listed agents with public defaults before confirming preparation.
- [x] Keep full preparation confirmation behavior unchanged.
- [x] Update tests in `tests/app/story-scene-preparation-screen.test.tsx`:
  - configured character agents render as selectable options;
  - selecting one persists `npcAgents: [{ entityId, enabled: true, agentMode: 'manual' }]`;
  - manual textarea ids still work when no configured characters exist or query fails.
  - ready/playing/completed scenes do not fetch or render the selector.

### 5. Character agent orchestration

- [x] Add `src/main/story/story-character-agent-runner.ts` with a focused API:
  - load configured agents for `sceneSetup.npcAgents` where `enabled === true`;
  - skip disabled/unconfigured/missing/non-character entities with debug status;
  - build one isolated provider request per agent;
  - parse compact JSON intent with tolerant code-fence/object extraction;
  - return sanitized narrator intents plus debug records.
- [x] Orchestration should run sequentially in Stage 7.
- [x] Agent prompt must include:
  - scene location/opening/possible developments;
  - participants;
  - current mechanics state;
  - recent public transcript;
  - this character's public persona, private notes, goals, and boundaries.
- [x] Agent prompt must not include:
  - other agents' private notes;
  - other agents' raw outputs;
  - narrator hidden mechanics extraction instructions.
- [x] Persist run records with redacted/sanitized trace data only. Do not persist private prompt text or private notes into message metadata.
- [x] Redact private-note echoes from parsed agent public intent fields before storage/debug/narrator context.
- [x] Cover runner behavior through repository/runtime service tests:
  - private notes are present only in that character's own request;
  - another character's private notes are absent;
  - parser accepts JSON with code fences;
  - invalid JSON records an error without throwing away successful agents.
  - persisted trace/debug data is redacted and does not contain private notes.

### 6. Runtime integration

- [x] Extend `createNarratorResponse` in `src/main/services/story-runtime-service.ts`:
  - after loading state and before `buildStoryRuntimeContext`, run character agents for `sendTurn`, rollback, and regeneration;
  - pass sanitized intents into story context;
  - merge character agent debug into assistant metadata.
- [x] Clean up branch-linked agent runs through message FK cascade when rollback/regenerate deletes and recreates narrator branches.
- [x] Extend `buildStoryRuntimeContext` in `src/main/story/story-runtime-context.ts` to accept sanitized character agent intents and format a narrator-visible section.
- [x] Update narrator prompt wording from stale Stage 4 text to current behavior:
  - choices remain separate;
  - mechanics/debug metadata must stay out of prose;
  - character intents are guidance, not direct transcript output.
- [x] Add service tests in `tests/main/services/story-runtime-service.test.ts`:
  - agent intent is requested before narrator call and appears in narrator context;
  - private notes do not appear in narrator context;
  - assistant metadata contains character agent debug;
  - rollback/regenerate rerun agents for replacement narrator branches.

### 7. Story debug UI

- [x] Extend `src/features/story/story-session-model.ts` with `getStoryCharacterAgentsDebug(message)`.
- [x] Extend `StoryDebugDialog` in `src/features/story/StorySessionScreen.tsx` to render a compact `characterAgents` debug row/section.
- [x] Ensure visible debug defaults to sanitized intent/status/error fields. Private notes, private prompts, and raw request context must never be shown.
- [x] Update `tests/app/story-session-model.test.ts` and `tests/app/story-session-screen.test.tsx`.

### 8. Verification and commit

Run targeted checks first:

```powershell
npm test -- tests/main/db/postgres-migration-runner.test.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/db/story-character-agents-repository.test.ts tests/main/services/story-character-agents-service.test.ts tests/main/services/story-runtime-service.test.ts tests/app/project-session-runtime.test.tsx tests/app/story-scene-preparation-screen.test.tsx tests/app/story-session-model.test.ts tests/app/story-session-screen.test.tsx
npm run typecheck
npm run lint
npm exec -- prettier --check 00plans/ai-interactive-story-stage-7-character-agent-mvp.md 00wiki/ai-interactive-story.md 00wiki/README.md 00wiki/_Sidebar.md migrations/postgres/0015_story_character_agents.sql src/shared/story-character-agents.ts src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/db/postgres-migrations.ts src/main/db/schema.ts src/main/db/repositories/index.ts src/main/db/repositories/story-character-agents.ts src/main/ipc/register-ipc-handlers.ts src/main/services/index.ts src/main/services/story-character-agents-service.ts src/main/services/story-runtime-service.ts src/main/story/story-runtime-context.ts src/main/story/story-character-agent-runner.ts src/features/projects/StoryScenePreparationScreen.tsx src/features/projects/StoryScenePreparationScreen.module.css src/features/story/story-session-model.ts src/features/story/StorySessionScreen.tsx tests/main/db/postgres-migration-runner.test.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/db/story-character-agents-repository.test.ts tests/main/services/story-character-agents-service.test.ts tests/main/services/story-runtime-service.test.ts tests/app/project-session-runtime.test.tsx tests/app/story-scene-preparation-screen.test.tsx tests/app/story-session-model.test.ts tests/app/story-session-screen.test.tsx --ignore-unknown
git diff --check
```

Then run broader project checks required by `00docs/development-rules-v1.md` if time permits:

```powershell
npm run test
npm run build
```

Commit after verification with a concise stage message, for example:

```powershell
git add 00plans/ai-interactive-story-stage-7-character-agent-mvp.md 00wiki migrations/postgres src tests
git commit -m "Add story character agent MVP"
```

## Verification Results

- `npm test -- tests/app/story-scene-preparation-screen.test.tsx` - passed, 1 file / 16 tests.
- `npm run typecheck` - passed.
- `npm run lint` - passed.
- `npm run test` - passed, 119 files / 1041 tests.
- `npm run build` - passed.
- `npm exec -- prettier --check ... --ignore-unknown` on touched files - passed.
- `git diff --check` - passed.

## Risks

- Private context leakage is the main risk. Tests must assert absence of private notes from other agent requests and narrator context.
- Dedicated tables add migration and repository scope, but they reduce private-context leakage and give rollback/regenerate a safer run history boundary.
- Sequential agent calls increase latency. Stage 7 favors correctness and debuggability; parallel execution can come later.
- The preparation UI can become noisy if it tries to become the codex. Keep it to manual selection and basic configured-agent hints.
- Agent failures must not block narrator turns unless every required runtime dependency fails before the narrator can run.

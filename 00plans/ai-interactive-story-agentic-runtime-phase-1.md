# AI Interactive Story Agentic Runtime Phase 1 Plan

Дата: 2026-06-04

Статус: completed implementation record.

Источник: `00docs/ai-interactive-story-agentic-runtime-pivot.md`.

## Goal

Build the first playable agentic runtime slice without implementing full psyche/phantom storage yet.

The target vertical slice:

```text
scene actors with controller assignment
-> OOC/player input split
-> planner frame
-> personal character agents
-> composer event frame
-> final writer/describer
-> debug metadata
```

## Boundary

Phase 1 introduces the new runtime path when a prepared scene has `sceneSetup.actors`.
Legacy `participants` and `npcAgents` remain readable during this slice so existing scenes/tests keep working while the new path is implemented and verified.

## Decisions

- Add `StorySceneActor` to shared story settings:
  - `entityId`
  - `controller: 'player' | 'ai-personal'`
  - optional `roleLabel`
  - optional `instructions`
- Keep legacy `participants` and `npcAgents` during Phase 1.
- New agentic pipeline is selected by non-empty `sceneSetup.actors`.
- `OOC` parsing is deterministic and handles one or more `(OOC: ...)` blocks in mixed input.
- Planner and composer can be provider-backed JSON passes in the new path.
- Existing character-agent isolation is reused as the personal-agent stage, then extended with `intent`, `line`, `feeling`, `noticed`, and `imageIntent` fields.
- Writer receives a composed event frame as a transient instruction and remains the only prose-streaming stage.
- Debug metadata stores sanitized pipeline details under `metadata.story.agentic`.

## Work Items

### 1. Shared actors and OOC model

- [x] Add scene actor schemas and types in `src/shared/story-settings.ts`.
- [x] Add or update IPC contract coverage for actor normalization and limits.
- [x] Add OOC input split helper in a focused shared module.
- [x] Test:
  - plain input has `playerAction` only;
  - pure `(OOC: ...)` has directive only;
  - mixed input splits both;
  - multiple OOC blocks are merged in order.

### 2. Personal agent output extension

- [x] Extend `src/shared/story-character-agents.ts` with:
  - `intent`
  - `line`
  - `feeling`
  - `noticed`
  - `imageIntent`
- [x] Update `src/main/story/story-character-agent-runner.ts` to parse and sanitize the extended output.
- [x] Preserve current public fields for compatibility until the full migration:
  - `publicIntent`
  - `speech`
  - `action`
  - `visibleEmotion`
  - `publicConstraints`
- [x] Test that `imageIntent` is accepted in debug and private notes are still redacted.

### 3. Agentic runtime pipeline

- [x] Add focused runtime helper module for:
  - input split;
  - planner request/parse fallback;
  - composer request/parse fallback;
  - event frame formatting for writer.
- [x] Integrate it into `createNarratorResponse` only for scenes with actors.
- [x] Use player action, not raw OOC text, for agent prompts and mechanics extraction.
- [x] Store full raw user content as transcript content, but store split metadata on user message.
- [x] Test:
  - planner runs before personal agents;
  - personal agents run before composer;
  - writer receives event frame;
  - OOC affects planner/composer but not writer as a character action.
- [x] Add a dedicated rollback/regenerate assertion that replacement branches rerun the agentic stages.

### 4. Debug UI/model

- [x] Extend story session debug model to read sanitized `story.agentic`.
- [x] Add debug row for `agentic` in `StoryDebugDialog`.
- [x] Ensure ref ids/private fields are masked consistently.
- [x] Test debug metadata rendering.

### 5. Verification

Targeted checks:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/app/story-session-model.test.ts tests/app/story-session-screen.test.tsx tests/main/services/story-runtime-service.test.ts
npm run typecheck
npm run lint
npm exec -- prettier --check 00docs/ai-interactive-story-agentic-runtime-pivot.md 00plans/ai-interactive-story-agentic-runtime-phase-1.md src/shared/story-settings.ts src/shared/story-character-agents.ts src/main/story/story-character-agent-runner.ts src/main/services/story-runtime-service.ts src/features/story/story-session-model.ts src/features/story/StorySessionScreen.tsx tests/shared/ipc-contracts.test.ts tests/app/story-session-model.test.ts tests/app/story-session-screen.test.tsx tests/main/services/story-runtime-service.test.ts --ignore-unknown
git diff --check
```

## Risks

- Provider call count changes can break existing tests. Gate the new path on `sceneSetup.actors` during Phase 1.
- Private notes must not leak through extended agent output or debug.
- Ref slug fail-fast must include actors without silently accepting stale internal ids.
- Rollback/regenerate must recreate pipeline metadata and not keep stale composer frames.

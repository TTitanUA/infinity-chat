# AI Interactive Story Rough Stage Breakdown And Risks

Source index: `00plans/ai-interactive-story-rough-plan.md`.

## Rough Stage Breakdown

### Stage 1 - Product Spec And Acceptance

- Define exact CYOA-like MVP experience.
- Define story versus roleplay boundary.
- Define story setup fields.
- Define light mechanics model and the default stat/state set.
- Define character agent isolation rules.
- Define scene lifecycle UX: prepare, play, complete, review updates.
- Define what counts as done for v2 story MVP.

### Stage 2 - Enable Story Project Creation

- Enable `interactive-story` selection in `NewProjectScreen`.
- Add story-specific wizard fields.
- Add Slice of life as the first genre mechanics template.
- Keep template stats editable by the user.
- Include the full eight-stat Slice of life template: physical condition, mental condition, mood, energy, stress, comfort, connection, and routine momentum.
- Add `projects:createStory` or generalize `projects:createChat` into a typed mode-specific creation service.
- Create project base without immediately forcing a long scene, or create an initial scene setup draft.
- Route story sessions to a story screen placeholder.
- Add unit/component tests for creation flow.

### Stage 3 - Scene Preparation

- Add scene/session setup persistence.
- Add scene setup UI for location, participants, manually selected NPC agents, opening situation, possible development directions, and soft length target.
- Make scene setup a dedicated controlled screen with explicit user confirmation before play starts.
- Allow the user to decide which lore/files/canon references enter the scene context.
- Allow required preparation fields to vary by story type/template.
- Create sessions as scenes.
- Add tests for scene setup validation and session creation.

### Stage 4 - Story Runtime Skeleton

- Extract shared conversation runner from chat runtime.
- Add `storyRuntime` IPC contract and preload bridge.
- Build story system prompt from project/session/story settings.
- Add scene preparation to narrator context.
- Stream story turns into the existing messages table.
- Reuse existing rollback/regenerate mechanics.
- Add runtime/service tests.

### Stage 5 - Lightweight Mechanics State

- Add story state persistence.
- Add current stats/flags/scene to context.
- Parse and validate assistant state deltas.
- Apply deltas after completed story turns to session state/session memory only.
- Restore/recompute state after rollback/regenerate.
- Add tests for deterministic state updates and rollback safety.

### Stage 6 - Story UI MVP

- Implement `StorySessionScreen` using the existing project/session route.
- Provide a story-specific composer and transcript presentation.
- Allow custom actions when choices are hidden or ignored.
- Add a separate choice generation action/request.
- Store generated choices separately from narrator prose.
- Add per-turn debug actions for mechanics and agent output.
- Add production story debug views for mechanics applied, NPC choices/intents, stats, state deltas, and generated choices.
- Keep technical provider/request traces in dev trace UI.
- Add scene length indicator with manual-only completion.
- In early MVP, show raw scene length signals in dev/debug without enforcing thresholds.
- Keep existing message actions where appropriate.
- Add context indicator and trace access.
- Add component tests and smoke coverage.

### Stage 7 - Character Agent MVP

- Add character agent persistence and service methods.
- Add agent configuration UI for character entities.
- Add manual agent selection during scene setup.
- Run enabled character agents before narrator turn.
- Pass sanitized agent intents into narrator context.
- Store agent run traces without exposing private context to other agents.
- Add tests for context isolation and narrator orchestration.

### Stage 8 - Codex Read/Write UI

- Expose story repositories through services and IPC.
- Add codex drawer with entity/event/relation tabs.
- Add manual create/edit/archive flows.
- Add character agent controls to character entries.
- Add tests for service validation and UI behavior.

### Stage 9 - Story Context In Runtime

- Retrieve story entities/events/relations.
- Add `storyCanon` context segment with token budget.
- Include story context in provider requests.
- Add trace/context dialog visibility.
- Add tests for inclusion, trimming, and project/session scoping.

### Stage 10 - Scene Completion And Canon Update

- Add explicit scene completion flow.
- Generate scene summary and update packet.
- Let the user approve/edit/reject session memory, canon, entity, relation, and lore/file update proposals.
- Promote only approved scene outcomes into project memory and durable canon.
- Persist approved durable lore changes as user-reviewed canon/patch notes first, not automatic rewrites of source lore files.
- Store approved durable lore changes in structured DB rows first.
- Preserve rejected or unpromoted scene memory as session-only history.
- Add tests for review packet validation and approved update persistence.

### Stage 11 - Session Memory Extraction

- Add extraction prompt/parser.
- Add background job after completed story response.
- Save session-scoped memory/state/canon candidates only while the scene is active.
- Add review/approve/reject UI.
- Add tests for parsing, validation, failure fallback, and job behavior.

### Stage 12 - Narrative Semantic Retrieval

- Wire narrative entity/event indexing to Qdrant.
- Retrieve relevant story canon semantically for a turn.
- Add reindex behavior and cleanup on project deletion.
- Add tests for indexing, deletion, and retrieval filters.

### Stage 13 - Polish, Docs, E2E

- Update `00wiki` after behavior ships.
- Add e2e smoke: create story project, prepare a scene, send first turn, generate choices separately, choose an option, stream response, inspect mechanics/agent debug, complete scene, review updates, open codex.
- Run required verification: `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build`.

## Main Risks

- If story mode directly forks chat runtime too early, duplicated streaming/context/trace logic will become expensive.
- If story context is invisible in debugging, continuity failures will be hard to diagnose.
- If automatic extraction writes directly to project canon, the app may preserve hallucinations too confidently.
- If mechanics are too hidden, users will not understand why the narration changed.
- If mechanics are too strong, the mode will stop feeling like interactive fiction and start feeling like an unfinished RPG.
- If character agents leak private context into each other, the feature will break the user's trust in agent isolation.
- If character agent calls run before the narrator every turn, latency can become noticeably worse.
- If separate choice generation is not cached/tied to turn state, choices may drift from the story beat they belong to.
- If scene sessions run too long, summaries and state updates will become noisy; the soft limit needs real UX support.
- If canon promotion is too automatic, long-term lore files may accumulate contradictions.
- If session memory can leak directly into project memory, temporary scene facts may pollute long-term continuity.
- If scene preparation can be bypassed or auto-filled without review, the user loses control over what the scene and project contain.
- If setup asks too much, users may never reach the first story turn.
- If Story and Roleplay boundaries are fuzzy, both modes will pull architecture in different directions.
- Existing project deletion currently cleans file and memory vectors; narrative entity/event vectors will also need cleanup.

## Resolved For Rough Plan

- Minimal Slice of life scene preparation: location, participants, and opening situation.
- First-class story-active lore base: world/setting, characters, locations, relationships, routines/schedules, commitments/tasks, events, canon notes, mechanics state, and source files.
- Slice of life default stats: all eight proposed stats, with tuning after real scenes.
- No open product questions remain for this rough plan. Remaining uncertainty is implementation calibration: exact DB fields, thresholds, UI layout, prompts, validation, and test boundaries.

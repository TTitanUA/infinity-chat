# AI Interactive Story - Rough Implementation Plan

> Status: rough discussion draft. This is not yet a stage-by-stage execution plan.
>
> Superseded note (2026-06-06): mechanics-heavy parts of this rough plan are historical. New Story work
> must follow `00docs/ai-interactive-story-story-first-guardrails.md`,
> `00docs/ai-interactive-story-agentic-runtime-pivot.md`, and
> `00docs/ai-interactive-story-subjective-runtime-roadmap.md`.

## Goal

Add `AI Interactive Story` as the next project mode: a choose-your-own-adventure style interactive narrative experience that reuses the existing chat foundation where it makes sense, but introduces story-specific creation flow, runtime context, narrative state, lightweight game mechanics, optional character agents, and UI.

The first useful version should let a user create a story project, start a chapter/session, choose or write the next action, receive streamed narration from the AI narrator, and keep a lightweight story canon plus minimal game state that influences later narration.

## Accepted Direction

- The mode is closer to choose-your-own-adventure than to open chat.
- The AI is the narrator. The user controls how the story proceeds.
- Generated choices are optional per project/session/user preference. The user may hide choices entirely and continue through freeform actions.
- Choice generation must be a separate runtime request from narration. The app should not require every narrator response to include choices inline.
- Mechanics exist in the first version, but are not shown directly inside story prose.
- Mechanics, state deltas, and character-agent outputs must be inspectable for story debugging through a per-turn button, modal, or side panel tied to the message/step.
- The model is the same for narrator and character agents in this version.
- Character-agent control is manual before a scene/session starts. No automatic agent ownership switching during the scene in the first version.
- During a scene, memory updates are session-scoped only. They represent active scene changes, temporary discoveries, unresolved facts, and current-state notes.
- Project memory and project canon are updated only after the scene completion step.
- Files hold long-term lore/canon. Session memory holds active changes while a scene is running. The design must include a user-controlled process for promoting accumulated scene changes back into project memory and durable canon.
- A project is the story base: lore, memory, files, canon, settings, reusable characters, and global state.
- A session is one scene. It should have a soft length limit to avoid overextended scenes.
- Every scene has preparation, play, and completion phases.
- Scene preparation is a separate controlled screen with explicit user actions. The user decides what enters the scene, what enters the project, and in what form.
- First target genre template: Slice of life.
- For Slice of life, the minimal required scene preparation is location, participants, and opening situation. Other preparation fields are optional guidance.
- Slice of life starts with all eight proposed default stats: physical condition, mental condition, mood, energy, stress, comfort, connection, and routine momentum. The exact set can be tuned after real usage.
- Choice generation returns one compact result, not a stream.
- Scene completion is manually triggered only. Scene length metrics should be collected and visible in dev/debug first, without hard limits, so thresholds can be tuned after several real scenes.
- Canon is DB-first. Store as much story data as possible in structured database rows instead of relying on freeform RAG over arbitrary lore documents.
- Durable lore/file updates should use the simplest transparent approach first: create user-reviewed canon notes or patch notes in the database instead of rewriting existing lore documents automatically.
- Production debug UI shows story-facing diagnostics such as mechanics applied, NPC action choices, stats, state deltas, generated choices, and agent intents. Dev traces remain technical request/runtime diagnostics like the existing chat trace.

## Current Foundation

Already useful from the existing chat implementation:

- Projects already support `chat`, `interactive-story`, and `roleplay` at the schema/contract level.
- The new project wizard already shows Story as a disabled project type.
- Project/session/message persistence is ready for long histories.
- Chat runtime already handles provider/model selection, streaming responses, rollback, regeneration, editing, search, traces, context budget, recent-window trimming, summaries, memory, and file context.
- Project settings already support project and session system prompts.
- Shared UI primitives, modal/drawer patterns, settings overlays, project/session hub, and command palette can be reused.
- Story persistence foundations already exist:
  - `story_entity_kinds`
  - `story_entities`
  - `story_events`
  - `story_event_entities`
  - `story_relations`
- Qdrant collection names and semantic point mappers already exist for narrative entities and narrative events, but indexing/retrieval is not wired into the runtime yet.

## MVP Shape

Recommended MVP: story mode as a specialized conversation runtime with a small narrative state layer, not a full game engine.

The user sees a story session that feels more like an interactive narrative than a utility chat:

- The composer asks for the player's next action, instruction, or scene direction.
- The user can either pick one of the generated choices, request choices separately, or write a custom action.
- The AI acts primarily as narrator, not as a general assistant.
- The assistant response is rendered as the next story beat.
- Each turn may update a small set of stats, flags, relationships, inventory items, or scene variables.
- Stats and mechanics influence narration, available choices, risk, and consequences, but should not turn the app into a crunchy RPG system.
- The user can optionally delegate selected characters to separate agents with isolated character context.
- Existing chat controls remain where useful: regenerate, edit, rollback, copy, search, trace.
- A story/codex drawer shows known characters, locations, factions, items, events, and relations.
- The first version should keep the transcript as canonical source of truth and treat story tables as derived/curated narrative state.

Avoid in MVP:

- Full visual novel engine.
- Complex branching timeline UI.
- Multiplayer/server mode.
- Advanced graph editor.
- Heavy stat systems, dice simulation, skill trees, classes, combat grids, or economy systems.
- Mandatory structured JSON output shown to the user.
- Heavy worldbuilding workflow before the user can start writing.

## Product Boundary

`AI Interactive Story` should differ from normal Chat in three ways:

1. Creation flow collects story-specific setup.
2. Runtime prompt and context assembly include story goals, canon, current scene preparation, recent narrative state, lightweight mechanics state, optional character agent outputs, and optional files/memory.
3. UI exposes story affordances: scene preparation, scene-first transcript, next-action composer, optional choice generation, minimal state debugging, and codex/canon review.

It should differ from future `AI Roleplay` by keeping the user in player/director mode while the AI remains the narrator. Roleplay can later focus on direct in-character dialogue, while Story focuses on scenes, choices, consequences, and narrated progression.

## Proposed Architecture

### Project Type And Setup

Enable `interactive-story` in the new project wizard.

Story setup fields should likely include:

- title;
- genre or tone;
- short premise;
- protagonist/player role;
- narration preference: first/second/third person;
- response style: choices, freeform, or hybrid;
- default number of choices per turn;
- whether choices are shown by default;
- mechanics profile: off, light, or custom;
- initial lightweight stats, if mechanics are enabled;
- genre mechanics template;
- whether character agents are enabled by default;
- NSFW flag;
- provider and chat model;
- memory/files toggles.

The service should create an `interactive-story` project with a default session, probably titled `Глава первая` or `Начало`.

Store story setup under `projects.settings_json.story`, for example:

```json
{
  "story": {
    "genre": "urban fantasy",
    "premise": "A courier discovers a city under the city.",
    "playerRole": "protagonist",
    "narration": "second-person",
    "responseMode": "hybrid",
    "choicesPerTurn": 3,
    "showChoicesByDefault": true,
    "mechanics": {
      "profile": "light",
      "templateId": "urban-fantasy-investigation",
      "stats": [
        { "id": "courage", "label": "Courage", "value": 1, "min": -3, "max": 3 },
        { "id": "trust", "label": "Trust", "value": 0, "min": -3, "max": 3 }
      ]
    },
    "characterAgentsEnabled": true
  },
  "settingsVersion": 2
}
```

### Scene Lifecycle

The core loop is:

1. Project stores the story base: long-term lore/canon, files, memory, reusable characters, global settings, and durable world state.
2. User starts a new session as a new scene.
3. Before play, the user prepares the scene:
   - location, required for Slice of life;
   - participating characters, required for Slice of life;
   - scene opening situation, required for Slice of life;
   - which NPCs are controlled by isolated character agents;
   - expected direction, mood, pressure, or possible developments;
   - soft length target;
   - relevant lore, file, or canon references.
4. The scene plays through narrator turns and user actions. During this phase the app may update only session-scoped memory/state, not project memory or durable canon.
5. When the scene ends, the app summarizes what happened and prepares proposed updates.
6. The user reviews and approves updates:
   - scene summary;
   - new/changed canon facts;
   - session memory entries to promote into project memory;
   - character/entity/relation updates;
   - long-term lore/file updates when needed.
7. Approved changes become part of the project base for later scenes.

The scene preparation should describe possible development directions, not a deterministic line. It is guidance for the narrator and agents, not a script.

Scene preparation must be a dedicated screen, not an implicit chat prompt. It can offer AI-assisted drafts or suggestions later, but every material action is controlled by the user:

- choose or create the scene location;
- choose participating characters;
- decide which NPCs are controlled by character agents;
- write/edit opening situation;
- write/edit possible developments and dramatic accents;
- select relevant lore/files/canon references;
- confirm soft length target;
- start the scene only after explicit confirmation.

Scene length should start as an observed diagnostic, not an enforced constraint. The UI should not hard-stop the user. In early MVP, show the underlying scene-length signals in dev/debug so real scenes can tune thresholds.

Use a composite scene length signal rather than one metric:

- turn count: how many user/narrator exchanges happened;
- prose volume: approximate generated prose size;
- session memory pressure: how many session memory candidates/state changes accumulated;
- event density: how many meaningful events, decisions, or relation changes happened;
- scene objective status: whether the opening situation has reached a natural pause or resolution;
- unresolved threads: whether new issues are still actively opening rather than closing.

Possible future indicator:

- `Fresh`: scene is still early.
- `Developing`: enough material exists, but no wrap-up pressure.
- `Ready to wrap`: at least two length signals are high or the main scene objective is mostly resolved.
- `Overextended`: several signals are high; completion should be suggested, but still manual.

For the first implementation, do not enforce these thresholds. Collect and show the raw signals first. After a few real scenes, tune the thresholds and only then let the narrator gently steer toward closure.

### Runtime

Extract the reusable core of `chatRuntime:sendMessage` into a lower-level conversation runner, then expose a story-specific runtime endpoint:

- `storyRuntime:sendTurn`
- `storyRuntime:generateChoices`
- `storyRuntime:regenerateTurn`
- `storyRuntime:rollbackToTurn`
- `storyRuntime:getContextState`
- `storyRuntime:prepareScene`
- `storyRuntime:completeScene`

The story runtime should reuse:

- provider adapters;
- streaming event plumbing;
- message persistence;
- trace recorder;
- context budget;
- recent message window;
- summaries;
- memory retrieval;
- file retrieval.

Story runtime adds:

- story base system prompt;
- story setup prompt from `settings_json.story`;
- narrative canon context from entities/events/relations;
- lightweight game state context;
- user-visible choices policy;
- optional isolated character agent outputs;
- turn metadata parser for choices and state deltas;
- separate choice generation from the latest story state;
- scene preparation and completion summaries;
- post-response session memory/state extraction job.
- scene-completion canon promotion job controlled by user approval.

Open question: whether story runtime should have its own IPC stream event type or reuse `ChatStreamEvent` with a more generic name. For implementation speed, reusing the existing event shape is fine if UI isolation remains clean.

### Turn Model And Choices

Each story turn should persist normal user/assistant messages, plus story-specific metadata.

User turn metadata can record:

- selected choice id, if the user picked a generated choice;
- custom action text, if the user ignored choices;
- visible state at the time of the action;
- active scene key;
- active character agents.

Assistant turn metadata can record:

- state deltas;
- newly observed entities/events/relations;
- narrator notes for debugging;
- character agent run ids, if agents participated.

Choice generation metadata can record:

- choice id;
- short label;
- action text to submit if picked;
- tone/risk tags;
- hidden mechanic hooks;
- why the choice was offered.

The visible assistant response should remain readable prose. The structured metadata should be parsed from a hidden provider response format or a second internal extraction pass, then stored separately from the final prose shown to the user. Generated choices are requested separately from the latest story state and can be hidden entirely when the user wants pure freeform control.

`storyRuntime:generateChoices` should return one compact result. It should be tied to the current assistant turn/story state so choices cannot drift from the prose they belong to.

### Lightweight Game Mechanics

Mechanics should be present in the first version, but intentionally small.

Recommended state model:

- `stats`: small numeric values such as courage, suspicion, fatigue, trust, resources, or danger.
- `flags`: boolean or enum story facts such as `hasKey`, `gateOpen`, `knownByGuards`.
- `inventory`: simple item list, probably represented as story entities of kind `item` plus current ownership metadata.
- `relationships`: lightweight relation strength or attitude values between entities.
- `scene`: current location, story time, active characters, and active objective.

Mechanics should influence narration in three ways:

1. The narrator sees current state and uses it when resolving consequences.
2. Generated choices can use state internally for requirements, risk, and consequences.
3. State deltas from a turn are saved and inspectable through a debug affordance.

Mechanics should not be written directly into story prose unless the user or story style explicitly calls for it. Under a story beat, the UI should provide an inspect action that opens the mechanics/debug view for that turn:

- state before;
- state deltas;
- state after;
- mechanics/rules involved;
- choice metadata, if choices were generated;
- character-agent intents used by the narrator;
- canon/memory updates proposed by the turn.

The app should not try to become the single source of all game truth immediately. For MVP, the runtime can use a validated JSON state object stored per project/session, while canon entities/events remain the richer narrative memory.

Potential persistence options:

- Quick option: store current state under `sessions.settings_json.storyState` and turn deltas in `messages.metadata_json.story`.
- Cleaner option: add `story_states` and `story_turns` tables for queryable state snapshots and deltas.

Recommendation: add dedicated story state tables before automatic extraction, because rollback/regenerate must be able to restore state predictably.

Genre templates should seed suggested stats and mechanics. Templates are not mandatory fixed systems; they are starting points the user can edit during project creation.

Example templates:

- Slice of life: physical condition, mental condition, mood, energy, stress, connection, comfort, routine momentum.
- Mystery: suspicion, clues, danger, trust.
- Fantasy adventure: courage, magic strain, supplies, faction heat.
- Horror: dread, resolve, exposure, safe havens.
- Political intrigue: influence, suspicion, leverage, reputation.
- Survival: stamina, supplies, injuries, morale.

Recommended first template: Slice of life.

Slice of life should avoid win/lose pressure. Its mechanics should create gentle consequences, social texture, and everyday pacing:

- `physicalCondition`: bodily state such as rested, tired, hungry, sick, injured, overstimulated, relaxed.
- `mentalCondition`: cognitive/emotional capacity such as clear, distracted, anxious, overwhelmed, focused, numb.
- `mood`: current emotional tone, from low to bright.
- `energy`: ability to keep engaging before needing rest.
- `stress`: accumulated pressure from awkward moments, obligations, conflict, or overstimulation.
- `comfort`: how safe and settled the current scene feels.
- `connection`: overall social warmth in the current scene; character-specific relationships can still live in relations.
- `routineMomentum`: whether daily plans are flowing or slipping.

Supporting mechanics:

- Time blocks: morning, afternoon, evening, night.
- Commitments: small obligations such as work shift, class, errand, promise, visit, message to answer.
- Relationship nudges: small relation deltas from attention, honesty, avoidance, shared activity, or missed commitments.
- Scene tone tags: cozy, awkward, reflective, busy, tense, playful.
- Gentle consequence flags: `runningLate`, `needsRest`, `promisePending`, `openedUp`, `missedSignal`, `sharedMemory`.

The narrator should use these mechanics to shape opportunities and emotional consequences, not to punish the player. Debug UI can show which mechanics affected a turn.

### Character Agents

Some characters can optionally be controlled by separate agents with isolated context.

Important constraints:

- Character agents are opt-in per character.
- Character agents should be linked to `story_entities` where `kind_id = 'character'`.
- Each character agent has its own prompt, goals, personality notes, private memory, model/provider override if needed, and enabled/disabled state.
- An agent only receives public scene context, approved canon visible to that character, and its own private context.
- An agent must not receive another character agent's private context.
- Agent outputs should not directly append to the transcript by default.
- In this version, all character agents use the same model/provider as the narrator.
- In this version, agent-controlled NPCs are selected manually during scene preparation.

Recommended orchestration:

1. User picks/writes the next action.
2. Story runtime uses the scene preparation to identify active manually enabled character agents.
3. Each relevant character agent receives an isolated prompt and returns a compact intent: what they try, say, hide, or feel.
4. The narrator receives the public story context plus sanitized agent intents.
5. The narrator writes the final story beat and choices.
6. Agent runs are stored in trace/internal tables and can be inspected in dev/debug UI.

This keeps the AI narrator in charge of prose consistency while allowing individual characters to have independent motivations and private knowledge.

Persistence likely needs new tables:

- `story_character_agents`
- `story_character_agent_memories` or a scoped reuse of existing memory with metadata;
- `story_character_agent_runs`

For MVP, character agents can run sequentially to keep implementation simpler. Parallel execution can come later if latency becomes painful.

Agent run output should be hidden from story prose by default, but inspectable from the same per-turn debug view as mechanics.

### Story Context

Add a story context retriever that can build one or more provider messages from:

- scene preparation;
- active assistant-visible story entities;
- recent canon story events for the current session/project;
- important relations;
- current lightweight state;
- recent turn choices and consequences;
- sanitized character agent intents;
- session-scoped memory accumulated during the current scene;
- active summary;
- pinned/relevant memory;
- selected file chunks.

Long-term canon priority:

- Files are treated as durable lore/canon source material.
- Story entities/events/relations represent structured canon and recent scene outcomes.
- Session memory represents active evolving changes, pending facts, temporary discoveries, and current-state notes while a scene is running.
- Project memory represents user-approved story facts and working continuity that should carry across scenes.
- Scene completion promotes reviewed session memory/canon changes back into project-level memory and durable canon, and can produce file/lore update proposals when long-term source material should change.
- No project memory or durable canon update should be committed without explicit user approval.
- Canon should be stored in the database first, with structured rows and explicit source links. Semantic retrieval should index approved DB entities/events/notes with payload references, not depend on dumping arbitrary raw lore text into RAG.

The context assembly should record decisions in traces. There are two possible implementation paths:

- Quick path: inject story context as an extra system message through the existing chat context assembler.
- Cleaner path: extend context segment types with `storyCanon` so budget/debug UI can show it separately.

Recommendation: start with a dedicated `storyCanon` segment, because this mode lives or dies by continuity debugging.

### Story State And Codex

Expose typed backend services and IPC contracts for:

- list story entity kinds;
- list/create/update/archive story entities;
- list/create/archive story events;
- list/create/update/archive story relations;
- list event links;
- maybe search story canon later.

The UI should start with a codex drawer rather than a permanent sidebar:

- Entities tab.
- Events tab.
- Relations tab.
- Draft updates tab, if extraction creates reviewable drafts.
- Scene completion review tab.
- Per-turn debug modal or side panel opened from story beat actions.

Use existing shared modal/drawer/button/input patterns, and move reusable pieces into `src/shared` if they become generic.

### Lore/Codex Sections Draft

These are lore sections, not just flat entity kinds. All sections are needed conceptually, but each section should have a configurable scope: which fields exist, how visible the section is in the UI, whether it participates in scene preparation, and how strongly it enters narrator context.

All lore records should share a common core:

- `id`;
- `projectId`;
- `section`;
- `title` or `name`;
- `aliases`;
- `summary`;
- `description`;
- `status`: active, archived, deleted;
- `canonStatus`: draft, proposed, approved, contradicted, deprecated;
- `visibility`: private, assistant-visible, user-visible;
- `tags`;
- `sourceRefs`: scenes, messages, files, canon notes, user edits;
- `confidence`;
- `createdAt`;
- `updatedAt`.

Each lore section should have a scope configuration:

- `enabled`: whether the section is active for the project/template.
- `uiMode`: first-class tab, nested section, hidden/advanced, or canon-note-only.
- `fieldScope`: minimal, standard, expanded, or custom.
- `scenePreparationRole`: required, optional, suggested, or unused.
- `sceneCompletionRole`: auto-suggest, manual-only, review-only, or unused.
- `contextPriority`: high, normal, low, or never automatic.
- `memoryPolicy`: session-only, promotable-to-project, project-only, or durable-canon.
- `agentVisibilityPolicy`: visible to all agents, selected agents, narrator-only, or user-only.
- `semanticIndexing`: enabled only after approval, disabled, or manual.

Recommended lore sections:

- **World/setting**: global premise, genre, tone, boundaries, current era, ordinary rules of the world.
- **Locations**: places, rooms, workplaces, schools, homes, routes, neighborhoods, atmosphere, access rules.
- **Characters**: identity, profile, appearance, personality, goals, fears, boundaries, voice, private notes, agent settings.
- **Groups/factions**: families, friend groups, workplaces, clubs, institutions, online communities, informal circles.
- **Relationships**: source character, target character/group, relation type, closeness, tension, trust, history, current unresolved issue.
- **Objects/items**: meaningful possessions, gifts, documents, tools, keys, phones, clothes, keepsakes, ownership, location.
- **Routines/schedules**: recurring daily/weekly patterns, obligations, work/class shifts, habits, commute, sleep rhythm.
- **Commitments/tasks**: promises, errands, appointments, deadlines, social plans, pending replies.
- **Events**: scene outcomes, past incidents, turning points, small daily moments worth remembering.
- **Timeline/time state**: date/time block, season, chronology, elapsed time, upcoming events.
- **Rules/norms**: social norms, household rules, workplace rules, cultural expectations, personal boundaries.
- **Themes/motifs**: recurring emotional subjects, story motifs, tonal constraints, desired pacing.
- **Conflicts/threads**: unresolved questions, relationship tension, practical problems, secrets, dilemmas, open loops.
- **Secrets/unknowns**: facts known only to user, narrator, specific character agents, or hidden from all but future reveal.
- **Mechanics templates/state**: stat definitions, current values, flags, inventory links, relationship mechanic hooks.
- **Canon notes/patch notes**: user-approved durable summaries and corrections that become project-level canon.
- **Source files**: uploaded lore/source material metadata, extraction status, approved references, derived canon links.

For Slice of life MVP, all lore sections can be visible conceptually, but the first-class implemented and story-active base should be:

- world/setting;
- characters;
- locations;
- relationships;
- routines/schedules;
- commitments/tasks;
- events;
- canon notes;
- mechanics state;
- source files.

Other sections should still exist in the data model/config and can be visible as nested, advanced, or canon-note-only sections until they need full workflow support.

### Session Memory Extraction And Canon Promotion

After each completed assistant story beat, enqueue a background job to extract narrative deltas:

- new/updated characters, locations, factions, items, quests, rules;
- canon event summary;
- entity-event links;
- relation changes;
- contradictions or uncertain facts.

During active scene play, these extracted deltas must stay session-scoped:

- session memory candidates;
- session state deltas;
- draft event summaries;
- proposed entity/relation updates linked to the current scene.

The first safe version should not silently rewrite project canon. Suggested policy:

- create scene-local draft event summaries while the scene is active;
- create/update entities only as scene-local drafts/proposals while the scene is active;
- let the user approve, edit, reject, or promote important canon changes during scene completion review.

If we do not want a new proposal table yet, we can use:

- `story_events.status = 'draft'` for pending events;
- entity `attributes_json.pendingUpdates` for pending entity changes as a temporary MVP compromise.

Cleaner long-term option: add explicit `story_canon_candidates` / `story_canon_events` tables for review workflow.

Scene completion should produce a review packet before writing durable canon:

- human-readable scene summary;
- state changes;
- character updates;
- relation updates;
- newly discovered lore;
- contradictions or uncertainty;
- session memory items proposed for promotion into project memory;
- suggested canon/file updates.

The user confirms, edits, or rejects this packet. Only approved changes update project memory/canon and become available to the next scene. The user controls what enters the project and in what final wording/shape.

For MVP, durable lore/file updates should not rewrite existing lore documents automatically. The simplest transparent approach is:

- create a scene completion patch note/canon note;
- link it to the scene and source messages;
- let the user edit it before approval;
- treat approved notes as durable canon context for future scenes;
- defer direct lore document rewriting until a later explicit tooling step.
- store approved notes as structured DB rows first; optional export to user-visible files can come later if needed.

### UI

Add `src/features/story` rather than overloading `src/features/chat`.

Likely components:

- `StorySceneSetupScreen` or `StorySceneSetupDialog`
- `StorySessionScreen`
- `StoryComposer`
- `StoryTurnList`
- `StoryTurnItem`
- `StoryCodexDrawer`
- `StoryTurnDebugDialog`
- `StorySceneLengthIndicator`
- `StorySceneCompletionReview`
- `StoryContextDialog`
- `StorySetupFields`

Reuse from chat where sensible:

- message pagination/windowing;
- message item actions;
- message trace dialog;
- session model dialog;
- context usage dialog patterns;
- search overlay behavior;
- composer autosizing/submit behavior, if extracted cleanly.

The routing layer should render:

- `ChatScreen` for `project.type === 'chat'`;
- `StorySessionScreen` for `project.type === 'interactive-story'`;
- a placeholder or later screen for `roleplay`.

### Data Model Gaps

Current story tables are a good foundation, but the plan probably needs decisions on:

- scene preparation records;
- scene completion summaries and review packets;
- session memory candidates versus project memory promotions;
- dedicated story state snapshots and turn deltas;
- generated choice metadata;
- character agent configuration and run persistence;
- character-private memory and visibility rules;
- entity update history;
- draft/proposal workflow;
- conflict handling;
- story arcs/chapters/scenes;
- branching and alternate events;
- per-session canon versus project-wide canon;
- visibility rules for assistant-only versus user-visible canon.

Do not expand all of this in the MVP unless the desired experience requires it.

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

## Current Recommendation

Build the first version as:

- story-specific project creation;
- scene preparation as the required unit before play;
- story-specific screen;
- shared conversation runtime extracted from chat;
- story prompt/settings;
- optional separate choice generation plus custom actions;
- lightweight stats/state hidden from prose but inspectable per turn;
- Slice of life as the first editable genre mechanics template;
- all eight Slice of life stats in the default template, with later tuning after real scenes;
- optional manually selected character agents whose private contexts feed sanitized intent into the narrator;
- manual codex first;
- session-scoped memory during play;
- scene completion review and user-approved project memory/canon promotion;
- approved durable lore updates as canon/patch notes first, not automatic lore rewrites;
- DB-first canon storage with semantic indexing over approved structured rows;
- story context segment second;
- session memory extraction after the manual codex is usable.

This keeps the first implementation close to working chat behavior while creating the right boundaries for deeper story mechanics.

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

## Related Rough Plan Details

- Proposed architecture: `00plans/ai-interactive-story-rough-architecture.md`.
- Stage breakdown, risks, and resolved direction: `00plans/ai-interactive-story-rough-stages-and-risks.md`.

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

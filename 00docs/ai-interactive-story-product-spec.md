# AI Interactive Story Product Spec

Дата: 2026-05-24

Статус: Stage 1 acceptance spec for v2 planning.

Источник: старый rough plan, archived in git history after the `00plans` cleanup.

Stage 6.18 note (2026-06-06): this is a historical MVP spec. Mechanics-heavy wording here is superseded
by `00docs/ai-interactive-story-story-first-guardrails.md` and the agentic/subjective runtime docs. New
work should treat legacy mechanics as scene-state compatibility, not as a gameplay system.

## Product Goal

`AI Interactive Story` is a new project mode for choose-your-own-adventure style narrative play.

The user controls story direction as player/director. The AI acts as narrator. The app keeps structured lore, session-scoped scene memory, lightweight mechanics, optional choices, and optional isolated character agents. The first version should feel like an interactive fiction workspace, not a general chat with a renamed prompt and not a full RPG engine.

The first target genre template is `Slice of life`.

## Product Principles

- User control comes first. The user decides what starts a scene, who participates, which NPCs use agents, when a scene ends, and what becomes project canon.
- Story prose stays readable. Mechanics, state deltas, choices, and agent intents are hidden from the narrative text unless the user opens debug/inspection UI.
- The transcript is playable, but the project is structured. Important lore and canon must be stored in database records where possible.
- Scene memory and project canon are separate. Temporary scene facts must not silently become durable canon.
- Choices are helpful, not mandatory. The user can hide generated choices and write freeform actions.
- Character agents are opt-in and isolated. Private character context must never leak into another character agent.
- MVP mechanics should guide tone, pressure, and consequences without becoming a crunchy stat system.
- Debug visibility is a product feature. Production debug explains story behavior; dev trace explains technical request behavior.

## MVP Experience

The minimum useful experience is:

1. User creates an `interactive-story` project.
2. User configures story basics: premise, tone, narration style, response mode, mechanics template, and model.
3. User prepares a scene before play.
4. User starts the scene only after explicit confirmation.
5. User submits custom actions or chooses from separately generated options.
6. Narrator streams the next story beat.
7. The scene accumulates session-scoped memory, state deltas, draft events, and proposed canon changes.
8. User can inspect what mechanics or character intents affected a specific turn.
9. User manually completes the scene.
10. App proposes a review packet.
11. User edits, approves, or rejects what enters project memory/canon.
12. Approved changes become available to later scenes.

The playable loop is scene-based:

```text
Project setup -> Scene preparation -> Scene play -> Scene completion review -> Project canon update -> Next scene
```

## Story Versus Roleplay Boundary

`AI Interactive Story`:

- user acts as player/director;
- AI writes narration and resolves consequences;
- interactions are scene/choice/action oriented;
- supports optional generated choices;
- tracks lightweight mechanics and canon;
- can delegate selected NPC intent to character agents, but final prose belongs to the narrator.

Future `AI Roleplay`:

- user likely speaks directly in-character;
- emphasis is dialogue, persona, character voice, and relationship immersion;
- scene lifecycle may be lighter or optional;
- character cards/personas may be primary UI;
- mechanics may be optional or hidden behind relationship/memory behavior.

Shared infrastructure is expected, but product UX should stay separate. Story should not inherit a roleplay-first transcript where the user is treated as one of many chat participants by default.

## Project Setup Fields

Story project creation should collect enough information to start quickly without forcing heavy worldbuilding.

Required setup:

- title;
- genre/template, default `Slice of life`;
- premise;
- tone;
- protagonist/player role;
- narration perspective: first person, second person, or third person;
- response mode: choices, freeform, or hybrid;
- provider/model selection using the same model capabilities as chat.

Recommended setup:

- boundaries and content constraints;
- default number of generated choices;
- whether choices are shown by default;
- mechanics profile: off, light, or custom;
- initial Slice of life stats;
- whether character agents are available for this project;
- memory enabled;
- files enabled;
- NSFW flag;
- tags.

Recommended storage shape:

- keep product setup under `projects.settings_json.story`;
- keep project-level prompt/settings compatible with existing project configuration;
- avoid adding project wizard-only fields that cannot later be read by runtime/context assembly.

## Slice Of Life Mechanics

Slice of life starts with all eight default stats. They are editable template fields, not a fixed forever system.

Default stats:

- `physicalCondition`: bodily capacity and comfort.
- `mentalCondition`: cognitive/emotional capacity.
- `mood`: current emotional tone.
- `energy`: ability to keep engaging before needing rest.
- `stress`: accumulated pressure from obligations, conflict, awkwardness, or overstimulation.
- `comfort`: how safe and settled the current situation feels.
- `connection`: overall social warmth in the current scene.
- `routineMomentum`: whether daily plans are flowing or slipping.

Recommended first scale:

- numeric range `-3..3`;
- `0` means neutral/steady;
- negative values represent friction, strain, depletion, or discomfort;
- positive values represent stability, warmth, clarity, or flow;
- each stat may also carry an optional short note for story context.

Supporting mechanics:

- time block: morning, afternoon, evening, night;
- commitments: class, work shift, errand, promise, visit, pending reply;
- relationship nudges: trust, closeness, tension, warmth, distance;
- tone tags: cozy, awkward, reflective, busy, tense, playful;
- gentle flags: `runningLate`, `needsRest`, `promisePending`, `openedUp`, `missedSignal`, `sharedMemory`.

Mechanics affect:

- how the narrator frames consequences;
- what options are generated;
- which risks/opportunities become salient;
- what scene completion proposes as state/canon updates.

Mechanics do not:

- appear as stat callouts inside prose by default;
- hard-fail user actions by default;
- create combat/economy/class systems in the MVP.

## Choices

Generated choices are optional and separate from narration.

Requirements:

- narrator response must not need to include choices inline;
- `generateChoices` should be a separate request tied to a specific assistant turn/story state;
- result should be compact and non-streamed;
- choices can be hidden per project/session/user preference;
- user can always submit a custom action;
- choice metadata can include hidden mechanic hooks and risk/tone tags;
- generated choices must not drift from the story beat that produced them.

Choice result should be treated as assistive UI, not as the only valid action list.

## Scene Lifecycle

### Project

A project is the story base:

- long-term lore;
- approved canon;
- uploaded files/source material;
- project memory;
- reusable characters;
- global settings;
- durable mechanics definitions/state that should carry between scenes.

### Session

A session is one scene.

The scene has three phases:

- preparation;
- play;
- completion review.

### Preparation

Preparation is a dedicated screen with explicit user actions.

Required for Slice of life:

- location;
- participating characters;
- opening situation.

Optional but recommended:

- selected NPC character agents;
- expected direction, mood, pressure, or possible developments;
- soft length target;
- relevant lore/canon/file references;
- starting time block;
- commitments likely to matter.

Preparation can offer AI-assisted drafts later, but every material input must remain user-controlled and editable before the scene starts.

### Play

During play:

- user submits freeform action or selected choice;
- enabled character agents can produce isolated intents;
- narrator writes the final story beat;
- state deltas and memory/canon candidates are stored as session-scoped data;
- project memory and durable canon are not updated automatically;
- raw scene length metrics are collected but not enforced.

Scene length signals:

- turn count;
- generated prose volume;
- session memory pressure;
- event density;
- scene objective status;
- unresolved threads still opening.

MVP should expose raw signals in dev/debug. Future labels such as `Fresh`, `Developing`, `Ready to wrap`, and `Overextended` can be tuned after real scenes.

### Completion Review

Scene completion is manual only.

When the user completes a scene, the app prepares a review packet:

- scene summary;
- important events;
- state changes;
- character updates;
- relationship updates;
- new/changed canon facts;
- contradictions or uncertain facts;
- session memory items proposed for promotion;
- canon/patch notes proposed for future scenes.

The user can edit, approve, or reject each meaningful part. Only approved changes update project memory/canon.

## Lore And Canon

Canon is DB-first. Store structured story data in database rows where possible, then use semantic indexing over approved structured rows/notes as a retrieval layer.

First-class story-active lore base for MVP:

- World/setting;
- Characters;
- Locations;
- Relationships;
- Routines/schedules;
- Commitments/tasks;
- Events;
- Canon notes;
- Mechanics state;
- Source files.

Other sections can exist as visible advanced/nested/canon-note-only areas until they need full workflows:

- Groups/factions;
- Objects/items;
- Timeline/time state;
- Rules/norms;
- Themes/motifs;
- Conflicts/threads;
- Secrets/unknowns;
- Mechanics templates;
- Patch notes beyond completion review.

Common lore record expectations:

- id;
- project id;
- section/kind;
- title/name;
- aliases;
- summary;
- description or attributes;
- status;
- canon status;
- visibility;
- tags;
- source refs;
- confidence;
- created/updated timestamps.

Approved canon changes should initially create structured canon notes/patch notes rather than rewriting source lore files automatically.

## Character Agents

Character agents are optional per character and manually selected before a scene starts.

Rules:

- agents are linked to character lore/entity records;
- agents use the same provider/model as narrator in this version;
- each agent has its own prompt/personality/goals/private memory/settings;
- each agent receives public scene context;
- each agent receives approved canon visible to that character;
- each agent receives only its own private context;
- agents never receive another agent's private memory/context;
- agent output is a compact intent, not transcript prose;
- narrator receives sanitized intents and writes final prose;
- agent runs are inspectable in debug UI;
- no automatic agent ownership switching during active scene play.

Character intent can include:

- what the character tries to do;
- what they say or avoid saying;
- what they feel;
- what they hide;
- what they notice;
- what they misunderstand.

The user should be able to run Story without agents.

## Debug And Observability

Production story debug shows story-facing behavior:

- state before/delta/after for a turn;
- mechanics/rules involved;
- generated choices and hidden hooks;
- NPC/agent intents used by narrator;
- proposed memory/canon updates tied to a turn;
- scene length raw signals.

Dev trace remains technical:

- provider request/response;
- context assembly;
- retrieval;
- token budget;
- runtime errors;
- extraction jobs;
- redaction decisions.

Both are needed. Production debug explains story tuning. Dev trace explains implementation behavior.

## MVP Non-Goals

The v2 MVP does not include:

- full visual novel engine;
- branching graph editor;
- multiplayer/server mode;
- combat grids;
- dice-heavy RPG rules;
- skill trees/classes/economy;
- automatic lore document rewriting;
- automatic project-canon writes during active scene play;
- independent model selection for each character agent;
- automatic agent assignment during a scene;
- hard scene length stop;
- full advanced workflows for every lore section.

## V2 Done Criteria

The v2 Story MVP is done when these are true:

- user can create an `interactive-story` project with Story-specific setup;
- Story and Roleplay are visibly separate product modes;
- user can prepare a scene with required Slice of life fields;
- user can start scene play only after explicit preparation confirmation;
- user can submit freeform actions;
- user can request generated choices separately from narration;
- narrator streams story prose using Story-specific context;
- generated choices are stored/tied to the source turn;
- lightweight Slice of life state exists and can influence prompt/context;
- state changes are inspectable per turn;
- production story debug shows mechanics/choices/agent intents/state deltas;
- dev trace remains available for technical request inspection;
- session play writes only session-scoped memory/state/canon candidates;
- user can manually complete a scene;
- completion review proposes summary/canon/memory/state updates;
- only approved updates become project memory/canon;
- first-class lore base is visible and can support manual review/workflows;
- optional character agents can be configured/selected and run with isolated context;
- rollback/regenerate behavior does not leave state in an inconsistent forward-only state;
- project/session deletion cleans related Story data and future narrative vectors;
- docs/wiki are updated after shipped behavior.

## Stage Cut Line

Stage 1 is complete when this spec exists and the rough plan has a detailed Stage 1 task plan.

Stage 1 intentionally does not:

- add migrations;
- add runtime IPC;
- enable the Story project wizard;
- build scene UI;
- implement agents;
- implement extraction or semantic indexing.

Those belong to later stages.

## Follow-Up Decisions For Detailed Plans

These are implementation decisions, not unresolved product questions:

- exact DB table list for scene setup, story state, turn deltas, choices, canon candidates, character agents, and agent runs;
- whether Story runtime stream events reuse `ChatStreamEvent` or get a generic/story-specific event type;
- exact UI layout for scene preparation and codex/debug panels;
- exact prompts and structured output schemas;
- exact scene length metric thresholds after real scenes are tested;
- exact mapping between lore sections, existing story entity kinds, canon notes, and source file metadata;
- whether Stage 2 creates a default scene draft immediately or leaves project creation at project base setup.

## Self-Review

- No placeholder product requirements remain in this spec.
- Scene lifecycle, memory scope, and canon promotion rules are consistent with the rough plan.
- Stage 1 scope is documentation/spec only; implementation details are deferred to stage plans.
- Known uncertainties are captured as follow-up implementation decisions instead of hidden assumptions.

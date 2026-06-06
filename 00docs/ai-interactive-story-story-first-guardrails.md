# AI Interactive Story Story-First Guardrails

Дата: 2026-06-06

Статус: архитектурная рамка после аудита переноса идей из `simple-story`.

Этот документ закрепляет продуктовую границу `AI Interactive Story`: это интерактивная история с
agentic runtime, а не text-RPG, living world или immersive-sim песочница. `simple-story` остается полезным
донором психо-семантики, но не является архитектурной базой для runtime.

## 1. Product Frame

`infinity-chat` строит управляемые сцены:

```text
project canon -> scene setup -> story turns -> scene review -> durable canon promotion
```

Пользователь играет и режиссирует сцену. Система помогает удерживать живость персонажей, приватность,
ошибки восприятия, фантомы, память и последствия. Она не симулирует весь мир за кадром и не решает
социальные исходы как игру.

Главный продуктовый тест:

```text
Does this make the story more coherent, alive, private, and author-controllable?
```

Если фича прежде всего добавляет правила мира, win/lose resolution, расписания, off-screen life или
числовую оптимизацию, она не проходит story-first рамку без отдельного решения.

## 2. What The User Authors

На уровне проекта пользователь задает:

- premise, tone, genres, pace, perspective, detail level, rating, notes;
- роль игрока и режим ввода: freeform, choices или hybrid;
- story codex: characters, locations/entities, events, relations;
- public and private character data;
- character-agent persona, private notes, goals and boundaries;
- reference files, memories, story entities and events;
- review decisions that promote scene-local findings to durable project canon.

На уровне сцены пользователь задает:

- location;
- participants;
- actors with controller `player` or `ai-personal`;
- actor role labels and per-scene instructions;
- opening situation;
- possible developments;
- soft length target;
- scene references.

Во время сцены пользователь управляет:

- visible player action;
- `(Я: ...)` player-character private self-report;
- `(OOC: ...)` author/director instruction;
- pending psyche/phantom review decisions;
- scene completion and canon/memory promotion.

## 3. Story Turn Loop

Целевой ход:

```text
1. Input split
   visible player action / (Я: ...) self-report / (OOC: ...) directive

2. Planner
   beat, focus, constraints, tone, order hints

3. Personal agents
   each ai-personal actor receives only its own subjective context
   and returns intent, line/speech, action, feeling, noticed, imageIntent, psycheSignals

4. Composer
   combines player action and actor outputs into an event frame

5. Final writer
   writes prose from the event frame without deciding hidden NPC motives

6. Hidden extractors/helpers
   create review-first proposals for psyche, phantoms, memory and canon candidates

7. Review
   user applies or rejects proposals; no auto-promotion to durable canon
```

The final writer owns prose, rhythm and readability. It does not become the central brain of the scene.

## 4. Session Loop

```text
prepare scene
  -> play story turns
  -> review pending psyche during play
  -> complete scene manually
  -> review scene memory/canon packet
  -> promote selected items to durable canon
  -> continue with another scene
```

Scene-scoped state may influence later turns in the same scene after review/apply. Durable project canon
changes only through explicit completion review or other explicit user-facing review surfaces.

## 5. Accepted From simple-story

Allowed imports from `simple-story`:

- isolated personal agents;
- psyche as persistence, continuity and divergence of subjective overlays;
- `hasCanon` as the split between epistemic truth and affect/motivation;
- beliefs, sentiments, phantoms, desired image, current thought and drive semantics;
- image management as character awareness that others hold mutable images;
- structured self-report from the holder as higher-authority write-side evidence;
- hidden non-streaming LLM passes that create proposals rather than direct state.

## 6. Rejected From simple-story

Do not import into `infinity-chat` without a new explicit product decision:

- world tick;
- schedules, routines, sleep reflection cadence or LOD life loop;
- op-DSL/action-resolution engine as the main runtime;
- inventory, combat, health, quests or economy;
- deterministic social contests, dice, social stats or skill checks;
- groups, ranks, factions and hierarchy as gameplay mechanics;
- off-screen autonomous world simulation;
- automatic durable canon updates;
- win/lose resolution for social image attempts.

## 7. Stage 6.18 Mechanics Audit Decision

Stage 6.18 completed the story-first audit on 2026-06-06. The agentic and subjective runtime stays inside
the product boundary:

- subjective rows are session-scoped;
- write-side changes produce pending proposals;
- review/apply remains manual;
- hidden LLM calls use `completeChat`;
- private prompt data is redacted from user-facing debug.

Legacy mechanics surfaces are classified as compatibility/editorial scene-state only:

| Surface                                              | Decision                           | Notes                                                                                                                                                                                |
| ---------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `StoryMechanicsState` schema and DB snapshots/deltas | keep as legacy compatibility       | Existing data remains readable, but new story features must not build game stats, rules or world simulation on top of it.                                                            |
| `story-state-delta-extractor`                        | disabled in active story turns     | The helper is retained for compatibility/tests only. If called manually, its prompt is scene-state continuity and forbids contests, dice, skills, quests, schedules and world ticks. |
| Runtime mechanics write path                         | disabled for normal narrator turns | New assistant turns no longer create mechanics deltas, apply state changes or store `story.mechanics.extractionRawText`.                                                             |
| Story context wording                                | rename/constrain                   | Prompts describe the current data as reviewed scene state and advisory continuity, not game rules or outcome resolution.                                                             |
| Story debug UI                                       | rename/constrain                   | Legacy `story.mechanics` metadata is displayed as `sceneState`; absence is shown as "Состояние сцены не записано".                                                                   |
| Generated choice `mechanicHooks`                     | compatibility-only                 | DTO field stays for old clients, but generated choices normalize it to `{}` and must not encode hidden outcomes.                                                                     |
| Image-poise confidence                               | keep as proposal quality           | It remains a review-first phantom helper. Confidence is not chance of success, and `details` contains only safe factor flags.                                                        |

## 8. Planning Consequence

Future Story work must treat mechanics-heavy legacy plans as superseded unless they are explicitly rewritten
against this document. A new stage may reuse the old storage only as scene-continuity compatibility, not as
a gameplay system.

Before adding or reviving any of the following, write a new explicit product decision first:

- social contests, dice, skill checks or win/lose image resolution;
- schedules, world ticks, off-screen life loops or automatic expiry jobs;
- inventory/combat/quest/economy systems;
- ranks/groups/factions as gameplay mechanics;
- hidden choice hooks that decide outcomes outside user-visible story/review surfaces.

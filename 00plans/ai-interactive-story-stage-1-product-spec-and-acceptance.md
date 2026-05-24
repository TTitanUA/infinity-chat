# AI Interactive Story - Stage 1 Product Spec And Acceptance

Дата: 2026-05-24

Источник: `00plans/ai-interactive-story-rough-plan.md`, section `Stage 1 - Product Spec And Acceptance`.

## Цель этапа

Зафиксировать продуктовую спецификацию режима `AI Interactive Story` и критерии приемки v2 MVP до начала runtime/UI реализации.

Stage 1 должен превратить rough plan в рабочий product contract: что именно строим, где граница Story/Roleplay, какие поля и механики считаются обязательными, как выглядит цикл сцены, какие agent isolation правила нельзя нарушать, и что будет считаться готовым MVP.

## Текущее состояние

- В `projectTypeSchema` и DB-схеме уже есть типы `chat`, `interactive-story`, `roleplay`.
- `NewProjectScreen` уже показывает Story как отключенный тип проекта.
- Chat runtime уже покрывает streaming, persistence, rollback/regenerate, traces, context assembly, summaries, memory, files/RAG и token budget.
- Story foundation уже есть в DB: `story_entity_kinds`, `story_entities`, `story_events`, `story_event_entities`, `story_relations`.
- Story repositories уже умеют базово создавать и читать entities/events/relations.
- Narrative Qdrant collection mapping упоминается в rough plan, но runtime indexing/retrieval еще не является частью Stage 1.
- `00plans` используется для планов, `00docs` для будущих работ и правил разработки.

## Рабочие решения

- Продолжаем на текущей ветке `v2`, без отдельной stage branch.
- Stage 1 не меняет приложение и не включает миграции, UI или runtime код.
- Результат Stage 1 хранится в `00docs/ai-interactive-story-product-spec.md`.
- MVP проектируется как choose-your-own-adventure narrative mode, а не как RPG engine.
- User remains player/director; AI remains narrator.
- Scene is the primary session unit: prepare, play, complete, review/promote updates.
- During active scene play, memory/canon writes stay session-scoped.
- Project canon/project memory updates happen only after user-controlled scene completion review.
- Slice of life is the first mechanics template and starts with all eight default stats.
- Character agents are opt-in, manually selected before a scene, same model as narrator in this version, and isolated by context visibility.

## Задачи

- [x] Создать `00docs/ai-interactive-story-product-spec.md`.
- [x] Define exact CYOA-like MVP experience.
- [x] Define Story versus Roleplay boundary.
- [x] Define story setup fields.
- [x] Define light mechanics model and the default stat/state set.
- [x] Define character agent isolation rules.
- [x] Define scene lifecycle UX: prepare, play, complete, review updates.
- [x] Define what counts as done for v2 Story MVP.
- [x] Провести self-review спецификации на противоречия, placeholder-ы и scope creep.
- [x] Запустить документационную проверку форматирования.

## Acceptance

- Product spec exists under `00docs`.
- Product spec is detailed enough to drive Stage 2 implementation without re-opening product questions.
- Spec explicitly defines MVP experience, non-goals, setup fields, scene lifecycle, mechanics, debug visibility, character-agent isolation, lore/canon policy, and v2 done criteria.
- Spec keeps Story separate from future Roleplay.
- Spec preserves user control over scene preparation and canon promotion.
- Spec records deferred implementation details instead of silently deciding them in code later.

## Критический анализ

- Stage 1 could easily drift into DB design for later stages. For this stage, DB details should be captured only as product-level requirements and explicit follow-up decisions.
- Agent support is important architecturally, but full orchestration belongs to later stages. Stage 1 should define isolation rules and acceptance, not implementation code.
- Scene length thresholds are intentionally unknown. Spec must require raw metric visibility before enforcing any limit.
- Lore sections are broad. Stage 1 should lock MVP first-class sections while allowing advanced sections to remain nested/configured later.
- Existing story tables use entity kinds, while the new plan talks about lore sections. Later stages must reconcile sections, entity kinds, and canon notes without forcing everything into one table too early.

## Риски и проверки

- Risk: a vague spec would let Stage 2 overbuild the project wizard.
- Risk: if memory/canon promotion is underspecified, later runtime work may accidentally persist temporary scene facts as project canon.
- Risk: agent isolation mistakes are trust-breaking even if the first implementation is simple.
- Verification for this stage is documentation-only: formatting check plus manual self-review.

## Verification Notes

- Self-review completed: no product placeholders or contradictory lifecycle/memory/canon requirements found.
- Formatting check passed: `.\node_modules\.bin\prettier.cmd --check 00docs\ai-interactive-story-product-spec.md 00plans\ai-interactive-story-stage-1-product-spec-and-acceptance.md`.

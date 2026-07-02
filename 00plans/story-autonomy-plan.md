# Автономия НПС (инициатива B4): сломать «ход = игрок сходил»

> **Статус:** черновик к исполнению. **Дата:** 2026-07-02. **Ветка:** `v2`.
> Повод: закрыть последний несущий кусок инициативы **B** из [[playtest-gripes-log]] — № 5 симптом 3
> («нет автономии»). План очерёдности `story-turn-taking-plan.md` (Ф1–Ф7) закрыт; B4 — отдельный
> редизайн, ему нужен свой план (так и договаривались).
> Документ самодостаточен — писался, чтобы пережить сжатие контекста. Карты кода ниже — из двух
> состязательно-проверенных прогонов разведки по `packages/server` (2026-07-02).

---

## 0. Что болит и что уже есть (заземлено)

**Жалоба (№ 5 симптом 3, `overallAccurate: true`):** «НПС не самостоятельны — ждут хода ПС и
подстраиваются. Нет собственной воли/повестки, толкающей действовать.»

**Корень (проверен многоагентным разбором):** атомарная единица прогресса — **player-initiated
public stimulus** `{visibleAction, oocDirective}`; каждая следующая стадия построена реагировать
ровно на него. Три конкретных стены:

1. **Точки входа — только игрок/редактор.** RPC `storyRuntime:sendTurn`/`playTurnSync` требуют
   `content: nonEmptyTextSchema` (непустой). Player-less ход не пройдёт контракт. Ни тика, ни хода
   времени, ни фонового воркера — прогресс сцены на 100% игроцкий (`grep` по tick/director/cron/
   idle/preempt — пусто, кроме `directorOoc`).
2. **Планировщику не видно повестки.** `StoryPlannerSceneView` (`story-turn-firewall.ts:74-82`) НЕ
   несёт целей/драйва НПС. Отбор реакторов идёт по name-match стимула + salience (Ф6) + initiative-
   тай-брейк. «Цель под угрозой» структурно не может быть триггером — планировщик её не видит.
3. **Цели/драйв — пост-селекшн флавор.** `scene.goals`, `persona.goals`, `drive`, `currentThought`
   существуют, но красят реакцию УЖЕ выбранного НПС и bias-ят RAG-реранк; они не ЗАПУСКАЮТ действие.
   Механизма прогресса целей / затухания повестки нет.

**Хорошая новость (разведка):** v2-пайплайн уже почти **stimulus-агностичен**. При пустом
`visibleAction`: планировщик рендерит `visibleAction: none`, name-match даёт пустой addressed-пол, но
**floor `pickStoryTopInitiative` гарантирует ≥1 реактора при present ≥ 2** (`story-v2-planner.ts:
146-155, 301-308`); `turnCount`/`spokeDeltas` растут независимо от стимула. Значит autonomy — это НЕ
новый turn-движок, а **тот же пайплайн с ambient-стимулом + отбор инициатора по повестке**.

**Что уже построено и переиспользуется как субстрат автономии** (турн-тейкинг Ф1–Ф7):
- **Ф1 «кто давно молчал»** (`scene.spokeLog`/`turnsSinceLastSpoke`) — кто засиделся молча = кандидат
  на самовыбор.
- **Ф5 «повисшие вопросы»** (`openQuestion.askedByEntityId`) — незакрытая нить = повод инициировать.
- **Ф6 салиентность** (`story-salience.ts`) — уже собирает per-NPC карту интересов (цели+секреты) и
  реранкер; autonomy добавляет СТОЯЧУЮ повестку рядом со стимул-относительной.
- **Ф4 background / кап реакторов** — бюджет «кто говорит» уже ограничен кодом.

## 1. Журнал решений (не перерешивать)

- **П1. Никакого real-time клока/крона в ядре.** MVP автономии — **player-invoked**: игрок жмёт
  «переждать/сцена движется сама» → ход без его реплики. Таймер/воркер, двигающий сцену, пока игрок
  простаивает, — это отдельная большая инфра (SSE в простаивающий клиент, конкуренция, UX «мир ушёл
  вперёд, пока тебя не было») + риск. Он вынесен в **опциональную позднюю фазу А3**, за живой
  валидацией А0–А2.
- **П2. Ambient-ход = ТОТ ЖЕ v2-пайплайн с ambient-стимулом, не форк.** Разведка подтвердила: пайплайн
  переваривает пустой `visibleAction`. Autonomy = запуск существующего пайплайна с `visibleAction=''`
  + флаг `ambient` + отбор инициатора по повестке. **Гейт: только agentic-runtime (v2)** — не-agentic
  сцены автономии не получают (legacy-continuity-экстрактор завязан на `playerAction`, его не трогаем).
- **П3. Планировщик выбирает инициатора детерминированными сигналами — НИКАКИХ новых LLM-вызовов**
  (та же дисциплина Ф1–Ф6). В ambient-режиме планировщик видит per-NPC повестку (agenda-pressure,
  drive, молчание Ф1, повисший вопрос Ф5) и выбирает 1–2 НПС «кому есть что сделать прямо сейчас».
  Капы/полы — у кода (`normalizeStoryReactorPlan`).
- **П4. Цели/драйв остаются где живут (scene-state JSON + subjective), эволюционируют существующими
  9a/9b — расширяем, не заменяем.** Agenda-pressure — ПРОИЗВОДНЫЙ детерминированный сигнал (сколько
  ходов активная цель висит без прогресса), считается кодом как `turnsSinceLastSpoke` в Ф1. Прогресс
  целей — 9a уже умеет add/close; добавляем «продвинута/затронута», чтобы повестка затухала.
- **П5. Автономия ограничена и подконтрольна.** Ambient-ход выбирает МАЛО инициаторов (кап 1–2), и в
  MVP игрок управляет КОГДА он срабатывает (кнопка «переждать»). Никакого runaway self-play.
- **П6. Точка входа — новый RPC `storyRuntime:advanceScene`, а не послабление `sendTurn`.** Payload
  `{projectId, sessionId, oocDirective?}` (без player-action; опциональный режиссёрский нудж). Контракт
  `sendTurn` не трогаем. Ambient-ход **персистит синтетическое user-сообщение** `turnKind:'autonomous'`
  с пустым публичным транскриптом (переиспользуем весь путь персиста — стейт-дельты завязаны на
  `userMessageId`), а UI рендерит его как тонкий разделитель «время идёт», не фейковую реплику игрока.
- **П7. Firewall не меняется.** Ambient-действия НПС идут через тот же per-holder firewall (агент видит
  только свой приватный слой). Новой поверхности утечки нет. См. [[story-knowledge-model-redesign]].

## 2. Карта кода (анкеры, ветка v2; из разведки 2026-07-02)

**Точки входа / ход:**
- `packages/server/src/services/story-runtime-service.ts:297-304` — `sendTurn`/`playTurnSync` (обе
  зовут общий `executeSendTurn`; разница только в `emit`).
- `packages/server/src/ipc/register-ipc-handlers.ts:616-641` — регистрация каналов.
- `packages/shared/src/ipc/contracts.ts:1570-1577` — `sendStoryTurnInputSchema` (`content:
  nonEmptyTextSchema` — стена player-less).
- `packages/server/src/story/story-runtime-send-turn.ts:84-103` — персист **user-сообщения**
  (`role:'user'`, `turnKind:'player-action'`, `inputSplit`, стейт-дельты по `userMessageId`).
- `packages/server/src/story/story-runtime-narrator-response.ts:143-674` — полный ход: V2-гейт (`:182`
  `isAgenticRuntime && reranker!==undefined`), `prepareStoryV2Turn` (`:284`), стимул из сплита
  (`toStoryPublicPlayerStimulus`, `:312`), персист ассистента `turnKind:'narrator'` (`:201-209`),
  write-back стейта (`:542-624`).
- `packages/shared/src/story-agentic-input.ts:15-61` — `splitStoryAgenticInput` (переваривает пустой
  action). `packages/shared/src/story-turn-firewall.ts:31-36` — `toStoryPublicPlayerStimulus`.

**Планировщик / отбор (сюда — ambient-режим и повестка):**
- `packages/server/src/story/story-turn-firewall.ts:74-82` — `StoryPlannerSceneView` (**не несёт
  целей/драйва** — расширяем в А0).
- `packages/server/src/story/story-v2-planner.ts` — `selectStoryReactorCandidates` (name-match по
  visibleAction), `buildStoryPlannerMessages` (промпт; сюда ambient-нудж и per-NPC повестка),
  `pickStoryTopInitiative` (`:146-155`), `normalizeStoryReactorPlan` floor (`:301-308`).
- `packages/server/src/story/story-turn-v2-prepare.ts:95-327` — сборка plannerView/npcs/goals/focus/
  initiative (сюда — расчёт agenda-pressure).

**Цели / повестка:**
- `packages/shared/src/story-state.ts:141-148` — `storySceneGoalSchema {id,text,status:active|done|
  dropped,since}`; `:214-216` — `goals: Record<entityId, StorySceneGoal[]>` (кап 6); `:868-898` —
  сид из `sceneSetup.actors[].goals`; `:814-816` — `formatStorySceneActiveGoalTexts`.
- `packages/server/src/story/story-scene-extract.ts:520-556` — 9a `buildStorySceneGoalsDelta`
  (add/close); prepare `:273-279` — `goalsByEntityId`.
- `packages/server/src/db/repositories/story-character-agents.ts:51-66` — durable `goals_json`/
  `boundaries_json` (persona-цели, project-scope).

**Драйв / фокус / initiative:**
- `packages/shared/src/story-subjective.ts:3-10,25-30` — kinds; `drive`/`currentThought` — session-
  volatile. `packages/server/src/story/story-subjective-context.ts:48-95` — `buildStoryNpcFocusByHolder`
  → `{currentThought, drive}`. `story-v2-subjective-extract.ts` — 9b из прозы.
- `packages/server/src/story/story-v2-planner.ts:130,146-155` — `STORY_INITIATIVE_RANK`,
  `pickStoryTopInitiative` (ближайший существующий «драйв говорить»).

## 3. Фазы (каждая — shippable, тесты + live-gate на локалке)

### А0 — Планировщик видит стоячую повестку (S/M) — фундамент

**Проблема:** планировщик не видит целей/драйва (стена 2). «Цель под угрозой / назрела повестка» не
может быть триггером. Полезно и в ОБЫЧНОМ игроцком ходу (не только в ambient).

- Расширить `StoryPlannerSceneView`: per-NPC `agenda` — компактно `{activeGoalCount, topGoalText?,
  turnsSinceGoalProgress, driveSummary?}`. Считается в prepare ДЕТЕРМИНИРОВАННО из `scene.goals`
  (активные + `since`/новый `lastProgressTurn`) и focus.drive — как `turnsSinceLastSpoke` в Ф1.
- В строку НПС промпта планировщика — ярлык `[повестка: цель «…», N ходов без сдвига]` / `[драйв: …]`
  (по образцу Ф6 `[задет: …]`; текст цели/драйва — приватный, решить как в Ф6: вид+короткий гист, БЕЗ
  утечки приватного в beatHint). Промпт-правило: «НПС с назревшей повесткой — веский повод дать ему
  слово, даже если стимул его прямо не задел».
- Отношение к Ф6: Ф6 = стимул-ОТНОСИТЕЛЬНАЯ салиентность (задел ли ЭТОТ ход); А0 = СТОЯЧАЯ повестка
  (есть ли незакрытый драйв независимо от стимула). Комплементарны; переиспользуют одни и те же
  goal-данные, что Ф6 уже собирает.
- **Тесты:** расчёт agenda-pressure по фикстуре `scene.goals`; рендер ярлыка; firewall (чужую цель в
  строку НПС не льём). **Live-gate:** игроцкий ход, где НПС с назревшей целью вступает по повестке, а
  не по имени.

**✅ РЕАЛИЗОВАНО + live-gated (2026-07-02).** `computeStoryNpcAgenda` (shared) + `StoryNpcAgenda`
`{activeGoalCount, hasDrive}`; ярлык `[повестка: целей N, драйв]` в строке НПС промпта планировщика +
правило. **Архитектурное уточнение против буквы плана:** повестка едет НЕ в shared `StoryPlannerSceneView`,
а на `StoryActiveNpc` (как `turnsSinceLastSpoke` Ф1 / `salientInterest` Ф6) — считается в prepare
(`agendaByEntityId` из `scene.goals` + `focus.drive`), прокидывается пайплайном. Firewall как Ф6: в
промпт идут ТОЛЬКО метаданные (число целей + флаг драйва), приватный текст цели/драйва НЕ рендерится.
**ЗАСТОЙ («N ходов без сдвига») ОТЛОЖЕН до А2** — adversarial-ревью диффа поймал баг: `goal.since`
штампуется по шкале `turnIndex = beats.length` (0..N бит/ход, тримится ≤32), а не по монотонному
`turnCount` (+1/ход); вычитание шкал давало мусор (свежая цель → «застой 68», или стойкая → 0).
Корректный застой требует монотонного timestamp прогресса цели, который вводит А2. Юниты: shared
(computeStoryNpcAgenda) + planner (тег+firewall+пустая повестка); runtime 674 / shared 160 зелёные,
typecheck+lint чисто. **Live-gate пройден (локалка, 3 НПС, сид целей 1/2/0, нейтральный стимул):**
Дорн→`[повестка: целей 1]`, Аглая→`[повестка: целей 2]`, Тобиас (0 целей)→без тега; планировщик
распарсил новый тег и на стимуле, никого не назвавшем, дал слово НПС с повесткой (Дорн); приватный
текст целей в промпт планировщика НЕ утёк. Трасса: `scratchpad/tavern/agenda-turn-1-trace.json`.

### А1 — Ambient-ход: пайплайн без реплики игрока (M/L) — несущая фича

**Проблема:** стены 1 и 3 — нет входа без стимула и некому инициировать.

- **RPC `storyRuntime:advanceScene`** (П6): `{projectId, sessionId, oocDirective?}`. Гейт: только
  agentic-runtime (П2). Ошибка на не-agentic сцене — внятная.
- **Синтетическое user-сообщение** `turnKind:'autonomous'`, пустой публичный транскрипт (переиспользует
  `prepareStorySendTurn`-путь и стейт-дельты по `userMessageId`). `inputSplit` = пустой action +
  опциональный ooc.
- **Ambient-режим планировщика:** при `visibleAction: none` + флаг `ambient` системный промпт говорит
  «хода игрока нет — сцена движется сама; выбери 1–2 НПС с самой сильной повесткой/драйвом (назрела
  цель А0, повис вопрос Ф5, давно молчит Ф1, недавно задета цель Ф6), пусть ИНИЦИИРУЮТ действие/реплику,
  а не реагируют». Кап инициаторов мал (1–2, отдельная ручка/константа). Отбор — код (П3/П5).
- **Писатель** получает те же выходы НПС; ambient-бит — НПС двигает сцену сам. Prose как обычно.
- **9a/9b** прогоняются как в игроцком ходу (эволюция целей/драйва — фаза А2 это использует).
- **UI (тонко):** на пульте сцены ([[scene-control-panel]]) кнопка «переждать/сцена сама» → зовёт
  `advanceScene`; ambient-ход в транскрипте — разделитель «время идёт», без фейковой реплики игрока.
- **Тесты:** контракт `advanceScene`; ambient-планировщик выбирает по повестке (не по имени); floor
  ≥1 инициатор; синтетическое сообщение персистится с `turnKind:'autonomous'`. **Live-gate:** сыграть
  игроцкий ход, затем `advanceScene` → НПС с активной целью инициирует действие к ней без ввода игрока;
  повторить — сцена живёт сама 2–3 хода.

**✅ РЕАЛИЗОВАНО + live-gated (2026-07-02).** Новый sync-RPC `storyRuntime:advanceScene`
`{projectId, sessionId, oocDirective?}` (контракт без `content`; выход `{result, trace}` как playTurnSync;
НЕ в STREAMING_CHANNELS). Сервис: `executeSendTurn` обобщён в `runStoryTurn(opts{turnKind, ambient}, emit)`;
`advanceScene` строит синтетический ввод (пустой action или `(OOC: …)`), зовёт с `turnKind:'autonomous'`,
`ambient:true`, no-op emit. Флаг `ambient` протянут advanceScene→runStoryTurn→createStoryNarratorResponse→
prepareStoryV2Turn→pipeline→planner. Ambient-режим планировщика (нудж «хода игрока НЕТ — выбери 1–2 НПС
с повесткой, пусть ИНИЦИИРУЮТ») + кап инициаторов `STORY_AMBIENT_INITIATOR_CAP=2`. `turnKind` — свободный
JSON metadata (не типизирован, нигде не ветвится → 'autonomous' безопасен). **ГОТЧА (поймал adversarial-
workflow-ревью диффа):** первый вариант отката (удалять user-сообщение на ЛЮБОЙ ambient-ошибке) орфанил
ассистента — на не-abort ошибке (планировщик упал / писатель) `createStoryNarratorResponse` помечает
ассистента `status:'error'` и ОСТАВЛЯЕТ, а удаление user-сообщения роняло пару. Фикс: (1) прекек «есть
ai-personal НПС» в `prepareStorySendTurn` (`requireAgenticRuntime`) + прекек реранкера в `advanceScene`
— ОБА ДО создания сообщения (не-agentic/no-NPC/no-reranker → throw, сообщение не рождается); (2) откат
только на `StoryTurnCancelledError` → на mid-turn ошибке user+assistant держатся парой. **Второй готча
(live):** гейт `hasStoryAgenticActors` пропускал player-only сцену (агентна по актёрам, но НПС нет) —
добавлен `hasStoryAiPersonalActors` (нужен ≥1 `ai-personal`). Юниты: контракт advanceScene (ipc-contracts),
planner (ambient-нудж), pipeline (кап=2 + нудж), мок сервиса. runtime 676 / shared 160 зелёные, typecheck+
lint чисто. **Live-gate пройден (локалка, 3 НПС с сидом целей, cap 3):** обычный ход → player-action; затем
`advanceScene` без ввода → `turnKind=autonomous`, `content=""`, ambient-директива в промпте планировщика,
инициаторов ровно 2, **Дорн САМ инициирует** действие к своей засеянной цели («развернул сукно, показать
товар» = «продать сукно»); OOC-нудж «дай слово Аглае» доехал в промпт; негатив: `advanceScene` на сцене
без НПС → `ok=false` (validation), сообщений 0→0 (сироты нет). Трассы: `scratchpad/tavern/ambient-*.log`.

### А2 — Прогресс/затухание повестки (M)

**Проблема:** без прогресса целей ambient-НПС зациклится (та же назревшая цель → тот же выбор каждый
ход).

- 9a: помимо add/close — сигнал «цель продвинута» (лёгкий `lastProgressTurn` на цели ИЛИ `advanced`-
  дельта), детерминированно по автору инициирующего бита (как атрибуция askedBy в Ф5, БЕЗ правки хрупкого
  9a-LLM-промпта). `turnsSinceGoalProgress` (А0) обнуляется → agenda-pressure падает → ротация
  инициативы к другим НПС.
- 9b: убедиться, что ambient-проза кормит drive/currentThought (фокус эволюционирует), чтобы повестка
  сдвигалась, а не повторялась.
- **Тесты:** обнуление pressure при продвижении; ротация инициатора между ходами. **Live-gate:** 3–4
  ambient-хода подряд — НПС ведёт цель через ходы (продвигает/закрывает), инициатива ротируется, нет
  залипания на одном НПС/одной реплике.

### А3 (опц.) — Преэмпция / ход времени (L) — за живой валидацией А0–А2

Автоматический ambient-бит без явной кнопки: (вариант а) после игроцкого хода, если высоко-pressure
НПС не получил слова, поставить в очередь один ambient-follow-up; (вариант б) настоящий тик/клок.
Тянет UX «сцена движется сама» + SSE в клиент + конкуренцию + пейсинг — отдельный риск. Брать ТОЛЬКО
если А0–А2 живут и большие/длинные сцены реально играются. Ручка «темп автономии» (off/по-кнопке/авто).

## 4. Порядок и статус

| Фаза | Размер | Статус |
| --- | --- | --- |
| А0 планировщик видит стоячую повестку | S/M | ✅ (2026-07-02, live-gated; застой→А2 после ревью) |
| А1 ambient-ход (advanceScene + отбор инициатора) | M/L | ✅ (2026-07-02, live-gated; НПС сам инициирует) |
| А2 прогресс/затухание повестки | M | ⬜ |
| А3 преэмпция / ход времени | L | ⬜ опц. |

А0 первым — дёшев, полезен и в игроцких ходах, и обязателен для А1 (повестка = критерий отбора
инициатора). А1 — несущая фича (первый player-less ход). А2 делает автономию УСТОЙЧИВОЙ (иначе
зацикливание). А3 — опционально, после живой валидации. Каждая фаза — обычный гейт: unit +
`npm run test:story:*`, живой прогон на локалке через RPC (`advanceScene`/`playTurnSync`) + трасса
`messageTraces:get`. Автономия стоит на субстрате турн-тейкинга (Ф1 молчание, Ф5 повисшие вопросы,
Ф6 салиентность) — переиспользуем, не дублируем. См. [[story-living-npcs-turn-loop]],
[[story-turn-loop-redesign]], [[playtest-gripes-log]].

# План: reach для памяти (memory tier → holder/reach + кросс-дедуп)

> Достройка редизайна знания для последнего сорта, не затащенного в единую модель: generic `memory_items`.
> Родитель/референс: `story-knowledge-model-redesign-plan.md` (Ф0–Ф7 построены для атрибутов/связей/фантомов;
> §1.2 единая форма факта `{субъект, значение, holder, reach, truth|belief, история}`; §3.2 memory-гэп закрыл
> только клейку+время, holder/reach НЕ заложил). Диагностика: `00docs/playtest-gripes-log.md` № 2/№ 6/№ 7/№ 9.
> Слабая локалка — фон всех решений (см. эпистемику резолвит КОД, не модель).

## Зачем (что чиним) — оба провала трейс-подтверждены 2026-06-30

- **FM1 — кросс-NPC лик.** Generic-память не различает «кто это знает». Memory-кандидаты идут в пул без
  `subjectEntityId` (`packages/server/src/story/story-turn-v2-prepare.ts:198-200` → `{id, text}`), значит
  `subjectEntityId===undefined` → firewall `selectStoryCandidatesForSubject`
  (`packages/server/src/story/story-candidate-pool.ts:113-121`) пропускает их **каждому НПС**. Кусок мировой
  памяти, где упомянут Б, всплывает у А, которого там не было. Корень — у `memory_items` НЕТ колонки holder/reach,
  только `scope_type` (`migrations/postgres/0001_initial_schema.sql:110-127`).
- **FM2 — кросс-тир дубли.** Один факт пишется в ДВА стора без кросс-дедупа: generic `memory_items`
  (`memory-extraction-worker.ts`, scope='session') и per-holder `story_subjective_states` (belief/phantom,
  `story-runtime-narrator-response.ts:549-581`). Дедуп извлечения смотрит только в `memory_items`
  (`memory-extraction-worker.ts:376-398`), не в subjective → дубли/противоречия.
- **Эффект:** контекст in-scene НПС = ~10k токенов с чужими/противоречивыми фактами → «бред» в сцене (№ 9).
  Setup-ассистент того же персонажа адекватен, т.к. его срез single-viewer и чист. Этот план приводит
  in-scene память к тому же свойству.

## Хорошая новость: машинерия reach УЖЕ построена — это не гринфилд

Переиспользуем как есть, не строим заново:

- **Reach-примитив** `packages/shared/src/story-knowledge-reach.ts`:
  `StoryReach = { all: boolean; holders: readonly string[] }` + конструкторы `reachWorldKnown()`,
  `reachPrivate()`, `reachSharedWith(ids)`, `reachGrantTo(reach, ids)`, предикат `reachVisibleTo(reach, viewer)`,
  парсер `normalizeStoryReach(value)`.
- **Резолвер** `packages/server/src/story/story-knowledge-resolver.ts`:
  `canViewerSeeFact({subjectEntityId, reach, viewerEntityId?})` — null=всеведущий, self=всегда, иначе по reach.
- **Прецедент-шаблон = СВЯЗИ (Ф2a).** Точная калька, которую повторяем для памяти:
  - хранение: `story_relations.reach_json` (миграция 0032), дефолт `{"all":true,"holders":[]}`, бэкфилл
    `visibility='private' → {all:false}`;
  - тегирование кандидатов: `story-relation-candidates.ts` `buildStoryRelationCandidates` —
    `reach.all` → один общий кандидат БЕЗ `subjectEntityId` (виден всем); иначе → **по кандидату на
    present-holder** с `subjectEntityId=holderEntityId, secret:true`; приватка без present-холдера не
    порождает кандидата;
  - гарантированные факты: `buildStorySceneRelationFacts` пускает только `reach.all` в плоские факты НПС.
- **Шов apply уже копирует metadata кандидата → memory_item** (`memory.ts:972-1071` `approveCandidate`:
  `metadata_json: candidate.metadata_json`) — reach проедет тем же путём.
- **История/время памяти уже есть** (Ф4b): `memory_items.story_time_ordinal` + `listMemoryItemHistory`.

## Решения (журнал — фиксируем, не перерешивать без причины)

- **Р1. Колонка: `reach_json`, НЕ `holder_entity_id`.** У памяти нет чистого «субъекта-сущности» (контент —
  событие/факт). Нужно измерение «кто это знает» = `reach`. Per-holder скоупинг достигается тегированием
  кандидатов на сборке пула (как у связей), не колонкой holder. → добавляем `reach_json` на `memory_items`
  И `memory_candidates`.
- **Р2. Дефолт reach НА ИЗВЛЕЧЕНИИ = воспринявшие (present-set хода-источника).** Память извлекается из хода
  нарратора → её reach = множество присутствовавших/воспринявших (игрок + present-НПС того хода), а НЕ
  «мирознаемо по умолчанию». Это и есть структурный фикс FM1: память о событии доходит только до тех, кто
  при нём был. Источник-зависимо: `source='story-narrator-turn'` → reach={present}; `manual`/project-rule/
  file-ingest → `reachWorldKnown()` (автор/мир) или явный выбор автора.
- **Р3. Бэкфилл НЕ НУЖЕН — старые проекты сносим перед раскаткой** (решение пользователя 2026-06-30: «снеси
  все старые проекты перед началом, на мануале сделаю так же»). Стартуем с чистого листа → нет легаси-памяти,
  которую надо сохранять. Миграция упрощается: `reach_json` добавляется с дефолтом (схемный safety-net), но
  реальный reach новой памяти ставит write-side политика (Р2). Operational-шаг раскатки: вайпнуть story-проекты
  на dev-docker БД и на manual-профиле ДО прогона миграции/нового кода.
- **Р4. FM2: сначала кросс-дедуп, унификация сторов — отдельно/позже.** Прагматично: на извлечении
  кросс-чек против `story_subjective_states` (тот же holder/факт) перед записью в `memory_items`. Полное
  слияние двух сторов в одну fact-форму (идеал §1.2) — крупнее и не блокер; выносим в Ф-M5 (опц.).
- **Р5. Граница сторов (уточнить, не размывать).** `story_subjective_states` = трактовки/убеждения/фантомы
  (holder-owned, могут лгать). `memory_items` = объективный recall события, теперь reach-scoped. «Личная
  память» = memory с узким reach, НЕ belief. Это снимает дубли структурно (belief'у не нужно дублировать
  reach-scoped memory).
- **Р6. Эпистемику на чтении решает КОД** (как везде в редизайне) — переиспользуем `selectStoryCandidatesForSubject`/
  `canViewerSeeFact`, локалке выбор «кто знает» не отдаём.
- **Р7. Комплементарно, но ОТДЕЛЬНО: № 6 A1** (не кормить экстрактор прозой нарратора) — уменьшает что
  пишется; этот план скоупит видимость того, что записано. Оба нужны; не смешивать в один шаг.

## Фазы

### Статус сборки (ветка v2, 2026-06-30)

- **Ф-M0 ✅** `97fc973d` — миграция 0036 (`reach_json` на memory_items+candidates) + схема + реестр.
- **Ф-M1 ✅** `89104d51` — reach через repo: Create*Input.reach → insert reach_json → approveCandidate копирует в item; list отдаёт сырые строки.
- **Ф-M2 ✅** `0391c456` — write-side: story-память дефолтит reach = воспринявшие (present-set из payload джоба) через `normalizeStoryCandidate`. Durable-рефлексии завершения пока world-known (follow-up).
- **Ф-M3 ✅** `46e49ed3` — read-side: `buildStoryMemoryCandidates` тегирует пул по reach (мирознаемое общим / узкое per-holder+secret). **FM1 (лик) ЗАКРЫТ.** +4 юнит-теста на изоляцию (11/11 зелёные).
- **Ф-M4 ✅** `2f9030bc` (ПЕРЕОСМЫСЛЕН, решение пользователя 2026-06-30: «generic мелет только ввод игрока»). FM2 закрыт В КОРНЕ, а не дедупом: на story-ходах generic-экстрактор кормится ТОЛЬКО firewall-вводом игрока (`memory-extraction-worker.ts:285-289` → `projectStoryMessagesForMemoryVisible([userMessage])`), проза нарратора не мелется. Нарративное знание owns субъективка (per-holder belief/phantom) + экстракторы завершения. Это и № 6 A1, и срез слопа № 9. assistantMessage всё ещё валидируется на свежесть. Тест воркера обновлён (13/13). Фуззи кросс-стор-дедуп отвергнут как лечение симптома.
- **Ф-M5 ✅ ГОТОВО — страница памяти (№ 1), решение пользователя «полную страницу сейчас».** Память вынесена со страницы канваса в отдельный экран; слой «Память» с канваса снят полностью.
  - **1a ✅** `bbf9d4b2` — reach в memory-DTO (`reachJson`) + правка через `memory:update` (`updateMemoryItemInputSchema.reachJson` → service → `updateMemoryItemQuery` reach_json) + маппер. Фундамент «кто знает» для страницы.
  - **1b — пересмотрено:** серверный пагинированный канал НЕ нужен. Пагинация/поиск/фильтр на клиенте поверх `listProjectMemory` (память проекта ограничена). Проще и не ломает drawer/scene-dialog.
  - **1c ✅ ПОСТРОЕНО + ПРОВЕРЕНО ЖИВЬЁМ** `638e83d3` — `StoryMemoryScreen` на `/projects/$projectId/story/memory`: поиск/фильтр(scope,type)/пагинация на клиенте + reach-бейдж («знают все»/«знают: N») + pin/delete. Кнопка «Память» (Brain) в тулбаре канваса. **Браузерный smoke на живом стеке (docker rebuilt + dev:web): страница рендерится, оба reach-бейджа верны (world-known + узкий «знают: 1»), поиск фильтрует, pin-мутация работает (reach сохраняется), пагинация ок, консоль чистая.** Серверный reach-DTO+update подтверждён end-to-end (создал memory + update reachJson → бейдж «знают: 1»).
  - **1d ✅ ГОТОВО — память снята с канваса** (17 файлов, −676/+31). Удалены: слой `'memory'` из `StoryHubLayerId` + тоны `'memory'`/`'draft'` (`story-project-hub-map-model.ts`); `createMemoryStoryMapNode`/`parseStoryHubMemoryNodeId`/`getStoryMemoryTypeLabel`/`StoryHubMemoryItem`; **узел-«Источник» (draft) тоже убран** (он жил на memory-слое, дублировал рельсовую кнопку «Черновик», и был причиной pre-existing-фейла project-screen — наименование «Источник»≠«Черновик»); fallback неизвестных kind теперь `'canon'`; `StoryMemoryNodeInspector` + memory-пропсы инспектора/overlays; фетч+стейт+хендлеры памяти в `StoryProjectHub.tsx`; хелперы `remove/updateStoryHubMapMemoryItem`; группа `memory-zone`; слой «Память» в content; мёртвый CSS (тоны memory/draft, `memoryContentTextarea`/`memoryHistoryList`). Кнопка «Память» (Brain) в верхнем кластере канваса осталась — ведёт на страницу (`openMemory`). typecheck+lint чисто; app-сьют 1100 pass (3 fail — все pre-existing, не мои: project-screen profile-field + attribute-library + character-screen). Браузер на живом стеке: канвас без memory-слоя/группы/draft-узла, «Память» навигит на страницу, консоль чистая.
  - **reach-per-рефлексия завершения** (durable world-known, `story-completion.ts:255-324`) — ляжет в reach-правку на странице (UI-контрол; сейчас reach редактируется через `memory:update`, на странице пока только показ). Отдельной авто-логики не делаем.

### ✅ ЖИВОЙ ГЕЙТ (FM1) ПРОЙДЕН — 2026-07-01 (локалка, headless через story-cli/RPC)
Детерминированный репро на свежем проекте (`d857eb37…`): память `Секрет: под старым маяком…
железный сундук с золотом` создана `memory:createManual`, скоуплена `memory:update` →
`reachJson={all:false, holders:[Анна]}`; сцена с present={Анна, Виктор}, один ход через
`storyRuntime:playTurnSync`. **Трейс (проверено дважды — субагент + независимый ре-парс оркестратора):**
маркер `железный сундук` встречается в трейсе РОВНО 1 раз — только в `storyNpcAgent:Анна` (holder);
в `userPrompt` Виктора (не-holder) и во всех остальных нодах (нарратор/писатель) — ОТСУТСТВУЕТ. Оба НПС
`success`. Размеры промптов НПС 2455 / 2860 симв. (порядок setup-ассистента, без 10k-слопа — приёмка № 2).
Бонус: проза отыграла асимметрию в характере (Анна уклоняется от темы маяка, Виктор любопытствует, не зная
секрета). **FM1 закрыт не только в коде, но и поведенчески.** FM2 закрыт в корне дизайном Ф-M4 (generic
мелет только ввод игрока — прозу нарратора не молотит, источник дублей снят), покрыт unit'ом воркера.

### ⚠️ Гейт валидации (перед Ф-M4 — твой env)
1. Снести story-проекты на dev-docker БД и manual-профиле (решение Р3).
2. Пересобрать backend-контейнер (`npm run docker:dev:up` → `up -d --build server`, см. [[rebuild-docker-backend-after-server-changes]]); фронт живой.
3. Прогон сцены на локалке. Проверить в трейсе: (а) НПС А больше НЕ вспоминает память про Б, которого не было; (б) размер промпта НПС упал к порядку setup-ассистента; (в) насколько остались дубли belief↔memory (это и есть вход для тюнинга Ф-M4).

### Ф-M0 — Миграция: `reach_json` на память
- Миграция `00XX_memory_reach.sql`: `ALTER TABLE memory_items ADD COLUMN reach_json jsonb NOT NULL DEFAULT
  '{"all": true, "holders": []}'`; то же для `memory_candidates`. Бэкфилл существующих = дефолт (Р3).
- Схема: `reach_json: JsonColumn` в `MemoryItemsTable`/`MemoryCandidatesTable` (`packages/server/src/db/schema.ts:273-288`).
- Анти-регресс: пока никто не пишет/читает reach осмысленно — поведение не меняется (всё all:true = как сейчас).

### Ф-M1 — Протащить reach через стек памяти (по образцу relation-стека Ф2a)
- `CreateMemoryCandidateInput` (`memory.ts:34-45`) + `reach?: StoryReach` (дефолт в Р2/Р3).
- `insertMemoryCandidate` (`memory.ts:380-409`) пишет `reach_json`; `approveCandidate` (`memory.ts:972-1071`)
  копирует `reach_json` в `memory_items` (рядом с уже копируемым metadata).
- `listActiveMemory`/`listProjectMemory` возвращают `reach` (normalize через `normalizeStoryReach`).
- DTO/contract/IPC: добавить `reach` в memory-DTO (зеркало того, что сделали для связей).
- Тесты: round-trip reach (create→approve→list); нормализация мусора → world-known.

### Ф-M2 — Write-side: назначение reach на извлечении (закрывает корень FM1)
- Пробросить **present-set хода** в вход экстракции. `story-runtime-narrator-response.ts` (где зовётся
  `runStoryMemoryExtractionPolicySafely`, ~635-655) уже знает `agenticActors`/present — передать их как
  `perceiverEntityIds` в `MemoryExtractionInput`.
- В воркере (`memory-extraction-worker.ts` `extractCandidatesForJob` ~353-373): для `source='story-narrator-turn'`
  дефолт `reach = reachSharedWith(perceiverEntityIds)`; иначе `reachWorldKnown()` (Р2).
- Маркер-экстрактор и LLM-экстрактор: reach НЕ угадывают (Р6) — его ставит политика воркера детерминированно.
- Тест: память из хода с present={A, игрок} получает reach.holders=[A, игрок], B — нет.
- **Граница Ф-M2:** покрыт высокочастотный per-turn путь (`memory-extraction-worker` → `normalizeStoryCandidate`),
  он же источник слопа в трейсе. Durable-рефлексии/промоушены завершения сцены (`story-completion.ts:255-324`,
  project-scope, курируемые игроком) пока остаются на дефолте `reach.all` (мирознаемо) — для канонических
  learnings это законно. **Follow-up:** reach-per-рефлексия — это решение completion-review UI (какой holder /
  кто знает), тянет за собой Р5-границу; вынесено в Ф-M5/UI, не в острый фикс.

### Ф-M3 — Read-side: reach-scoped recall (главный фикс FM1, точная калька связей)
- На сборке пула вместо плоского `{id, text}` (`story-turn-v2-prepare.ts:198-200`) — функция-аналог
  `buildStoryRelationCandidates` для памяти: `reach.all` → один общий кандидат без `subjectEntityId`;
  иначе → **по кандидату на present-holder из `reach.holders`** с `subjectEntityId=holderEntityId`.
  Память вне reach текущих НПС в пул вообще не входит.
- Firewall `selectStoryCandidatesForSubject` (`story-candidate-pool.ts:113-121`) дальше работает КАК ЕСТЬ —
  ему нужен только тег, который мы теперь ставим. Никаких изменений в самом firewall.
- Тест: НПС А не получает в Top-K память с reach={Б}; мирознаемая память (reach.all) доходит до всех.
- **Мера успеха (трейс):** залогировать размер собранного промпта НПС до/после; чужая память исчезает из
  Top-K; промпт падает к порядку setup-ассистента (№ 9).

### Ф-M4 — FM2: кросс-дедуп memory ↔ subjective на извлечении
- Расширить `listKnownMemoryForExtraction` (`memory-extraction-worker.ts:376-398`): добавить чтение
  `story_subjective_states` (belief/phantom для present-holder'ов) и отбрасывать memory-кандидата, если тот
  же факт уже лежит как субъективное у holder'а (токен/семантик-дедуп, переиспользовать существующий
  0.86-порог из `story-scene-memory-reflection.ts:23`).
- Зафиксировать границу Р5 в коде-комментарии/доке, чтобы экстракторы не плодили belief-дубликаты в memory.

### Ф-M5 (опц./позже) — унификация + UICheck
- Унификация сторов в единую fact-форму §1.2 (идеал) — отдельная крупная работа, не блокер.
- UI памяти как страница (№ 1 из журнала): показать `reach` («кто знает»), редактируемо; пагинация/поиск.
  Тут же витрина reach закрывает и № 1.

## Приёмка (измеримо, через трейс — метод пользователя)
1. In-scene НПС НЕ вспоминает память вне своего reach (А не знает воспоминание про Б, которого не видел).
2. Размер промпта НПС падает к порядку setup-ассистента для того же персонажа (логировать симв/токены).
3. Нет кросс-тир дублей: факт лежит в одном сторе (memory reach-scoped ИЛИ subjective belief), не в обоих.
4. Зелёные typecheck/lint/юнит; миграция на живой БД; **обязателен ЖИВОЙ прогон на локалке** (поведенческая
   валидация, см. [[story-runtime-local-model]], пересборка контейнера — [[rebuild-docker-backend-after-server-changes]]).

## Риски / на что смотреть
- **Слишком узкий reach → НПС амнезия:** если present-set хода неполон, важная память может не дойти.
  Митигировать: reach расширяется при пересказе/рефлексии (`reachGrantTo`), и мир-факты остаются reach.all.
- **Бэкфилл all:true (Р3)** оставляет старую память видимой всем — это осознанно (легаси), новая память
  скоупится. При желании — отдельный разовый ре-скоуп старых строк (вне этого плана).
- **Кросс-дедуп (Ф-M4)** на семантике — риск ложных склеек; порог 0.86 уже откалиброван для завершения,
  переиспользуем его.
- Не трогать сам firewall — он корректен; вся работа в ТЕГИРОВАНИИ контента (Ф-M2/M3) и хранении (Ф-M0/M1).

# Живая модель мира — план реализации

> Статус: ✅ **РЕАЛИЗОВАНО ЦЕЛИКОМ (Ф1–Ф6)** на ветке `v2`, 2026-06-18. Все фазы зелёные (tsc/lint +
> серийный story-сьют). Не прогнано вживую на локалке — общий живой прогон после пулла (рантайм-
> эффекты Ф5 durable-каналов и Ф6.1 растворения персоны проверяются вручную).
> Дизайн и журнал решений — [story-living-world-model-design.md](../00docs/story-living-world-model-design.md)
> (12 решений §5 + механизм раскрытия §5a). Порядок — **фундамент-ферст** (Ф1→Ф6).
> Сливает пункты [backlog.md](../00docs/backlog.md): «Двухсторонние связи с перспективами»,
> «Цели персонажей на сцену», «rel+canon в candidate pool».

## Зачем так

Сейчас данные проекта — статичный авторский снимок; эволюционируют только канон/линии на
завершении, а мнение персонажа живёт в session-скоупном субъективе и никуда не осаждается.
Цель — единый цикл: **автор (L1) → старт сцены компилирует образ → по ходу копится L2 /
меняется L3 → завершение осаждает проверенное обратно в durable с провенансом и откатом.**
Три слоя знания: **L1** объективный канон (durable), **L2** субъективная перспектива/фантомы
(durable на проекте), **L3** живой стейт сцены (эфемерно).

## Принципы (инварианты, не нарушать)

1. **Знание = частный случай мнения.** Нет отдельного «стора знаний»: L1 — всеведущая
   правда, L2 — карта мира персонажа (может врать). «Б знает X про А» = L2-belief Б→А,
   совпадающий с L1.
2. **Firewall видимости (расширение существующего public/private хода v2).** Персонаж
   видит свой полный L1 (public + свой private) + **только публичный** L1 других + свои
   L2-мнения. Чужой private L1 — **никогда**. Нарратор/писатель — всеведущ.
3. **Раскрытие пишет только L2, никогда не мутирует L1.** Правда меняется лишь обычной
   записью назад (развитие персонажа). Контент раскрытия — из прозы → может быть ложью.
4. **Локальная модель.** Все компиляции/экстракты дёшевы и по возможности детерминированы;
   образ на сцену — детерминированный срез + дешёвая LLM-подсказка, не богатый проход.
5. **Не сломать non-agentic сцены** (человек+GM, без ai-personal) — они на scene-continuity.
6. **Опциональные jsonb-поля — без миграции; новые колонки/таблицы — миграция.**

---

## Ф1 — Видимость атрибутов (L1 public/private) + firewall промпта — ✅ СДЕЛАНО (2026-06-18)

**Решения:** 2 (дефолт на поле + оверрайд на значение), 3 (два уровня public/private).
**Зависит от:** ничего. Фундамент.

**Как легло (as-built):**
- 1.1: миграция `0024_story_profile_field_visibility.sql` (`default_visibility public|private`,
  default `public`); контракт `storyAttributeVisibilitySchema` живёт в `story-codex.ts` (не в
  profile-fields — иначе цикл импорта); сиды `goals`/`fears` персонажа помечены `private`.
- 1.2: **решено хранить отдельной jsonb-колонкой** `story_entities.attribute_visibility_json`
  (миграция `0025`), НЕ зарезервированным ключом в `attributes_json` — firewall-мета изолирована
  от AI-перезаписи атрибутов (Ф5) и от value-bag/промпта. Чистые функции в новом
  `src/shared/story-attribute-visibility.ts`: `resolveAttributeVisibility`,
  `normalizeStoryAttributeVisibilityMap`, `isAttributePrivate`.
- 1.3: переключатель public/private на каждое поле в `ProfileFieldControl`
  (`story-character-screen-ui.tsx`), карта `attributeVisibility` в `CharacterForm`, проброс в
  create/update entity.
- 1.4: `buildStoryRuntimeProfileContext` стал **viewer-aware** (`viewerEntityId?`): для не-вьюера
  приватные атрибуты вырезаются; omniscient (нарратор/писатель/выборы) — без изменений. **Важно:**
  per-NPC агент сегодня вообще НЕ получает сырые L1-атрибуты (firewall by omission); viewer-aware
  билдер — это сем, который Ф4 (4.2 компиляция образа) использует при инъекции L1 в промпт НПС.
- Тесты: `tests/shared/story-attribute-visibility.test.ts` (unit),
  firewall + override в `tests/main/story/story-runtime-profile-context.test.ts`, round-trip колонок
  в `tests/main/db/story-codex-repository.test.ts`. tsc+lint+сьюты зелёные.

- **1.1 Контракт видимости поля.** В `story_entity_profile_fields` добавить
  `default_visibility` (`public|private`, default `public`) — миграция (новая колонка) +
  `src/shared/story-profile-fields.ts` (+ field-seeds `story-profile-field-seeds-*.ts`:
  пометить системные приватные поля, напр. «истинная личность», `private`).
- **1.2 Оверрайд на значении.** На сущность — карта видимости рядом с `attributes_json`:
  `attribute_visibility_json: Record<fieldKey, 'public'|'private'>` (опционально → без
  миграции, кладём в `attributes_json.__visibility` или отдельное jsonb-поле — решить при
  старте; склоняемся к отдельному ключу, чтобы не мешать значениям). Фоллбэк на
  `default_visibility` поля. Чистая функция `resolveAttributeVisibility(field, entity)`.
- **1.3 UI экрана сущности.** В `story-character-profile-model.ts` +
  `story-character-screen-ui.tsx` — переключатель public/private на каждое поле (рядом с
  редактором значения). Видимость на всю сущность (`story_entities.visibility`) остаётся,
  но теперь дополнена поатрибутной.
- **1.4 Firewall промпта.** Точка сборки контекста персонажа для хода
  (`story-turn-v2-prepare.ts` / `story-npc-agent.ts`): для холдера — свой полный L1; для
  **других present** — только `public`-атрибуты. Нарратор/писатель (`story-writer.ts`) —
  всё. Инвариант-тест на мок-провайдере: приватный атрибут чужого не попадает в промпт НПС.
- **Тесты:** `resolveAttributeVisibility` (unit), firewall-ассерт (чужой private не течёт),
  миграция round-trip.

---

## Ф2 — Субъектив durable на проекте + L2 как карта знаний + раскрытие — ✅ СДЕЛАНО (2026-06-18)

**Решения:** 1 (эфемерная сцена + durable проект), §5a (раскрытие: привязка к атрибуту,
триггер из прозы + ручной, «кто знает» из L2). **Зависит от:** Ф1.

**Как легло (as-built):**
- 2.1 (решение: **колонка `scope`, одна таблица**): миграция `0026` — `scope`
  (`scene|session|project`, default `session`) + два частичных unique-индекса (project
  identity без session_id; session identity с ним). `resolveStorySubjectiveScope(kind)` в
  shared — единый источник правды (durable=sentiment/belief/phantom/desiredImage→project,
  volatile=currentThought/drive→session). Upsert ветвится по scope; `listStatesForHolders`
  отдаёт project-строки из любой сессии + volatile текущей. `isSubjectiveStateForProposal`
  больше не сверяет session_id.
- 2.2/2.4: `aboutAttribute` в `storySubjectiveValueSchema` (едет в value_json, без миграции;
  коэрсер 9b сохраняет). Чистый `src/shared/story-belief-truth.ts`:
  `classifyBeliefVsTruth` (token-overlap + префикс-стемминг + порог confidence →
  correct/wrong/partial/unlinked) и `whoKnows` (из L2, без хранимого knownBy).
- 2.3: промпт 9b ловит «узнал/услышал» (слух=низкий confidence) + опц. `aboutAttribute`.
- 2.5: репо `listEntityPerspectiveStates` + IPC `storyCodex:listEntityPerspectives` + сервис
  + preload + DTO-маппер; рендер-модель `story-character-perspectives-model.ts` (панели «как
  его видят» / «как он видит других», бейджи verdict) + секция на экране персонажа.
- **Follow-up:** 9b пока НЕ получает словарь fieldKeys → `aboutAttribute` снисходителен
  (часто null); словарь подвезёт компиляция образа Ф4 (4.2). Раскрытие пока эмерджентное (из
  прозы); ручное GM-раскрытие в инспекторе — Ф4 (4.4).
- Тесты: scope durable-через-сессии/volatile-per-session; classify/whoKnows; perspectives-модель;
  round-trip обновлены. tsc/lint/сьюты зелёные.

- **2.1 Скоуп subjective → проект.** `story_subjective_states`/`_proposals` сейчас
  `(project_id, session_id, …)`. Решить: (а) добавить `scope` (`scene|session|project`)
  или (б) разнести по слою — волатильные kinds (`currentThought`,`drive`) → эфемерный
  стейт сцены (L3, в снапшоте), устойчивые (`sentiment`,`belief`,`phantom`,`desiredImage`)
  → project-durable (ослабить уникальный ключ, `session_id` nullable/исторический). Миграция
  + правки `repositories/story-subjective.ts` (`listStatesForHolders`,
  `upsertStorySubjectiveState`) + чтение в `story-turn-v2-prepare.ts`.
- **2.2 Привязка belief→атрибут.** `story_subjective_states` + контракт
  (`src/shared/story-subjective.ts`): опциональный `about_attribute` (fieldKey). Чистая
  `classifyBeliefVsTruth(belief, targetEntity)` → `correct|wrong|partial|unlinked`
  (сравнение значения + порог confidence). 9b-экстрактор (`story-v2-subjective-extract.ts`)
  учится опционально проставлять `aboutAttribute` (снисходительно, null по умолчанию).
- **2.3 Раскрытие из прозы.** 9b уже эмитит beliefs из финальной прозы — достаточно, чтобы
  «раскрытие» работало эмерджентно. Добавить промпт-нюанс «что персонаж УЗНАЛ/УСЛЫШАЛ о
  другом в этой сцене» → belief с evidence-источником (слух = низкий confidence).
- **2.4 «Кто знает» из L2.** Чистый агрегат: `whoKnows(attributeKey, targetEntity, states)`
  → список holder'ов с `correct`-belief. Отдельный `knownBy[]` НЕ храним.
- **2.5 UI экрана сущности — перспективы.** Панели «Как меня видят» (агрегат L2 где
  target=сущность, сгруппировано по холдеру/атрибуту, метка correct/wrong/partial) и «Как я
  вижу других» (где holder=сущность). Новый screen-model + секция в экране сущности.
- **Тесты:** `classifyBeliefVsTruth`, `whoKnows` (unit), скоуп-миграция, durable-перенос
  через сессии (мнение не сбрасывается).

---

## Ф3 — Связи: объективный слой + перспектива через субъектив — ✅ СДЕЛАНО (2026-06-18)

**Решения:** 4 (связь = объективный слой; перспектива в субъективе; strength = объективная
база). **Зависит от:** Ф2. **Сливает backlog:** «Двухсторонние связи» + «rel в пул».

**Как легло (as-built):**
- 3.1: семантика объект-only задокументирована в `story-relation-screen-model.ts` (док-коммент
  экрана) и новом `src/main/story/story-relation-candidates.ts` (рантайм-форматтер объективного
  слоя). Перспектива сторон НЕ на связи — она в L2 (holder→target, sentiment/belief), видна на
  экране персонажа (панель перспектив Ф2.5). `strength` оставлен как объективная авторская база.
- 3.3 (ядро): связи заведены кандидатами ретрива. `buildStoryRelationCandidates` строит **одну
  объективную строку на связь, продублированную под каждую сторону-холдера** (`r@holderA`,
  `r@holderB`), каждый со своим `subjectEntityId`. Ключевое: `subjectEntityId` был неиспользуемым
  семом — теперь это **реальный firewall** через новый `selectStoryCandidatesForSubject` (кандидат
  без субъекта — общий; с субъектом — только своему холдеру), применяется в per-NPC реранке
  (`rerankStoryCandidatesForNpcs`). prepare фечит `listRelations`, фильтрует
  `active && visibility !== 'private'` (видимость гейтит объективный слой), декодит summary,
  скоупит на `aiPersonalEntityIds`.
- 3.2: холдер получает объективный слой СВОИХ связей через скоупленный пул + свою L2-перспективу
  партнёра через существующий `subjectiveContextBlock` (уже holder-firewall'ится). Нарратор/писатель
  всеведущ: relation-блок даёт `buildStoryCanonContext` (обе стороны), реранк полного пула — без
  субъект-фильтра (дубль `r@A`/`r@B` в пуле писателя безвреден — его авторитетные связи из канона).
- 3.4: миграция односторонних задокументирована в доке `story-relation-candidates.ts` — историческая
  `source→target` = объективный слой; былая «перспектива source» теперь в L2; перспектива target
  пуста до заполнения сюжетом; объективный слой читается симметрично. Данные не ломаются, миграции нет.
- Тесты: `story-relation-candidates.test.ts` (скоуп per holder, формат, кромки),
  `story-candidate-pool.test.ts` (+`selectStoryCandidatesForSubject` firewall),
  `story-npc-retrieval.test.ts` (+чужая связь не течёт в реранк). tsc/lint/сьюты зелёные.

- **3.1 Связь = объективный слой.** Зафиксировать семантику: `story_relations`
  (`relation_type`, `strength`, `attributes_json`) — только объективный/нейтральный слой,
  виден по `visibility`. Перспектива сторон НЕ хранится на связи — это L2 (holder→target).
  Документировать в `story-relation-screen-model.ts` + промпт-форматтерах.
- **3.2 Ретрив/промпт связи.** В сборке контекста: персонажу — объективный слой связи +
  **его** L2-перспектива партнёра, никогда чужая. Нарратор — обе. Правка
  `story-relation-prompt-formatters.ts` + точка сборки в prepare.
- **3.3 rel в candidate pool (backlog B2).** Завести связи кандидатами в
  `story-candidate-pool.ts`, **субъект-скоупя per holder** (объективный слой + только его
  перспектива). Реранкер уже умеет ранжировать.
- **3.4 Миграция односторонних.** Текущая запись source→target = объективный слой +
  (исторически) перспектива source; перспектива target пуста до заполнения сюжетом.
  Документировать; данные не ломать.
- **Тесты:** firewall-ассерт (чужая перспектива связи не течёт), pool-скоуп per holder.

---

## Ф4 — Живой стейт сцены: состояние + образ + цели + инспектор — ✅ СДЕЛАНО (4.1–4.4)

**Решения:** 5 (теги-состояния), 6 (гибрид-образ), 7 (цели авто+ручные), §5a (ручное
раскрытие в инспекторе). **Зависит от:** Ф1, Ф2. **Сливает backlog:** «Цели на сцену».

**Как легло (as-built 4.1+4.2):**
- 4.1 (коммит `c309b4a3`): `scene.conditions: Record<entityId, {tag,severity?,since,until?,note?}[]>`
  на снапшоте (опц., без миграции) + `conditionDeltas` (op add/clear) на дельте; merge upsert'ит
  (add сохраняет исходный `since`, обновляет severity/until/note), clear снимает и чистит ключ.
  Окно на персонажа лимитировано. 9a-экстракт парсит `conditions[]` (op-дефолт add, синонимы clear),
  резолвит имена→id, ставит `since` из turnIndex на add; промпт показывает текущие состояния, чтобы
  модель снимала прошедшие. Читается в промпт НПС («Состояния персонажей») и писателя
  (`conditions:`) через общий чистый форматтер на `StorySceneSharedMemory`. Наблюдаемый слой — видят
  все present.
- 4.2 (коммит `f843a7b2`, детерминированный срез): `buildStoryNpcProfileContextByHolder` собирает
  per-NPC viewer-aware L1 (свой полный профиль public+private + только публичные атрибуты других)
  через `buildStoryRuntimeProfileContext(viewerEntityId)` из Ф1. prepare прокидывает entities/fields
  (уже добытые в narrator-response) → каждому НПС `profileContextBlock` → агент рендерит его после
  стейта сцены. **Это первый канал, дающий per-NPC агенту сырые L1** (раньше — ноль), и он же
  подвозит словарь fieldKeys для `aboutAttribute` (follow-up Ф2). **Отложено в 4.2:** кэш образа на
  снапшоте и дешёвый LLM-проход начальных целей/отношения (срез чистый/дешёвый, пересобирается на
  ход; начальные цели — в 4.3).
- 4.3-бэкенд (без миграции): **развилка решена в пользу 9a.** `scene.goals: Record<holderId,
  {id,text,status,since}[]>` на снапшоте (опц.) + `goalDeltas` (op add/update/close) на дельте; merge
  upsert'ит по id (add сохраняет `since`, update правит текст/статус существующей, close снимает и
  чистит ключ), окно лимитировано `MAX_STORY_SCENE_GOALS_PER_ENTITY`. **Приватный слой**: цели едут
  ТОЛЬКО в dedicated-срез самого холдера (`self.goals` через firewall; shared-срез их вырезает) и
  рендерятся в промпт НПС блоком «Чего ты сейчас добиваешься в этой сцене» — отдельно от авторских
  `persona.goals` (системная строка). **Эволюция — детерминированный 9a** (`story-scene-extract`):
  парсит `goals[]` (who, op add/close, text), резолвит имена→id, выводит id цели слугом из текста
  (`goal-<slug>`), ставит `since` из turnIndex на add; close снимает по id из дословно скопированного
  текста (промпт показывает текущие цели вербатим, чтобы slug совпал). prepare/narrator-response
  прокидывают активные тексты целей (`goalsByEntityId`) в пайплайн и в 9a-подсказку. **Цели
  эмерджентны** (стартуют пустыми, копятся из игры); авторские `persona.goals` остаются базой. `update`
  реализован в merge (для инспектора 4.4), но 9a эмитит только add/close. **Отложено:** LLM-авточерновик
  начальных целей из премиса/роли + ручная правка в подготовке сцены (UI-часть).

- 4.3-UI (без миграции): начальные цели на сцену теперь задаются в подготовке. **Хранение:** per-actor
  `goals: string[]` на `storySceneActorSchema`; `createInitialStoryMechanicsState` посевает их в
  `scene.goals` через общий `deriveStorySceneGoalId` (id совпадает с тем, что выводит 9a → close по
  тексту находит посеянную цель). **Ручная правка:** `StoryScenePreparationScreen` → секция
  `SceneGoalsEditor` (textarea на каждого present-персонажа); модель — `sceneGoalsByEntityId` в
  черновике + `resolveStoryScenePresentEntities`. **LLM-авточерновик:** кнопка «Предложить цели (ИИ)»
  → IPC `storyScenes:draftInitialGoals` → `createStorySceneGoalDraftGenerator` (один дешёвый проход,
  prep-safe через `loadStorySceneContext`; чистые `buildStorySceneGoalDraftMessages` + лояльный
  `parseStorySceneGoalDraft`); предложения мёржатся в редактор, пользователь правит до старта.
  Авторские `persona.goals` остаются базой и сюда НЕ копируются.

- 4.4 (без миграции): GM-панель в `StoryDebugDialog`. **Редактируемый стейт:** новый репо-метод
  `applyGmStateEdit` (внеоборотная правка → новая иммутабельная ревизия снапшота без delta-строки;
  delta-строки — NOT NULL message-linked, провенанс/откат остаётся на Ф5) + IPC
  `storyScenes:getLiveSceneState`/`applyGmStateEdit`; редакторы позиций/состояний/целей.
  **Ручное GM-раскрытие (§5a):** IPC `storyCodex:revealAttribute` (reveal = upsert L2-belief
  holder→target с `aboutAttribute`; hide = `deleteState`), пишет ТОЛЬКО L2, дефолт правдив (копия
  L1), текст редактируем — ложь сама помечается wrong в панели перспектив. UI — self-contained
  `StoryGmPanel` (свои queries/mutations, диалогу нужны лишь project/session id) + чистая модель
  `story-gm-panel-model` (билдеры правок, id целей через общий `deriveStorySceneGoalId`).

**Ф4 закрыта полностью.** Дальше — Ф5 (запись назад: лог ревизий + откат + ревью по табам) и Ф6.

- **4.1 Теги-состояния (фикс «отравлен→бегает»).** В `story_state.ts` снапшот:
  `scene.conditions: Record<entityId, {tag, severity?, since, until?, note?}[]>` (опц. → без
  миграции). Запись — детерминированный 9a (`story-scene-extract.ts`): дельта
  `conditionDeltas` с add/clear, мёрж в `mergeStorySceneState` (как `perceptionLog`).
  Чтение в промпт НПС и писателя («Текущее состояние: отравлен (с хода 3)»). Снимается
  только явным clear.
- **4.2 Компиляция образа на старте (гибрид).** Новый `story-scene-image-compile.ts`:
  детерминированный срез (L1 public+свой private + остаток конфига агента + связи) →
  `scene.characterImage[entityId]`, кэш на сцену. Начальные **цели/отношение** — дешёвая
  LLM-подсказка (один компактный проход на старте, либо из подготовки сцены).
  Встроить в старт сцены (`story-runtime-context.ts` / `getOrCreateInitialSnapshot`).
- **4.3 Цели на сцену.** ✅ СДЕЛАНО (бэкенд + UI). Бэкенд: хранить в `scene.goals[holder]` (приватный
  firewall-срез `self.goals`, только dedicated); меняются детерминированным 9a (add/close); промпт НПС
  читает текущие цели. **Развилка решена: 9a, не 9b** — цели это L3-стейт сцены, пишется через
  scene-дельту, которую отдаёт только 9a (0 лишних LLM-вызовов, единый merge/extract-путь как у
  состояний 4.1); приватность держит read-side firewall, а не источник записи; чисто-внутренние сдвиги
  покрывает `drive` из 9b. UI: per-actor `goals` в подготовке + посев в `scene.goals` на старте +
  ручной редактор `SceneGoalsEditor` + LLM-авточерновик (`storyScenes:draftInitialGoals`).
- **4.4 Инспектор стейта (editable).** ✅ СДЕЛАНО. GM-панель в `StoryDebugDialog`: редактируемые
  позиции/состояния/цели (IPC `getLiveSceneState`/`applyGmStateEdit`; правка = новая иммутабельная
  ревизия снапшота через репо-метод `applyGmStateEdit`, без delta-строки) + ручное GM-раскрытие
  (IPC `revealAttribute`: reveal=upsert L2-belief, hide=deleteState; дефолт правдив = копия L1,
  текст редактируем — можно подбросить ложь; пишет только L2).
- **Тесты:** condition add/clear/мёрж + окно; образ-компиляция детерминирована; цели
  read-back; ручное раскрытие пишет L2, не L1.

---

## Ф5 — Запись назад: провенанс + откат + ревью по табам

**Решения:** 8 (лог ревизий + откат), 9 (ревью по табам на уровне UI). **Зависит от:** Ф1–Ф4.

**Статус:** ✅ **Ф5 ЗАКРЫТА ЦЕЛИКОМ.** 5.1 ✅, 5.2 ✅ (apply-wiring + 3 новых durable-канала
связи/атрибуты/L2 + экран-ревью), 5.3 ✅ (пер-сущностная группировка), 5.4 ✅. См. журнал.

- **5.1 Лог ревизий.** ✅ СДЕЛАНО (миграция 0027, репо `story-entity-revisions`). Таблица
  `story_entity_revisions`: `id, project_id, source_session_id, source_scene_key, target_kind
  (entity|relation|subjective), target_id, op (create|update), delta_json {before,after}, applied_at`
  (полиморфный target вместо `entity_id|relation_id`). `recordRevision` + `revertScene(sceneKey)`
  (инверсия newest-first с conflict-guard: пропускает таргеты, перезаписанные более поздней сценой).
- **5.2 Расширить экстракт завершения на durable.** ✅ СДЕЛАНО (бэкенд + экран-ревью).
  apply `rule`/`quest` пишет ревизии (см. журнал). **Все 3 новых канала реализованы (бэкенд):**
  **связи** (`story-scene-relation-extractor` + `…-relation-apply`, targetKind relation),
  **атрибуты персонажей с видимостью** (`…-attribute-extractor` + `…-attribute-apply`, мердж в
  `attributes_json`/`attribute_visibility_json`, targetKind entity), **консолидация L2**
  (`…-belief-extractor` + `…-belief-apply`, upsert durable belief/sentiment, targetKind subjective).
  Каждый: кандидат-массив в пакете (`relationChanges`/`attributeChanges`/`beliefChanges`) +
  applyInput-вариант + review-step + extract в `complete()` + оба apply-пути (цепочкой) + merge/
  assertNoAppliedEdits + composition root. Пишут через `recordRevision` → откатываются `revertScene`.
  **5.2-UI ✅:** секция «Живой мир (durable)» на экране-ревью рендерит пер-сущностные группы (5.3) с
  approve/reject-чекбоксами; кнопка «Записать в мир» применяет через новый review-step `durable` (его
  принимают все 3 durable-apply). Гейтинг finalize/draft-key/incomplete учитывает durable; чтения
  защищены `?? []`. Регенерейт-инпут-схемы для связей заведены; per-candidate regenerate IPC для новых
  каналов не делал (правка через approve/reject + merge апплай-инпута).
- **5.3 Ревью по табам.** ✅ СДЕЛАНО — чистая модель `story-completion-entity-review-model`:
  регруппировка поверх существующих типизированных кандидатов (атрибуты/связи/L2) в группы на
  целевую сущность; рендерится секцией «Живой мир» на экране-ревью. Бэкенд-формат кандидатов не меняли.
  Канон/линии остаются своими секциями (они создают rule/quest-сущности, не пер-персонажные).
- **5.4 Откат сцены в UI.** ✅ СДЕЛАНО. IPC `storyScenes:listSceneRevisions`/`revertScene` +
  секция «Откат данных сцены» в GM-панели (список сцен с числом правок + откат с подтверждением).
- **Тесты:** revision round-trip + revert (инверсия) ✅, apply пишет ревизии идемпотентно ✅,
  регруппировка по сущностям ✅.

---

## Ф6 — Конфиг агента + инициатива + хаб «Память»

**Статус:** ✅ **Ф6 ЗАКРЫТА ЦЕЛИКОМ** (6.1+6.2+6.3). **Решения:** 10/11/12. **Зависит от:** Ф1.

- **6.1 Дедуп конфига агента.** ✅ СДЕЛАНО (полное растворение, выбор пользователя). Промпт НПС
  больше НЕ читает `public_persona`/`private_notes` — характер из L1-атрибутов (profileContextBlock,
  Ф4.2); конфиг де-факто оркестрационный. `StoryNpcAgentPersona` потеряла persona/notes, обрела
  `privateRedactionText`. **Firewall-редакция** теперь из приватных атрибутов холдера
  (`buildStoryNpcPrivateRedactionTextByHolder`), не из private_notes. UI помечает поля persona/notes
  как legacy (недеструктивно — колонки/конфиг остаются для ручного переноса; voice-ручка отложена).
- **6.2 Шкала-инициатива.** ✅ СДЕЛАНО. `initiative: low|med|high` в конфиге (settings_json, без
  миграции). Мягкий приор в focus (`selectActiveStoryNpcEntityIds`: high всегда активен при present,
  low уступает) + строка инициативы в промпте планнера + подсказка агенту. Не жёсткий оверрайд.
- **6.3 memory_items в хабе.** ✅ СДЕЛАНО. `createStoryMapNodes` отдаёт runtime `memory_items`
  view-only узлами в слое «Память» (открытие disabled — у слоя нет хендлера); узел-черновик
  переименован «Черновик»→«Источник». Прокинуто через StoryMapLoadState + загрузку
  `memory:listProjectMemory`.
- **Тесты:** ✅ конфиг без дубля (промпт не содержит persona параллельно атрибутам); инициатива
  влияет на focus; хаб-группа отдаёт memory_items.

---

## Вне рамок / риски

- **Ветвящиеся таймлайны** — durable = проект (мнение копится через сессии, как канон). Если
  понадобятся параллельные сейвы — отдельный дизайн.
- **Стоимость 9b** при привязке к атрибутам — следить за латентностью на локалке (C4).
- **Миграция персоны→атрибуты** (6.1) рискованная — возможно делать полуручной с legacy-полем.
- **Следить за non-agentic сценами** на каждой фазе, трогающей prepare/extract.

## Журнал

- 2026-06-18 — план нарезан из design-доки (фундамент-ферст). Код не начат.
- 2026-06-18 — **Ф1 реализована** (миграции 0024/0025, contracts, repo, DTO, чистые функции
  видимости, UI-переключатель, viewer-aware firewall в profile-context + тесты). tsc/lint/тесты
  зелёные. Решение по 1.2: отдельная колонка `attribute_visibility_json` (не reserved-key).
- 2026-06-18 — **Ф2 реализована** (миграция 0026 scope-колонка; durable-на-проекте субъектив;
  belief↔attribute + classifyBeliefVsTruth/whoKnows; промпт 9b узнал/услышал+aboutAttribute;
  IPC listEntityPerspectives + панель перспектив на экране персонажа). Решение 2.1: колонка
  scope, одна таблица. tsc/lint/сьюты зелёные. Коммиты: 8cb1463e, 268b1ab0, 2b912971.
  Следующее — Ф3 (связи: объективный слой + перспектива через субъектив).
- 2026-06-18 — **Ф3 реализована** (без миграции). Связь = объективный слой (док в
  relation-screen-model + новый `story-relation-candidates`); связи заведены кандидатами ретрива,
  субъект-скоупленные per holder; `subjectEntityId` стал реальным firewall через новый
  `selectStoryCandidatesForSubject` (применён в per-NPC реранке); prepare фечит/фильтрует/скоупит
  связи; L2-перспектива партнёра — через существующий holder-firewall'ленный subjectiveContextBlock;
  писатель всеведущ (канон + полный пул). tsc/lint/сьюты зелёные. Коммит: 1c768383. Следующее — Ф4
  (живой стейт сцены: состояние + образ + цели + инспектор).
- 2026-06-18 — **Ф4.1 реализована** (коммит `c309b4a3`): теги-состояния с длительностью
  (`scene.conditions` + `conditionDeltas` add/clear, merge сохраняет `since`), 9a-экстракт add/clear,
  чтение в промпт НПС/писателя. Фикс «отравлен один ход → бегает следующий». Без миграции.
- 2026-06-18 — **Ф4.2 реализована** (коммит `f843a7b2`, детерминированный срез): per-NPC viewer-aware
  L1-образ (`buildStoryNpcProfileContextByHolder`) → `profileContextBlock` в промпт агента. Первый
  канал сырых L1 для per-NPC агента + словарь fieldKeys для `aboutAttribute`. Кэш/LLM-цели отложены.
  Осталось по Ф4: **4.3** (цели на сцену) и **4.4** (редактируемый инспектор + ручное раскрытие) —
  с UI-частями; в 4.3 развилка 9a-vs-9b для эволюции целей. Лучше отдельным фокусом.
- 2026-06-18 — **Ф4.3-бэкенд реализован** (коммит `18a8152e`, без миграции). **Развилка решена в пользу 9a** (не 9b):
  цели — L3-стейт сцены, пишутся scene-дельтой (её отдаёт только 9a), 0 лишних LLM-вызовов, единый
  merge/extract-путь как у состояний 4.1; приватность держит read-side firewall (`self.goals` только
  в dedicated-срезе), а не источник записи. `scene.goals` + `goalDeltas` (add/update/close) + merge с
  окном; 9a парсит `goals[]` (add/close, id=slug текста, close по вербатим-копии), prepare/
  narrator-response прокидывают активные тексты в пайплайн и в 9a-подсказку; промпт НПС читает
  `self.goals` отдельным блоком от авторских `persona.goals`. Цели эмерджентны (стартуют пустыми).
  tsc/lint зелёные; 1099 story-тестов + shared зелёные (серийно). Осталось по Ф4: **4.3-UI**
  (LLM-авточерновик начальных целей + ручная правка в подготовке) и **4.4** (инспектор + GM-раскрытие).
- 2026-06-18 — **Ф4.3-UI реализован** (без миграции), Ф4.3 закрыта полностью. Три коммита:
  посев `ee9160e5` (per-actor `goals` + `deriveStorySceneGoalId` + `buildInitialStorySceneGoals` +
  посев в `createInitialStoryMechanicsState`, id-парити с 9a), ручной редактор `f2381956`
  (`sceneGoalsByEntityId` в черновике + `resolveStoryScenePresentEntities` + `SceneGoalsEditor`),
  LLM-авточерновик `90d3e00d` (IPC `storyScenes:draftInitialGoals` + `createStorySceneGoalDraftGenerator`
  prep-safe + кнопка «Предложить цели (ИИ)»). Начальные цели задаются вручную и/или ИИ, посеваются в
  `scene.goals`, дальше эволюционируют 9a; авторские `persona.goals` остаются базой. tsc/lint зелёные;
  1115 story-тестов (серийно) + 582 app + 105 shared зелёные. Осталось по Ф4: **4.4** (инспектор +
  ручное GM-раскрытие).
- 2026-06-18 — **Ф4.4 реализована, Ф4 закрыта полностью** (без миграции). Бэкенд `797c2b79`: репо
  `applyGmStateEdit` (внеоборотная правка → иммутабельная ревизия снапшота без delta-строки) + IPC
  `storyScenes:getLiveSceneState`/`applyGmStateEdit`; ручное раскрытие `storyCodex:revealAttribute`
  (reveal=upsert L2-belief с `aboutAttribute`, hide=новый репо `deleteState`; пишет только L2, дефолт
  правдив, ложь сама помечается wrong перспективами Ф2); чистый `story-gm-reveal`. UI `88bb27ef`:
  GM-панель в `StoryDebugDialog` (self-contained `StoryGmPanel` + чистая `story-gm-panel-model`) —
  редакторы позиций/состояний/целей + форма раскрытия. tsc/lint зелёные; 1123 story (серийно) + 586
  app + 105 shared зелёные; DB-интеграция applyGmStateEdit/deleteState. **Дальше — Ф5 и Ф6.**
- 2026-06-18 — **Ф5.1 + 5.4 + 5.2-apply-wiring реализованы** (3 коммита). `cb5ce4b4` (5.1): миграция
  0027 `story_entity_revisions` + репо `recordRevision`/`listSceneRevisions`/`listTargetRevisions`/
  `revertScene` (newest-first инверсия с conflict-guard, slice-builders для apply); полиморфный target
  (entity/relation/subjective), composite-session FK. `a0da9449` (5.2-apply): существующий codex-apply
  (canon→rule, storyline→quest) пишет по ревизии на каждый create/update (before=null для create),
  sceneKey=session.title; идемпотентно по appliedEntityId. `73b05c03` (5.4): IPC
  `listSceneRevisions`/`revertScene` + `listSceneRevisionSummaries` (группировка по сцене) + секция
  «Откат данных сцены» в GM-панели (откат с подтверждением, инвалидация запросов). tsc/lint зелёные;
  новые DB-интеграции (revision round-trip/revert/diverged-skip/summary, apply→ревизии идемпотентно→
  revert) + 110 parity + 586 app зелёные. **Осталось по Ф5: 5.2-новые-каналы** (атрибуты/связи/L2 —
  крупные LLM-экстракторы, развилка separate-vs-combined + стоимость на локалке) **и 5.3** (ревью по
  табам). Решение по 5.1: один полиморфный target_kind+target_id вместо двух nullable колонок.
- 2026-06-18 — **Ф5.2 — все 3 новых durable-канала реализованы (бэкенд)** по выбору пользователя
  «все 3», паттерн отдельного массива на канал (как canon/storyline). `d2364917` связи
  (`story-scene-relation-extractor` + `…-relation-apply`): резолв source/target по entity-directory,
  матч существующих по triple, targetKind relation. `89aa17c9` атрибуты
  (`…-attribute-extractor` + `…-attribute-apply`): мердж ключа в `attributes_json`/
  `attribute_visibility_json`, мульти-правки одной сущности через working-row map, targetKind entity.
  `aa45a46a` L2 (`…-belief-extractor` + `…-belief-apply`): upsert durable belief/sentiment с чтением
  before по нормализованной идентичности, targetKind subjective. Каждый канал прокинут в схему пакета +
  applyInput + review-step + `complete()` + оба apply-пути (цепочка codex→relation→attribute→belief) +
  listIncomplete + merge/assertNoAppliedEdits + composition root; всё пишет через `recordRevision`.
  tsc/lint зелёные; новые unit-тесты экстракторов+apply на канал + shared(105)+app(586)+completion
  зелёные. **Осталось по Ф5: 5.2-UI** (секции экрана-ревью для 3 каналов — гейтинг до применения; пока
  approved применяются на finalize и откатываются GM-панелью) **и 5.3** (ревью по табам на сущность).
- 2026-06-18 — **Ф5.2-UI + 5.3 реализованы, Ф5 ЗАКРЫТА** (коммит `34c87b10`). Чистая модель
  `story-completion-entity-review-model` группирует durable-кандидаты (атрибуты/связи/L2) по целевой
  сущности (5.3). Экран-ревью получил секцию «Живой мир (durable)»: пер-сущностные группы с
  approve/reject (`DurableReviewItem`, read-only), кнопка «Записать в мир» → новый review-step
  `durable` (принимают все 3 durable-apply). Sections-summary + count получили условную durable-секцию
  (показывается только при наличии durable-кандидатов → старые тесты зелёные). Draft-key/finalize-
  gating/incomplete учитывают durable; все чтения durable-массивов в экране защищены `?? []` (фикстуры
  тестов их не содержат). tsc/lint зелёные; review-screen(19)+app(588)+shared(105) зелёные. **Дальше —
  Ф6** (конфиг агента дедуп + инициатива + хаб «Память»).
- 2026-06-18 — **Ф6 ЗАКРЫТА, ПЛАН Ф1–Ф6 ЗАВЕРШЁН** (3 коммита). `3dcd6eac` (6.2 инициатива):
  `initiative: low|med|high` в settings_json (без миграции), репо/DTO/UI; мягкий приор в focus
  (`selectActiveStoryNpcEntityIds`) + строка в промпте планнера + подсказка агенту. `d6300a05`
  (6.3 хаб): runtime `memory_items` view-only узлами в слое «Память» (createStoryMapNodes +
  StoryMapLoadState + загрузка memory:listProjectMemory), черновик→«Источник». `d6f6e423` (6.1
  растворение, выбор пользователя «полное»): промпт НПС снят с persona/notes — характер из L1-атрибутов
  (profileContextBlock); firewall-редакция из приватных атрибутов холдера
  (`buildStoryNpcPrivateRedactionTextByHolder`); UI persona/notes помечены legacy (недеструктивно).
  Решения: 6.2 — settings_json вместо колонки; 6.1 — недеструктивно (колонки-legacy, без миграции
  данных), voice-ручка отложена follow-up'ом. tsc/lint зелёные; app(589)+serial story(216 файлов /
  1147 тестов) зелёные. **Не прогнано вживую — общий живой прогон Ф1–Ф6 после пулла.**

## Follow-ups (2026-06-18, после Ф1–Ф6)

Доводка отложенных хвостов. Каждый — отдельный зелёный коммит (tsc+lint+сьюты).

- **1. Voice-ручка (6.1)** ✅ `3e83c975`. Оркестрационная шкала `voice: terse|natural|verbose`
  (settings_json, как `initiative`): управляет ТОЛЬКО длиной реплик. Манера речи/акцент остаются в
  L1-атрибуте `manners` (через profileContextBlock) — не дублирует растворённую персону. Промпт-
  подсказка (natural — без подсказки), репо/DTO/UI-селект, тест на подсказку.
- **2. Per-candidate regenerate для 3 durable-каналов (5.2)** ✅ `bc6154bb`. Связи/атрибуты/L2
  получили regenerate по образцу canon/storyline: экстрактор.regenerate() с фикс. сторонами, схемы/
  контракты/handlers/preload/electron-api, 3 сервис-метода, кнопка в durable-секции экрана-ревью.
  Заодно починены устаревшие общие IPC-тесты (ipc-contracts/register-ipc-handlers — не попадали в
  `test:story:*`-globs, потому рассинхрон с прошлой сессии не ловился).
- **3. Память в хабе: edit/pin/delete (6.3)** ✅ `e1225e3f`. Узел-память больше не view-only:
  инспектор правит content, закрепляет/открепляет, удаляет (memory:update/delete); map-state-хелперы
  обновляют/удаляют in-place; ключ инспектора по node.id сбрасывает черновик при смене выбора.
- **4. 9b aboutAttribute → валидация по fieldKeys (Ф2)** ✅ `dfb837a3`. Парсер 9b сверяет
  `aboutAttribute` с реальными ключами профиля персонажа (case-insensitive, нормализация к
  каноничному ключу; неизвестный → null, пропозал выживает, стат `droppedAttributeKey`). Ключи
  грузятся раз на ход (custom-поля включены) и перечисляются в промпте. Пустой список → снисходительно.
- **5. Кэш образа сцены на ход (Ф4.2)** ⛔ НЕ ДЕЛАЕМ (осознанно). `buildStoryNpcProfileContextByHolder`
  — чистая дешёвая (<1 мс) сборка, а ход доминируется LLM-вызовами (планнер+агенты+писатель+9b ×N,
  секунды на локалке). Кросс-ходовой кэш потребовал бы модульного состояния + сигнатуры инвалидации
  (атрибуты/поля/состав сцены/viewer); ключ по содержимому стоит примерно как сама сборка → выгода ≈ 0,
  а риск (устаревший viewer-aware срез = утечка приватного L1) реален. Совпадает с пометкой Ф4.2
  «срез чистый и дешёвый».
- **6. Провенанс/откат delta-строк GM-правок (Ф4.4→Ф5)** ⛔ НЕ ДЕЛАЕМ (осознанно). GM-правки уже
  имеют провенанс и откат: Ф4.4 пишет иммутабельную ревизию-снапшот, Ф5 revision-log делает durable-
  записи откатываемыми. Отдельный delta-провенанс для эфемерного L3-стейта — дублирующее покрытие
  ради маргинальной наблюдаемости (показать GM-правку в одном потоке с AI-дельтами), не пробел в
  корректности. Если позже нужна inline-таймлайн-наблюдаемость — отдельный мелкий тикет.

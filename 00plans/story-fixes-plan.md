# План фиксов (баги с плейтест-полигона)

> **Статус:** живой беклог, наполняется по мере находок. **Дата старта:** 2026-07-09. **Ветка:** `v2`.
> Повод: прогон тест-полигона «Тихая Гавань» (проект `71998ee6-da03-4fba-bc72-19c9117ac640` на dev
> 17010) — ручное создание сцен и 30-ходовый headless-прогон сцены «Не сезон» вскрыли баги
> инфраструктуры сцен/рантайма. Документ самодостаточен (переживает сжатие контекста).
>
> **Формат пункта:** Симптом / Репро / Корень / Фикс / Файлы / Статус. Новые фиксы — В КОНЕЦ,
> нумерация сквозная, не перенумеровывать. Найдено во время работы над Story Hub
> (снос «Подготовки» → плитка «Игра и последствия» на 2 колонки + счётчики фаз; ручное создание сцены).

---

## Fix 1 — Сцена из `story_scene_new` (CLI/MCP) не играбельна: участники по ИМЕНИ, не по UUID

- **Симптом.** Первый же ход сцены, созданной через `story_scene_new` (story-mcp) или
  `story scene new` (story-cli), падает:
  `[validation] Unknown story entity id in prepared scene participants: <Имя>`.
  Сцена при этом выглядит `ready` и проходит чек-лист готовности — обманчиво «играбельна».
- **Репро.** `story_scene_new --present "Марта Соловьёва,Лика Верес,Тимофей Ковач"` →
  `storyRuntime:playTurnSync`/`sendTurn` → ошибка. (Проверено на «Не сезон» 2026-07-09.)
- **Корень.** `sceneNew` в `packages/story-cli/src/flows.ts` (≈стр. 195–214) кладёт `args.present`
  (сырые имена из `--present`) прямо в `preparation.participants` и в `actors[].entityId`, а
  `location` — как свободный текст без `locationEntityId`. Турн-луп строит контекст и валидирует эти
  поля как id сущностей кодекса: бросок в `packages/server/src/story/story-runtime-context.ts:275`
  (`Unknown story entity id in prepared scene ${field}: ${missingId}`). Путь СОАВТОРА резолвит
  имена→refSlug→id перед сохранением (коммит `8dc5ab0e` «резолв участников/локаций по полному
  кодексу»), CLI/MCP-путь — НЕТ. story-mcp — тонкий адаптер над теми же `flows.ts`, поэтому баг общий.
- **Фикс (основной).** Резолвить имена→entity-id ВНУТРИ `sceneNew` (story-cli) до `create`:
  подтянуть `storyCodex:listEntities`, смапить каждое имя из `present` и `location` на id
  (+ проставить `locationEntityId`; если появится `--player <имя>` — `playerRoleEntityId` +
  `playerRoleMode:"character"`), падать явной ошибкой на нерезолвнутом имени. Чинит и CLI, и MCP разом.
  Держим строгий контракт сервера (только id) — резолв на слое инструмента, как у соавтора.
- **Фикс (альтернатива).** Серверный резолв label→id в `storyScenes:create`/`updatePreparation`
  (принимать имена ИЛИ id). Шире, но ломает «строго-id» контракт; по паттерну кодовой базы резолв
  живёт на предлагающем слое, поэтому предпочтителен tool-layer фикс.
- **Файлы.** `packages/story-cli/src/flows.ts` (`sceneNew`), возможно `client.ts`; тест в
  `packages/story-cli`. (Альтернатива — ещё `packages/server/src/services/story-scenes-service.ts`.)
- **Статус.** TODO. Обход при прогоне: `storyScenes:updatePreparation` со всеми полями по UUID
  (`participants`, `actors[].entityId`, `locationEntityId`, `playerRoleEntityId`) → `confirmPreparation`.

## Fix 2 — Фаза сцены никогда не переходит `ready`→`playing` (мёртвое значение `playing`)

- **Симптом.** После N ходов `sessions:get` держит `settings.story.phase:"ready"` (проверено:
  30 ходов «Не сезон», транскрипт из 60 сообщений на месте, накопление идёт — 14 сводок, 214 ревью
  психики). Секция «Идут» на пульте и счётчик «N идёт» плитки «Игра и последствия» всегда 0.
  Сцена-в-процессе висит в «Готовы к игре» и из списка сцен ведёт в ЭКРАН ПОДГОТОВКИ
  (StorySceneScreen), а не в транскрипт.
- **Репро.** `confirmPreparation` (→ready) → сыграть ход (UI-`sendTurn` ИЛИ headless-`playTurnSync`)
  → `sessions:get` всё ещё `phase:"ready"`.
- **Корень.** В проде НИКТО не пишет `phase:"playing"` (grep по `packages/**/src` — только чтения/
  сравнения и объявление в union-типе):
  - `story-scenes-service.ts` пишет только `'draft'` (create/updatePreparation), `'ready'`
    (confirmPreparation), `'completed'` (complete);
  - общее тело хода `packages/server/src/services/story-runtime-service.ts` (для sendTurn/
    playTurnSync/advanceScene) фазу НЕ трогает вовсе;
  - `handleStartScene` («Запустить сцену», `StorySceneScreen.tsx:443`) зовёт `confirmPreparation`
    (→ready) + навигацию — тоже без записи `playing`;
  - фронтовый `getStoryScenePhase` (`story-scene-screen-model.ts:131`) читает `story.phase` буквально,
    без вывода `playing` из наличия сообщений.
  Итог: `playing` — мёртвое значение enum. **Это не headless-специфика — так для всех путей.**
- **Следствие.** «N идёт» всегда 0; единственные пути к транскрипту сыгранной сцены — из подготовки
  через «Запустить сцену» либо прямой session-URL.
- **Фикс.** Переводить `ready`→`playing` на ПЕРВОМ ходе игрока — в общем теле хода
  (`story-runtime-service.ts`), когда персистится первый user-ход scene-сессии; гейт «только
  ready→playing» (не даунгрейдить, не трогать completed). Писать той же settings-writer, что и
  confirmPreparation. Покрыть тестом; проверить, что список сцен теперь роутит сыгранную сцену в
  транскрипт и «N идёт» её видит.
- **Хранить vs выводить.** Предпочтительно ХРАНИТЬ (единый источник, живой enum). Альтернатива —
  выводить `playing` в `getStoryScenePhase` при `phase==='ready' && lastMessageAt!=null` (только фронт,
  без миграции), но это раздваивает правду. Выбор — за исполнителем.
- **Файлы.** `packages/server/src/services/story-runtime-service.ts` (тело хода) или
  `story-scenes-service.ts`; тесты `tests/main/services/story-scenes-service*.test.ts` /
  `tests/main/story/*`.
- **Статус.** TODO. Обход: открывать сцену прямым `/#/projects/<pid>/sessions/<sid>` — там
  рендерится полный транскрипт + кнопка «Завершить сцену» независимо от фазы `ready`.

## Fix 3 — Счётчик «Ходов»/«Слов» в шапке сцены недосчитывает (считает по загруженной странице)

- **Симптом.** Индикатор длины сцены в шапке (`StorySessionHeader`, чип «Сцена в ритме»)
  показывает `Ходов: 25` при реально сыгранных 30. Данные при этом целы.
- **Репро.** Сыграть >25 ходов → открыть транскрипт → в шапке `Ходов: 25`, хотя в БД 30.
  (Проверено на «Не сезон»: `messages:listPage` даёт 30 user + 30 assistant, 0 ошибок; шапка — 25.)
- **Корень.** `getSceneLengthSignals` (`packages/web/src/features/story/story-session-model.ts:337`)
  считает `userTurnCount = messages.filter(m => m.role === 'user').length` по ЗАГРУЖЕННОМУ массиву
  `messages`. Транскрипт грузит только последнюю страницу: `messages.listPage({ limit: 50 })`
  (`StorySessionScreen.tsx:139-141`) = 50 сообщений = 25 ходов; старые страницы вообще НЕ
  догружаются (см. **Fix 4** — нет триггера `fetchNextPage`) → в счётчик не попадают.
  `assistantWordCount` («Слов») недосчитывает так же.
- **Следствие.** Вводит в заблуждение («кажется, ходы потерялись»); может искажать length-based
  нуджи темпа/завершения сцены, если они читают этот сигнал. Потери данных НЕТ (БД: 30+30, 0 ошибок;
  завершение сцены идёт server-side по полной истории, а не по client-странице).
- **Фикс.** Считать длину сцены по ПОЛНОЙ сессии, не по загруженной странице: взять total из
  `orderIndex` последнего сообщения (max orderIndex + 1 = всего сообщений → ходы) либо server-side
  счётчик ходов/слов в метаданных сессии. Не полагаться на `messages.filter` по client-странице.
- **Файлы.** `packages/web/src/features/story/story-session-model.ts` (`getSceneLengthSignals`),
  `StorySessionScreen.tsx` (прокинуть полный счётчик/сессию), возможно серверный count.
- **Статус.** TODO. Косметика/метрика — данные не теряются. Корень недосчёта — Fix 4.

## Fix 4 — Story-транскрипт не догружает старые сообщения (начало длинной сцены недостижимо в UI)

- **Симптом.** В сцене длиннее ~25 ходов начало нельзя посмотреть: прокрутка транскрипта
  вверх/вниз НЕ подгружает старые сообщения (подтверждено вручную). Видны только последние
  50 сообщений (25 ходов).
- **Репро.** Сыграть >25 ходов → открыть сессию (`/sessions/<id>`) → крутить транскрипт вверх →
  ранние ходы не появляются. (На «Не сезон»: в БД 30 ходов, в UI доступны 25.)
- **Корень.** `StorySessionScreen.tsx` настраивает `useInfiniteQuery` с рабочим `getNextPageParam`
  (`beforeOrderIndex`/`hasMoreBefore`, стр. 129–148), НО `fetchNextPage()` не зовётся нигде, и
  `StorySessionTranscript.handleScroll` (`session/StorySessionTranscript.tsx:73`) отслеживает только
  «прилипание к низу» — нет ни scroll-top / IntersectionObserver, ни кнопки «Загрузить старые».
  В ЧАТЕ это реализовано и работает: `ChatScreen.tsx:483-486` (`fetchNextPage`) +
  `canLoadOlder={messagesQuery.hasNextPage}` (стр. 599). Story-транскрипт эту часть не портировал.
- **Следствие.** Начало длинной сцены недоступно; счётчик «Ходов/Слов» видит только страницу
  (Fix 3). Данные целы; завершение идёт server-side по полной истории.
- **Фикс.** Портировать паттерн чата в story-сессию: звать `messagesQuery.fetchNextPage()` при
  достижении верха скролла (или кнопкой «Загрузить старые»), прокинуть `hasNextPage`/
  `isFetchingNextPage` в `StorySessionTranscript`, сохранять позицию скролла при prepend старых
  страниц (иначе прыжок вьюпорта). Заодно чинит Fix 3 (полный `messages` → верный счётчик), но
  счётчик всё равно стоит сделать устойчивым к пагинации.
- **Файлы.** `packages/web/src/features/story/StorySessionScreen.tsx` (вызов `fetchNextPage` +
  прокидка флагов), `packages/web/src/features/story/session/StorySessionTranscript.tsx` (scroll-top
  триггер + сохранение позиции); возможно вынести общий с чатом хук.
- **Статус.** TODO. Серьёзнее Fix 3 (начало сцены недоступно в UI), но данные не теряются.

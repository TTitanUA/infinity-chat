# Откат ходов незавершённой сцены: ревизия resetGenerated + кнопка на экране сцены

Запрос пользователя (2026-07-25): дать возможность полностью откатить (очистить) ходы
незавершённой сцены с возвратом на страницу планирования — с экрана самой сцены. Старый
функционал (`storyScenes:resetGenerated`) живёт только на экране подготовки и «не факт что
правильно работает».

## Аудит (4 среза, 2026-07-25) — подтверждённые дефекты

1. **КРИТ. Порядок операций**: `revertScene` выполняется в отдельной транзакции ДО advisory-лока
   и гвардов `resetGeneratedData` — отклонённый (или упавший между транзакциями) reset уже
   необратимо инвертировал durable-вклад и стёр revision-лог + relation/attribute-history.
2. **КРИТ. Over-delete durable-психики**: project-scope субъективка (sentiment/belief/phantom/
   desiredImage) при апдейте рефрешит `session_id` на последнего писателя; reset делает
   `DELETE ... WHERE session_id = сцена` — гибнет значение, накопленное прошлыми сценами, и даже
   авторские baseline-перспективы (прибиты к старейшей сессии проекта). Pre-image журнал (0048),
   умеющий восстанавливать «как было», выбрасывается каскадом messages→preimages непроигранным.
3. **Нет фазовых гейтов**: reset на `completed` оставляет повышенную память (memory_items
   session_id=NULL по metadata.sourceSessionId), supersession-пометки и хребет времени
   (story_time_ordinal) висеть навсегда; reset на `completing` молча уничтожает партиалы сбора.
4. **Ключ по title**: revertScene и history-делиты фильтруют по `source_scene_key = session.title`
   на момент отката — переименование сцены ломает откат в silent no-op; title неуникален (дефолт
   «Сцена») — reset одной сцены инвертирует и удаляет ревизии чужой одноимённой. В строках есть
   `source_session_id`, но он не используется.
5. **Хвост хода**: гвард видит только pending/streaming messages, а пост-прозовая экстракция
   (9a/9b, memory-джоб) идёт при статусе complete — reset в этом окне проходит, после чего
   write-back'и воскрешают строки в очищенной сцене. Механизм закрытия существует:
   `turnRegistry.run` абортит предыдущий ход И джойнит его полное завершение.
6. **Minor**: гонка с running checkpoint-джобом (воскрешает summary-строку по удалённым
   сообщениям); Qdrant-векторы сессионной памяти не чистятся; skippedDiverged глотается молча;
   старый экран подготовки не инвалидирует react-query кэши.

## Дизайн

Скоуп по запросу: откат **незавершённой** сцены (draft|ready|playing). Reset завершённой сцены
ЗАПРЕЩАЕТСЯ (это закрывает всю семью багов завершёнки: память/supersession/хребет времени —
полный откат completed-сцены = отдельная инициатива, если понадобится). Контракт канала
`storyScenes:resetGenerated` не меняется (вход/выход прежние — CLI/MCP не трогаем).

### Сервер

- **Общий turn registry**: `createStoryTurnRegistry()` переезжает из недр
  `createStoryRuntimeService` в `services/index.ts`; инстанс передаётся и в storyRuntime (вместо
  внутреннего), и в storyScenes (новая opts-зависимость, опциональная — дефолт свой инстанс для
  тестов). `resetGenerated` выполняется ВНУТРИ `turnRegistry.run(storyTurnKey(...))`: активный ход
  обрывается и джойнится (включая 9a/9b) до начала отката; опоздавший новый ход отqueует'ится и
  упрётся в phase=draft.
- **Фазовый гейт**: `completing` → «Идёт сбор итогов — завершите или отмените его на экране
  завершения»; `completed` → «Завершённую сцену нельзя очистить: её итоги уже применены к
  проекту». Разрешены draft|ready|playing. Ранняя проверка в сервисе + авторитетная ПОД локом
  (см. buildSettings-колбэк).
- **Одна транзакция** (`story-scene-reset.ts`), порядок внутри:
  1. advisory lock (тот же namespace) + session forUpdate;
  2. `buildSettings(currentSettingsJson)` — колбэк сервиса: парсит стори-настройки, бросает по
     фазовым гейтам (авторитетно, под локом), возвращает новые draft-настройки (пересборка как
     сейчас: sceneSetup сохраняется, confirmed/confirmedAt сброшены);
  3. гвард активных сообщений (как сейчас) + НОВЫЙ гвард running background_jobs сессии
     (status='running' → «Дождитесь завершения фоновой задачи сцены»; queued просто удалятся);
  4. сбор id всех сообщений сессии + id memory_items сессии (для Qdrant-чистки);
  5. **pre-image replay**: извлечённый из story-subjective.ts executor-вариант
     `rollbackAppliedStatesForMessagesInExecutor(trx, {sessionId, assistantMessageIds})` —
     восстанавливает project-scope durable-психику «как до сцены» (update→restore, create→delete);
     гвард «последний писатель» уже встроен;
  6. **revert ревизий по session_id**: извлечённый из story-entity-revisions.ts executor-вариант
     core-логики revertScene с фильтром `source_session_id = сцена` (вместо scene_key) + удаление
     relation/attribute-history тоже по source_session_id. Для незавершённой сцены ревизий
     обычно 0 (пишутся только completion-apply) — это страховка от легаси; счётчики возвращаются;
  7. делиты как сейчас, НО `story_subjective_states` — только `scope <> 'project'`
     (project-scope уже обработан replay'ем; строки без preimage — GM-reveal/легаси — намеренно
     переживают, это under-delete вместо прежнего over-delete) + явный делит
     `story_subjective_preimages` по session_id;
  8. settings update + last_message_at = null.
  Возврат: `{session, deletedMemoryItemIds, revertResult}`.
- **Пост-транзакция** (сервис, best-effort try/catch + console.warn): `memorySemanticIndexer
  .deleteItem(ids)` по удалённой сессионной памяти (новая опциональная зависимость storyScenes,
  прокинуть в index.ts); console.warn при revertResult.skippedDiverged/removedRevisions > 0
  (для незавершённой сцены неожиданно).
- Старый метод `revertScene` (standalone-канал `storyScenes:revertScene` по sceneKey) остаётся на
  прежней семантике поверх того же executor-core (фильтр по scene_key) — его title-проблемы =
  отдельная задача (нужна смена контракта).

### Фронт

- **Экран живой сцены**: IconButton (RotateCcw, label «Откатить сцену к подготовке») в
  `StorySessionToolsSurface` перед completionAction; disabled при isReadOnly || isCompleting ||
  isTurnBusy || откат в полёте. Confirm-модалка (новый компонент по образцу
  ResetSceneGeneratedDialog из shared-примитивов ModalBackdrop/Dialog/Header/Body/Footer) в
  `StorySessionDialogs`: перечень удаляемого (все ходы, память сцены, сводки, состояние,
  применённая по ходам психика откатится), «подготовка сохранится, её нужно будет заново
  подтвердить». Кнопки «Отмена» / «Откатить» → «Откатываю...».
- **onSuccess**: `updateSessionCache(resetSession)` + removeQueries: sessionMessagePages,
  contextState, ['storySceneCheckpoints',…], pendingSubjectiveProposals, ключи пульта
  ('story-scene-control-live'/'story-scene-control-memory'). Явная навигация НЕ нужна:
  StoryProjectSessionGate по фазе draft сам отрисует экран подготовки на том же роуте — это и
  есть «возврат на страницу планирования».
- **Старый экран подготовки**: кнопка остаётся (двойная роль — «разподтвердить» ready-сцену),
  но: дизейбл при completed/completing (прямые URL), текст диалога актуализируется, в
  handleResetGeneratedConfirm добавляется та же чистка react-query кэшей.

### Тесты

- server (story-scenes-service / story-scene-reset): фазовые гейты (completed/completing
  отклонены, draft идемпотентен); scope-aware делит субъективки (project-scope строка, обновлённая
  сценой → восстановлена в значение «до сцены»; созданная сценой → удалена; session-scope →
  удалена; авторский baseline на старейшей сессии → переживает); revert по source_session_id
  (одноимённая чужая сцена не тронута; переименованная сцена всё равно откатывается); гвард
  running-джоба; возврат deletedMemoryItemIds.
- web: кнопка в тулбаре (видимость/дизейбл), флоу диалога (RPC + чистка кэшей), гейт
  переключает экран, старый экран не сломан.
- Live (dev 17010): сцена с ходами → откат с экрана сцены → экран подготовки, транскрипт пуст,
  durable-психика прошлых сцен цела; reset completed-сцены отклонён.

## Статус

- [x] Разведка + аудит-воркфлоу (4 среза).
- [x] Ф1 сервер (2026-07-25): одна транзакция + buildSettings-колбэк под локом, общий turnRegistry
  (services/index.ts → storyRuntime + storyScenes), pre-image replay через извлечённый executor,
  revert по source_session_id (+ history-делиты по source_session_id), гвард running-джобов,
  scope-aware делит субъективки, deletedMemoryItemIds → чистка векторов.
- [x] Ф2 фронт (2026-07-25): IconButton в тулбаре сцены + StorySessionResetSceneDialog,
  onSuccess = updateSessionCache + removeQueries×6 (гейт сам складывает экран в подготовку);
  старый экран: дизейбл по фазе, новый текст диалога, та же чистка кэшей.
- [x] Ф3 тесты (2026-07-25): +12 server (54/54 в целевом прогоне, включая live-Postgres:
  restore/create-delete/переживание-без-preimage субъективки, ревизии по session при коллизии
  заголовков, гвард running-джоба, откат транзакции целиком) + 16 web (диалог, тулбар,
  интеграция экрана с query-клиентом, старый экран).
- [x] Live (2026-07-25, dev 17010): RPC-гейт на completed отклонён с правильным сообщением;
  живой кейс коллизии — reset одноимённой сцены НЕ тронул 3 ревизии завершённой «Проверка
  H-фиксов»; браузером — «Тест скрытого присутствия» (4 хода) откатан с экрана сцены → экран
  подготовки на том же роуте, сетап цел, messages=0, консоль чистая → повторный запуск в ready;
  диалог старого экрана с новым текстом.

## Вне скоупа (зафиксировано)

- Полный откат completed-сцены (память завершения по metadata.sourceSessionId, supersession,
  хребет времени) — теперь явно запрещён гейтом вместо тихой порчи.
- ~~`storyScenes:revertScene` (standalone) по-прежнему ключуется title'ом~~ — ЗАКРЫТО следом
  (2026-07-25): контракт listSceneRevisions/revertScene переведён на sessionId (title — display
  из текущего заголовка сессии, innerJoin безопасен: FK ON DELETE CASCADE), лок revertScene —
  по sessionId, GM-панель обновлена; тесты: коллизия одноимённых + переименование.
- Ре-чек живости range в checkpoint-воркере перед персистом (гвард running-джоба в reset
  закрывает основное окно).

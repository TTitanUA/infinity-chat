# План: улучшение механики хода сцены

Статус: черновик к реализации. Ветка: `v2`.

## Контекст и проблемы

Анализ синхронного конвейера хода (agentic-путь, когда в сцене есть `actors`).
Один ход — это строго последовательная цепочка в
[createStoryNarratorResponse](../src/main/story/story-runtime-narrator-response.ts):

1. **Planner** — [runStoryAgenticPlanner](../src/main/story/story-agentic-runtime.ts) (1 запрос).
2. **Character agents** — [runStoryCharacterAgents](../src/main/story/story-character-agent-runner.ts)
   (N запросов в **серийном** цикле `for ... await`).
3. **Composer** — [runStoryAgenticComposer](../src/main/story/story-agentic-runtime.ts) (1 запрос).
4. **Writer** — стримящийся нарратор (1 запрос), получает event frame как «source of truth».

Критический путь = **N + 3 последовательных round-trip'а** на тяжёлой модели нарратора.

Выявленные дефекты:

- **Повторы (п.1).** Planner и composer не получают историю: их промпты
  (`buildPlannerMessages`, `buildComposerMessages`) видят только статичную завязку и
  текущий ввод игрока. Planner каждый ход «придумывает» бит заново и не знает, что
  «книгу уже закрыли». Writer-у при этом сказано не отклоняться от frame. Нет ни одного
  анти-повторного правила и нет живого состояния сцены. Character-agent не видит свой
  прошлый интент.
- **Много-NPC: медленно + лишняя проза (п.2).** Серийный цикл агентов
  ([story-character-agent-runner.ts](../src/main/story/story-character-agent-runner.ts), строка с
  `for (const agent of orderedAgents)`). Все NPC запускаются каждый ход:
  `selectStoryCharacterAgentEntityIds` берёт всех ai-personal актёров; `planner.focusActors`
  считается, но для гейтинга **не используется**. Writer-инструкция перечисляет всех актёров и
  все characterBeats — бездействующих «обслуживают» филлер-жестами (это же главный генератор
  повторов).
- **Английский в промптах (п.3).** Инструкции-предложения на английском в русском
  system-промпте просаживают кириллическую прозу. Особенно writer-frame
  (`buildStoryAgenticWriterInstruction`) — полностью английский.

## Цели

- A. Распараллелить character-agent проходы.
- B. Дать planner/composer эпизодическую память сцены.
- C. Добавить анти-повторные правила в planner/composer/writer.
- D. Гейтить запуск агентов по `planner.focusActors` + убрать обязательное обслуживание
  каждого NPC.
- E. Убрать английские инструкции из промптов пути хода (язык проекта — русский).

## Не-цели

- Не менять same-model routing скрытых проходов (зафиксировано в KB как v1-ограничение).
- Не трогать legacy не-agentic путь (`npcAgents` без `actors`), кроме совместимости.
- Не вводить отдельную модель для planner/composer/agents.
- Не делать полноценный «continuity-леджер сцены» (рычаг E из анализа) — это отдельная
  работа; здесь — только лёгкая эпизодическая память (B) и правила (C).

## Принципы

- **Язык промптов:** все естественно-языковые инструкции и заголовки блоков — по-русски.
  **JSON-ключи и enum-значения схем остаются английскими** (`beat`, `focusActors`,
  `currentThought`, `sentiment` и т.д.) — это контракт парсинга, в прозу он не утекает.
  Поля-метки контекстных блоков (`location:`, `playerAction:`) — оставляем как есть
  (читаемы, не парсятся), переводим только сопровождающие предложения.
- **Совместимость:** новые входы planner/composer — опциональные; пустые/отсутствующие
  данные не должны ломать ход.
- **Запрет:** ни в одной строке промпта нарратора не должно быть литерала `(OOC:` —
  это ловит регрессионный тест `story-runtime-narrator-response.test.ts`
  (`.not.toContain('(OOC:')`). Использовать формулировку «разовая режиссура текущего хода».
- **Тесты:** каждый этап закрывается юнит/интеграционными тестами; финальный шлюз —
  `npm run typecheck && npm run lint && npm run build && npm run test:story`.

---

## Этап E — Деанглизация промптов пути хода

Делаем первым: чисто текстовая правка, низкий риск, сразу влияет на качество прозы.
Переводим инструкции на русский, ключи схем не трогаем. Каждое изменение строки, на которую
есть assert в тестах, синхронно правим в тесте.

Файлы и что переводим:

1. **[story-agentic-runtime.ts](../src/main/story/story-agentic-runtime.ts)**
   - `buildStoryAgenticWriterInstruction` — весь вводный блок (строки про «Agentic scene
     event frame», «source of truth», «Do not invent…», «Treat playerSelfReport…») → русский.
     Метки `playerAction:`/`beat:`/`focusActors:` можно оставить.
   - `buildPlannerMessages` — английская строка про `playerSelfReport is private
     player-character self-report…` → русский (рядом уже есть русский эквивалент стиля).
   - `buildComposerMessages` — аналогичная английская строка про `playerSelfReport` → русский.
   - `JSON shape: {...}` — оставить (контракт).
2. **[story-runtime-narrator-prompt.ts](../src/main/story/story-runtime-narrator-prompt.ts)**
   - Блок `Narrative contract:` + 5 английских буллетов → русский.
   - Заголовок `Sanitized character agent intents:` → русский.
   - Блок `Current reviewed scene state:` + `sceneStatePolicy: advisory continuity notes…`
     → русский.
   - Английские policy-строки оставшиеся в `Narrative contract` → русский.
3. **[story-character-agent-runner.ts](../src/main/story/story-character-agent-runner.ts)**
   - `buildAgentMessages`: все английские инструкции (psycheSignals rules, `Subjective
     context rules:`, imageIntent rules, `Player action:`, `Recent public transcript:`,
     `Return JSON shape:`) → русский. JSON shape и имена kind-ов оставить.
4. **Контекстные блоки** (читаемые места):
   - [story-subjective-context.ts](../src/main/story/story-subjective-context.ts) — заголовок
     `Subjective context for this character:` и `none` → русский. **Внимание:** тесты
     (`story-subjective-context.test.ts`) ассертят точную строку и `runner` сравнивает с
     `'Subjective context for this character:\nnone'` (fallback в
     `runStoryCharacterAgents`) — обновить обе точки + тесты согласованно.
   - [story-canon-context.ts](../src/main/story/story-canon-context.ts) — англоязычные
     заголовки/подписи блока канона, уходящего во writer → русский (с проверкой тестов
     канон-контекста).
   - [story-runtime-profile-context.ts](../src/main/story/story-runtime-profile-context.ts) —
     англоязычные подписи профиля → русский (с проверкой тестов).

Вне scope этапа (скрытые JSON-экстракторы, прозу не пишут — отдельный пас при желании):
`story-subjective-proposal-extractor.ts`, `story-state-delta-extractor.ts`,
`story-player-self-report-proposals.ts`, checkpoint/codex-экстракторы. Отметить как
последующий аудит, не блокирующий.

Тесты этапа: обновить все snapshot/`toContain` ассерты на новые русские строки в
`tests/main/story/story-runtime-narrator-prompt.test.ts`, `…/story-agentic-runtime*.test.ts`,
`…/story-character-agent-runner*.test.ts`, `…/story-subjective-context.test.ts` и затронутых
canon/profile тестах.

---

## Этап A — Параллелизация character-agent проходов

Файл: [story-character-agent-runner.ts](../src/main/story/story-character-agent-runner.ts),
`runStoryCharacterAgents`.

- Заменить серийный `for (const agent of orderedAgents)` на map с **ограниченной
  конкурентностью** (константа `MAX_CHARACTER_AGENT_CONCURRENCY`, напр. 4). Реализовать
  простой пул (или последовательные «волны» по размеру лимита) — без внешних зависимостей.
- **Изоляция ошибок:** тело по агенту остаётся в `try/catch`; упавший агент даёт
  error-intent, как сейчас, и не валит остальных.
- **Детерминированный порядок вывода:** собирать результаты в массив по исходному индексу
  (`order`-карта), затем формировать `intents`/`debugRuns` строго в исходном порядке актёров —
  чтобы тесты, ассертящие порядок интентов, остались валидны.
- **createRun** на агента независимы (разные строки) — гонок нет.
- **Abort signal (опционально внутри A):** сейчас `collectProviderText` создаёт выброшенный
  `new AbortController().signal`. Реальной отмены хода в скрытых проходах нет. Протянуть
  турновый signal — отдельная плумбинг-задача (от IPC/run-уровня вниз через
  `runStoryCharacterAgents`/`runStoryAgenticPlanner`/`Composer`). Помечаю как
  под-задачу A2; A1 (параллелизация) самодостаточна. Если A2 не делаем сейчас — оставить
  TODO, поведение не ухудшается.

Тесты: в `story-character-agent-runner.test.ts` / `-intent.test.ts` — порядок интентов
сохраняется при N>1; один упавший агент не валит остальные; параллельность не ломает
redaction. Mock-адаптер уже есть в test-utils.

---

## Этап B — Эпизодическая память в planner/composer

Цель: дать planner и composer «что уже было», чтобы не предлагать пройденные биты.

Источники (по возрастанию стоимости):

1. **Прошлый event frame.** Из метаданных последнего завершённого assistant-сообщения
   нарратора (`story.agentic.planner.beat`, `story.agentic.composer.eventSummary`,
   `composer.orderedEvents`). В `createStoryNarratorResponse` уже грузится
   `recentMessages` (последние 50) — достать из них последнее narrator-assistant с
   agentic-метаданными и извлечь `previousBeat` + `previousEventSummary`.
2. **Короткий дайджест transcript.** Уже есть `publicRecentMessages`; передать обрезанный
   срез (последние ~4–6 реплик, с символьным капом) в planner и composer (сейчас они
   получают ноль истории).
3. **Checkpoint-summary (опц., лучший «что было so far»).** Mid-scene суммаризатор уже
   считает rolling-сводки в фоне
   ([story-scene-checkpoint-worker.ts](../src/main/story/story-scene-checkpoint-worker.ts)).
   Подтянуть самую свежую approved/edited сводку через
   `repositories.summaries.listStorySceneCheckpoints` и отдать planner/composer. Добавляет
   один repo-read; включить как под-задачу B3 (можно отдельным флажком).

Изменения сигнатур:

- В `runStoryAgenticPlanner` / `runStoryAgenticComposer` (и их `build*Messages`) добавить
  опциональное поле `recentSceneContext` (структура: `previousBeat`, `previousEventSummary`,
  `recentTranscriptDigest`, `latestCheckpointSummary?`), всё с символьными капами.
- В `createStoryNarratorResponse` собрать этот объект до вызова planner и прокинуть в planner
  и composer.
- Вставить в `buildPlannerMessages`/`buildComposerMessages` русскоязычный блок «Что уже
  произошло в сцене» с этими данными.

Тесты: `story-agentic-runtime*.test.ts` — промпты planner/composer содержат блок недавнего
контекста, когда он передан, и отсутствует/`none`, когда пуст; кап работает. При наличии —
проверка извлечения previous frame из метаданных в orchestration-тесте.

---

## Этап C — Анти-повторные правила

Чисто промптовые добавления (по-русски, согласованы с этапом E):

- **Planner** (`buildPlannerMessages` system): «Двигай сцену вперёд: не предлагай бит,
  реплику или жест, который уже произошёл в недавних ходах; уже совершённое действие
  развивай, а не повторяй».
- **Composer** (`buildComposerMessages` system): «Не выдавай персонажу действие/жест,
  которые он уже совершил. Установленное состояние объектов и поз считается сохранённым.
  Если у персонажа нет нового осмысленного действия — не придумывай филлер, не добавляй его
  в characterBeats».
- **Writer** — в `buildStoryAgenticWriterInstruction` и/или системнике нарратора
  ([story-runtime-narrator-prompt.ts](../src/main/story/story-runtime-narrator-prompt.ts)):
  «Не сбрасывай уже установленное состояние сцены (отложенные предметы, позы) — оно
  сохраняется между ходами. Не давай каждому присутствующему персонажу действие или реплику
  каждый ход — часть может оставаться на фоне. Избегай повтора жестов из недавних ходов».
- Соблюсти запрет литерала `(OOC:`.

Тесты: соответствующие prompt-тесты ассертят новые строки.

---

## Этап D — Гейтинг агентов по focusActors + фон

Planner отдаёт `focusActors` (свободные строки-метки). Используем их для выбора, кого
прогонять как полноценного агента.

- Новая чистая функция-хелпер (window-free, тестируемая), напр.
  `selectFocusedCharacterAgentEntityIds({ actors, focusActors, playerAction, storyEntityRefs })`:
  - резолвит `focusActors` (метки/refSlug) в entityId через `storyEntityRefs` (нечёткое
    совпадение по label/refSlug; неуспешные — игнор);
  - **всегда включает** актёра, к которому игрок обратился напрямую (эвристика: имя/refSlug
    актёра встречается в `playerAction`);
  - **fallback:** если итоговый набор пуст (planner не дал focus или ничего не
    срезолвилось) → вернуть всех ai-personal (текущее поведение), чтобы сцена не «замолкала»;
  - опционально кап на максимум одновременных агентов.
- В `createStoryNarratorResponse`: после planner отфильтровать список для
  `sceneSetupForCharacterAgents` этим набором (сохранив порядок). Не-фокусные NPC не
  получают агентного прохода.
- **Idle-фон:** убрать обязательное обслуживание решается этапом C (composer не плодит
  beats для бездействующих). Дополнительно можно передать composer/writer пометку, кто
  «на фоне» (foreground vs background actors), но без жёсткой логики — мягкой инструкции
  достаточно для первой итерации.
- **Метаданные/дебаг:** записать в `story.agentic` список запущенных/пропущенных агентов,
  чтобы было видно в Turn debug.
- Продуктовый нюанс: тихий NPC теперь может «промолчать» ход — это и есть желаемое
  поведение; fallback гарантирует, что сцена не пустеет.

Тесты: юнит на хелпер (резолв меток, адресат игрока, fallback на пустом focus, кап);
orchestration-тест — не-фокусные агенты не запускаются (по числу createRun / по интентам);
legacy-путь без `actors` не затронут.

---

## Порядок выполнения и зависимости

1. **E** (деанглизация) — первым, изолированно, отдельный коммит. Снимает «шум» в промптах
   до того, как мы будем в них добавлять C.
2. **A** (параллелизация) — независим, отдельный коммит.
3. **B** (эпизодическая память) — добавляет входы planner/composer.
4. **C** (анти-повтор) — поверх B (правила ссылаются на «недавние ходы», которые B сделал
   видимыми). Коммит вместе с B или отдельно.
5. **D** (гейтинг) — последним, опирается на planner.focusActors и на C (фон).

Каждый этап — самостоятельно зелёный по шлюзу; коммиты по этапам (E / A / B+C / D), т.к.
файлы пересекаются меньше, чем в прошлой фиче.

## Тестовый шлюз (на каждый этап)

- `npm run typecheck`
- `npm run lint`
- `npm run build`
- `npm run test:story` (полный серийный шлюз, нужна БД) или `npm run test:story:ui`
  для UI-части во время итераций.

## Риски

- **Параллельность ↔ rate limit провайдера.** Митигация: кап конкурентности (A).
- **focusActors-резолв нестабилен** (модель даёт произвольные метки). Митигация: нечёткий
  матч + fallback на всех (D).
- **Хрупкие строковые ассерты** в prompt-тестах при деанглизации/C. Митигация: править
  тесты синхронно, прогонять `test:story:ui` часто.
- **Рост токенов** от эпизодической памяти. Митигация: символьные капы дайджеста (B).
- **Регресс `(OOC:`** в промптах нарратора. Митигация: не использовать литерал; полагаться
  на существующий регрессионный тест.

## После реализации

- Обновить KB (`kb_remember`): новый порядок проходов (параллельные агенты, focus-гейтинг,
  эпизодическая память planner/composer, язык промптов — русский).
- Обновить вики при необходимости
  ([00wiki/story-guide/running-scenes.md](../00wiki/story-guide/running-scenes.md)) — поведение
  «тихий NPC может промолчать ход» и роль тона/темпа.

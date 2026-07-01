# План: headless-управление приложением для агентов (Claude/Codex)

> **СТАТУС: ✅ РЕАЛИЗОВАНО ПОЛНОСТЬЮ (2026-07-01, ветка v2).** Все три фазы построены,
> прогнаны гейты (typecheck×3 / lint / vitest) и живо-верифицированы на локальной модели:
> - Ф1 — `71d3f1ff` `@infinity/story-cli` (client-ядро rpc/rpcStream + describe + flows + format + cli).
> - Ф2 — `13f958e5` `@infinity/story-mcp` (MCP stdio-сервер, 9 тулов; живой JSON-RPC-смоук).
> - Ф3 — `b2fb009f` серверный `storyRuntime:playTurnSync` (ход + трасса одним JSON; `play` = один вызов).
> Запуск: `npm run story -- <cmd>`; MCP зарегистрирован в `.mcp.json`. Discovery-раздел — в AGENTS.md.

> Чтобы агент (я и Codex) настраивал мир и играл в сцены **без костылей**: без браузера
> (`window.infinity` через chrome-devtools), без прямого psql, без curl с Windows-UTF-8-ловушками,
> без вычитывания Zod-исходников ради формы payload'а.
> Диагностика — живой прогон 2026-06-30/07-01 (см. `00docs/playtest-gripes-log.md`, разделы про № 9 и
> B1/B2): весь сетап мира и прогон хода делались через браузерный `evaluate_script` + poll БД + дамп
> `graph_json` Python'ом. Это работает, но медленно, хрупко (страница теряется на hot-reload) и не
> переносимо на Codex.

## Ключевой вывод: headless-контур УЖЕ существует — это не гринфилд

Всё, что делалось через браузер, — это HTTP поверх готового сервера. Переиспользуем как есть:

- **`POST /rpc/:channel`** (`packages/server/src/http/adapter.ts:39-83`) — любой доменный вызов, JSON
  на входе, `IpcEnvelope` (`{ok:true,data}` / `{ok:false,error}`) на выходе, **та же Zod-валидация и
  те же хендлеры, что у SPA** (`createHandlers`/`executeChannel`). Тождество:
  `window.infinity.storyCodex.createEntity(p)` ≡ `POST /rpc/storyCodex:createEntity` тело `p`.
- **SSE для стриминг-каналов** (`packages/server/src/http/streaming-channels.ts:9-16`):
  `chatRuntime:sendMessage`, `storyRuntime:sendTurn` (и rollback/regenerate) отвечают
  `text/event-stream` — `event: stream` дельты + финальный `event: result` с `IpcEnvelope`. Клиент
  блокирует до `result` — значит `play` может ждать конца хода без poll БД.
- **`messageTraces:get`** (`packages/shared/src/ipc/contracts.ts:2841`) — полный трейс пайплайна
  (planner/npcAgent/writer/extract nodes, промпты, статусы) как JSON. psql для трейсов не нужен.
- **Discovery-источник** — `ipcContracts` (`packages/shared/src/ipc/contracts.ts`): у каждого канала
  `{input, output}` Zod-схемы. Из них машинно генерится JSON Schema.
- **Auth** — опциональный `Authorization: Bearer <token>` (`packages/server/src/http/server.ts:47-58`);
  в dev токена нет. `/health` без авторизации.

**Значит строим не API, а эргономичную обёртку + discovery + пару удобных примитивов.**

## Что именно было больно (закрываем по пунктам)

1. **Нет discovery** — форму payload'ов вычитывал из `contracts.ts`. → `story describe`.
2. **Нет прямого клиента** — лез через браузер; SSE неудобно тянуть из шелла. → клиент-ядро + `play`.
3. **Дыры конфига** (reranker/embedding = null → опаковая «Реранкер недоступен») — всплывали рантайм-
   ошибкой хода, а не префлайтом. → `story doctor`.
4. **Windows UTF-8** — инлайн-curl с кириллицей манглил тело. → Node-клиент (UTF-8 native) + `@file`.
5. **Трейс из БД** — парсил `graph_json` Python'ом (ещё и cp932 в консоли). → `story trace` через
   `messageTraces:get`.

## Архитектура: одно ядро, три фронта

```
packages/tools/story-cli/src/
  client.ts     — HTTP/SSE клиент: rpc(channel,payload), rpcStream(channel,payload,onDelta)
  schema.ts     — describe: ipcContracts → JSON Schema (zod-to-json-schema)
  flows.ts      — доменные помощники: newStoryProject, addCharacter, newScene, playTurn, doctor
  format.ts     — pretty-print трейса (реакторы, размеры НПС-промптов, статусы стадий)
  cli.ts        — разбор argv → команды (Фаза 1)
packages/tools/story-mcp/src/
  server.ts     — MCP-сервер (stdio), тулы поверх client.ts/flows.ts (Фаза 2)
```
Ядро (`client.ts`+`flows.ts`+`format.ts`) не знает про транспорт наружу — переиспользуется CLI и MCP.
Базовый URL — `INFINITY_RPC_URL` (дефолт `http://127.0.0.1:17010`), токен — `INFINITY_API_TOKEN`.

---

## Фаза 1 — клиент-ядро + CLI `story` (рекомендованный первый заход)

**Цель:** полный цикл «создать мир → сыграть ход → прочитать трейс» из шелла, без браузера/psql/curl.

### 1.1 Клиент-ядро (`client.ts`)
- `rpc<C>(channel, payload)` — `fetch(POST ${base}/rpc/${channel})`, `Content-Type: application/json`,
  тело `JSON.stringify(payload)` (UTF-8), опц. Bearer. Разобрать `IpcEnvelope`: `ok:false` → бросить
  с `error.message`. Вернуть `data`.
- `rpcStream(channel, payload, onDelta?)` — `fetch` тот же путь; читать `response.body` (ReadableStream),
  парсить SSE-кадры (`event:`/`data:` строки, разделитель `\n\n`); `stream` → `onDelta`, `result` →
  резолв с `IpcEnvelope`. Node 18+ fetch достаточно; свой минимальный SSE-парсер (кадры простые).
- Fail-loud на сетевые/HTTP-ошибки; таймаут настраиваемый (ход на локалке долгий — дефолт щедрый).

### 1.2 Discovery (`schema.ts`)
- Импортировать `ipcContracts` из `@shared/ipc`; `zod-to-json-schema` по `input`/`output` канала.
- `story describe` — список каналов; `story describe <channel>` — JSON Schema input/output.
- (CLI самодостаточен — версия схемы = версия репо. Серверный `GET /rpc/_schema` — опц. позже, для
  версия-безопасности против чужого сервера.)

### 1.3 Доменные флоу (`flows.ts`) и команды (`cli.ts`)
Глаголы (каждый — тонкая обёртка над одним-двумя каналами; точные имена из `contracts.ts`):
- `story doctor [--project P]` — `projects:getConfiguration` + `models:getDefaultSelection`: проверить
  `rerankerModelId`/`embeddingModelId`/`chatModelId` ≠ null, провайдер `enabled`, `/health` ok; при
  дыре — понятный совет (`projects:updateConfiguration`). Закрывает боль №3.
- `story project new --title T [--template slice-of-life]` — `projects:createStory` →
  `projects:selectStoryTemplate` (+ по желанию сразу проставить reranker/embedding из дефолта, чтобы
  свежий проект играл из коробки — см. task_df579cfb / побочная находка живого прогона).
- `story char add --project P --name N [--role R --personality ... --secret ...]` —
  `storyCodex:createEntity` (kindId=character, attributes из флагов).
- `story rel add --project P --from A --to B --type "..." [--secret]` — `storyCodex:createRelation`
  (reachJson all/holders по флагу).
- `story scene new --project P --title T --present a,b,c --location L --opening "..." [--max-reactors N]` —
  `storyScenes:create` (+ actors ai-personal, observer) → `storyScenes:confirmPreparation`.
- `story play --project P --session S "<действие игрока>"` — `storyRuntime:sendTurn` через
  `rpcStream` (блокирует до конца хода), затем `messageTraces:get` последнего assistant → печать:
  **прозы + числа реакторов + размеров НПС-промптов** (то, что я собирал вручную).
- `story trace --session S [--message M | --last]` — `messageTraces:get` → `format.ts` печатает
  реакторов, per-NPC размеры промптов (симв), статусы стадий, ошибки.
- `story rpc <channel> <json|@file.json>` — сырой безопасный эскейп-хэтч (UTF-8, `@file` без шелл-
  экранирования кириллицы) для всего, чего нет в глаголах.

### 1.4 Расположение и запуск
- Workspace-пакет `packages/tools/story-cli` (импортирует `@shared` по алиасам, попадает в typecheck).
  Добавить путь в `workspaces` package.json и в tsconfig-проект. Root-скрипт `npm run story -- <args>`
  (+ опц. bin `story`).
- **AGENTS.md** — новый раздел «Headless-управление»: тождество `window.infinity.X.Y` ↔
  `POST /rpc/X:Y`, SSE-каналы, `messageTraces:get`, и как звать CLI. Это главный discovery-канал: и я,
  и Codex должны находить инструмент, не переоткрывая его.

### 1.5 Тесты
- `client.ts`: mock-fetch — `rpc` разбирает ok/err-конверт; `rpcStream` парсит `stream`+`result` кадры,
  собирает дельты, резолвит финалом. UTF-8 round-trip кириллицы.
- `schema.ts`: `describe` известного канала даёт непустой JSON Schema с ключами input/output.
- `flows.ts`: doctor ловит null reranker; play зовёт sendTurn затем messageTraces:get (mock client).
- typecheck (3 проекта) + lint + vitest зелёные.

---

## Фаза 2 — MCP-сервер `story-mcp` (эргономичный финиш, «без клацания»)

**Цель:** я и Codex зовём **типизированные MCP-тулы напрямую** — без шелла, кавычек, экранирования.

- `packages/tools/story-mcp` — MCP stdio-сервер, тулы = тонкие адаптеры над `flows.ts`/`client.ts`:
  `story_doctor`, `story_describe`, `story_rpc`, `story_project_new`, `story_char_add`, `story_rel_add`,
  `story_scene_new`, `story_play` (возвращает `{proseText, reactors, promptSizes}`), `story_trace`.
- Схемы тулов — из тех же Zod (переиспользовать discovery), чтобы вход тулов был типизирован.
- Регистрация в `.mcp.json` (в проекте уже есть паттерн — kb-mcp). Documented в AGENTS.md.
- Тесты: тул-раутинг вызывает нужный flow с провалидированным входом.

---

## Фаза 3 — серверный примитив `storyRuntime:playTurnSync` (опц., но самый удобный)

**Цель:** ход **одним JSON-ответом** — без SSE, без отдельного fetch трейса.

- Новый **не-стриминг** канал `storyRuntime:playTurnSync` в `contracts.ts` + метод сервиса, который
  прогоняет тот же turn-loop, что `sendTurn`, но без `onStreamEvent`, и возвращает
  `{assistantMessageId, proseText, reactors, promptSizes, traceSummary}`.
- Переиспользовать ядро `sendTurn` (стрим — лишь адаптер вывода). НЕ добавлять в `STREAMING_CHANNELS`.
- Требует rebuild сервера (Docker) — поэтому Фаза 3 после 1/2. `story play` тогда = один вызов.
- Тесты: канал возвращает прозу + реакторов; совпадает с sendTurn+trace на том же входе.

---

## Грабли / решения

- **Стрим из шелла.** Свой мини-SSE-парсер (кадры простые); не тянуть тяжёлый EventSource-полифилл.
- **Долгий ход на локалке.** Клиентский таймаут щедрый (минуты); `doctor` заранее ловит холодную
  модель/дыры конфига (боль живого прогона: провайдерский `timeoutMs` 30с мал для 26B).
- **Auth.** В dev токена нет; поддержать `INFINITY_API_TOKEN` для не-dev. `/health` всегда открыт.
- **Версия схемы.** CLII берёт `ipcContracts` из репо → совпадает с локальным сервером. Для чужого
  сервера — опц. `GET /rpc/_schema` (Фаза 1.2, отложенный enhancement).
- **Свежий проект не играет** (reranker/embedding = null) — `story project new` может сразу
  наследовать дефолтные модели (родственно task_df579cfb); `doctor` — страховка.
- **Не дублировать SPA-клиент.** `packages/web/src/app/transport/infinity-http-client.ts` — это тот же
  RPC, но браузерный. Ядро CLI — отдельный тонкий Node-клиент (fetch), не тащить web-зависимости.

## Порядок

1. **Фаза 1** (клиент-ядро + CLI + AGENTS.md-раздел) — снимает боль сразу, и мне, и Codex; ядро
   переиспользуется дальше. Малый риск, тестируемо, без правок сервера.
2. **Фаза 2** (MCP) — эргономичный финиш поверх готового ядра.
3. **Фаза 3** (`playTurnSync`) — удобный `play` одним вызовом; трогает сервер (rebuild) + контракт.

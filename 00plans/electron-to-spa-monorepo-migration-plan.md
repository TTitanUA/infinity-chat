# Переход Electron → Node + Vite SPA (monorepo, HTTP+SSE)

> Статус: **в работе** на ветке `feat/spa-monorepo-migration` (старт — 2026-06-20).
> Решения зафиксированы в чате 2026-06-20: транспорт **HTTP POST + SSE**, Electron — **тонкий
> шелл** (SPA всегда ходит по HTTP), репозиторий — **monorepo сразу** (npm workspaces).
> Цель документа — вести миграцию по этапам с чек-боксами. Каждый этап обязан быть «зелёным»
> (tsc + vitest + story-suite), Electron не ломается ни на одном этапе.

## Зачем так

Сегодня «бэкенд» физически живёт в Electron main-процессе, но уже отделён архитектурно:
[`createMainBackend()`](../src/main/backend.ts) — самостоятельный composition root без единого
импорта `electron`. Electron в [`src/main/index.ts`](../src/main/index.ts) отвечает только за окно,
нативный диалог файлов, `userData`-путь и управление окном. Транспорт (IPC) спрятан за минимальным
интерфейсом [`registerIpcHandlers(ipcMain, services, adapters)`](../src/main/ipc/register-ipc-handlers.ts),
контракт типизирован и провалидирован Zod ([`ipcContracts`](../src/shared/ipc/contracts.ts)),
стриминг уже идёт через колбэк `(input, onStreamEvent) => Promise<result>`, а рендерер ходит через
единственный глобал `window.infinity: ElectronBridge`.

Поэтому переход — **не переписывание, а замена одного транспортного адаптера (IPC → HTTP/SSE) и
расщепление одного деплоя на три**: сетевой бэк в Docker, статичный SPA, тонкий Electron-шелл.

## Принципы

1. **Контракт — единственный источник истины транспорта.** `ipcContracts[channel].input/output`
   (Zod) + конверт `IpcEnvelope` остаются неизменными. HTTP-адаптер генерится циклом по каналам;
   карта доменных хендлеров переиспользуется дословно.
2. **Один транспорт везде.** SPA в браузере и SPA в Electron ходят одним и тем же HTTP-клиентом в
   Docker-бэк. Никаких раздвоенных кодовых путей «IPC в Electron / HTTP в браузере».
3. **Electron не ломается ни на одном этапе.** Ядро бэка живёт в `@infinity/server` и до этапа Э5
   потребляется двумя потребителями сразу: Docker HTTP-сервером и пока ещё живым Electron-шеллом
   (старый IPC-путь). IPC режем только на Э5.
4. **API рендерера сохраняется дословно.** HTTP-клиент реализует тот же интерфейс `InfinityApi`
   (бывший `ElectronBridge`); ~50 файлов с `window.infinity.*` не меняются. `onStreamEvent` остаётся
   тем же (события раздаются из активного SSE-вызова зарегистрированным слушателям).
5. **Каждый этап зелёный и откатываемый.** Малые коммиты, временные дубли допустимы и убираются на Э6.
6. **Безопасность по умолчанию — localhost + Bearer.** Бэк биндится на `127.0.0.1` (конвенция compose),
   статический `INFINITY_API_TOKEN`, CORS-allowlist под dev-origin и Electron (`app://`/origin `null`).

## Целевая архитектура

```
┌──────────────────────┐      ┌──────────────────────┐
│ @infinity/web (SPA)  │      │ @infinity/shell      │
│ Vite + React         │      │ (Electron, тонкий)   │
│ infinityHttpClient ──┐      │  окно, титлбар,      │
└──────────────────┼───┘      │  openExternal; грузит│
                   │          │  web-сборку; HTTP ───┤
                   │ HTTP/SSE └──────────┬───────────┘
                   ▼  + Bearer           ▼
        ┌────────────────────────────────────┐
        │ @infinity/server (Docker, Node)    │
        │  createMainBackend() + Fastify      │
        └───────┬───────────┬────────┬───────┘
                │ pg        │ qdrant │ fetch
        ┌───────▼──┐ ┌──────▼──┐ ┌───▼────────┐
        │ postgres │ │ qdrant  │ │ file-vault │  (всё в compose)
        └──────────┘ └─────────┘ └────────────┘
```

## Раскладка workspace

```
infinity-chat/
├─ package.json              # workspace root, npm workspaces, оркестр-скрипты
├─ tsconfig.base.json
├─ packages/
│  ├─ shared/    @infinity/shared   — контракт + типы (zod-only)
│  ├─ server/    @infinity/server   — ядро бэка + Fastify HTTP/SSE         [Docker]
│  ├─ web/       @infinity/web      — src/app + src/features + UI-shared    [Vite SPA]
│  └─ shell/     @infinity/shell    — тонкий Electron (окно + shellNative)
├─ docker/{server,file-vault,pgadmin}/
└─ docker-compose.{dev,prod}.yml
```

### Карта переезда и границы пакетов

| Откуда | Куда | Зависимости пакета |
|---|---|---|
| `src/shared/ipc`, `src/shared/lib/electron-api.ts`→`infinity-api.ts` | `@infinity/shared` | **zod** только |
| `src/main/**` (ядро) + новый `src/http/{adapter,index}.ts` | `@infinity/server` | pg, kysely, @qdrant, @huggingface/transformers, **fastify**, @infinity/shared |
| `src/app`, `src/features`, `src/shared/{ui,theme,i18n}`, `src/workers` | `@infinity/web` | react, @tanstack/*, zustand, i18next, vite, @infinity/shared |
| `src/preload` (ужатый до shellNative), Electron-часть `src/main/index.ts` | `@infinity/shell` | electron, electron-builder, @infinity/shared |

**Проверено (2026-06-20):** `src/main` импортирует только `@shared/ipc` — ни React, ни
`@shared/{ui,theme,i18n}`, ни `@app`/`@features`. Граница «сервер ↔ фронт» уже чистая.

## Транспорт: детали

- **Не-стрим каналы** → `POST /rpc/:channel`, тело = `payload`, ответ = `IpcEnvelope` (тот же
  `{ok,data}` / `{ok:false,error}`). Тот же Zod `input.parse`/`output.parse`, тот же
  [`toUserFacingError`](../src/main/ipc/error-mapping.ts).
- **Стрим каналы** (`chatRuntime:sendMessage|rollbackToMessage|regenerateAssistantMessage`,
  `storyRuntime:sendTurn|rollbackToMessage|regenerateAssistantMessage`) → `text/event-stream`:
  `event: stream\ndata: <StreamEvent>` на каждую дельту, затем `event: result\ndata: <IpcEnvelope>`
  и закрытие. Колбэк `onStreamEvent` из сервиса пишет в `reply.raw`.
- **HTTP-клиент** держит набор `onStreamEvent`-слушателей; стрим-вызов открывает SSE, раздаёт
  `stream`-события слушателям и резолвит промис на `result`. Снаружи API не отличим от IPC-версии.
- **Upload** (Э3): `POST /files/upload` (multipart) → `registerFileContent({name,mime,bytes})`.

## Этапы

### Э0 — каркас monorepo + `@infinity/shared` ✅ (2026-06-20)
- [x] npm workspaces в корневом `package.json` (`packages/*`).
- [x] Создан `@infinity/shared`; перенесён **весь** `src/shared` → `packages/shared/src`
      (`git`-renames, история сохранена). _Решение: двигаем весь shared разом (минимум churn),
      алиас `@shared` ре-указан на новый путь — ноль правок в исходниках. Чистку границ
      (вынести `ui`/`theme`/`i18n` в `@infinity/web`, переименовать `electron-api`→`infinity-api`)
      делаем на Э2._
- [x] Ре-указан алиас `@shared` в 6 конфигах (`electron.vite.config.ts`, `vitest.config.ts`,
      `tsconfig.{node,web,e2e}.json`, `eslint.config.js`) + 5 тестов с **литеральными** путями.
- [x] **Gotcha:** CSS `@import` в `src/app/index.css` не использует алиас — относительный путь к
      `theme/tokens.css` поправлен вручную (`git mv` упёрся в Windows-lock редактора → перенос через
      `Move-Item` + `git add`).
- [x] Зелёный: `typecheck` ✅, `vitest` ✅ (2310 passed; 2 падения — пред-существующие Story-Hub в
      `tests/app/project-screen.test.tsx`, не мои), `lint` ✅, `electron-vite build` ✅ (main+preload+renderer).

### Э1 — `@infinity/server` + HTTP/SSE-адаптер (Fastify) ✅ (2026-06-20)
Подэтапы: **Э1a** `0bf18bfe` (перенос ядра), **Э1b** (рефактор хендлеров), **Э1c** `8d2ba244` (Fastify).
- [x] **Э1a:** перенос `src/main/**` (кроме `index.ts`) → `packages/server/src` (git-renames);
      `@main` → `packages/server/src` в 4 конфигах + eslint; `e2e-runtime.ts` тоже в server
      (electron-free). `index.ts` остаётся в `src/main` (Electron-вход, → шелл на Э5), тянет ядро
      через `@main`. **Gotcha:** относительные `?raw`-импорты SQL-миграций стали на уровень глубже
      (`../../../` → `../../../../`).
- [x] **Э1b:** `register-ipc-handlers` — экспортированы `createHandlers`, `executeChannel`
      (пер-канальный исполнитель), `DomainHandlerMap`. IPC-loop зовёт `executeChannel`; поведение
      Electron-IPC дословно сохранено.
- [x] **Э1c:** `http/adapter.ts` — один `POST /rpc/:channel` (двоеточие в значении URL не спецсимвол;
      на префиксных маршрутах find-my-way коллидил), диспетчеризация по имени; стрим-каналы → SSE
      (`event: stream` + финальный `event: result`) через `reply.hijack` + fake `event.sender.send`.
      `http/server.ts` — Fastify + `@fastify/cors` + onRequest Bearer (`/health`/OPTIONS exempt).
      `http/index.ts` — `createMainBackend` + listen + graceful shutdown + entry-guard.
- [x] **Сборка сервера — Vite SSR** (`packages/server/vite.config.ts`): инлайнит `?raw` SQL и режет
      алиасы → портируемый Node-бандл (vite-node/tsx не установлены; `vite` есть; ноль новых deps).
      Скрипты `build:server`/`start:server`/`dev:server`.
- [x] **Живой smoke (Docker up):** `GET /health`→`{ok:true}`; `POST /rpc/health:get`→полный health
      (`database/qdrant/fileVault: ok`); `POST /rpc/providers:list`→реальные данные; 404 на неизвестный.
- [x] Зелёный: typecheck, electron-vite build, http-adapter тест (3/3), сборка+запуск сервера.
- [x] **Полный DB-прогон vitest** (Docker up): 2313 passed, 2 failed (те же пред-существующие
      Story-Hub в `project-screen.test.tsx`). +3 http-adapter теста прошли.

> **Заметка для Э2 (HTTP-клиент):** каналы без входа валидируют `undefined` (Zod), поэтому при
> `payload === undefined` слать **пустое тело**, не `null` (Fastify тогда даёт `request.body === undefined`).
>
> **Перенесено в Э3:** вынос `readFile` из [`files-service`](../packages/server/src/services/files-service.ts)
> и обработка нативного диалога. На сервере `files:selectAndRegister` пока кидает «Native file dialog
> is unavailable» (нет `nativeFiles`-адаптера) — закрывается upload-маршрутом на Э3.

### Э2 — `@infinity/web` + HTTP-клиент ✅ (2026-06-20, `e62c3b18`)
- [x] **Решение (отклонение от «перенести app/features»):** `packages/web` = пакет сборки SPA
      (`vite.config` зеркалит electron-renderer: root/aliases/entry html), **потребляет `src/app` +
      `src/features` на месте**. Физический перенос отложен на Э6 — он тащит ~25 литеральных путей в
      CSS-контракт-тестах + dev-renderer URL; сервер эти файлы и так не тянет. Чистка границ shared
      (`ui`/`theme`/`i18n` → web) — тоже Э6.
- [x] `transport/http-client.ts`: `invokeDomain` (POST /rpc) + `invokeStreaming` (fetch + ручной
      SSE-парсер). Payload-less каналы → пустое тело.
- [x] `transport/infinity-http-client.ts`: полный мост `ElectronBridge` через HTTP (зеркало preload),
      стримы fan-out в `onStreamEvent`; Electron-нативные ping/окно заглушены.
- [x] `transport/bootstrap-infinity.ts`: ставит `window.infinity`, если его нет (браузер); в Electron
      preload уже выставил IPC. `main.tsx` импортит первым. `baseUrl` по умолчанию
      `http://localhost:17010` (под CSP `connect-src http://localhost:*`).
- [x] **Живой браузерный smoke (Chrome против Docker-стека):** 12 `POST /rpc/*` → 200
      (settings/setup/health/jobs/projects), реальный проект из dev-БД отрендерился, ноль ошибок.
- [x] Зелёный: typecheck, electron-vite build, build:web, lint. eslint ignores → glob для `packages/*/dist`.
- [ ] **Не проверено:** стрим-путь (chat/story `sendMessage`→SSE) end-to-end с живой LLM — структурно
      готов (server-адаптер + client SSE-парсер), но не прогнан с реальными токенами (нужен LM Studio).

### Э3 — миграция загрузки файлов ✅ (2026-06-20, `7ee2460a`)
- [x] `files-service`: вынесен `registerFileContent({originalName, bytes, mimeType})` из
      `registerLocalFile` (теперь читает файл → делегирует); добавлен `registerUploadedFiles`
      (multipart-вход) → тот же `{cancelled, files, rejected}`.
- [x] Сервер: `@fastify/multipart` + `POST /files/upload` (поля projectId/sessionId + files,
      лимит 64МБ/файл, ≤20). Конверт `{ok, data}` + `toUserFacingError`.
- [x] Клиент: `http-client.uploadFiles` (FormData + fetch, без Content-Type); `infinity-http-client`
      `files.uploadFiles`; bridge `FilesBridge.uploadFiles?` (опц.; `/// reference lib dom` для `File`
      под tsconfig.node). `FileUploadOverlay` — браузерный `<input type=file>` + uploadFiles,
      Electron-фолбэк на `selectAndRegister` (срежется на Э5).
- [x] **Живой smoke (Docker up):** curl multipart `.txt` → registered (rag-text, sha256, очередь
      индексации); из браузера (origin :5173, CORS+CSP) `window.infinity.files.uploadFiles` →
      registered. Ноль ошибок.
- [x] Зелёный: typecheck, lint, electron-vite build, build:server, http-тест (3/3).
- [x] **Полный DB-прогон**: 2313 passed, 2 failed (те же пред-существующие Story-Hub).

> **Не покрыто:** image-attachment-ветка upload'а (vision-метаданные) живьём не гонял — код тот же
> `registerFileContent`, только `fileKind==='image-attachment'`; rag-text путь прогнан.

### Э4 — Docker-образ сервера + compose-профиль ✅ (2026-06-20, `ab97a8a2`)
- [x] `docker/server/Dockerfile` — multi-stage, `node:22-bookworm-slim` (glibc: у onnxruntime-node
      нет musl-сборок). Builder: `npm ci` + `build:server` (Vite SSR). Runtime: `npm ci --omit=dev`
      + бандл. Healthcheck на `/health`. `.dockerignore` для чистого контекста.
- [x] Сервис `server` в `docker-compose.{dev,prod}.yml` — внутренние DNS (`postgres`/`qdrant`/
      `file-vault`), env, `depends_on` healthy, volume `/data`, порт `127.0.0.1:17010`. prod требует
      `INFINITY_API_TOKEN` + `INFINITY_CORS_ORIGINS` + qdrant key.
- [x] **Живой smoke:** образ собран (1.55GB), контейнер healthy, `GET /health`→ok,
      `POST /rpc/health:get`→`database/qdrant/fileVault: ok` (по внутренним DNS). Оба compose валидны.
- [x] dev-профиль работает и на хосте (`start:server`/`dev:server`), и в compose — всё через env.

> **Долг на Э6:** образ толстоват — `npm ci --omit=dev` тянет root prod-deps (react, @tanstack,
> @xyflow…), сервер их не использует. Слить (отдельный prod-манифест сервера / prune / standalone).

### Э5 — тонкий Electron-шелл ✅ (2026-06-20, `46f24cc8`)
- [x] preload: весь доменный мост → `window.shellNative` (window controls + getAppInfo); `invoke.ts` удалён.
- [x] main: вырезаны `createMainBackend`, `registerIpcHandlers`, e2e-userData, before-quit-disposal.
      Остались окно, native window-IPC, `openExternal`, loadURL/loadFile. **Доменного IPC нет** — SPA
      сама строит `window.infinity` (HTTP).
- [x] `ShellNativeBridge` в shared; `window.shellNative?` в типах. `TitleBar` → `window.shellNative?.windowControls`.
- [x] Тесты: `window-controls` переписан под shellNative; `domain-api` удалён; `dev-renderer-url`
      переписан под тонкий main; `shell.test` получил `window.shellNative`-мок.
- [x] **Живой smoke** (Playwright `_electron` против `out/main` + Docker-сервер): hasInfinity/
      hasShellNative/hasUploadFiles/hasWindowControls = true, проекты с сервера, ноль ошибок.
      **CORS из `file://` (Origin null) сработал** — конечная архитектура доказана.
- [x] Зелёный: typecheck, lint, electron-vite build, целевые тесты (39).
- [x] **Полный DB-прогон**: 2300 passed, 2 failed (те же пред-существующие Story-Hub; стабильны во
      всех прогонах сессии, мои 39 Э5-тестов прошли отдельно).

> **Не сделано (норм для тонкого шелла):** `electron-builder` упаковка инсталлятора живьём не гонялась
> (smoke — через собранный `out/`, эквивалентно). e2e-харнесс (`run-packaged-e2e`) всё ещё ждёт
> in-process бэк + e2e-userData — переписать под HTTP/Docker на Э6.

### Э6 — e2e + чистка ✅ (2026-06-20)
- [x] **Э6.1 физперенос** `src/app`+`src/features` → `packages/web/src` (`f3692ca1`). renderer
      `root` → `packages/web`, поэтому dev-URL (`/src/app/index.html`), production-путь
      (`out/renderer/src/app/index.html`) и html-скрипт стабильны. Обновлены алиасы (electron-vite/
      web-vite/vitest), tsconfig.web paths+include, eslint browser-globs, относительный CSS `@import`,
      ~35 литеральных путей в тестах. 302 rename. Проверено: typecheck/lint, обе сборки кладут рендерер
      по ожидаемому пути, 11 тест-файлов зелёные. **Позже** `index.html` перенесён в корень пакета
      (`packages/web/index.html`), чтобы SPA отдавался на `/` (а не `/src/app/index.html`): dev-URL → `/`,
      prod → `out/renderer/index.html`, `dist/index.html`. Порты фронта переведены в проектные диапазоны
      (`INFINITY_WEB_PORT`: 17000 dev / 17100 manual), CORS dev-сервера → `:17000`.
- [x] **Э6.2 file-audit** story-scoping под монорепо (`a587cb3a`): `STORY_PATH_PATTERNS` →
      `packages/{web,server,shared}/src`, в `DEFAULT_ROOTS` добавлен `packages`; тест обновлён.
- [x] **Э6.3 слив образа + dep-гигиена** (`07c0e7b9`): фронт-deps root → `packages/web`. Серверный
      образ ставит prod-deps `npm ci --omit=dev --no-workspaces` — только root package.json, который
      зеркалит runtime-deps сервера (дрейф закрыт `server-runtime-manifest.test.ts`). Выкинут тяжёлый
      UI-стек (lucide 39M, @tanstack 13M, @xyflow 5M…): **1.55GB → 1.48GB**. Пол размера —
      onnxruntime-node 513M (локальные эмбеддинги). Slim-образ live-проверен: healthy, RPC отдаёт
      database/qdrant/fileVault = ok. *onnxruntime-web 130M и @img 33M не трогали — нужен эмбеддинг-смоук.*
- [x] **Э6.4 мёртвый `@preload`-алиас** + README (`4971fbaa`): алиас не импортировался — убран из
      electron-vite/vitest/tsconfig.node. README переписан под 3 деплоя + dev/build потоки. (Старый
      `registerIpcHandlers`-вызов в шелле уже убран на Э5 — дублей нет.)
- [x] **Э6.5 браузерный e2e + CI** (`14c9fd59`):
      - CI `.github/workflows/ci.yml`: `verify` (typecheck/lint + сборка трёх деплоев), `test`
        (полный vitest против compose-стека), `docker-server-image`.
      - Браузерный e2e (`test:e2e:web`): @infinity/server-сабпроцесс на изолированной схеме
        (`INFINITY_E2E=1`+search_path) + собранный SPA на статике + Chromium → успешный cross-origin
        /rpc. **Зелёный live (2.8s).** Включён runtime baseUrl-override (`window.__INFINITY_CONFIG__`,
        приоритет над build-time env) — один билд целится в разные бэки.
- [x] **Полный прогон Э6**: 2302 passed, 2 failed (пред-существующие Story-Hub в
      `project-screen.test.tsx`, не от миграции — подтверждено stash'ем).

> **Долг (scoped follow-up, не блокирует):**
> - Легаси Electron e2e (`test:e2e`, `test:e2e:packaged`, специи в `tests/e2e/*.spec.ts` + харнесс
>   `support/electron-test.ts`) ждут pre-Э5 in-process бэк. Нужен тот же приём, что в `web-test.ts`:
>   поднять `@infinity/server` + инжектить `window.__INFINITY_CONFIG__` в шелл, заменить нативный
>   file-picker на HTTP multipart. Браузерный e2e уже покрывает основной путь SPA↔бэк.
> - `onnxruntime-web` (130M) / `@img` (33M) в образе — срезать после эмбеддинг-смоука.
> - Шелл (`src/main`+`src/preload`) оставлен на месте, не вынесен в `packages/shell` — структурная
>   косметика, не требуется.

## Трудные места / риски

- **Upload файлов (Э3)** — единственный канал, меняющий *форму* (локальный путь → байты). Всё
  остальное переносится механически.
- **Локальные эмбеддинги/токенайзер** ([`@huggingface/transformers`](../src/main/rag/local-embedding-runtime.ts))
  в Docker — раздувают образ, нужен volume под веса ONNX. Опция: вынести эмбеддинги отдельным сервисом.
- **CORS / origin `null`** для Electron `file://` — чище перейти на кастомную схему `app://`.
- **e2e-харнесс** — сейчас гоняет запакованный Electron ([`run-packaged-e2e.mjs`](../scripts/run-packaged-e2e.mjs));
  добавится браузерный вариант.
- **`userData`/журнал** — `ensureLocalDataPaths` в Docker → путь из env + volume.
- **`electron-vite`** — после Э5 рендерер собирает Vite (web-пакет); шелл собирает только main+preload.

## Журнал решений

- 2026-06-20 — старт ветки `feat/spa-monorepo-migration`; зафиксированы HTTP+SSE / тонкий шелл /
  monorepo-first / npm workspaces / Fastify.

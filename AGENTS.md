# Инструкции для агентов (Claude Code / Codex)

Единый источник правды для всех AI-агентов в репозитории. `CLAUDE.md` импортирует этот файл.

## Структура проекта

- Пользовательская wiki по готовому функционалу хранится в `00wiki`.
- Документация будущих работ, release inventory и правила разработки хранятся в `00docs`.
- Все планы работ, этапы и implementation plans хранятся в `00plans`.
- Правила разработки — `00docs/development-rules-v1.md`.
- Доменные границы и тест-скоуп — `00docs/domain-architecture-and-test-scope.md`.

## Архитектура: monorepo + SPA (v2)

Репозиторий — npm-workspaces monorepo из трёх собираемых артефактов, общающихся по HTTP + SSE:

- `@infinity/server` (`packages/server`) — бэкенд-ядро (DB, RAG, services, обработчики IPC-контракта)
  в Fastify HTTP/SSE-адаптере. Работает вне процесса, в Docker. Доменные вызовы идут через
  `POST /rpc/:channel`, стримы (chat/story turns) — по SSE, загрузка файлов — `POST /files/upload`
  (multipart).
- `@infinity/web` (`packages/web`) — React SPA (`packages/web/src/{app,features}`). Собирает
  `window.infinity` как HTTP-клиент и ходит на сервер по HTTP. Работает в браузере **или** внутри
  Electron-шелла.
- `@infinity/shared` (`packages/shared`) — кросс-слойный контракт (Zod IPC-схемы, общий UI/theme/i18n,
  story-доменные типы), который используют все три части.
- Тонкий Electron-шелл (`src/main`, `src/preload`) — держит окно, грузит SPA и отдаёт только нативные
  возможности (`window.shellNative`: управление окном, app info, внешние ссылки). Доменного IPC у шелла
  нет — SPA всегда ходит на сервер по HTTP.

Алиасы импортов (vitest/tsconfig) при переезде НЕ менялись — используй их, а не относительные пути
через границы пакетов:

- `@app` → `packages/web/src/app`
- `@features` → `packages/web/src/features`
- `@main` → `packages/server/src`
- `@shared` → `packages/shared/src`

> Часть старых доков (`00docs/domain-architecture-and-test-scope.md`, `00docs/development-rules-v1.md`)
> написана в терминах долегаси-раскладки `src/main`, `src/features`, `src/app`, `src/shared`. Маппинг на
> текущую: `src/main` → `packages/server/src`, `src/features` и `src/app` → `packages/web/src/...`,
> `src/shared` → `packages/shared/src`.

## UI Shared Components

- ПЕРЕИСПОЛЬЗОВАТЬ СУЩЕСТВУЮЩИЕ SHARED-КОМПОНЕНТЫ (`packages/shared/src/ui`, токены темы —
  `packages/shared/src/theme`) ВЕЗДЕ ГДЕ ЭТО ВОЗМОЖНО! ПОСЛЕ КАЖДОЙ РЕАЛИЗАЦИИ ПЛАНА ПРОИЗВОДИТЬ
  РЕФАКТОР И ВЫНОСИТЬ ПОХОЖИЕ КОМПОНЕНТЫ В SHARED. НАПРИМЕР, МОДАЛЬНЫЕ ОКНА НУЖНО СДЕЛАТЬ ВЕЗДЕ
  ОДНОТИПНЫМИ, ЧТОБЫ НЕ БЫЛО ЗООПАРКА В UI.

## Веб-версия и визуальное тестирование

- Появилась полноценная **веб-версия (SPA)**, доступная в обычном браузере, а не только как Electron-окно.
- **Фронт живёт в Docker вместе с бэком**: `npm run docker:dev:up` поднимает и сервер (17010), и
  web-сервис (Vite dev + HMR, http://localhost:17000, сервис `web` в `docker-compose.dev.yml`,
  образ `docker/web/Dockerfile`). Исходники бинд-мунтятся, HMR работает через polling
  (`INFINITY_WEB_POLL_WATCH`); node_modules контейнера живут в named-volume и не смешиваются с
  хостовыми (win32). Manual-стек аналогично: сервис `web` в `docker-compose.manual.yml` →
  http://localhost:17100.
- Хостовые скрипты `npm run dev:web` (17000) / `npm run dev:web:manual` (17100) остались как
  запасной путь, но порт будет занят, если одноимённый docker-`web` уже поднят.
- Поэтому агент может и **должен сам** прогонять визуальные/браузерные проверки UI, а не просить
  пользователя «открыть и потыкать»:
  - браузерный MCP `chrome-devtools` (`mcp__chrome-devtools__*`) управляет реальным Chrome: навигация,
    `take_snapshot` (a11y-дерево с `uid` по каждому элементу — предпочитать его скриншотам), клики/ввод по
    `uid`, `evaluate_script`, консоль и network для диагностики;
  - Playwright web-smoke: `npm run test:e2e:web` (`tests/e2e/web-spa-smoke.spec.ts`).
- Прежде чем рапортовать «готово» по UI-изменению — подними фронт + бэк и проверь флоу сам в браузере.
  Полный регламент — в глобальном правиле manual-testing.

## Context7

- Для поиска актуальной документации по библиотекам, фреймворкам, SDK, API, CLI и облачным сервисам
  используй MCP Context7: сначала `resolve-library-id`, затем `query-docs`.
- Не используй `ctx7` CLI, `npx ctx7@latest` или shell-команды Context7 для поиска документации.

## Headless-управление

Приложение можно полностью водить без браузера/Electron — напрямую по HTTP-контракту сервера
(`packages/server`, порт `17010` в Docker-деве).

- **Identity**: каждый вызов `window.infinity.<domain>.<method>(payload)` из SPA — это ровно
  `POST http://127.0.0.1:17010/rpc/<domain>:<method>` с телом `payload` (JSON). Например,
  `window.infinity.storyCodex.createEntity(p)` ≡ `POST /rpc/storyCodex:createEntity`. Список каналов и
  их Zod-контракты — `packages/shared/src/ipc/contracts.ts` (`ipcContracts`), экспортируется из
  `@infinity/shared/ipc`.
- Ответ — `IpcEnvelope`: `{ok:true, data}` или `{ok:false, error:{code,message,...}}` (HTTP 200 даже при
  `ok:false`; 401 — неверный токен, 404 — неизвестный канал). Каналы без payload шлют запрос **без
  тела** (сервер ждёт `undefined`, а не `null`).
- **Стриминговые каналы** (chat/story-ход) отвечают `text/event-stream`: кадры разделены `\n\n`, каждый
  либо `event: stream` (промежуточная дельта), либо финальный `event: result` (полный `IpcEnvelope`).
  Точный список — `packages/server/src/http/streaming-channels.ts` (`STREAMING_CHANNELS`); среди них
  `storyRuntime:sendTurn` — отправка хода сцены.
- **Трассировка хода**: `messageTraces:get` (`{ sessionId, assistantMessageId }`) возвращает граф хода
  (узлы по стадиям: `storyRetrieval`, `storyPlanner`, `storyNpcAgent` на каждого НПС-реактора,
  `storyWriter`, `storySceneExtraction`, `storyPsycheExtraction`) со статусами и деталями — включая
  причину ошибки, если стадия упала.
- **CLI-обёртка**: `packages/story-cli` (`@infinity/story-cli`, TS-раннер `tsx`, без билд-шага).
  Запуск: `npm run story -- <команда> [аргументы]`. Переменные окружения: `INFINITY_RPC_URL` (по
  умолчанию `http://127.0.0.1:17010`), `INFINITY_API_TOKEN` (bearer-токен, если сервер его требует).
  Команды: `describe [channel]` (список каналов / JSON-схема входа-выхода), `doctor [--project P]`
  (здоровье конфигурации: провайдер/модели/reranker/сервер), `project new --title T [--template X]`,
  `char add --project P --name N [--role/--personality/--secret]`, `rel add --project P --from A --to B
  --type T [--secret]`, `scene new --project P --title T --present a,b,c [--location/--opening/--max-
  reactors]`, `play --project P --session S "<текст>"` (ход + прозы + трасса), `trace --session S
  --message M`, `rpc <channel> <json|@file.json>` (сырой escape hatch; `@file.json` — обход
  проблем с кириллицей в кавычках шелла). Это основной канал обнаружения инструмента — если нужно
  проверить/подготовить сцену без браузера, используй именно `story-cli`, а не поднимай Electron/SPA.
- **MCP-обёртка**: `packages/story-mcp` (`@infinity/story-mcp`) — тот же control plane, но как
  typed MCP stdio-сервер (тонкие адаптеры над `@infinity/story-cli`'s `client.ts`/`flows.ts`), чтобы
  агент вызывал операции напрямую tool-call'ами, без шелла и экранирования кириллицы. Зарегистрирован в
  `.mcp.json` под именем `story-mcp` (`command: npx`, `args: ["tsx", "packages/story-mcp/src/server.ts"]`).
  Инструменты: `story_doctor`, `story_describe`, `story_project_new`, `story_char_add`, `story_rel_add`,
  `story_scene_new`, `story_play`, `story_trace`, `story_rpc` (сырой escape hatch — сам решает
  `rpc`/`rpcStream` по `isStreamingChannel`). Те же переменные окружения (`INFINITY_RPC_URL`,
  `INFINITY_API_TOKEN`). Ручной запуск для отладки — `npm run story-mcp` (в человеческий терминал; сам
  MCP-клиент так сервер не запускает, потому что `npm run` печатает баннер в stdout, а stdout — это
  JSON-RPC канал протокола, туда нельзя ничего лишнего).

## kb-mcp routing

- Codex не advertise MCP `roots`, поэтому kb-mcp не может автоматически определить текущий проект.
- Проектный slug для kb-mcp: `infinity-chat`.
- Всегда передавай `project_id="infinity-chat"` в каждый `kb-*` tool-call для этого репозитория.
- В проекте также хранится `.mcp.json` с HTTP header `X-KB-Project: infinity-chat`; явный `project_id` в
  tool-call остаётся страховкой для клиентов без header.
- Без явного routing записи могут утечь в чужой проектный bucket или получить отказ от kb-mcp.

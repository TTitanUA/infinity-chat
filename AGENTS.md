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
  Dev-сервер фронта: `npm run dev:web` → http://localhost:17000 (бэкенд при этом должен быть поднят:
  `npm run docker:dev:up`). Manual-профиль фронта: `npm run dev:web:manual` → http://localhost:17100.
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

## kb-mcp routing

- Codex не advertise MCP `roots`, поэтому kb-mcp не может автоматически определить текущий проект.
- Проектный slug для kb-mcp: `infinity-chat`.
- Всегда передавай `project_id="infinity-chat"` в каждый `kb-*` tool-call для этого репозитория.
- В проекте также хранится `.mcp.json` с HTTP header `X-KB-Project: infinity-chat`; явный `project_id` в
  tool-call остаётся страховкой для клиентов без header.
- Без явного routing записи могут утечь в чужой проектный bucket или получить отказ от kb-mcp.

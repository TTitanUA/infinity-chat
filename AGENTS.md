# Инструкции для Codex

## Структура проекта

- Пользовательская wiki по готовому функционалу хранится в `00wiki`.
- Документация будущих работ, release inventory и правила разработки хранятся в `00docs`.
- Все планы работ, этапы и implementation plans хранятся в `00plans`.
- Перед реализацией этапов v1 сверяйся с `00docs/development-rules-v1.md`.

## UI Shared Components

- ПЕРЕИСПОЛЬЗОВАТЬ СУЩЕСТВУЮЩИЕ [SHARED](src/shared/) КОМПОНЕНТЫ ВЕЗДЕ ГДЕ ЭТО ВОЗМОЖНО! ПОСЛЕ КАЖДОЙ РЕАЛИЗАЦИИ ПЛАНА ПРОИЗВОДИТЬ РЕФАКТОР И ВЫНОСИТЬ ПОХОЖИЕ КОМПОНЕНТЫ В [SHARED](src/shared/). НАПРИМЕР, МОДАЛЬНЫЕ ОКНА НУЖНО СДЕЛАТЬ ВЕЗДЕ ОДНОТИПНЫМИ, ЧТОБЫ НЕ БЫЛО ЗООПАРКА В UI.

## Context7

- Для поиска актуальной документации по библиотекам, фреймворкам, SDK, API, CLI и облачным сервисам используй skill `context7-mcp`.
- Используй MCP tools Context7: сначала `resolve_library_id`, затем `query_docs`.
- Не используй `ctx7` CLI, `npx ctx7@latest` или shell-команды Context7 для поиска документации.

## kb-mcp routing

- Codex не advertise MCP `roots`, поэтому kb-mcp не может автоматически определить текущий проект.
- Проектный slug для kb-mcp: `infinity-chat`.
- Всегда передавай `project_id="infinity-chat"` в каждый `kb-*` tool-call для этого репозитория.
- В проекте также хранится `.mcp.json` с HTTP header `X-KB-Project: infinity-chat`; явный `project_id` в tool-call остаётся страховкой для клиентов без header.
- Без явного routing записи могут утечь в чужой проектный bucket или получить отказ от kb-mcp.

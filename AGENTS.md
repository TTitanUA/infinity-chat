# Инструкции для Codex

## Структура проекта

- Вся проектная документация хранится в `00docs`.
- Все планы работ, этапы и implementation plans хранятся в `00plans`.
- Перед реализацией этапов v1 сверяйся с `00docs/development-rules-v1.md`.

## Context7

- Для поиска актуальной документации по библиотекам, фреймворкам, SDK, API, CLI и облачным сервисам используй skill `context7-mcp`.
- Используй MCP tools Context7: сначала `resolve_library_id`, затем `query_docs`.
- Не используй `ctx7` CLI, `npx ctx7@latest` или shell-команды Context7 для поиска документации.

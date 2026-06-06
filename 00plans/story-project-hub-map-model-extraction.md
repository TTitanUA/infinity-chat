# Story Project Hub Map Model Extraction Plan

Дата: 2026-06-06

Цель: уменьшить `StoryProjectHub.tsx`, вынеся чистую модель карты и canvas layout в отдельный
Story-domain модуль без изменения поведения интерфейса.

## Scope

- [x] Добавить focused unit-тест для геометрии hub map/canvas helpers.
- [x] Создать `src/features/story/story-project-hub-map-model.ts`.
- [x] Перенести типы карты, базовые слои/группы, создание map nodes/edges и canvas layout helpers.
- [x] Оставить в `StoryProjectHub.tsx` React-компоненты, CSS class helpers, IPC orchestration и extraction
      assistant flows.
- [x] Обновить architecture docs/backlog и KB boundary note.
- [x] Проверить `test:story:ui`, `test:story`, `typecheck`, `lint`, `build`, `audit:story-files`.

## Acceptance

- `StoryProjectHub.tsx` больше не владеет pure map/canvas model logic.
- Новый модуль тестируется отдельно от большого route/component test.
- Существующие Story Hub integration tests продолжают проходить.
- Поведение карты, восстановление layout и фокус слоя не меняются.

## Result

- `StoryProjectHub.tsx`: ~10115 -> 9057 lines.
- `src/features/story/story-project-hub-map-model.ts`: 1182 lines, warning threshold, but below
  split-plan threshold.
- Next hub split should target assistant/extraction flows or relation tooling, not add new behavior to the
  remaining screen monolith.

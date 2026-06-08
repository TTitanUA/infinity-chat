# Story Profile Field Seeds Location Slice

Дата: 2026-06-08

## Цель

Продолжить безопасное дробление `src/main/story/story-profile-field-seeds.ts`: вынести seed
definitions локаций в отдельный Story domain module без изменения публичного поведения создания проектов.

## План

- [x] Добавить focused RED-тест на отдельный модуль location profile field seeds.
- [x] Перенести `createStoryLocationSystemProfileFields` и
      `createSliceOfLifeLocationProfileFields` в `src/main/story/story-profile-field-seeds-location.ts`.
- [x] Оставить совместимость через re-export из `src/main/story/story-profile-field-seeds.ts`.
- [x] Обновить architecture docs, общий план и KB ownership note.
- [x] Проверить focused тест, Story lane, typecheck, lint, build и audit.

## Acceptance

- `projects-service` продолжает импортировать location profile seed factories через старый compatibility module.
- Новый модуль владеет только location seed data.
- Старый aggregate module больше не содержит location seed definitions и остается владельцем faction/canon/storyline seeds.
- `npm run audit:story-files` показывает снижение размера seed-монолита.

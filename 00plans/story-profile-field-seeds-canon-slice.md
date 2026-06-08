# Story Profile Field Seeds Canon Slice

Дата: 2026-06-08

## Цель

Продолжить безопасное дробление `src/main/story/story-profile-field-seeds.ts`: вынести seed
definitions канона в отдельный Story domain module без изменения публичного поведения создания проектов.

## План

- [x] Добавить focused RED-тест на отдельный модуль canon profile field seeds.
- [x] Перенести `createStoryCanonSystemProfileFields` и
      `createSliceOfLifeCanonProfileFields` в `src/main/story/story-profile-field-seeds-canon.ts`.
- [x] Оставить совместимость через re-export из `src/main/story/story-profile-field-seeds.ts`.
- [x] Обновить architecture docs, общий план и KB ownership note.
- [x] Проверить focused тест, Story lane, typecheck, lint, build и audit.

## Acceptance

- `projects-service` продолжает импортировать canon profile seed factories через старый compatibility module.
- Новый модуль владеет только canon seed data.
- Старый aggregate module больше не содержит canon seed definitions и остается владельцем storyline seeds.
- `npm run audit:story-files` показывает снижение размера seed-монолита.

# Story Profile Field Seeds Faction Slice

Дата: 2026-06-08

## Цель

Продолжить безопасное дробление `src/main/story/story-profile-field-seeds.ts`: вынести seed
definitions групп/фракций в отдельный Story domain module без изменения публичного поведения создания
проектов.

## План

- [x] Добавить focused RED-тест на отдельный модуль faction profile field seeds.
- [x] Перенести `createStoryFactionSystemProfileFields` и
      `createSliceOfLifeFactionProfileFields` в `src/main/story/story-profile-field-seeds-faction.ts`.
- [x] Оставить совместимость через re-export из `src/main/story/story-profile-field-seeds.ts`.
- [x] Обновить architecture docs, общий план и KB ownership note.
- [x] Проверить focused тест, Story lane, typecheck, lint, build и audit.

## Acceptance

- `projects-service` продолжает импортировать faction profile seed factories через старый compatibility module.
- Новый модуль владеет только faction seed data.
- Старый aggregate module больше не содержит faction seed definitions и остается владельцем canon/storyline seeds.
- `npm run audit:story-files` показывает снижение размера seed-монолита.

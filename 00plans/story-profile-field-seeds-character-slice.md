# Story Profile Field Seeds Character Slice

Дата: 2026-06-08

## Цель

Уменьшить backend seed-монолит `src/main/story/story-profile-field-seeds.ts` первым безопасным
срезом: вынести seed definitions персонажей в отдельный Story domain module без изменения публичного
поведения создания проектов.

## План

- [x] Добавить focused RED-тест на отдельный модуль character profile field seeds.
- [x] Перенести `createStoryCharacterSystemProfileFields` и
      `createSliceOfLifeCharacterProfileFields` в `src/main/story/story-profile-field-seeds-character.ts`.
- [x] Оставить совместимость через re-export из `src/main/story/story-profile-field-seeds.ts`.
- [x] Обновить architecture docs, общий план и KB ownership note.
- [x] Проверить focused тест, Story lane, typecheck, lint, build и audit.

## Acceptance

- `projects-service` продолжает импортировать profile seed factories через старый compatibility module.
- Новый модуль владеет только character seed data.
- Старый module больше не содержит character seed definitions и остается владельцем location/faction/canon/storyline seeds.
- `npm run audit:story-files` показывает снижение размера seed-монолита.

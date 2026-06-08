# Story Profile Field Seeds Storyline Slice

Дата: 2026-06-08

## Цель

Завершить безопасное дробление `src/main/story/story-profile-field-seeds.ts`: вынести seed
definitions сюжетных линий в отдельный Story domain module и превратить старый aggregate module в
compatibility barrel.

## План

- [x] Добавить focused RED-тест на отдельный модуль storyline profile field seeds.
- [x] Перенести `createStoryStorylineSystemProfileFields` и
      `createSliceOfLifeStorylineProfileFields` в `src/main/story/story-profile-field-seeds-storyline.ts`.
- [x] Оставить совместимость через re-export из `src/main/story/story-profile-field-seeds.ts`.
- [x] Обновить architecture docs, общий план и KB ownership note.
- [x] Проверить focused тест, Story lane, typecheck, lint, build и audit.

## Acceptance

- `projects-service` продолжает импортировать storyline profile seed factories через старый compatibility module.
- Новый модуль владеет только storyline seed data.
- Старый aggregate module больше не содержит seed definitions и остается чистым compatibility barrel.
- `npm run audit:story-files` показывает снижение размера seed aggregate.

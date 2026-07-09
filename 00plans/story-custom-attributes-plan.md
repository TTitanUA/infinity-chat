# План: durable-атрибуты «Живого мира» — разделить, а не запрещать (Fix 10-real)

> **Статус:** **ШАГ 1 (D+C.1+A) РЕАЛИЗОВАН** (2026-07-09, commit `4426598d`). Временный гейт СНЯТ —
> `extractCompletionCodexCandidates` снова зовёт `safeExtractCompletionCodex(storySceneAttributeExtractor)`.
> Durable-канал атрибутов работает, но чисто: (A) allowlist «существующих» атрибутов = профильные поля
> (`buildAttributeAllowlistFromFields` из `storyProfileFields.listFields`, storagePath `attributes.<key>`)
> **∪ ключи, уже присутствующие на самой сущности** (напр. `secret`: не профильное поле, но промпт
> экстрактора прямо приглашает его извлекать → живой прогон показал бы молчаливый дроп; уточнено
> `4426598d`→refine). Опциональный param у `parseStorySceneAttributeExtraction`/`buildAttributeChangeCandidate`.
> (C.1) `isRelationshipAttributeKey` дропает `отношение_к_/чувства_к_/мнение_о_…` ВСЕГДА (первым, до allowlist),
> промпт-роутер («отношение/мнение о другом — НЕ атрибут»). Тесты: completion 3→4/5→6 + 6 unit; tsc
> node+web+e2e зелёные; story-сюита 224/2018+. **✅ LIVE-VALIDATED 2026-07-09** (сцена «Проверка атрибутов —
> маяк» session `c933dbb3`, Лика↔Гордей, 3 хода, завершена): 2 attributeChanges (`personality`+`role`
> Гордея, allowlisted, update) извлечены — гейт OFF (`codexExtractionIssues:[]`, до Шага 1 было бы
> принудительно пусто); теплеющая связь ушла в relationChanges(«друг» пара)/beliefs/phantoms, НИ ОДНОГО
> `отношение_к_X` в атрибутах.
> **ШАГ 2 (B — история атрибутов) РЕАЛИЗОВАН+LIVE** (2a backend `82ad9a95`, 2b UI `9063570c`) и
> **ШАГ 3 (C.2 — форвард дропнутого в holder-scoped память) РЕАЛИЗОВАН `18e21a5b`** — см. «Порядок
> реализации» ниже. **ВСЕ ТРИ ШАГА FIX 10-REAL ЗАКРЫТЫ.**
> **Ветка:** `v2`. Связан с Fix 10 и Fix 11 (`00plans/story-fixes-plan.md`).

## Интент автора (дословно по смыслу)

> «Можно изменять текущие атрибуты (желательно с механизмом истории). Остальное нужно распределить
> между памятью и связями.»

То есть durable-канал атрибутов НЕ убиваем — а разбиваем на три судьбы:

1. **Существующий/определённый атрибут** (ключ есть в профиле сущности: personality/goals/role/… +
   пользовательские поля) → **можно обновлять**, желательно с **историей изменений** (как у связей —
   `story_relation_history`).
2. **«отношение_к_X» / чувство / мнение о другом названном персонаже** → это **Связь** (объективная
   сторона) и/или **Мнение** (субъективная) → маршрутизировать в relation/belief-экстракторы
   (Fix 11 уже дал матч-по-НАПРАВЛЕННОЙ-паре, апдейт+история).
3. **Прочее субъективное/наблюдательное, не привязанное к паре** («Лика встревожена», «узнала о
   билетах») → **Память** (memory), а не атрибут сущности.

## Почему это отдельный план (объём)

Три независимых куска, каждый нетривиален:

### A. Allowlist существующих полей (только их можно менять как атрибут)
- `buildAttributeChangeCandidate` (`packages/server/src/story/story-scene-attribute-extractor.ts:308-343`):
  загрузить включённые ключи профиля сущности-держателя (storagePath `attributes.<key>` из
  `story-profile-field-seeds-character.ts` + пользовательские поля проекта), дропать кандидатов с
  ключом ВНЕ allowlist (это и есть «кастомные/выдуманные»).
- Тонкость: экстрактор грузит директорию `kindId:'character'` только; allowlist ключей — из полей
  профиля персонажа (+ библиотека атрибутов, migration 0028).

### B. История атрибутов (механизм, которого сейчас НЕТ)
- У связей есть `story_relation_history` (migration 0033) + спайн `story_time_ordinal` (0031). У
  атрибутов durable-истории НЕТ — `applyAttributeChange`
  (`story-scene-completion-attribute-apply.ts:100-107`) мёржит значение в `attributes_json` и
  ПЕРЕЗАТИРАЕТ (текущее значение, без цепочки).
- Нужна **новая таблица** `story_attribute_history` (зеркало relation-history): `entity_id`,
  `attribute_key`, `story_time_ordinal`, `source_session_id`/`source_scene_key`, `op`, `value`,
  `visibility`, `note`, `created_at`; запись в completion-транзакции (как
  `appendStoryRelationHistoryInExecutor`), read-путь `listAttributeHistory` + IPC + рендер на
  вики-странице сущности (как «История связи»). → миграция + репозиторий + сервис + IPC + UI.

### C. Маршрутизация не-атрибутов в Связи/Мнения/Память
- Детект «отношение_к_X»: снять префикс `отношение_к_`/`чувства_к_`/… ИЛИ резолвнуть остаток ключа
  через `matchStoryCodexDirectoryEntry` по ПОЛНОМУ (не только character) справочнику → если резолвится
  в сущность, ключ кодирует пару (holder, about) → это связь/мнение.
- Способы (по возрастанию сложности):
  1. **Дроп** relationship-ключей в атрибутах (Fix 11 relation/belief-экстракторы независимо
     подхватят тот же тон) — дёшево, но не гарантирует захват.
  2. **Форвард** дропнутого в relation/belief-кандидаты того же ревью (межэкстракторная сшивка) —
     точнее, дороже.
- «Прочее субъективное» → в memory-кандидаты (как completion memoryPromotions), а не в атрибут.

### D. Снять временный гейт
- Вернуть `safeExtractCompletionCodex(() => dependencies.storySceneAttributeExtractor?.extract(...))`
  в `extractCompletionCodexCandidates` (`story-scenes-service.ts` ≈:1638), убрать
  `Promise.resolve({items:[],status:'ok'})`. Вернуть 2 ассерта completion-теста (attributeChanges снова
  в issues при отсутствии экстрактора; длины 3→4 и 5→6).
- Удалить `отношение_к_*`-примеры из промпта атрибутов (`story-scene-attribute-extractor.ts:164,244`),
  заменить на не-реляционный пример; добавить строку «отношение/чувство/мнение о другом персонаже — НЕ
  атрибут».

## Порядок реализации (когда возьмёмся)
1. ✅ **СДЕЛАНО `4426598d`+`6403da00`** — D + C.1 (снять гейт + промпт + дроп relationship-ключей +
   allowlist A ∪ существующие ключи сущности) — durable-атрибуты работают чисто. Live-validated.
2. ✅ **СДЕЛАНО** — B (история атрибутов), зеркало relation-history. **2a backend `82ad9a95`**: миграция
   0047 `story_attribute_history` (ключ entity_id+attribute_key), репо append/list/delete-InExecutor,
   проводка в `applyCompletionReview` (штамп ординала), attribute-apply→`attributeHistory` c op
   create/update (считается ДО мёржа), revert чистит по source_scene_key, IPC `storyCodex:listAttributeHistory`.
   **2b UI `9063570c`**: секция «История атрибутов» на вики сущности (группировка по ключу, новейшее
   сверху, `#N · Создан/Изменён` + значение + note), зеркало `RelationHistoryList`. Live-validated:
   psql 2 строки (personality/role Гордея, ординал=2, op=update) + браузер (секция рендерится, консоль чистая).
3. ✅ **СДЕЛАНО `18e21a5b`** — C.2 (форвард дропнутого в память). По решению автора: **ВСЁ дропнутое**
   (связи-ключи + не-атрибутные) → holder-scoped память с дедупом; связи НЕ фабрикуем (их держит
   relation/belief-пайплайн). Экстрактор классифицирует attribute/forward/reject; `buildForwardedMemoryReflections`
   строит create-рефлексии памяти (subject=держатель → reach по Fix 8), дедуп `areStoryTextsNearDuplicate`;
   влито в `review.memoryReflections` (НЕ promotions — иначе проигнорится, см. `hasMemoryReflectionApplyPath`).

## Файлы (карта)
- Экстрактор/промпт/гард: `packages/server/src/story/story-scene-attribute-extractor.ts`.
- Гейт/тесты/allowlist-загрузка: `packages/server/src/services/story-scenes-service.ts`,
  `tests/main/services/story-scenes-service-completion.test.ts`.
- Apply/история: `packages/server/src/story/story-scene-completion-attribute-apply.ts`, новая миграция
  `story_attribute_history`, `packages/server/src/db/repositories/*`, IPC-контракт, вики сущности.
- Поля профиля (allowlist): `packages/server/src/story/story-profile-field-seeds-character.ts` +
  библиотека атрибутов (migration 0028).
- Каноничные дома маршрутизации: `story-scene-relation-extractor.ts` (Fix 11 — матч по паре),
  `story-scene-belief-extractor.ts`, memory-кандидаты.

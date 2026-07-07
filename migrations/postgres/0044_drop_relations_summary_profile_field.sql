-- Снос сеяного prose-поля relations_summary (character/faction/location). Оно дублировало и
-- ПРОТИВОРЕЧИЛО структурному графу связей (story_relations) прямо в ОДНОМ промпте НПС: профильный
-- блок рендерил «Связи: …» из этого атрибута, а факт-блок «Связи между персонажами (факт — не путай
-- и не выдумывай родство)» — из графа. Синхронизации между ними нет: проза заморожена на момент
-- авторинга, граф эволюционирует по ходу → гарантированное расхождение (и подрыв анти-родственного
-- факт-блока). Решение автора 2026-07-07: связи кодекс↔кодекс живут ТОЛЬКО в story_relations;
-- не-кодексная нюансировка (покойные/за-кадром/идеалы) — в description/extras. Снимаем поле у
-- существующих проектов (сиды полей применяются только при создании проекта, ленивого ре-сида нет —
-- см. 0042/0043) и вычищаем осиротевшее значение, чтобы оно не всплыло атрибутом-сиротой «Прочее» на
-- карточках и не текло в промпты.

-- №1: удалить сидовые поля профиля relations_summary у всех story-проектов (character/faction/
-- location — единственные виды, где оно сеялось). Кастомизированные копии (переименованные/
-- выключенные автором) тоже удаляются — фильтр по ключу, а не по детерминированному id.
DELETE FROM story_entity_profile_fields
WHERE key = 'relations_summary'
  AND kind_id IN ('character', 'faction', 'location')
  AND project_id IN (SELECT id FROM projects WHERE type = 'interactive-story');

-- №2: вычистить осиротевшее значение из attributes_json сущностей (jsonb - text удаляет ключ).
-- Только там, где ключ реально есть — иначе бессмысленный UPDATE каждой строки.
UPDATE story_entities
SET attributes_json = attributes_json - 'relations_summary',
    updated_at = now()
WHERE attributes_json ? 'relations_summary';

-- №3: и из карты видимости атрибутов (извлечённое relations_summary помечалось private, ключ мог
-- осесть в attribute_visibility_json — чистим, чтобы не висела запись на несуществующий атрибут).
UPDATE story_entities
SET attribute_visibility_json = attribute_visibility_json - 'relations_summary',
    updated_at = now()
WHERE attribute_visibility_json ? 'relations_summary';

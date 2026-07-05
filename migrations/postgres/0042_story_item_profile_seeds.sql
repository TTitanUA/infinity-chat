-- Вики для предметов (item): существующие story-проекты получают дефолтные группы и сидовые поля
-- профиля предмета — те же key/label/настройки, что сидит projects-service.createStory новым
-- проектам (packages/server/src/story/story-profile-field-seeds-item.ts). Без бэкфилла вики
-- предмета в старом проекте показывала бы пустой профиль: сиды полей применяются только при
-- создании проекта/выборе шаблона, ленивого сида нет.

-- Бэкфилл №1: группы полей предмета (по образцу 0038; id детерминированный — идемпотентно).
INSERT INTO story_profile_field_groups (id, project_id, kind_id, key, label, sort_order)
SELECT
  'pfg_' || md5(p.id || ':' || g.kind_id || ':' || g.key),
  p.id, g.kind_id, g.key, g.label, g.sort_order
FROM projects p
CROSS JOIN (VALUES
  ('item', 'core', 'Суть', 10),
  ('item', 'traits', 'Свойства', 20),
  ('item', 'story', 'Роль в истории', 30),
  ('item', 'notes', 'Заметки', 40)
) AS g(kind_id, key, label, sort_order)
WHERE p.type = 'interactive-story'
ON CONFLICT (project_id, kind_id, key) DO NOTHING;

-- 0039: сидовые группы системные (rename/delete запрещены) — тот же флаг для групп предмета.
UPDATE story_profile_field_groups
SET is_system = true
WHERE kind_id = 'item' AND key IN ('core', 'traits', 'story', 'notes');

-- Бэкфилл №2: сидовые поля предмета всем существующим story-проектам. Slice-of-life набор
-- (единственный шаблон с полями сверх системных); детерминированный id — идемпотентно.
INSERT INTO story_entity_profile_fields (
  id, project_id, kind_id, key, label, description, field_type, value_format, storage_path,
  is_system, is_enabled, is_required, include_in_context, gender_scope, default_visibility,
  sort_order, prompt_hint, settings_json, created_at, updated_at
)
SELECT
  'pf_' || md5(p.id || ':item:' || f.key),
  p.id, 'item', f.key, f.label, f.description, f.field_type, f.value_format, f.storage_path,
  f.is_system, true, f.is_required, f.include_in_context, 'all', 'public',
  f.sort_order, f.prompt_hint, f.settings_json::jsonb, now(), now()
FROM projects p
CROSS JOIN (VALUES
  ('label', 'Метка', 'Короткая UI-метка предмета. Не обязана совпадать с полным названием.',
   'short_text', 'free_text', 'entity.label', true, true, false, 10, '', '{}'),
  ('name', 'Название', 'Название предмета, под которым он живёт в истории и связях.',
   'short_text', 'free_text', 'attributes.name', true, true, true, 20,
   'Используй как короткое имя предмета.', '{}'),
  ('type', 'Тип', 'Что это за вещь: инструмент, артефакт, документ, транспорт, реликвия.',
   'tag_list', 'compact_tags', 'attributes.type', false, false, true, 100,
   'Короткие категории через точку с запятой.', '{"separator": "; ", "group": "core"}'),
  ('description', 'Описание', 'Как предмет выглядит и ощущается: форма, материал на вид, приметы.',
   'short_text', 'free_text', 'attributes.description', false, false, true, 110,
   'Пара образных предложений, без истории владения.', '{"group": "core"}'),
  ('purpose', 'Назначение', 'Для чего предмет используется и что он делает.',
   'short_text', 'free_text', 'attributes.purpose', false, false, true, 120,
   'Коротко: что предмет умеет или зачем нужен.', '{"group": "core"}'),
  ('properties', 'Свойства', 'Особые качества: магия, хрупкость, проклятие, уникальные эффекты.',
   'tag_list', 'compact_tags', 'attributes.properties', false, false, true, 130,
   'Короткие свойства через точку с запятой.', '{"separator": "; ", "group": "traits"}'),
  ('material', 'Материал', 'Из чего предмет сделан.',
   'tag_list', 'compact_tags', 'attributes.material', false, false, true, 140,
   'Материалы через точку с запятой.', '{"separator": "; ", "group": "traits"}'),
  ('owner', 'Владелец', 'Кому предмет принадлежит или у кого находится сейчас.',
   'short_text', 'free_text', 'attributes.owner', false, false, true, 150,
   'Имя владельца или где предмет хранится.', '{"group": "story"}'),
  ('extras', 'Заметки', 'Свободные нюансы, которые не помещаются в компактные поля.',
   'short_text', 'free_text', 'attributes.extras', false, false, true, 160,
   'Используй сдержанно: только важные нюансы предмета.', '{"group": "notes"}')
) AS f(key, label, description, field_type, value_format, storage_path,
       is_system, is_required, include_in_context, sort_order, prompt_hint, settings_json)
WHERE p.type = 'interactive-story'
ON CONFLICT (project_id, kind_id, key) DO NOTHING;

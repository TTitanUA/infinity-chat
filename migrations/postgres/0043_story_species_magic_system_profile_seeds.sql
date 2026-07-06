-- Вики для видов существ (species) и магических систем (magic-system): существующие story-проекты
-- получают дефолтные группы и сидовые поля профиля — те же key/label/настройки, что сидит
-- projects-service.createStory новым проектам (packages/server/src/story/story-profile-field-seeds-
-- species.ts и story-profile-field-seeds-magic-system.ts). Без бэкфилла вики этих видов в старом
-- проекте показывала бы пустой профиль: сиды полей применяются только при создании проекта/выборе
-- шаблона, ленивого сида нет (см. 0042 для item — тот же паттерн).

-- Бэкфилл №1: группы полей species+magic-system (по образцу 0038/0042; id детерминированный —
-- идемпотентно).
INSERT INTO story_profile_field_groups (id, project_id, kind_id, key, label, sort_order)
SELECT
  'pfg_' || md5(p.id || ':' || g.kind_id || ':' || g.key),
  p.id, g.kind_id, g.key, g.label, g.sort_order
FROM projects p
CROSS JOIN (VALUES
  ('species', 'core', 'Суть', 10),
  ('species', 'traits', 'Черты', 20),
  ('species', 'notes', 'Заметки', 30),
  ('magic-system', 'core', 'Суть', 10),
  ('magic-system', 'rules', 'Правила', 20),
  ('magic-system', 'notes', 'Заметки', 30)
) AS g(kind_id, key, label, sort_order)
WHERE p.type = 'interactive-story'
ON CONFLICT (project_id, kind_id, key) DO NOTHING;

-- 0039: сидовые группы системные (rename/delete запрещены) — тот же флаг для групп species/magic-system.
UPDATE story_profile_field_groups
SET is_system = true
WHERE (kind_id = 'species' AND key IN ('core', 'traits', 'notes'))
   OR (kind_id = 'magic-system' AND key IN ('core', 'rules', 'notes'));

-- Бэкфилл №2: сидовые поля species всем существующим story-проектам. Slice-of-life набор
-- (единственный шаблон с полями сверх системных); детерминированный id — идемпотентно.
INSERT INTO story_entity_profile_fields (
  id, project_id, kind_id, key, label, description, field_type, value_format, storage_path,
  is_system, is_enabled, is_required, include_in_context, gender_scope, default_visibility,
  sort_order, prompt_hint, settings_json, created_at, updated_at
)
SELECT
  'pf_' || md5(p.id || ':species:' || f.key),
  p.id, 'species', f.key, f.label, f.description, f.field_type, f.value_format, f.storage_path,
  f.is_system, true, f.is_required, f.include_in_context, 'all', 'public',
  f.sort_order, f.prompt_hint, f.settings_json::jsonb, now(), now()
FROM projects p
CROSS JOIN (VALUES
  ('label', 'Метка', 'Короткая UI-метка вида существ. Не обязана совпадать с полным названием.',
   'short_text', 'free_text', 'entity.label', true, true, false, 10, '', '{}'),
  ('name', 'Название', 'Название вида существ, под которым он живёт в истории и связях.',
   'short_text', 'free_text', 'attributes.name', true, true, true, 20,
   'Используй как короткое имя вида существ.', '{}'),
  ('description', 'Описание', 'Общее описание вида существ: кто это и чем примечателен.',
   'short_text', 'free_text', 'attributes.description', false, false, true, 100,
   'Коротко: суть вида, без перечисления способностей.', '{"group": "core"}'),
  ('appearance', 'Облик', 'Как представители вида выглядят: телосложение, окрас, приметы.',
   'short_text', 'free_text', 'attributes.appearance', false, false, true, 110,
   'Пара образных предложений о внешности вида.', '{"group": "traits"}'),
  ('abilities', 'Способности', 'Особые способности или качества, отличающие вид: чувства, сила, магия.',
   'tag_list', 'compact_tags', 'attributes.abilities', false, false, true, 120,
   'Короткие способности через точку с запятой.', '{"separator": "; ", "group": "traits"}'),
  ('society', 'Общество', 'Как вид организован: уклад, иерархия, отношения с другими видами.',
   'short_text', 'free_text', 'attributes.society', false, false, true, 130,
   'Коротко об укладе и месте вида среди прочих.', '{"group": "traits"}'),
  ('notes', 'Заметки', 'Свободные нюансы, которые не помещаются в компактные поля.',
   'short_text', 'free_text', 'attributes.notes', false, false, true, 140,
   'Используй сдержанно: только важные нюансы вида.', '{"group": "notes"}')
) AS f(key, label, description, field_type, value_format, storage_path,
       is_system, is_required, include_in_context, sort_order, prompt_hint, settings_json)
WHERE p.type = 'interactive-story'
ON CONFLICT (project_id, kind_id, key) DO NOTHING;

-- Бэкфилл №3: сидовые поля magic-system всем существующим story-проектам. Тот же паттерн.
INSERT INTO story_entity_profile_fields (
  id, project_id, kind_id, key, label, description, field_type, value_format, storage_path,
  is_system, is_enabled, is_required, include_in_context, gender_scope, default_visibility,
  sort_order, prompt_hint, settings_json, created_at, updated_at
)
SELECT
  'pf_' || md5(p.id || ':magic-system:' || f.key),
  p.id, 'magic-system', f.key, f.label, f.description, f.field_type, f.value_format, f.storage_path,
  f.is_system, true, f.is_required, f.include_in_context, 'all', 'public',
  f.sort_order, f.prompt_hint, f.settings_json::jsonb, now(), now()
FROM projects p
CROSS JOIN (VALUES
  ('label', 'Метка', 'Короткая UI-метка магической системы. Не обязана совпадать с полным названием.',
   'short_text', 'free_text', 'entity.label', true, true, false, 10, '', '{}'),
  ('name', 'Название', 'Название магической системы, под которым она живёт в истории и связях.',
   'short_text', 'free_text', 'attributes.name', true, true, true, 20,
   'Используй как короткое имя магической системы.', '{}'),
  ('description', 'Описание', 'Общее описание магической системы: что это и как её ощущают в истории.',
   'short_text', 'free_text', 'attributes.description', false, false, true, 100,
   'Коротко: суть системы, без перечисления правил.', '{"group": "core"}'),
  ('source', 'Источник', 'Откуда берётся сила: природа, боги, кровь, ритуал, артефакты.',
   'short_text', 'free_text', 'attributes.source', false, false, true, 110,
   'Коротко: откуда берётся сила системы.', '{"group": "core"}'),
  ('rules', 'Правила', 'Как система работает: что можно, а что нельзя.',
   'tag_list', 'compact_tags', 'attributes.rules', false, false, true, 120,
   'Короткие правила через точку с запятой.', '{"separator": "; ", "group": "rules"}'),
  ('limits', 'Ограничения', 'Что систему ограничивает: условия, запреты, слабые места.',
   'tag_list', 'compact_tags', 'attributes.limits', false, false, true, 130,
   'Короткие ограничения через точку с запятой.', '{"separator": "; ", "group": "rules"}'),
  ('cost', 'Цена', 'Какую цену платит применяющий: усталость, годы жизни, память, отношения.',
   'short_text', 'free_text', 'attributes.cost', false, false, true, 140,
   'Коротко: что теряет применяющий силу.', '{"group": "rules"}'),
  ('notes', 'Заметки', 'Свободные нюансы, которые не помещаются в компактные поля.',
   'short_text', 'free_text', 'attributes.notes', false, false, true, 150,
   'Используй сдержанно: только важные нюансы системы.', '{"group": "notes"}')
) AS f(key, label, description, field_type, value_format, storage_path,
       is_system, is_required, include_in_context, sort_order, prompt_hint, settings_json)
WHERE p.type = 'interactive-story'
ON CONFLICT (project_id, kind_id, key) DO NOTHING;

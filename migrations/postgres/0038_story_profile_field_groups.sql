-- Справочник категорий (групп) полей профиля per-project + kind: категории атрибутов становятся
-- данными вместо хардкодных словарей (packages/shared/src/story-profile-field-groups.ts). Поле
-- профиля продолжает ссылаться на группу по `settings_json.group` (key этой таблицы) — данные полей
-- не мигрируются, ключи дефолтных групп не меняются.
CREATE TABLE IF NOT EXISTS story_profile_field_groups (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind_id text NOT NULL REFERENCES story_entity_kinds(id),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  label text NOT NULL,
  sort_order integer NOT NULL DEFAULT 1000 CHECK (sort_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, kind_id, key)
);

-- Чтение справочника вида проекта: сортировка по sort_order, затем по key для стабильности.
CREATE INDEX IF NOT EXISTS idx_story_profile_field_groups_project_kind
  ON story_profile_field_groups(project_id, kind_id, sort_order, key);

-- Бэкфилл №1: дефолтные группы всем существующим story-проектам (5 видов, ровно те же ключи/русские
-- лейблы/порядок, что были в снесённых STORY_*_FIELD_GROUPS словарях). id детерминированный
-- (md5 от project+kind+key) — миграция идемпотентна при повторном прогоне.
INSERT INTO story_profile_field_groups (id, project_id, kind_id, key, label, sort_order)
SELECT
  'pfg_' || md5(p.id || ':' || g.kind_id || ':' || g.key),
  p.id, g.kind_id, g.key, g.label, g.sort_order
FROM projects p
CROSS JOIN (VALUES
  ('character', 'appearance', 'Облик', 10),
  ('character', 'inner', 'Внутренний мир', 20),
  ('character', 'social', 'Связи и социальное', 30),
  ('character', 'notes', 'Заметки', 40),
  ('location', 'appearance', 'Образ', 10),
  ('location', 'structure', 'Устройство', 20),
  ('location', 'life', 'Жизнь и связи', 30),
  ('location', 'notes', 'Правила и заметки', 40),
  ('faction', 'essence', 'Суть', 10),
  ('faction', 'people', 'Люди и связи', 20),
  ('faction', 'dynamics', 'Динамика', 30),
  ('faction', 'notes', 'Заметки', 40),
  ('rule', 'core', 'Суть', 10),
  ('rule', 'bounds', 'Границы и следствия', 20),
  ('rule', 'notes', 'Заметки', 30),
  ('quest', 'core', 'Суть', 10),
  ('quest', 'development', 'Развитие', 20),
  ('quest', 'notes', 'Связи и заметки', 30)
) AS g(kind_id, key, label, sort_order)
WHERE p.type = 'interactive-story'
ON CONFLICT (project_id, kind_id, key) DO NOTHING;

-- Бэкфилл №2: settings.group несистемным полям без явной группы, по прежним
-- DEFAULT_*_FIELD_GROUP_BY_KEY-маппингам ключей поля на группу (это выпиливает клиентский фолбэк по
-- ключу — resolveStoryProfileFieldGroup умирает вместе со словарями). Один UPDATE на вид; у rule
-- маппинг `status`→'core' — это key ПОЛЯ профиля (не attributes.status сущности).
UPDATE story_entity_profile_fields f
SET settings_json = f.settings_json || jsonb_build_object('group', m.group_key),
    updated_at = now()
FROM (VALUES
  ('appearance', 'appearance'), ('clothing', 'appearance'),
  ('personality', 'inner'), ('manners', 'inner'), ('goals', 'inner'), ('fears', 'inner'),
  ('role', 'social'), ('relations_summary', 'social'),
  ('extras', 'notes')
) AS m(field_key, group_key)
WHERE f.kind_id = 'character' AND f.key = m.field_key AND f.is_system = false
  AND NOT (f.settings_json ? 'group');

UPDATE story_entity_profile_fields f
SET settings_json = f.settings_json || jsonb_build_object('group', m.group_key),
    updated_at = now()
FROM (VALUES
  ('visual', 'appearance'), ('atmosphere', 'appearance'),
  ('type', 'structure'), ('function', 'structure'), ('geography', 'structure'),
  ('landmarks', 'structure'), ('access', 'structure'),
  ('inhabitants', 'life'), ('relations_summary', 'life'),
  ('secrets', 'notes'), ('rules', 'notes'), ('extras', 'notes')
) AS m(field_key, group_key)
WHERE f.kind_id = 'location' AND f.key = m.field_key AND f.is_system = false
  AND NOT (f.settings_json ? 'group');

UPDATE story_entity_profile_fields f
SET settings_json = f.settings_json || jsonb_build_object('group', m.group_key),
    updated_at = now()
FROM (VALUES
  ('type', 'essence'), ('role', 'essence'),
  ('members_summary', 'people'), ('relations_summary', 'people'),
  ('dynamics', 'dynamics'), ('conflicts', 'dynamics'), ('rules', 'dynamics'),
  ('extras', 'notes')
) AS m(field_key, group_key)
WHERE f.kind_id = 'faction' AND f.key = m.field_key AND f.is_system = false
  AND NOT (f.settings_json ? 'group');

UPDATE story_entity_profile_fields f
SET settings_json = f.settings_json || jsonb_build_object('group', m.group_key),
    updated_at = now()
FROM (VALUES
  ('fact', 'core'), ('status', 'core'),
  ('scope', 'bounds'), ('source', 'bounds'), ('evidence', 'bounds'),
  ('implications', 'bounds'), ('contradictions', 'bounds'),
  ('extras', 'notes')
) AS m(field_key, group_key)
WHERE f.kind_id = 'rule' AND f.key = m.field_key AND f.is_system = false
  AND NOT (f.settings_json ? 'group');

UPDATE story_entity_profile_fields f
SET settings_json = f.settings_json || jsonb_build_object('group', m.group_key),
    updated_at = now()
FROM (VALUES
  ('dramatic_question', 'core'), ('engine', 'core'), ('stakes', 'core'), ('state', 'core'),
  ('entry_point', 'development'), ('beats', 'development'), ('resolution_options', 'development'),
  ('related_entities', 'notes'), ('extras', 'notes')
) AS m(field_key, group_key)
WHERE f.kind_id = 'quest' AND f.key = m.field_key AND f.is_system = false
  AND NOT (f.settings_json ? 'group');

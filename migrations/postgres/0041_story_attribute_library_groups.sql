-- Глобальный справочник категорий атрибутов библиотеки: аналог проектного
-- story_profile_field_groups, но без project_id (библиотека глобальная). Категория шаблона
-- (settings_json.group шаблона) ссылается на key; при добавлении шаблона в проект категория
-- переносится в проектный справочник по label (проектный key свой).
CREATE TABLE IF NOT EXISTS story_attribute_library_groups (
  id text PRIMARY KEY,
  kind_id text NOT NULL REFERENCES story_entity_kinds(id),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  label text NOT NULL,
  sort_order integer NOT NULL DEFAULT 1000 CHECK (sort_order >= 0),
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind_id, key)
);
CREATE INDEX IF NOT EXISTS idx_story_attribute_library_groups_kind
  ON story_attribute_library_groups(kind_id, sort_order, key);

-- Сиды: 4 дефолтные character-категории (ровно те же key/label/порядок, что дефолт-сиды проектов)
-- как системные — их нельзя переименовать/удалить, консистентно с проектной моделью.
INSERT INTO story_attribute_library_groups (id, kind_id, key, label, sort_order, is_system)
VALUES
  ('salg_' || md5('character:appearance'), 'character', 'appearance', 'Облик', 10, true),
  ('salg_' || md5('character:inner'), 'character', 'inner', 'Внутренний мир', 20, true),
  ('salg_' || md5('character:social'), 'character', 'social', 'Связи и социальное', 30, true),
  ('salg_' || md5('character:notes'), 'character', 'notes', 'Заметки', 40, true)
ON CONFLICT (kind_id, key) DO NOTHING;

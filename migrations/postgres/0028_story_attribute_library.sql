CREATE TABLE IF NOT EXISTS story_attribute_library (
  id text PRIMARY KEY,
  kind_id text NOT NULL REFERENCES story_entity_kinds(id),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  field_type text NOT NULL
    CHECK (field_type IN ('short_text', 'tag_list', 'number', 'select')),
  value_format text NOT NULL
    CHECK (value_format IN (
      'free_text',
      'sd_visual_tags',
      'compact_tags',
      'range',
      'number',
      'enum_one',
      'enum_many'
    )),
  gender_scope text NOT NULL DEFAULT 'all'
    CHECK (gender_scope IN ('all', 'male', 'female')),
  default_visibility text NOT NULL DEFAULT 'public'
    CHECK (default_visibility IN ('public', 'private')),
  include_in_context boolean NOT NULL DEFAULT true,
  is_required boolean NOT NULL DEFAULT false,
  is_nsfw boolean NOT NULL DEFAULT false,
  prompt_hint text NOT NULL DEFAULT '',
  settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order integer NOT NULL DEFAULT 1000 CHECK (sort_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind_id, key)
);

CREATE INDEX IF NOT EXISTS idx_story_attribute_library_kind
ON story_attribute_library(kind_id, is_nsfw, sort_order, key);

-- Built-in starter templates (run-once via the migration tracker, so author edits/deletes stick).
INSERT INTO story_attribute_library (
  id, kind_id, key, label, description, field_type, value_format,
  gender_scope, default_visibility, include_in_context, is_required,
  is_nsfw, prompt_hint, settings_json, sort_order
)
VALUES
  (
    'lib_char_appearance', 'character', 'appearance', 'Внешность',
    'Видимые постоянные признаки тела и лица без возраста.',
    'tag_list', 'sd_visual_tags', 'all', 'public', true, false, false,
    'Пиши SD-подобные визуальные теги: лицо, фигура, волосы, глаза, кожа, шрамы, особые приметы. Не пиши возраст, характер, настроение и оценочные слова.',
    '{"separator": "; "}'::jsonb, 100
  ),
  (
    'lib_char_clothing', 'character', 'clothing', 'Одежда',
    'Типичный гардероб и узнаваемые детали образа.',
    'tag_list', 'sd_visual_tags', 'all', 'public', true, false, false,
    'Пиши SD-подобные теги: предметы одежды, цвета, ткань, посадка, аксессуары, износ. Не описывай эмоции или роль в сюжете.',
    '{"separator": "; "}'::jsonb, 110
  ),
  (
    'lib_char_personality', 'character', 'personality', 'Характер',
    'Устойчивые черты характера компактными тегами.',
    'tag_list', 'compact_tags', 'all', 'public', true, false, false,
    'Короткие устойчивые черты через точку с запятой.',
    '{"separator": "; "}'::jsonb, 120
  ),
  (
    'lib_char_manners', 'character', 'manners', 'Манеры',
    'Речь, мимика, жесты и привычки со стороны.',
    'tag_list', 'compact_tags', 'all', 'public', true, false, false,
    'Коротко фиксируй наблюдаемое поведение, речевые привычки и жесты.',
    '{"separator": "; "}'::jsonb, 130
  ),
  (
    'lib_char_role', 'character', 'role', 'Роль',
    'Роль персонажа в сюжете и отношениях.',
    'tag_list', 'compact_tags', 'all', 'public', true, false, false,
    'Фиксируй функцию персонажа в истории, не пересказывая всю биографию.',
    '{"separator": "; "}'::jsonb, 140
  ),
  (
    'lib_char_goals', 'character', 'goals', 'Цели',
    'Главные желания и задачи персонажа.',
    'tag_list', 'compact_tags', 'all', 'private', true, false, false,
    'Короткие цели через точку с запятой.',
    '{"separator": "; "}'::jsonb, 150
  ),
  (
    'lib_char_fears', 'character', 'fears', 'Страхи',
    'Уязвимости и то, чего персонаж избегает.',
    'tag_list', 'compact_tags', 'all', 'private', true, false, false,
    'Короткие страхи или уязвимости через точку с запятой.',
    '{"separator": "; "}'::jsonb, 160
  ),
  (
    'lib_char_relations_summary', 'character', 'relations_summary', 'Связи',
    'Краткая сводка по ключевым отношениям.',
    'tag_list', 'compact_tags', 'all', 'public', true, false, false,
    'С кем близок, с кем конфликтует, какие отношения важны для сцен.',
    '{"separator": "; "}'::jsonb, 170
  ),
  (
    'lib_char_extras', 'character', 'extras', 'Заметки',
    'Свободные нюансы, которые не помещаются в теги.',
    'short_text', 'free_text', 'all', 'public', true, false, false,
    'Используй сдержанно: только важные нюансы, которых нет в других полях.',
    '{}'::jsonb, 180
  ),
  (
    'lib_char_intimate_body', 'character', 'intimate_body', 'Интимная анатомия (18+)',
    'Интимные телесные признаки. Только для взрослых проектов.',
    'tag_list', 'sd_visual_tags', 'all', 'private', true, false, true,
    'Нейтральные анатомические теги для взрослых сцен. Без оценок и действий.',
    '{"separator": "; "}'::jsonb, 300
  ),
  (
    'lib_char_intimate_preferences', 'character', 'intimate_preferences', 'Интимные предпочтения (18+)',
    'Предпочтения и границы в интимных сценах. Только для взрослых проектов.',
    'tag_list', 'compact_tags', 'all', 'private', true, false, true,
    'Короткие теги предпочтений и границ через точку с запятой. Уважай согласие и границы.',
    '{"separator": "; "}'::jsonb, 310
  )
ON CONFLICT (id) DO NOTHING;

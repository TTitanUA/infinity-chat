-- Новое стоящее поле профиля персонажа «Границы» (attributes.boundaries): существующие
-- interactive-story проекты получают его так же, как projects-service.createStory сидит новым
-- проектам (packages/server/src/story/story-profile-field-seeds-character.ts). Без бэкфилла
-- старые проекты не увидели бы поле: сиды применяются только при создании проекта/выборе шаблона.
-- Мотив: оркестрационная карточка персонажа-агента снята; стоящие границы/табу переезжают в
-- обычный атрибут (по образцу «Цели»), а per-scene границы живут на акторе сцены.

INSERT INTO story_entity_profile_fields (
  id, project_id, kind_id, key, label, description, field_type, value_format, storage_path,
  is_system, is_enabled, is_required, include_in_context, gender_scope, default_visibility,
  sort_order, prompt_hint, settings_json, created_at, updated_at
)
SELECT
  'pf_' || md5(p.id || ':character:boundaries'),
  p.id, 'character', 'boundaries', 'Границы',
  'Табу и красные линии — чего персонаж не станет делать.',
  'tag_list', 'compact_tags', 'attributes.boundaries',
  false, true, false, true, 'all', 'private',
  155, 'Короткие табу через точку с запятой.',
  '{"separator": "; ", "group": "inner"}'::jsonb, now(), now()
FROM projects p
WHERE p.type = 'interactive-story'
ON CONFLICT (project_id, kind_id, key) DO NOTHING;

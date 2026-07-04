-- Флаг системной категории: дефолтные сидовые группы защищены от переименования/удаления
-- (пересортировка разрешена всем — порядок это свойство списка, не категории).
ALTER TABLE story_profile_field_groups
  ADD COLUMN IF NOT EXISTS is_system boolean NOT NULL DEFAULT false;

UPDATE story_profile_field_groups SET is_system = true
WHERE (kind_id, key) IN (
  ('character','appearance'),('character','inner'),('character','social'),('character','notes'),
  ('location','appearance'),('location','structure'),('location','life'),('location','notes'),
  ('faction','essence'),('faction','people'),('faction','dynamics'),('faction','notes'),
  ('rule','core'),('rule','bounds'),('rule','notes'),
  ('quest','core'),('quest','development'),('quest','notes')
);

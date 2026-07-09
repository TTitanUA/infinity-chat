-- История атрибута (Fix 10-real Шаг 2): append-on-change снапшот значения durable-атрибута сущности
-- в точке, где сцена его изменила, со штампом ординала хребта времени. Текущее авторитетное значение
-- живёт в story_entities.attributes_json; эта таблица хранит цепочку прошлых значений по хронологии.
-- Зеркалит story_relation_history, но ключ снимка — (entity_id, attribute_key). entity_id каскадит
-- с удалением сущности/проекта; источник-сессия — провенанс для отката сцены (revertScene чистит по
-- source_scene_key).
CREATE TABLE IF NOT EXISTS story_attribute_history (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  entity_id text NOT NULL REFERENCES story_entities(id) ON DELETE CASCADE,
  attribute_key text NOT NULL,
  story_time_ordinal integer NOT NULL,
  source_session_id text NOT NULL,
  source_scene_key text NOT NULL,
  op text NOT NULL CHECK (op IN ('create', 'update')),
  value text NOT NULL,
  visibility text NOT NULL CHECK (visibility IN ('public', 'private')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (source_session_id, project_id)
    REFERENCES sessions(id, project_id)
    ON DELETE CASCADE
);

-- Чтение истории атрибутов сущности в хронологическом порядке хребта.
CREATE INDEX IF NOT EXISTS story_attribute_history_entity_idx
  ON story_attribute_history(project_id, entity_id, attribute_key, story_time_ordinal ASC, created_at ASC);

-- revertScene чистит историю сцены по ключу сцены.
CREATE INDEX IF NOT EXISTS story_attribute_history_scene_idx
  ON story_attribute_history(project_id, source_scene_key);

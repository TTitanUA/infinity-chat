-- История связи (Ф2b): append-on-change снапшот состояния связи в точке, где сцена её изменила,
-- со штампом ординала хребта времени (Ф0). Текущее авторитетное значение живёт в story_relations;
-- эта таблица хранит цепочку прошлых состояний по хронологии — основа салиентности и показа истории
-- (вместо клееного блоба). relation_id каскадит с удалением связи/проекта; источник-сессия — провенанс
-- для отката сцены (revertScene чистит историю по source_scene_key).
CREATE TABLE IF NOT EXISTS story_relation_history (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  relation_id text NOT NULL REFERENCES story_relations(id) ON DELETE CASCADE,
  story_time_ordinal integer NOT NULL,
  source_session_id text NOT NULL,
  source_scene_key text NOT NULL,
  op text NOT NULL CHECK (op IN ('create', 'update')),
  relation_type text NOT NULL,
  reach_json jsonb NOT NULL,
  summary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (source_session_id, project_id)
    REFERENCES sessions(id, project_id)
    ON DELETE CASCADE
);

-- Чтение истории одной связи в хронологическом порядке хребта.
CREATE INDEX IF NOT EXISTS story_relation_history_relation_idx
  ON story_relation_history(project_id, relation_id, story_time_ordinal ASC, created_at ASC);

-- revertScene чистит историю сцены по ключу сцены.
CREATE INDEX IF NOT EXISTS story_relation_history_scene_idx
  ON story_relation_history(project_id, source_scene_key);

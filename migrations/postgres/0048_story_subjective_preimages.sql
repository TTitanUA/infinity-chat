-- Pre-image журнал durable-субъективки (откат перегенерации хода).
-- Durable-состояния (story_subjective_states) обновляются upsert-in-place: после «Применить» на
-- предложении хода прежнее значение терялось навсегда, и перегенерация читала уже мутированную
-- психику. Журнал сохраняет ПРЕЖНЕЕ состояние на момент применения, ключуясь ходом-источником
-- (assistant_message_id применённого предложения): выброс ветки хода проигрывает журнал назад
-- (восстановить прежнюю строку или удалить, если её не было) и удаляет записи журнала.
-- FK CASCADE по assistant_message_id намеренно: проигрывание идёт ДО удаления сообщений ветки
-- (см. discardStoryTurnBranchWriteback), а после удаления журнал выкинутой ветки больше не нужен.

CREATE TABLE IF NOT EXISTS story_subjective_preimages (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text NOT NULL,
  assistant_message_id text NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  -- Identity состояния (та же, что у story_subjective_states): по ней восстанавливаем/удаляем.
  holder_entity_id text NOT NULL REFERENCES story_entities(id) ON DELETE CASCADE,
  target_entity_id text REFERENCES story_entities(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (
    kind IN ('sentiment', 'belief', 'phantom', 'desiredImage', 'currentThought', 'drive')
  ),
  state_key text NOT NULL CHECK (btrim(state_key) <> ''),
  -- Полная прежняя строка состояния (restorable-поля). NULL — состояния до применения не было:
  -- откат = удалить строку по identity.
  previous_state_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (session_id, project_id)
    REFERENCES sessions(id, project_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS story_subjective_preimages_message_idx
  ON story_subjective_preimages(assistant_message_id);

CREATE INDEX IF NOT EXISTS story_subjective_preimages_session_idx
  ON story_subjective_preimages(session_id, created_at DESC);

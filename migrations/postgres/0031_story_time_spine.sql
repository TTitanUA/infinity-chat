-- Хребет времени истории (Ф0): проектный монотонный счётчик завершённых сцен + позиция сцены/события.
-- Структурный ординал (integer) — авторитетная хронология; свободнотекстовый story_events.story_time
-- остаётся как опциональная in-world метка («День 3, вечер»).

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS story_time_clock integer NOT NULL DEFAULT 0;

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS story_time_ordinal integer,
  ADD COLUMN IF NOT EXISTS story_time_label text;

ALTER TABLE story_events
  ADD COLUMN IF NOT EXISTS story_time_ordinal integer;

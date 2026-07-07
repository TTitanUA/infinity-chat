-- Снятие подсистемы карточки персонажа-агента: оркестрационные ручки (initiative/voice/boundaries)
-- переехали на актора сцены (per-scene), стоящие цели/границы — в атрибуты профиля персонажа.
-- Таблицы больше не нужны — жёсткий дроп без бэкфилла. Сначала runs (FK на agents), затем сама
-- таблица agents; после — валидационные функции (триггеры уходят вместе с таблицами).

DROP TABLE IF EXISTS story_character_agent_runs;
DROP TABLE IF EXISTS story_character_agents;

DROP FUNCTION IF EXISTS validate_story_character_agents_entity_scope();
DROP FUNCTION IF EXISTS validate_story_character_agent_runs_scope();

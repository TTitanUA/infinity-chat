-- Память Ф-M0 (reach для memory tier): нативный reach «кто это знает» на memory_items + memory_candidates,
-- по образцу связей (0032). reach_json = {"all":true,"holders":[]} — мирознаемое; иначе известно только holders.
-- Бэкфилл НЕ нужен: старые story-проекты вайпаются перед раскаткой (решение 2026-06-30) — стартуем с чистого
-- листа. Реальный reach новой памяти ставит write-side политика извлечения (дефолт = воспринявшие present-set
-- хода-источника); дефолт колонки — лишь схемный safety-net.

ALTER TABLE memory_items
  ADD COLUMN IF NOT EXISTS reach_json jsonb NOT NULL DEFAULT '{"all": true, "holders": []}'::jsonb;

ALTER TABLE memory_candidates
  ADD COLUMN IF NOT EXISTS reach_json jsonb NOT NULL DEFAULT '{"all": true, "holders": []}'::jsonb;

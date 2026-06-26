-- Связи Ф2: односторонние от лица holder (source) + нативный reach вместо enum visibility, дроп strength.
-- reach_json = модель знания: {"all":true,"holders":[]} — мирознаемое; иначе известно только holders.
-- Перенос: старый visibility='private' → приватный reach, иначе мирознаемый. strength выпиливается.

ALTER TABLE story_relations
  ADD COLUMN IF NOT EXISTS reach_json jsonb NOT NULL DEFAULT '{"all": true, "holders": []}'::jsonb;

UPDATE story_relations
  SET reach_json = CASE
    WHEN visibility = 'private' THEN '{"all": false, "holders": []}'::jsonb
    ELSE '{"all": true, "holders": []}'::jsonb
  END;

ALTER TABLE story_relations DROP COLUMN IF EXISTS visibility;
ALTER TABLE story_relations DROP COLUMN IF EXISTS strength;

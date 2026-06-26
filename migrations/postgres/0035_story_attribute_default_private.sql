-- Privacy-by-default (Ф7): дефолт видимости атрибутов персонажа переезжает с public на private.
-- Наблюдаемые «снаружи» поля (имя/возраст/пол/внешность/одежда/манеры/роль/связи) остаются
-- публичными — иначе NPC ослепнут на чужие профили в сцене (см. story-runtime-profile-context:
-- cross-NPC контекст отдаёт только public-атрибуты present).
-- Всё прочее на персонаже (характер, заметки, цели, страхи, авторские кастомные поля) становится
-- приватным: секрет, пока автор/раскрытие не откроет. Мир-факты локаций/групп/канона НЕ трогаем —
-- они вне модели «кто-что-знает-о-ком»; единственное исключение — секреты места.
-- Это бэкфилл по существующим проектам; новые проекты получают те же дефолты из сидов
-- (story-profile-field-seeds-*), а новые кастомные поля — из create-схемы (тоже private).

-- 1) Всё на персонаже, кроме наблюдаемого, — в private (характер/заметки/цели/страхи/кастомные).
UPDATE story_entity_profile_fields
   SET default_visibility = 'private'
 WHERE kind_id = 'character'
   AND key NOT IN (
     'label', 'name', 'age', 'gender', 'appearance', 'clothing', 'manners', 'role', 'relations_summary'
   );

-- 2) Наблюдаемые «снаружи» поля персонажа — гарантированно public (идемпотентно).
UPDATE story_entity_profile_fields
   SET default_visibility = 'public'
 WHERE kind_id = 'character'
   AND key IN (
     'name', 'age', 'gender', 'appearance', 'clothing', 'manners', 'role', 'relations_summary'
   );

-- 3) Секреты локации — это секрет: в private (единственное не-character исключение).
UPDATE story_entity_profile_fields
   SET default_visibility = 'private'
 WHERE kind_id = 'location' AND key = 'secrets';

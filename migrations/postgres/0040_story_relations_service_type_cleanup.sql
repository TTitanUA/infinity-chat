-- Чистка последствий бага экстракции связей: локальная модель писала вид дельты
-- (new/refinement/evolution/duplicate/conflict) в relation_type вместо содержательного типа
-- отношения. Такие связи бессмысленны в кодексе и ВРЕДНЫ в рантайме (текут в контекст сцены как
-- «Фенвик — evolution — Тобиас»). Архивируем (не удаляем — note у многих содержательный, автор
-- может пересоздать связь руками через вики).
UPDATE story_relations SET status = 'archived', updated_at = now()
WHERE status = 'active'
  AND lower(relation_type) IN ('new', 'refinement', 'evolution', 'duplicate', 'conflict');

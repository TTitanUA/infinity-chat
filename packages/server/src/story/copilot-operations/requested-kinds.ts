import { type StoryEntityKindId } from '@shared/story-codex';

/**
 * Разбор ЯВНО названного автором вида(ов) сущностей из его сообщения/инструкции («извлеки персонажей»
 * → character; «построй связи для локаций» → location). Общий для draft.extract (сужает извлечение
 * сущностей) и relations.extract (сужает извлечение связей до вида) — раньше логика жила только в
 * draft-extract, и relations.extract игнорировал «для персонажей», подтягивая связи любых видов.
 */

// Все виды кодекса, распознаваемые по ключевому слову (решение автора 2026-07-05 — «все 8 видов»;
// species/magic-system извлекаются, хотя своей вики-страницы не имеют).
export const STORY_ALL_KIND_IDS: readonly StoryEntityKindId[] = [
  'character',
  'location',
  'faction',
  'item',
  'quest',
  'rule',
  'species',
  'magic-system',
];

// Стволы слов, которыми автор сужает операцию до конкретных видов. Для 4 базовых видов — широкие
// (частый запрос); для «по запросу»-видов (канон/линии/виды/магсистемы) — узкие, чтобы не поднимать
// их случайно. На слово в промпте локальная модель полагаться не даёт — вызывающая сторона делает
// ещё и детерминированный пост-фильтр по kindId.
export const STORY_KIND_MATCH_KEYWORDS: Record<StoryEntityKindId, RegExp> = {
  character: /персонаж|геро|действующ|протагонист|антагонист|character/u,
  location: /локац|город|планет|деревн|замок|остров|локейшн|location/u,
  faction: /фракц|групп|гильди|орден|культ|организац|клан|faction/u,
  item: /предмет|артефакт|вещ[ьи]|item/u,
  quest: /сюжетн|сюжетную|сюжетных|квест|storyline|quest/u,
  rule: /канон|\bлор\b|мироустройств|world.?rule|rule/u,
  species: /рас[аыу]|расо|вид[а-я]*\s+сущест|species/u,
  'magic-system': /магическ\w*\s*систем|систем\w*\s*маги|magic.?system/u,
};

// Виды, ЯВНО названные в тексте (пустой массив, если ни один не назван). Вызывающая сторона решает,
// что делать при пустом результате (draft.extract → набор по умолчанию; relations.extract → без фильтра).
export function matchRequestedStoryKinds(instruction: string): StoryEntityKindId[] {
  const normalized = instruction.toLocaleLowerCase('ru');

  return STORY_ALL_KIND_IDS.filter((kindId) => STORY_KIND_MATCH_KEYWORDS[kindId].test(normalized));
}

import type { StoryAttributeVisibility, StoryEntityVisibility } from './story-codex';

/**
 * Охват знания (reach) факта в живой модели знания: КТО в мире его знает. Базовый примитив трёхтирной
 * модели правда/канон/фантом (план `00plans/story-knowledge-model-redesign-plan.md`):
 * - `all = true` — мирознаемое (это и есть КАНОН: срез правды с reach=все);
 * - иначе факт известен только перечисленным `holders` (+ субъекту факта о себе и всеведущему
 *   нарратору — но это решает потребитель/резолвер, не сам reach).
 *
 * Текущие легаси-видимости (атрибут public/private, сущность private/assistant-visible/user-visible)
 * проецируются на reach мапперами ниже; нативный reach со множеством holders появится, когда хранилище
 * начнёт его нести (фазы Ф2 связи / Ф5 фантом).
 */
export type StoryReach = {
  readonly all: boolean;
  readonly holders: readonly string[];
};

/** Мирознаемое (канон): знают все. */
export function reachWorldKnown(): StoryReach {
  return { all: true, holders: [] };
}

/** Приватное: по умолчанию знает только субъект факта (и всеведущий нарратор) — это решает резолвер. */
export function reachPrivate(): StoryReach {
  return { all: false, holders: [] };
}

/** Известно конкретным holder'ам (узнали по сюжету / автор раскрыл). Дедуп, пустые id отброшены. */
export function reachSharedWith(holderEntityIds: Iterable<string>): StoryReach {
  const holders = [...new Set([...holderEntityIds].filter((id) => id.length > 0))];

  return { all: false, holders };
}

/** Расширить охват: добавить holder'ов (узнал по ходу/рефлексии). Мирознаемое не сужается. */
export function reachGrantTo(reach: StoryReach, holderEntityIds: Iterable<string>): StoryReach {
  if (reach.all) {
    return reach;
  }

  return reachSharedWith([...reach.holders, ...holderEntityIds]);
}

/**
 * Знает ли персонаж факт ПО ОХВАТУ. Не учитывает «свой факт» и «всеведущий нарратор» — это надстройка
 * резолвера (`canViewerSeeFact`), чтобы reach оставался чистой моделью распространения знания.
 */
export function reachVisibleTo(reach: StoryReach, viewerEntityId: string): boolean {
  return reach.all || reach.holders.includes(viewerEntityId);
}

/** Легаси-видимость атрибута → reach: public = мирознаемое, private = приватное. */
export function reachFromAttributeVisibility(visibility: StoryAttributeVisibility): StoryReach {
  return visibility === 'private' ? reachPrivate() : reachWorldKnown();
}

/** Легаси-видимость сущности/связи → reach: private = приватное, остальное = мирознаемое. */
export function reachFromEntityVisibility(visibility: StoryEntityVisibility): StoryReach {
  return visibility === 'private' ? reachPrivate() : reachWorldKnown();
}

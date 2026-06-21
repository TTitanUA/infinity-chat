import type { StoryCandidateSource } from './story-candidate-pool';
import { isStoryThemeEntityKindId } from './story-runtime-context';

/**
 * Связи как кандидаты ретрива (живая модель мира, Ф3).
 *
 * Семантика (решение 4): `story_relations` — **объективный/нейтральный слой** связи (тип, сила-база,
 * объективная сводка). Перспектива сторон НЕ хранится на связи — это субъектив L2 (holder→target,
 * через sentiment/belief), который инъектится отдельным `subjectiveContextBlock` per holder.
 * `relation.strength` — объективная авторская база (другая ось, чем живое sentiment).
 * Видимость связи гейтит объективный слой: private-связи в рантайм-пул не попадают (фильтр — в
 * prepare, по образцу `isProviderVisibleRelation`).
 *
 * Firewall (Ф3.2/3.3): каждый objective-кандидат **субъект-скоупится** на сторону-холдера
 * (`subjectEntityId`). Так холдер в своём пуле видит объективный слой именно СВОИХ связей; связи,
 * где он не сторона, в его пул не текут, а чужая перспектива (L2) не течёт никогда — она не на
 * связи. Нарратор/писатель всеведущ: relation-блок ему даёт `buildStoryCanonContext` (обе стороны),
 * а реранк полного пула — без субъект-фильтра.
 *
 * Миграция односторонних (Ф3.4): историческая запись `source→target` = объективный слой; былая
 * «перспектива source» теперь живёт в L2. Перспектива target пуста до заполнения сюжетом — данные
 * не ломаются, объективный слой читается симметрично обеими сторонами.
 */

export type StoryObjectiveRelation = {
  readonly id: string;
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
  readonly relationType: string;
  readonly strength: number;
  readonly summary?: string | null;
};

/**
 * Связи, обе стороны которых — НЕ тематические сущности (kind=rule/quest). Тематические сущности
 * кодекса — это утверждения о сюжете, а не акторы; связь с ними («Жанр истории → Лес», «правило →
 * персонаж») — «бред» и не должна течь в пул кандидатов / память писателя. См.
 * [[story-codex-rule-quest-leak]]. `kindIdOf` — резолвер kind по entityId (из refs/entityMap);
 * неизвестный id трактуем как не-тематический (back-compat: не роняем легитимные связи).
 */
export function selectStoryNonThemeRelationRows<
  T extends { readonly source_entity_id: string; readonly target_entity_id: string },
>(rows: readonly T[], kindIdOf: (entityId: string) => string | undefined): T[] {
  return rows.filter(
    (row) =>
      !isStoryThemeEntityKindId(kindIdOf(row.source_entity_id) ?? '') &&
      !isStoryThemeEntityKindId(kindIdOf(row.target_entity_id) ?? ''),
  );
}

export function buildStoryRelationCandidates(input: {
  readonly relations: readonly StoryObjectiveRelation[];
  readonly holderEntityIds: readonly string[];
  readonly labelOf: (entityId: string) => string;
}): StoryCandidateSource[] {
  const holders = new Set(input.holderEntityIds);
  const out: StoryCandidateSource[] = [];

  for (const relation of input.relations) {
    const text = formatStoryRelationObjectiveText(relation, input.labelOf);

    if (text.length === 0) {
      continue;
    }

    // Одна объективная строка на связь, продублированная под каждую сторону-холдера: так в пуле
    // каждого активного НПС оседает объективный слой именно ЕГО связей (через subjectEntityId).
    for (const holderEntityId of relationParties(relation)) {
      if (!holders.has(holderEntityId)) {
        continue;
      }

      out.push({
        id: `${relation.id}@${holderEntityId}`,
        text,
        subjectEntityId: holderEntityId,
      });
    }
  }

  return out;
}

export function formatStoryRelationObjectiveText(
  relation: StoryObjectiveRelation,
  labelOf: (entityId: string) => string,
): string {
  const relationType = normalizeInline(relation.relationType);

  if (relationType.length === 0) {
    return '';
  }

  // Сырая авторская сила-база (0..100) — шум для отыгрывающей модели и дублирует то, что несёт тип/
  // сводка (аудит #C: «связи со strength-числами»). `relation.strength` остаётся осью ранжирования,
  // но в текст кандидата не печатается — модель видит тип отношения и объективную сводку.
  const head = `${labelOf(relation.sourceEntityId)} → ${labelOf(
    relation.targetEntityId,
  )}: ${relationType}`;
  const summary = normalizeInline(relation.summary ?? '');

  return summary.length === 0 ? head : `${head} — ${summary}`;
}

function relationParties(relation: StoryObjectiveRelation): string[] {
  return relation.sourceEntityId === relation.targetEntityId
    ? [relation.sourceEntityId]
    : [relation.sourceEntityId, relation.targetEntityId];
}

function normalizeInline(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}

import type { StoryReach } from '@shared/story-knowledge-reach';
import type { StoryCandidateSource } from './story-candidate-pool';
import { isStoryThemeEntityKindId } from './story-runtime-context';

/**
 * Связи как кандидаты ретрива (живая модель мира, Ф3).
 *
 * Семантика (решение 4): `story_relations` — **объективный/нейтральный слой** связи (тип,
 * объективная сводка). Перспектива сторон НЕ хранится на связи — это субъектив L2 (holder→target,
 * через sentiment/belief), который инъектится отдельным `subjectiveContextBlock` per holder.
 * (Числовой `strength` выпилен в Ф2/миграции 0032: салиентность выводится из истории, а не из веса.)
 *
 * Видимость задаёт МОДЕЛЬ ЗНАНИЯ кандидата (решение пользователя «все связи кодекса»):
 * - **не-приватная** (assistant/user-visible) связь — общее канон-знание мира: один общий кандидат
 *   БЕЗ `subjectEntityId`, виден всем НПС сцены и писателю. Так НПС знает не только свои связи, но и
 *   факты о других (напр. «у Артёма есть сестра Алина»), хотя сам в этой связи не сторона. Реранк
 *   per-NPC отбирает релевантное под агенду каждого, поэтому индивидуальность не плывёт.
 * - **приватная** (private) связь — секрет: кандидат скоупится на свою present-сторону-холдера
 *   (`subjectEntityId`) И помечается `secret` → доходит ТОЛЬКО до этого холдера (напр. Макс — про
 *   свою тайную влюблённость) и НЕ течёт всеведущему писателю в видимую прозу
 *   (`selectStoryCandidatesForNarrator`). Если у приватной связи нет present-стороны-холдера —
 *   кандидат не порождается (секрет некому отдать).
 *
 * Нарратор/писатель всеведущ: основной relation-блок ему даёт `buildStoryCanonContext` (обе стороны,
 * private отфильтрован), а реранк нескоупленного пула — без субъект-фильтра, но с вырезкой `secret`.
 *
 * Миграция односторонних (Ф3.4): историческая запись `source→target` = объективный слой; былая
 * «перспектива source» теперь живёт в L2. Перспектива target пуста до заполнения сюжетом — данные
 * не ломаются, объективный слой читается симметрично обеими сторонами.
 */

export type StoryObjectiveRelation = {
  readonly id: string;
  // source = holder: связь односторонняя, от лица holder'а (Ф2).
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
  readonly relationType: string;
  readonly summary?: string | null;
  // Модель знания связи (Ф2): all=true → мирознаемая (общий кандидат всем); иначе секрет своему holder'у.
  readonly reach: StoryReach;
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

    // Видимость связи через единый reach-примитив (Ф1): не-мирознаемый reach = секрет.
    if (!relation.reach.all) {
      // Приватная связь — секрет: одна строка на связь, скоупленная на её ХОЛДЕРОВ (subjectEntityId),
      // помеченная secret. Холдер связи = её `source` (модель «source = holder, связь односторонняя от
      // его лица», см. выше) ПЛЮС явные `reach.holders` (кому раскрыли по сюжету). НЕ `target`: цель
      // секретной связи («Ольга тайно подозревает Эльзу») не должна видеть секрет О СЕБЕ — раньше сюда
      // шли ОБЕ стороны (source+target), и цель узнавала секрет о себе с 1-го хода. Так секрет оседает
      // в пуле только своих носителей и не течёт ни цели, ни писателю. Нет present-холдера — пропуск.
      for (const holderEntityId of new Set([
        relation.sourceEntityId,
        ...relation.reach.holders,
      ])) {
        if (!holders.has(holderEntityId)) {
          continue;
        }

        out.push({
          id: `${relation.id}@${holderEntityId}`,
          text,
          subjectEntityId: holderEntityId,
          secret: true,
        });
      }

      continue;
    }

    // Не-приватная связь — общее канон-знание: один общий кандидат без subjectEntityId, виден всем
    // НПС сцены и писателю (модель «все связи кодекса»; реранк отбирает релевантные под запрос).
    out.push({ id: relation.id, text });
  }

  return out;
}

/**
 * Объективные связи как **гарантированный факт** для промпта НПС (фикс «персонаж плавает в родстве»).
 *
 * Связи попадают и в пул кандидатов, но там их может вытеснить реранк из top-k — и НПС теряет тип
 * родства (зовёт тётю мамой). Здесь — отдельный канал: НЕ-приватные (общее канон-знание) связи,
 * касающиеся хоть одной сцен-сущности, отдаём строкой-фактом вне рерайта. Приватные (секреты)
 * сюда НЕ попадают — они и так скоупятся секретом своему холдеру в пуле. Дедуп по тексту, кап 16.
 */
export function buildStorySceneRelationFacts(input: {
  readonly relations: readonly StoryObjectiveRelation[];
  readonly sceneEntityIds: ReadonlySet<string>;
  readonly labelOf: (entityId: string) => string;
}): string[] {
  const facts: string[] = [];
  const seen = new Set<string>();

  for (const relation of input.relations) {
    // Гарантированным фактом всем НПС идут только мирознаемые связи (Ф1: reach.all). Секреты — нет.
    if (!relation.reach.all) {
      continue;
    }

    if (
      !input.sceneEntityIds.has(relation.sourceEntityId) &&
      !input.sceneEntityIds.has(relation.targetEntityId)
    ) {
      continue;
    }

    const text = formatStoryRelationObjectiveText(relation, input.labelOf);

    if (text.length === 0 || seen.has(text)) {
      continue;
    }

    seen.add(text);
    facts.push(text);

    if (facts.length >= 16) {
      break;
    }
  }

  return facts;
}

/**
 * Per-NPC срез гарантированных связей-фактов (фикс «факты не про персонажа», № 9): вместо одного
 * сцен-широкого списка на всех НПС каждый зритель получает ТОЛЬКО связи персонаж↔персонаж, где он
 * сам — сторона. Reach не трогаем (это публичные reach.all факты), режем ШУМ: НПС-А больше не видит
 * родство Б↔В, в котором не участвует. Подаётся в промпт того же канала (вне рерайта). Кап/дедуп —
 * внутри `buildStorySceneRelationFacts`.
 */
export function buildStoryRelationFactsByEntityId(input: {
  readonly relations: readonly StoryObjectiveRelation[];
  readonly viewerEntityIds: readonly string[];
  readonly sceneEntityIds: ReadonlySet<string>;
  readonly labelOf: (entityId: string) => string;
  readonly isCharacter: (entityId: string) => boolean;
}): Map<string, string[]> {
  const characterRelations = input.relations.filter(
    (relation) =>
      input.isCharacter(relation.sourceEntityId) && input.isCharacter(relation.targetEntityId),
  );

  return new Map(
    input.viewerEntityIds.map((viewerEntityId) => [
      viewerEntityId,
      buildStorySceneRelationFacts({
        relations: characterRelations.filter(
          (relation) =>
            relation.sourceEntityId === viewerEntityId ||
            relation.targetEntityId === viewerEntityId,
        ),
        sceneEntityIds: input.sceneEntityIds,
        labelOf: input.labelOf,
      }),
    ]),
  );
}

export function formatStoryRelationObjectiveText(
  relation: StoryObjectiveRelation,
  labelOf: (entityId: string) => string,
): string {
  const relationType = normalizeInline(relation.relationType);

  if (relationType.length === 0) {
    return '';
  }

  // Модель видит тип отношения и объективную сводку. Числовой вес-база (strength) выпилен в Ф2 как
  // шум для отыгрывающей модели (дублировал тип/сводку, аудит #C) — салиентность теперь из истории.
  const head = `${labelOf(relation.sourceEntityId)} → ${labelOf(
    relation.targetEntityId,
  )}: ${relationType}`;
  const summary = normalizeInline(relation.summary ?? '');

  return summary.length === 0 ? head : `${head} — ${summary}`;
}

function normalizeInline(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}

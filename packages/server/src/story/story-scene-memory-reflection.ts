import { decodeJson } from '@main/db/json';
import type { MemoryItemRow } from '@main/db/schema';
import type {
  StoryCompletionMemoryPromotion,
  StoryCompletionMemoryReflection,
  StoryCompletionMemorySubject,
} from '@shared/story-completion';

type ExistingMemoryMatch = {
  readonly item: MemoryItemRow;
  readonly subject: StoryCompletionMemorySubject;
  readonly similarity: number;
  readonly sharedRoots: readonly string[];
  readonly sharedCueRoots: readonly string[];
  readonly sharedTopicRoots: readonly string[];
};

type MemoryPromotionGroup = {
  readonly candidates: readonly StoryCompletionMemoryPromotion[];
  readonly primary: StoryCompletionMemoryPromotion;
};

const duplicateSimilarityThreshold = 0.86;
// Ф2a (00plans/story-h-gripes-plan.md, H-B, п.3): было 0.45 и требовало лишь 1 общий topic-корень —
// теперь порог обслуживает ветку «2 topic-корня + умеренная похожесть» hasStrongRelatedEvidence
// (см. ниже), поэтому floor можно снизить: два независимых topic-корня — уже сильный сигнал сам по
// себе, 0.30 лишь отсекает пары, где эти 2 корня тонут в море несвязанных слов.
const relatedTopicSimilarityThreshold = 0.3;
const topicMaxLength = 80;

const stopWords = new Set([
  'а',
  'без',
  'более',
  'бы',
  'был',
  'была',
  'были',
  'было',
  'в',
  'во',
  'все',
  'для',
  'до',
  'его',
  'ее',
  'если',
  'есть',
  'и',
  'из',
  'или',
  'к',
  'как',
  'ко',
  'на',
  'над',
  'не',
  'но',
  'о',
  'об',
  'она',
  'они',
  'он',
  'от',
  'по',
  'под',
  'после',
  'при',
  'с',
  'со',
  'у',
  'что',
  'это',
]);

// Ф2a (00plans/story-h-gripes-plan.md, H-B, п.1): «план» раньше жил ОДНОВРЕМЕННО здесь и в
// genericTopicRoots ниже — двойная роль. Как cue-корень он был слишком общим (встречается почти в
// любом тексте о намерениях: «план поездки», «бизнес-план», «план фотосъёмки» — РАЗНЫЕ планы), из-за
// чего contentHasEvolutionCue дешёво срабатывал на обеих сторонах пары и открывал дорогу
// shouldGroupPromotions/isEvolution даже без реального смыслового пересечения (аудит прогона 2:
// «проявка фотоплёнки» склеилась с «шторм/карты» через общее слово «план»). Оставлен только в
// genericTopicRoots — как топик-корень «план» и раньше не считался специфичным, эта роль ему
// подходит: сам факт упоминания планирования — не повод группировать/сливать.
const evolutionCueRoots = new Set([
  'договор',
  'измен',
  'нач',
  'намер',
  'остан',
  'отказ',
  'перенес',
  'поед',
  'продолж',
  'реш',
  'состо',
  'стал',
  'стан',
  'теперь',
  'цель',
]);

const genericTopicRoots = new Set([
  'дел',
  'дела',
  'делать',
  'купил',
  'купит',
  'купить',
  'покуп',
  'план',
  'сдела',
]);

export function buildStorySceneMemoryReflections(input: {
  readonly existingMemory: readonly MemoryItemRow[];
  readonly memoryPromotions: readonly StoryCompletionMemoryPromotion[];
}): StoryCompletionMemoryReflection[] {
  const subjects = uniqueSubjects(input.memoryPromotions.map((promotion) => promotion.subject));
  const existingMemory = input.existingMemory
    .filter((item) => !isSupersededMemory(item))
    .map((item) => ({
      item,
      subject: inferExistingMemorySubject(item, subjects),
    }));

  const promotionGroups = consolidateMemoryPromotions(input.memoryPromotions);

  const reflections = promotionGroups.map((group) => {
    const promotion = group.primary;
    const sameSubjectMemory = existingMemory.filter(
      (existing) => storyMemorySubjectKey(existing.subject) === storyMemorySubjectKey(promotion.subject),
    );
    const matches = sameSubjectMemory.map((existing) =>
      buildExistingMemoryMatch(existing.item, existing.subject, promotion),
    );
    const bestDuplicate = matches.find(
      (match) => match.similarity >= duplicateSimilarityThreshold,
    );

    if (bestDuplicate !== undefined) {
      return buildReflection({
        action: 'reject',
        group,
        existing: bestDuplicate,
        relation: 'duplicate',
        resultContent: bestDuplicate.item.content,
      });
    }

    const bestRelated = findBestRelatedMemory(matches);

    if (bestRelated === null) {
      return buildReflection({
        action: 'create',
        group,
        existing: null,
        relation: 'new',
        resultContent: promotion.content,
      });
    }

    // Ф2a (H-B, п.3): было OR contentHasEvolutionCue(promotion.content) — проверяло cue-слово ТОЛЬКО
    // в новом кандидате, не в пересечении со старой памятью, поэтому «evolution» мог достаться паре,
    // где cue-слово вообще не встречалось в существующей записи. sharedCueRoots уже посчитан как
    // пересечение (buildExistingMemoryMatch) — этого достаточно и корректно само по себе.
    const isEvolution = bestRelated.sharedCueRoots.length > 0;

    return buildReflection({
      action: 'merge',
      group,
      existing: bestRelated,
      relation: isEvolution ? 'evolution' : 'refinement',
      resultContent: mergeMemoryContent(bestRelated.item.content, promotion.content),
    });
  });

  return dedupeStoryMemoryReflections(reflections);
}

// Ф3 (G-C): страховочный пост-проход поверх уже собранного списка рефлексий. Канонический
// storyMemorySubjectKey (выше) закрывает ПРИЧИНУ раскола («Анна и Борис…» vs «Борис с Анной…» больше
// не дают разные группы), но остаются кейсы, которые consolidateMemoryPromotions не ловит в принципе:
// один и тот же (почти) факт приходит от promotion'ов с ПЕРЕСЕКАЮЩИМИСЯ, но НЕ идентичными составами
// держателей (напр. «трио» целиком и его же подмножество «двое из трёх») — у них разный
// storyMemorySubjectKey, поэтому они никогда не встретятся в одной MemoryPromotionGroup. Паттерн —
// тот же, что и в dedupeCanonFactsAgainstEvents/buildForwardedMemoryReflections: сравнение уже
// построенного контента через areStoryTextsNearDuplicate на 0.86-пороге (занижать нельзя — иначе
// склеятся РАЗНЫЕ факты об одной группе). Порядок кандидатов детерминирован (приоритет → pinned → id),
// поэтому итог не зависит от порядка входных memoryPromotions.
function dedupeStoryMemoryReflections(
  reflections: readonly StoryCompletionMemoryReflection[],
): StoryCompletionMemoryReflection[] {
  const ordered = [...reflections].sort((left, right) => {
    const priorityDiff = right.result.priority - left.result.priority;

    if (priorityDiff !== 0) {
      return priorityDiff;
    }

    if (left.result.pinned !== right.result.pinned) {
      return left.result.pinned ? -1 : 1;
    }

    return left.id.localeCompare(right.id);
  });

  const survivors: StoryCompletionMemoryReflection[] = [];

  for (const candidate of ordered) {
    const duplicateIndex = survivors.findIndex(
      (survivor) =>
        storyMemoryReflectionHoldersOverlap(survivor.subject, candidate.subject) &&
        areStoryTextsNearDuplicate(survivor.result.content, candidate.result.content),
    );

    if (duplicateIndex === -1) {
      survivors.push(candidate);
      continue;
    }

    // Дубль не теряет провенанс молча: его candidatePromotionIds вливаются в выжившую, держатели —
    // UNION (нельзя сузить круг знающих слиянием), приоритет — max. Содержимое/тема/id остаются от
    // survivor'а (он первым победил сортировку по приоритету/pinned/id).
    survivors[duplicateIndex] = mergeDuplicateStoryMemoryReflection(
      survivors[duplicateIndex]!,
      candidate,
    );
  }

  return survivors;
}

function mergeDuplicateStoryMemoryReflection(
  survivor: StoryCompletionMemoryReflection,
  duplicate: StoryCompletionMemoryReflection,
): StoryCompletionMemoryReflection {
  const mergedMemberEntityIds = [
    ...new Set([
      ...(survivor.subject.memberEntityIds ?? []),
      ...(duplicate.subject.memberEntityIds ?? []),
    ]),
  ];
  const mergedCandidatePromotionIds = [
    ...new Set([...survivor.candidatePromotionIds, ...duplicate.candidatePromotionIds]),
  ];

  return {
    ...survivor,
    subject: { ...survivor.subject, memberEntityIds: mergedMemberEntityIds },
    candidatePromotionIds: mergedCandidatePromotionIds,
    result: {
      ...survivor.result,
      priority: Math.max(survivor.result.priority, duplicate.result.priority),
      pinned: survivor.result.pinned || duplicate.result.pinned,
    },
  };
}

// Держатели субъекта для сравнения дублей: world не несёт явных держателей (объективно мирознаемо),
// character без резолвнутых memberEntityIds падает на собственный entityId (тот же fallback, что и в
// reachFromStoryCompletionMemorySubject) — иначе вырожденный character-субъект никогда бы не пересёкся
// сам с собой.
function storyMemoryReflectionHolderIds(subject: StoryCompletionMemorySubject): readonly string[] {
  if (subject.kind === 'world') {
    return [];
  }

  const memberIds = (subject.memberEntityIds ?? []).filter((id) => id.trim().length > 0);

  if (memberIds.length > 0) {
    return memberIds;
  }

  if (subject.kind === 'character' && subject.entityId !== null && subject.entityId.trim().length > 0) {
    return [subject.entityId];
  }

  return [];
}

// Held-знание пересекается, если есть общий держатель, либо оба субъекта — world (мирознаемое не
// секрет, у него нет персональных держателей для пересечения по id). world против character/group
// НИКОГДА не пересекается сам по себе — иначе приватное состояние персонажа молча утекло бы в мировой
// факт с похожей формулировкой.
function storyMemoryReflectionHoldersOverlap(
  left: StoryCompletionMemorySubject,
  right: StoryCompletionMemorySubject,
): boolean {
  if (left.kind === 'world' && right.kind === 'world') {
    return true;
  }

  if (left.kind === 'world' || right.kind === 'world') {
    return false;
  }

  const leftIds = new Set(storyMemoryReflectionHolderIds(left));

  return storyMemoryReflectionHolderIds(right).some((id) => leftIds.has(id));
}

function buildReflection(input: {
  readonly action: StoryCompletionMemoryReflection['action'];
  readonly group: MemoryPromotionGroup;
  readonly existing: ExistingMemoryMatch | null;
  readonly relation: StoryCompletionMemoryReflection['relation'];
  readonly resultContent: string;
}): StoryCompletionMemoryReflection {
  const candidate = input.group.primary;
  const resultConfidence = candidate.confidence ?? input.existing?.item.confidence;
  const existingMemory =
    input.existing === null
      ? []
      : [
          {
            id: input.existing.item.id,
            content: input.existing.item.content,
            type: input.existing.item.type,
            subject: input.existing.subject,
            selectedForSupersede:
              input.action === 'merge' || input.action === 'replace' ? true : false,
          },
        ];

  return {
    id: buildStableReflectionId(
      candidate.subject,
      input.group.candidates.map((promotion) => promotion.id).sort((left, right) => left.localeCompare(right)),
      input.existing?.item.id ?? null,
      input.relation,
    ),
    subject: candidate.subject,
    topic: extractTopic(candidate.content, candidate.subject),
    relation: input.relation,
    action: input.action,
    existingMemory,
    candidatePromotionIds: input.group.candidates.map((promotion) => promotion.id),
    result: {
      content: input.resultContent,
      type: candidate.type,
      priority: Math.max(
        ...input.group.candidates.map((promotion) => promotion.priority),
        input.existing?.item.priority ?? 0,
      ),
      pinned:
        input.group.candidates.some((promotion) => promotion.pinned) ||
        input.existing?.item.pinned === true,
      ...(resultConfidence === undefined ? {} : { confidence: resultConfidence }),
    },
    decision: 'approved',
    // Ф2a (00plans/story-h-gripes-plan.md, H-B, п.4): было безусловно [] — ревьюер видел пустой
    // список для КАЖДОЙ merge/replace-рефлексии до первого ручного клика по галочке, хотя выбор уже
    // сделан выше (selectedForSupersede). Это только ПРЕВЬЮ для UI, произведённое от уже
    // вычисленного отбора — источником истины на исполнении остаётся applyMemoryReflectionStep
    // (story-scenes-service.ts), который пересчитывает список из АКТУАЛЬНОГО existingMemory после
    // возможной правки ревьюером.
    supersededMemoryItemIds: existingMemory
      .filter((memory) => memory.selectedForSupersede)
      .map((memory) => memory.id),
  };
}

function consolidateMemoryPromotions(
  promotions: readonly StoryCompletionMemoryPromotion[],
): readonly MemoryPromotionGroup[] {
  const groups: StoryCompletionMemoryPromotion[][] = [];

  for (const promotion of promotions) {
    const matchingGroup = groups.find((group) =>
      group.some((existingPromotion) => shouldGroupPromotions(existingPromotion, promotion)),
    );

    if (matchingGroup === undefined) {
      groups.push([promotion]);
      continue;
    }

    matchingGroup.push(promotion);
  }

  return groups.flatMap((candidates) => splitLossyPromotionGroup(candidates));
}

// Ф2a (00plans/story-h-gripes-plan.md, H-B, п.2): shouldGroupPromotions — мягкий лексический гейт
// (root-Jaccard/containment), а НЕ доказательство «это один и тот же кандидат». Раньше вся группа
// безусловно схлопывалась в primary — контент любого не-primary члена молча пропадал (аудит прогона
// 2: слияние двух РАЗНЫХ кандидатов потеряло «проявка фотоплёнки», приклеившись к «шторм/карты» и
// съевшись primary-wins'ом). Теперь контент теряется ТОЛЬКО когда кандидат попарно near-duplicate
// (0.86, тот же порог что и везде в этом файле) с primary — иначе он откалывается в свою отдельную
// группу/рефлексию. Рекурсия на remaining обрабатывает многосоставные группы (несколько
// не-near-dup кандидатов вокруг одного primary).
function splitLossyPromotionGroup(
  candidates: readonly StoryCompletionMemoryPromotion[],
): readonly MemoryPromotionGroup[] {
  const primary = findPrimaryPromotion(candidates);
  const nearDuplicateOfPrimary = candidates.filter(
    (candidate) =>
      candidate.id === primary.id || areStoryTextsNearDuplicate(primary.content, candidate.content),
  );
  const remaining = candidates.filter(
    (candidate) => !nearDuplicateOfPrimary.some((survivor) => survivor.id === candidate.id),
  );
  const mergedGroup: MemoryPromotionGroup = { candidates: nearDuplicateOfPrimary, primary };

  return remaining.length === 0
    ? [mergedGroup]
    : [mergedGroup, ...splitLossyPromotionGroup(remaining)];
}

function shouldGroupPromotions(
  left: StoryCompletionMemoryPromotion,
  right: StoryCompletionMemoryPromotion,
): boolean {
  if (storyMemorySubjectKey(left.subject) !== storyMemorySubjectKey(right.subject) || left.type !== right.type) {
    return false;
  }

  if (normalizeContentForSimilarity(left.content) === normalizeContentForSimilarity(right.content)) {
    return true;
  }

  const leftRoots = meaningfulRoots(left.content, left.subject);
  const rightRoots = meaningfulRoots(right.content, right.subject);
  const leftRootSet = new Set(leftRoots);
  const rightRootSet = new Set(rightRoots);
  const sharedRoots = [...leftRootSet].filter((root) => rightRootSet.has(root));
  const minRootCount = Math.min(leftRootSet.size, rightRootSet.size);

  if (minRootCount === 0) {
    return false;
  }

  const similarity = normalizedRootSimilarity(leftRoots, rightRoots);
  const containment = sharedRoots.length / minRootCount;
  const sharedCueRoots = sharedRoots.filter((root) => evolutionCueRoots.has(root));
  const sharedTopicRoots = sharedRoots.filter(
    (root) =>
      isSpecificTopicRoot(root) &&
      !isSharedNamedEntityRoot(root, left.content, right.content),
  );

  return (
    similarity >= 0.72 ||
    (sharedRoots.length >= 3 && containment >= 0.75) ||
    (sharedCueRoots.length > 0 && sharedRoots.length >= 3 && containment >= 0.6) ||
    // Ф2a (H-B, п.1): было cue-с-обеих-сторон + 1 общий topic-корень БЕЗ требования к containment —
    // самый слабый гейт из четырёх, виновник ложной склейки «фотоплёнка»+«шторм/карты» (аудит
    // прогона 2). containment>=0.6 требует, чтобы общие корни реально ДОМИНИРОВАЛИ в более коротком
    // из двух текстов, а не просто мелькали рядом с общей темой.
    (sharedCueRoots.length > 0 &&
      sharedTopicRoots.length > 0 &&
      containment >= 0.6 &&
      contentHasEvolutionCue(left.content) &&
      contentHasEvolutionCue(right.content))
  );
}

function isSharedNamedEntityRoot(root: string, leftContent: string, rightContent: string): boolean {
  return namedEntityRoots(leftContent).has(root) && namedEntityRoots(rightContent).has(root);
}

function namedEntityRoots(content: string): ReadonlySet<string> {
  const roots = new Set<string>();
  const pattern = /(^|[^\p{L}\p{N}_])(\p{Lu}[\p{L}\p{N}_-]*)/gu;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(content)) !== null) {
    const prefix = match[1] ?? '';
    const token = match[2] ?? '';

    if (prefix.length === 0) {
      continue;
    }

    roots.add(normalizeRoot(token));
  }

  return roots;
}

function findPrimaryPromotion(
  candidates: readonly StoryCompletionMemoryPromotion[],
): StoryCompletionMemoryPromotion {
  return [...candidates].sort((left, right) => {
    const priorityDiff = right.priority - left.priority;

    if (priorityDiff !== 0) {
      return priorityDiff;
    }

    if (left.pinned !== right.pinned) {
      return left.pinned ? -1 : 1;
    }

    const rootCountDiff =
      meaningfulRoots(right.content, right.subject).length -
      meaningfulRoots(left.content, left.subject).length;

    if (rootCountDiff !== 0) {
      return rootCountDiff;
    }

    const lengthDiff = right.content.length - left.content.length;

    if (lengthDiff !== 0) {
      return lengthDiff;
    }

    return left.id.localeCompare(right.id);
  })[0]!;
}

function buildExistingMemoryMatch(
  item: MemoryItemRow,
  subject: StoryCompletionMemorySubject,
  promotion: StoryCompletionMemoryPromotion,
): ExistingMemoryMatch {
  const existingRoots = meaningfulRoots(item.content, subject);
  const candidateRoots = meaningfulRoots(promotion.content, promotion.subject);
  const candidateRootSet = new Set(candidateRoots);
  const sharedRoots = [...new Set(existingRoots.filter((root) => candidateRootSet.has(root)))];
  const sharedCueRoots = sharedRoots.filter((root) => evolutionCueRoots.has(root));
  const sharedTopicRoots = sharedRoots.filter(
    (root) =>
      isSpecificTopicRoot(root) &&
      !isSharedNamedEntityRoot(root, item.content, promotion.content),
  );

  return {
    item,
    subject,
    similarity: normalizedRootSimilarity(existingRoots, candidateRoots),
    sharedRoots,
    sharedCueRoots,
    sharedTopicRoots,
  };
}

function findBestRelatedMemory(matches: readonly ExistingMemoryMatch[]): ExistingMemoryMatch | null {
  const related = matches.filter(hasStrongRelatedEvidence);

  if (related.length === 0) {
    return null;
  }

  return [...related].sort((left, right) => {
    const scoreDiff = matchScore(right) - matchScore(left);

    if (scoreDiff !== 0) {
      return scoreDiff;
    }

    return left.item.id.localeCompare(right.item.id);
  })[0]!;
}

function matchScore(match: ExistingMemoryMatch): number {
  return (
    match.similarity +
    match.sharedTopicRoots.length * 0.2 +
    match.sharedCueRoots.length * 0.15
  );
}

// Ф2a (00plans/story-h-gripes-plan.md, H-B, п.3): было 3 ветки — «cue + 2 общих корня» (склеивала
// по касательному общему cue-слову без проверки темы), «2 topic-корня БЕЗ floor похожести» (аудит
// прогона 2: «причал»+«земл» связали «паром по пятницам» с «Мыс-Инвест занять земли» — общие корни
// есть, но тексты в целом о разном), «similarity>=0.45 + 1 topic-корень». Ветка «cue+2 корня» убрана
// целиком: cue-слово (реш/договор/стал/...) само по себе не доказывает, что речь об ОДНОЙ и той же
// теме. Единичный topic-корень тоже брать нельзя (значит связи с наименьшей уверенностью нет вовсе
// без floor'а) — минимум 2 topic-корня, и то с floor'ом по общей похожести, либо 3 без floor'а.
function hasStrongRelatedEvidence(match: ExistingMemoryMatch): boolean {
  if (match.sharedTopicRoots.length === 0) {
    return match.similarity >= duplicateSimilarityThreshold;
  }

  return (
    (match.sharedTopicRoots.length >= 2 && match.similarity >= relatedTopicSimilarityThreshold) ||
    match.sharedTopicRoots.length >= 3
  );
}

function isSpecificTopicRoot(root: string): boolean {
  return !evolutionCueRoots.has(root) && !genericTopicRoots.has(root);
}

// Слияние памяти (Ф4/П4): текущее = ПОСЛЕДНЕЕ авторитетное значение (кандидат), БЕЗ растущей клейки
// «${existing} Уточнение/Новое состояние: ${candidate}» — та самая «каша». Прежнее содержимое не
// теряется: старая строка памяти супердизится (status active, metadata.superseded) и остаётся как
// история (её ординал хребта проштампует Ф4b). Идентичный кандидат значение не двигает.
function mergeMemoryContent(existingContent: string, candidateContent: string): string {
  const existing = compactText(existingContent);
  const candidate = compactText(candidateContent);

  if (normalizeContentForSimilarity(existing) === normalizeContentForSimilarity(candidate)) {
    return existing;
  }

  return candidate;
}

function inferExistingMemorySubject(
  item: MemoryItemRow,
  subjects: readonly StoryCompletionMemorySubject[],
): StoryCompletionMemorySubject {
  const metadataSubject = readStoryCompletionMemorySubjectFromMetadata(item.metadata_json);

  if (metadataSubject !== null) {
    return metadataSubject;
  }

  const coordinatedGroupSubject = inferCoordinatedGroupSubject(item.content, subjects);

  if (coordinatedGroupSubject !== null) {
    return coordinatedGroupSubject;
  }

  const matchedSubject = findSubjectMentionedInContent(item.content, subjects);

  return matchedSubject ?? worldMemorySubject();
}

function readStoryCompletionMemorySubjectFromMetadata(
  metadata: unknown,
): StoryCompletionMemorySubject | null {
  const decoded = decodeJson<unknown>(metadata);

  if (!isRecord(decoded)) {
    return null;
  }

  const value = decoded.subject ?? decoded.storyMemorySubject ?? decoded.memorySubject;

  return readStoryCompletionMemorySubject(value);
}

function readStoryCompletionMemorySubject(value: unknown): StoryCompletionMemorySubject | null {
  if (!isRecord(value)) {
    return null;
  }

  if (value.kind === 'world') {
    return worldMemorySubject();
  }

  if (value.kind === 'group') {
    const label = readTrimmedString(value.label);

    if (label === null) {
      return null;
    }

    return {
      kind: 'group',
      entityId: null,
      label,
      refSlug: null,
      memberEntityIds: readSubjectMemberEntityIds(value.memberEntityIds),
    };
  }

  if (value.kind !== 'character') {
    return null;
  }

  const entityId = readTrimmedString(value.entityId);
  const label = readTrimmedString(value.label);
  const refSlug = readTrimmedString(value.refSlug);

  if (entityId === null || label === null) {
    return null;
  }

  return {
    kind: 'character',
    entityId,
    label,
    refSlug,
    memberEntityIds: readSubjectMemberEntityIds(value.memberEntityIds, [entityId]),
  };
}

function findSubjectMentionedInContent(
  content: string,
  subjects: readonly StoryCompletionMemorySubject[],
): StoryCompletionMemorySubject | null {
  const scoredSubjects = subjects
    .map((subject) => ({
      subject,
      score: subjectMentionScore(content, subject),
    }))
    .filter((item) => item.score > 0);

  if (scoredSubjects.length === 0) {
    return null;
  }

  return [...scoredSubjects].sort((left, right) => {
    const scoreDiff = right.score - left.score;

    if (scoreDiff !== 0) {
      return scoreDiff;
    }

    return storyMemorySubjectKey(left.subject).localeCompare(storyMemorySubjectKey(right.subject));
  })[0]!.subject;
}

function inferCoordinatedGroupSubject(
  content: string,
  subjects: readonly StoryCompletionMemorySubject[],
): StoryCompletionMemorySubject | null {
  const characterLabelRoots = new Set(
    subjects
      .filter((subject) => subject.kind === 'character')
      .flatMap(subjectLabelRoots),
  );

  if (characterLabelRoots.size === 0) {
    return null;
  }

  const coordinatedNamePattern =
    /(^|[^\p{L}\p{N}_])([\p{L}-]{2,})\s+и\s+([\p{L}-]{2,})($|[^\p{L}\p{N}_])/giu;
  let match: RegExpExecArray | null;

  while ((match = coordinatedNamePattern.exec(content)) !== null) {
    const firstName = match[2] ?? '';
    const secondName = match[3] ?? '';
    const firstRoot = normalizeRoot(firstName);
    const secondRoot = normalizeRoot(secondName);
    const firstRootKnown = characterLabelRoots.has(firstRoot);
    const secondRootKnown = characterLabelRoots.has(secondRoot);

    if (firstRoot === secondRoot) {
      continue;
    }

    if (stopWords.has(firstRoot) || stopWords.has(secondRoot)) {
      continue;
    }

    if (!firstRootKnown && !secondRootKnown) {
      continue;
    }

    // Fix 8-reach: держатели группы = резолвнутые по корням имён character-субъекты (их entityId).
    const memberEntityIds = [
      ...new Set(
        subjects
          .filter(
            (subject): subject is StoryCompletionMemorySubject & { entityId: string } =>
              subject.kind === 'character' && subject.entityId !== null,
          )
          .filter((subject) => {
            const roots = subjectLabelRoots(subject);

            return roots.includes(firstRoot) || roots.includes(secondRoot);
          })
          .map((subject) => subject.entityId),
      ),
    ];

    return {
      kind: 'group',
      entityId: null,
      label: `${firstName} и ${secondName}`,
      refSlug: null,
      memberEntityIds,
    };
  }

  return null;
}

function subjectMentionScore(content: string, subject: StoryCompletionMemorySubject): number {
  if (subject.kind === 'world') {
    return 0;
  }

  const contentRoots = new Set(tokenize(content).map(normalizeRoot));

  if (subject.kind === 'group') {
    const labelRoots = subjectLabelRoots(subject).filter((root) => root !== 'и');
    const matchedRoots = labelRoots.filter((root) => contentRoots.has(root));

    return labelRoots.length > 0 && matchedRoots.length === labelRoots.length
      ? matchedRoots.length + 2
      : 0;
  }

  return subjectLabelRoots(subject).some((root) => contentRoots.has(root)) ? 1 : 0;
}

function uniqueSubjects(
  subjects: readonly StoryCompletionMemorySubject[],
): readonly StoryCompletionMemorySubject[] {
  const result: StoryCompletionMemorySubject[] = [];
  const seen = new Set<string>();

  for (const subject of subjects) {
    const key = storyMemorySubjectKey(subject);

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    result.push(subject);
  }

  return result;
}

// Ф3 (G-C): ключ группы строится по СОСТАВУ держателей (отсортированный memberEntityIds), а не по
// label. Label — презентационная строка, собираемая по ПОРЯДКУ УПОМИНАНИЯ в тексте
// (orderEntitiesByMention → formatGroupSubjectLabel в story-scene-completion.ts), поэтому «Анна и
// Борис…» и «Борис с Анной…» раньше давали РАЗНЫЕ ключи и никогда не встречались в одной группе
// promotion'ов (shouldGroupPromotions даже не вызывался). Сортировка id делает ключ инвариантным к
// порядку упоминания. Вырожденный групповой субъект без резолвнутых участников (мёртвый метадата-путь)
// падает обратно на старый label-based ключ — вести себя иначе тут не на чем.
export function storyMemorySubjectKey(subject: StoryCompletionMemorySubject): string {
  if (subject.kind === 'group') {
    const memberIds = [...new Set((subject.memberEntityIds ?? []).filter((id) => id.trim().length > 0))];

    if (memberIds.length > 0) {
      return `group:${memberIds.sort((left, right) => left.localeCompare(right)).join(',')}`;
    }
  }

  const entityKey = subject.entityId ?? normalizeComparableText(subject.label);

  return `${subject.kind}:${entityKey}`;
}

function extractTopic(content: string, subject: StoryCompletionMemorySubject): string {
  const subjectRoots = new Set(subjectLabelRoots(subject));
  const words = tokenize(content).filter((word) => {
    const root = normalizeRoot(word);

    return !stopWords.has(root) && !subjectRoots.has(root);
  });
  const topic = compactText(words.slice(0, 7).join(' '));
  const fallback = compactText(content);
  const value = topic.length > 0 ? topic : fallback;

  return capText(value, topicMaxLength);
}

function normalizedRootSimilarity(
  left: readonly string[],
  right: readonly string[],
): number {
  const leftRoots = new Set(left);
  const rightRoots = new Set(right);

  if (leftRoots.size === 0 || rightRoots.size === 0) {
    return 0;
  }

  const sharedCount = [...leftRoots].filter((root) => rightRoots.has(root)).length;
  const unionCount = new Set([...leftRoots, ...rightRoots]).size;

  return sharedCount / unionCount;
}

// № 9 п.3: дешёвый строковый near-duplicate тест (тот же 0.86-порог и корневой стемминг, что и при
// свёртке памяти на завершении сцены). Переиспользуется в живом ходе для дедупа Top-K кандидатов до
// сборки промпта НПС — без subject-скоупа (у кандидата нет «субъекта», как у memory-промоушена).
// Ф4 (00plans/story-stress-gripes-plan.md, G-B): опциональный `threshold` параметризует порог БЕЗ
// изменения дефолта 0.86 для всех существующих вызовов — нужен story-scene-completion.ts, чтобы
// развести факт-vs-СОБЫТИЕ (только почти-дословная копипаста, порог строже) от факт-vs-ФАКТА
// (перефраз двух фактов друг о друге — прежний 0.86).
export function areStoryTextsNearDuplicate(
  left: string,
  right: string,
  threshold: number = duplicateSimilarityThreshold,
): boolean {
  if (normalizeContentForSimilarity(left) === normalizeContentForSimilarity(right)) {
    return true;
  }

  const leftRoots = subjectlessTextRoots(left);
  const rightRoots = subjectlessTextRoots(right);

  return (
    leftRoots.length > 0 && rightRoots.length > 0 && normalizedRootSimilarity(leftRoots, rightRoots) >= threshold
  );
}

function subjectlessTextRoots(content: string): readonly string[] {
  return tokenize(content)
    .map(normalizeRoot)
    .filter((root) => root.length > 1 && !stopWords.has(root));
}

function meaningfulRoots(
  content: string,
  subject: StoryCompletionMemorySubject,
): readonly string[] {
  const subjectRoots = new Set(subjectLabelRoots(subject));

  return tokenize(content)
    .map(normalizeRoot)
    .filter(
      (root) =>
        root.length > 1 &&
        !stopWords.has(root) &&
        !subjectRoots.has(root),
    );
}

function contentHasEvolutionCue(content: string): boolean {
  return tokenize(content).map(normalizeRoot).some((root) => evolutionCueRoots.has(root));
}

function subjectLabelRoots(subject: StoryCompletionMemorySubject): readonly string[] {
  const values = [subject.label, subject.refSlug]
    .filter((value): value is string => value !== null && value.trim().length > 0)
    .flatMap(tokenize)
    .map(normalizeRoot);

  return [...new Set(values)];
}

function tokenize(value: string): string[] {
  return normalizeComparableText(value).match(/[\p{L}\p{N}_]+/gu) ?? [];
}

function normalizeRoot(value: string): string {
  const normalized = normalizeComparableText(value);

  for (const [prefix, root] of [
    ['договор', 'договор'],
    ['измен', 'измен'],
    ['нач', 'нач'],
    ['намер', 'намер'],
    ['остан', 'остан'],
    ['отказ', 'отказ'],
    ['перенес', 'перенес'],
    ['поговор', 'разговор'],
    ['план', 'план'],
    ['поед', 'поед'],
    ['продолж', 'продолж'],
    ['разговор', 'разговор'],
    ['реш', 'реш'],
    ['состо', 'состо'],
    ['стал', 'стал'],
    ['стан', 'стан'],
  ] as const) {
    if (normalized.startsWith(prefix)) {
      return root;
    }
  }

  if (normalized === 'теперь') {
    return 'теперь';
  }

  return normalized.replace(
    /(ами|ями|ого|ему|ыми|ими|ая|ое|ые|ый|ий|ой|ей|ом|ем|ах|ях|ам|ям|ов|ев|ою|ею|ы|и|а|я|у|ю|е)$/u,
    '',
  );
}

function normalizeContentForSimilarity(value: string): string {
  return normalizeComparableText(value).replace(/[^\p{L}\p{N}_]+/gu, ' ').trim();
}

function normalizeComparableText(value: string): string {
  return value.toLocaleLowerCase('ru').replace(/ё/gu, 'е').trim();
}

function compactText(value: string): string {
  return value.trim().replace(/\s+/gu, ' ');
}

function capText(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }

  return value.slice(0, maxLength).trimEnd();
}

function buildStableReflectionId(
  subject: StoryCompletionMemorySubject,
  candidatePromotionIds: readonly string[],
  existingMemoryId: string | null,
  relation: StoryCompletionMemoryReflection['relation'],
): string {
  return `memory-reflection-${stableHash(
    [storyMemorySubjectKey(subject), candidatePromotionIds.join(','), existingMemoryId ?? '', relation].join(
      '|',
    ),
  )}`;
}

function stableHash(value: string): string {
  let hash = 2166136261;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return (hash >>> 0).toString(36);
}

function isSupersededMemory(item: MemoryItemRow): boolean {
  const metadata = decodeJson<unknown>(item.metadata_json);

  return isRecord(metadata) && (metadata.superseded === true || metadata.superseded === 'true');
}

function readTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

function worldMemorySubject(): StoryCompletionMemorySubject {
  return {
    kind: 'world',
    entityId: null,
    label: 'мир',
    refSlug: null,
    memberEntityIds: [],
  };
}

// Fix 8-reach: держатели знания субъекта из персистентного значения (round-trip нового поля).
// Не массив/пусто → fallback (у character — [entityId], у group — []).
function readSubjectMemberEntityIds(value: unknown, fallback: readonly string[] = []): string[] {
  if (!Array.isArray(value)) {
    return [...fallback];
  }

  const ids = [
    ...new Set(
      value.filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
    ),
  ];

  return ids.length > 0 ? ids : [...fallback];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

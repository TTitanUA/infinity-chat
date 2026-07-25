import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type {
  MemoryCandidateRow,
  MemoryItemRow,
  MessageRow,
  StoryEntityRow,
} from '@main/db/schema';
import { readStoryEntityNameAttribute } from '@shared/story-entity-refs';
import { storySceneCheckpointMetadataSchema } from '@shared/story-scene-checkpoints';
import type {
  StoryCompletionCanonEvent,
  StoryCompletionCanonFact,
  StoryCompletionMemoryPromotion,
  StoryCompletionMemoryReflection,
  StoryCompletionMemorySubject,
  StoryCompletionReviewPacket,
} from '@shared/story-completion';
import {
  normalizeStoryReach,
  reachPrivate,
  reachSharedWith,
  reachWorldKnown,
  type StoryReach,
} from '@shared/story-knowledge-reach';
import type { StorySceneSessionSettings } from '@shared/story-settings';
import {
  areStoryTextsNearDuplicate,
  buildStorySceneMemoryReflections,
} from './story-scene-memory-reflection';
import { projectStoryMessageForMemoryVisible } from './story-message-projection';
import type { StoryAttributeForward } from './story-scene-attribute-extractor';

export type BuildStorySceneCompletionReviewInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly sessionTitle: string;
  readonly storySettings: StorySceneSessionSettings;
  readonly completedAt: string;
  readonly checkpointSummaries?: readonly StorySceneCompletionCheckpointSummary[];
};

export type StorySceneCompletionCheckpointSummary = {
  readonly id: string;
  readonly content: string;
};

const compactSummarySnippetMaxLength = 560;

export async function buildStorySceneCompletionReview(
  repositories: Repositories,
  input: BuildStorySceneCompletionReviewInput,
): Promise<StoryCompletionReviewPacket> {
  const [
    recentMessages,
    snapshot,
    sessionMemory,
    projectMemory,
    candidates,
    sessionEvents,
    characterEntities,
  ] = await Promise.all([
    repositories.messages.listRecentMessages(input.sessionId, 30),
    repositories.storyState.getCurrentSnapshot({
      projectId: input.projectId,
      sessionId: input.sessionId,
    }),
    repositories.memory.listActiveMemory({
      scopeType: 'session',
      projectId: input.projectId,
      sessionId: input.sessionId,
    }),
    repositories.memory.listActiveMemory({
      scopeType: 'project',
      projectId: input.projectId,
    }),
    repositories.memory.listCandidates({
      projectId: input.projectId,
      sessionId: input.sessionId,
      status: 'pending',
    }),
    repositories.storyCodex.listEvents({
      projectId: input.projectId,
      sessionId: input.sessionId,
      includeArchived: false,
    }),
    repositories.storyCodex.listEntities({
      projectId: input.projectId,
      kindId: 'character',
    }),
  ]);
  const completedMessages = recentMessages.filter(
    (message) =>
      message.status === 'complete' && (message.role === 'user' || message.role === 'assistant'),
  );
  const currentSceneCandidates = await filterCurrentSceneCandidates(repositories, {
    candidates,
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const lastMessage = completedMessages.at(-1) ?? null;
  const sceneSummary = buildSceneSummary({
    checkpointSummaries: input.checkpointSummaries ?? [],
    messages: completedMessages,
    sessionTitle: input.sessionTitle,
    storySettings: input.storySettings,
  });
  const memoryPromotions = [
    ...sessionMemory.map((item) => memoryItemToPromotion(item, characterEntities)),
    ...currentSceneCandidates.map((candidate) =>
      candidateToPromotion(candidate, characterEntities),
    ),
  ];
  const memoryReflections = buildStorySceneMemoryReflections({
    existingMemory: projectMemory,
    memoryPromotions,
  });

  return {
    version: 1,
    id: createId(),
    status: 'pending',
    projectId: input.projectId,
    sessionId: input.sessionId,
    createdAt: input.completedAt,
    updatedAt: input.completedAt,
    completedAt: input.completedAt,
    source: {
      lastMessageId: lastMessage?.id ?? null,
      stateSnapshotId: snapshot?.id ?? null,
      summaryId: input.checkpointSummaries?.at(-1)?.id ?? null,
    },
    sceneSummary: {
      text: sceneSummary,
      decision: 'approved',
    },
    memoryPromotions,
    memoryReflections,
    canonEvents: sessionEvents.map(
      (event): StoryCompletionCanonEvent => ({
        id: createId(),
        sourceEventId: event.id,
        summary: event.summary,
        storyTime: event.story_time,
        sceneKey: event.scene_key ?? input.sessionTitle,
        entityLinks: event.entity_links.map((link) => ({
          entityId: link.entity_id,
          role: link.role,
        })),
        // 0049: у события сессии уже мог быть суженный reach — уважаем его; мирознаемый (дефолт
        // колонки, т.е. «никто не решал») сужаем до свидетелей сцены, как и у свежих кандидатов.
        reachJson: toCanonEventReachJson(
          normalizeStoryReach(decodeJson<unknown>(event.reach_json)),
          input.storySettings,
        ),
        decision: 'approved',
      }),
    ),
    canonFacts: [],
    storylineUpdates: [],
    relationChanges: [],
    attributeChanges: [],
    beliefChanges: [],
    phantomChanges: [],
    // Экстракторы кодекса запускаются отдельно в story-scenes-service (extractCompletionCodexCandidates)
    // и перезаписывают это поле реальным списком skipped/failed секций; здесь — нейтральный дефолт.
    codexExtractionIssues: [],
    applied: {
      memoryItemIds: [],
      storyEventIds: [],
      storyEntityIds: [],
      storyRelationIds: [],
    },
  };
}

async function filterCurrentSceneCandidates(
  repositories: Repositories,
  input: {
    readonly candidates: readonly MemoryCandidateRow[];
    readonly projectId: string;
    readonly sessionId: string;
  },
): Promise<readonly MemoryCandidateRow[]> {
  const sessionCandidates = input.candidates.filter(
    (candidate) =>
      candidate.scope_type === 'session' &&
      candidate.project_id === input.projectId &&
      candidate.session_id === input.sessionId &&
      candidate.source_message_id !== null,
  );
  const sourceMessages = await Promise.all(
    sessionCandidates.map((candidate) =>
      repositories.messages.getMessage(candidate.source_message_id!),
    ),
  );

  return sessionCandidates.filter((candidate, index) => {
    const sourceMessage = sourceMessages[index];

    return (
      sourceMessage !== undefined &&
      sourceMessage !== null &&
      sourceMessage.project_id === input.projectId &&
      sourceMessage.session_id === input.sessionId &&
      sourceMessage.status === 'complete' &&
      (sourceMessage.role === 'user' || sourceMessage.role === 'assistant') &&
      sourceMessage.id === candidate.source_message_id
    );
  });
}

function buildSceneSummary(input: {
  readonly checkpointSummaries: readonly StorySceneCompletionCheckpointSummary[];
  readonly messages: readonly MessageRow[];
  readonly sessionTitle: string;
  readonly storySettings: StorySceneSessionSettings;
}): string {
  const setup = input.storySettings.sceneSetup;
  const hasCheckpointSummaries = input.checkpointSummaries.length > 0;
  const latest = hasCheckpointSummaries
    ? ''
    : input.messages
        .slice(-4)
        .map((message) => {
          const projectedMessage = projectStoryMessageForMemoryVisible(message);

          return `${projectedMessage.role === 'assistant' ? 'Нарратор' : 'Игрок'}: ${
            projectedMessage.content
          }`;
        })
        .join('\n');
  const heading = setup?.location ? `${input.sessionTitle}: ${setup.location}` : input.sessionTitle;
  const opening = setup?.openingSituation ? `Старт: ${setup.openingSituation}` : '';
  const checkpointSummary = hasCheckpointSummaries
    ? buildCompactCheckpointSummary(input.checkpointSummaries)
    : '';

  return (
    [heading, opening, checkpointSummary, latest].filter(Boolean).join('\n').trim() ||
    input.sessionTitle
  );
}

export function buildCompactCheckpointSummary(
  checkpointSummaries: readonly StorySceneCompletionCheckpointSummary[],
): string {
  const count = checkpointSummaries.length;
  const first = checkpointSummaries[0];
  const last = checkpointSummaries.at(-1);

  if (first === undefined) {
    return '';
  }

  if (last === undefined || last.id === first.id) {
    return `Черновой итог по 1 сводке чекпоинта: ${compactSummarySnippet(first.content)}`;
  }

  return [
    `Черновой итог по ${count} сводкам чекпоинтов.`,
    `Начало: ${compactSummarySnippet(first.content)}`,
    `Финал: ${compactSummarySnippet(last.content)}`,
  ].join('\n');
}

function compactSummarySnippet(value: string): string {
  const trimmed = value.trim().replace(/\s+/gu, ' ');

  if (trimmed.length <= compactSummarySnippetMaxLength) {
    return trimmed;
  }

  return `${trimmed.slice(0, compactSummarySnippetMaxLength).trimEnd()}...`;
}

export function mapStorySceneCheckpointSummariesForCompletion(
  rows: readonly {
    readonly id: string;
    readonly content: string;
    readonly metadata_json: unknown;
  }[],
): StorySceneCompletionCheckpointSummary[] {
  return rows.flatMap((row) => {
    const parsed = storySceneCheckpointMetadataSchema.safeParse(row.metadata_json);

    if (!parsed.success) {
      return [];
    }

    if (
      parsed.data.excludedFromCompletion ||
      parsed.data.reviewStatus === 'excluded' ||
      parsed.data.reviewStatus === 'error'
    ) {
      return [];
    }

    return [{ id: row.id, content: row.content }];
  });
}

function memoryItemToPromotion(
  item: MemoryItemRow,
  characterEntities: readonly StoryEntityRow[],
): StoryCompletionMemoryPromotion {
  const subject = inferStoryCompletionMemorySubject(
    item.content,
    item.metadata_json,
    characterEntities,
  );

  return {
    id: createId(),
    source: 'session-memory',
    sourceMemoryItemId: item.id,
    content: item.content,
    type: normalizeCompletionMemoryType(item.type, item.content, subject),
    priority: item.priority,
    pinned: item.pinned === true,
    confidence: item.confidence,
    subject,
    decision: 'approved',
  };
}

function candidateToPromotion(
  candidate: MemoryCandidateRow,
  characterEntities: readonly StoryEntityRow[],
): StoryCompletionMemoryPromotion {
  const subject = inferStoryCompletionMemorySubject(
    candidate.content,
    candidate.metadata_json,
    characterEntities,
  );

  return {
    id: createId(),
    source: 'candidate',
    sourceCandidateId: candidate.id,
    content: candidate.content,
    type: normalizeCompletionMemoryType(candidate.type, candidate.content, subject),
    priority: 0,
    pinned: false,
    confidence: candidate.confidence,
    subject,
    decision: 'approved',
  };
}

export function inferStoryCompletionMemorySubject(
  content: string,
  metadata: unknown,
  characterEntities: readonly StoryEntityRow[],
): StoryCompletionMemorySubject {
  const metadataSubject = readStoryCompletionMemorySubjectFromMetadata(metadata);

  if (metadataSubject !== null) {
    return metadataSubject;
  }

  const matchedEntities = characterEntities.filter((entity) =>
    contentMentionsEntity(content, entity),
  );

  if (matchedEntities.length === 0) {
    return worldMemorySubject();
  }

  if (matchedEntities.length === 1) {
    return characterMemorySubject(matchedEntities[0]!);
  }

  return groupMemorySubject(orderEntitiesByMention(content, matchedEntities));
}

/**
 * Reach памяти из её субъекта (Fix 8-reach, решение автора «subject = держатель», 2026-07-09):
 * - `world` → мирознаемо (reach.all) — объективный факт мира, не секрет;
 * - `character`/`group` → знают ТОЛЬКО держатели (сам субъект / участники группы); приватное
 *   состояние остаётся приватным, в мир не течёт.
 * Вырожденный кейс (не-world без резолвнутых держателей) → приватно (никому вне, НЕ в мир):
 * приоритет — безопасность от утечки, а не «видно всем». Сюда попадает только мёртвый метадата-путь
 * group без участников. `reach_json` не выставлялся вовсе → `normalizeStoryReach(null)` = мир = лик
 * секретов; эта функция закрывает write-side дыру (firewall на чтении уже готов, Ф-M3).
 */
export function reachFromStoryCompletionMemorySubject(
  subject: StoryCompletionMemorySubject,
): StoryReach {
  if (subject.kind === 'world') {
    return reachWorldKnown();
  }

  const holders = subject.memberEntityIds.filter((id) => id.trim().length > 0);

  if (holders.length > 0) {
    return reachSharedWith(holders);
  }

  // character несёт держателя в entityId, даже если memberEntityIds пуст (авторская правка субъекта /
  // старый persisted-субъект без поля) — не роняем в приватно-невидимое, держим scope на самом субъекте.
  if (subject.kind === 'character' && subject.entityId !== null && subject.entityId.trim().length > 0) {
    return reachSharedWith([subject.entityId]);
  }

  // Вырожденный не-world без держателей → приватно (никому вне, НЕ в мир): не течь важнее видимости.
  return reachPrivate();
}

/**
 * Reach кандидата-события для пакета ревью: суженный reach уже существующей строки уважаем как есть,
 * мирознаемый (дефолт колонки — «охват никто не задавал») сужаем до свидетелей сцены. Возвращает
 * мутабельную форму под zod-схему пакета (`holders: string[]`).
 */
export function toCanonEventReachJson(
  storedReach: StoryReach,
  storySettings: StorySceneSessionSettings,
): { readonly all: boolean; readonly holders: string[] } {
  const reach = storedReach.all ? reachFromStorySceneWitnesses(storySettings) : storedReach;

  return { all: reach.all, holders: [...reach.holders] };
}

/**
 * Reach СОБЫТИЯ канона из состава сцены (0049): о том, что произошло в сцене, знают её свидетели —
 * участники сетапа плюс сыгранная роль игрока. До этого события были единственным слоем знания без
 * reach: «Лика предложила скрыть правду» уезжало в мирознаемый таймлайн и доходило до любого агента,
 * отыгрывающего персонажа, даже если тот в сцене не был.
 *
 * Свидетели читаются ровно так же, как у приватных связей (`resolveStorySceneWitnessEntityIds`,
 * story-scene-relation-extractor.ts) — один и тот же смысл «кто был в этой сцене», чтобы два слоя
 * не расходились. Ограничение: тот, кто пришёл в сцену уже по ходу игры и не попал в `participants`,
 * свидетелем не считается — правится тумблером охвата в ревью завершения.
 *
 * Вырожденный кейс (сцена без `sceneSetup` / вообще без свидетелей) → МИРОЗНАЕМО, а не пустой набор
 * держателей: событие, о котором не знает никто, бесполезно (его не увидит ни один персонаж), а
 * прежнее поведение канона было именно «знают все» — не ломаем его там, где скоупить не по кому.
 * Это осознанное отличие от памяти выше, где вырожденный случай уходит в приватно.
 */
export function reachFromStorySceneWitnesses(storySettings: StorySceneSessionSettings): StoryReach {
  const setup = storySettings.sceneSetup;

  if (setup === undefined) {
    return reachWorldKnown();
  }

  const witnesses = [
    ...setup.participants,
    ...(setup.playerRoleEntityId === null ? [] : [setup.playerRoleEntityId]),
  ].filter((entityId) => entityId.trim().length > 0);

  return witnesses.length === 0 ? reachWorldKnown() : reachSharedWith(witnesses);
}

// Ф4 (00plans/story-stress-gripes-plan.md, G-B): факт-vs-СОБЫТИЕ сравнивался на том же 0.86-пороге,
// что и факт-vs-ФАКТ — а деривационная инструкция (buildCanonFactDerivationIntroLines в
// story-scene-canon-extractor.ts) специально требует НЕ пересказывать событие дословно, выводить
// durable-истину. Слабая локалка перефразирует событие слабо (снимает только обёртку говорения
// «X раскрыл, что…») → root-Jaccard факта с summary события легко оказывается ≥0.86 → честная
// деривация съедалась как «дубликат». Чем добросовестнее модель следовала инструкции — тем вернее
// смерть факта («дедуп-капкан»).
//
// Разводим пороги: факт-vs-событие теперь ловит только ПОЧТИ ДОСЛОВНУЮ копипасту (exact-normalize ИЛИ
// Jaccard ≥0.95) — честная деривация с снятой обёрткой говорения даёт заметно более низкий Jaccard
// (меньше общих корней слов с исходным событием) и переживает дедуп. Факт-vs-ФАКТ (уже принятые в
// этом же проходе; сопоставление с существующими 'rule'-сущностями идёт отдельным, нежаккардовым
// путём — relation/existingRefSlug в story-scene-canon-extractor.ts, тут не участвует) остаётся на
// исходном 0.86 — перефраз ДВУХ фактов друг о друге внутри одного прохода это почти всегда дубль, а
// не деривация.
//
// Морфологическая срезка «обёрток говорения» (раскрыл/рассказал/признался, что…) регексами перед
// сравнением сознательно НЕ введена (00plans/story-stress-gripes-plan.md, Ф4): русская морфология
// хрупкая для консервативных regex (рискует покалечить легитимные факты-речевые-акты), а порог-сплит
// уже разводит два случая без этого риска — честная деривация «X раскрыл, что Y» → «Y» даёт Jaccard
// заметно ниже 0.95 (два расхождения — снятая обёртка и сама перефразировка), а копипаста события в
// факт (модель поленилась/не поняла инструкцию) остаётся у Jaccard≈1.0 и ловится.
const FACT_VS_EVENT_NEAR_DUPLICATE_THRESHOLD = 0.95;

// Ф4 (00plans/story-h-gripes-plan.md, H-D): «дедуп-капкан» 0.95 ловит только почти-дословную
// копипасту события. Живые H-D-пары («Лика/Марта/Гордей заключили союз…» → факт «…заключили союз,
// чтобы вместе защищать маяк») лежат на root-Jaccard 0.37–0.53 — факт добавляет придаточные
// («чтобы вместе», «для защиты»), поэтому UNION корней раздувается и обычный Jaccard-порог (даже
// заметно ниже 0.95) их не поймает БЕЗ отдельного возврата дедуп-капкана на честные деривации
// (00plans/story-canon-refinement-plan.md, Fix 9). Решение — CONTAINMENT: доля корней факта,
// которая целиком покрыта корнями события (не наказывает факт за «хвосты»-придаточные, которых нет
// в событии). «Союз»-пара при этом даёт containment ~0.9 при Jaccard всего 0.53.
//
// Голый containment слишком агрессивен сам по себе — честная деривация со снятой обёрткой говорения
// («Юна раскрыла, что X» → факт «X») почти ЦЕЛИКОМ лежит внутри события лексически (это и есть цель
// деривации из Fix 9), поэтому containment у неё тоже высокий. Различает эти два случая ГОЛОВНОЙ
// ГЛАГОЛ: пересказ сохраняет тот же глагол действия события («заключили», «раскрыла»), честная
// деривация — обычно ставит другую связку («существует», «стоит», «является»). Морфо-гейт головного
// глагола — ГРУБЫЙ регекс по типичным окончаниям прош. вр./кратких причастий
// (CANON_DEDUP_VERB_SUFFIX_PATTERN ниже), заведомо хрупкий на кириллице (план прямо это оговаривает) —
// поэтому используется ТОЛЬКО как AND поверх уже высокого containment, никогда как самостоятельный
// триггер: «стал»/«признан» — легитимные связки durable-истин, а не признак пересказа сами по себе.
const FACT_VS_EVENT_CONTAINMENT_THRESHOLD = 0.8;
// Страховка от вырожденных коротких текстов: при containment=1.0 но всего 1 общем корне (по сути
// совпадение одного слова) факт слишком короткий, чтобы судить о пересказе по одной лексике.
const FACT_VS_EVENT_CONTAINMENT_MIN_SHARED_ROOTS = 2;

export function dedupeCanonFactsAgainstEvents(
  facts: readonly StoryCompletionCanonFact[],
  events: readonly StoryCompletionCanonEvent[],
): StoryCompletionCanonFact[] {
  const accepted: StoryCompletionCanonFact[] = [];
  const acceptedTexts: string[] = [];

  for (const fact of facts) {
    const text = fact.result.fact.trim() || fact.result.summary.trim();
    const duplicatesAcceptedFact =
      text.length > 0 &&
      acceptedTexts.some((acceptedText) => areStoryTextsNearDuplicate(text, acceptedText));

    // Факт-vs-ФАКТ (внутри этого же батча) остаётся тихим дропом, как и раньше — это не грип H-D
    // (который про факт-vs-СОБЫТИЕ), трогать его контракт вне скоупа Ф4.
    if (duplicatesAcceptedFact) {
      continue;
    }

    const duplicateEvent =
      text.length > 0
        ? events.find((event) => isCanonFactEventDuplicate(text, event.summary))
        : undefined;

    if (duplicateEvent !== undefined) {
      // Ф4 (H-D): ВИДИМЫЙ даунгрейд, не молчаливый дроп — ревьюер должен увидеть, что факт признан
      // пересказом события, и при желании отклонить решение сам. action='skip' не даёт применить
      // его отдельной rule-записью канона (isApplicableCompletionCodexCandidate), но фact остаётся
      // в review-пакете и учитывается ниже как «принятый текст» для фact-vs-фact дедупа.
      accepted.push({ ...fact, relation: 'duplicate', action: 'skip' });
      acceptedTexts.push(text);
      continue;
    }

    accepted.push(fact);
    acceptedTexts.push(text);
  }

  return accepted;
}

// Ф4 (H-D): факт дублирует событие, если ЛИБО это почти-дословная копипаста (старый 0.95-порог —
// ловит копипасту даже с переставленным порядком слов), ЛИБО containment+головной глагол признают
// его пересказом с приращением (новый сигнал, ловит живые H-D-пары).
function isCanonFactEventDuplicate(factText: string, eventSummary: string): boolean {
  if (areStoryTextsNearDuplicate(factText, eventSummary, FACT_VS_EVENT_NEAR_DUPLICATE_THRESHOLD)) {
    return true;
  }

  return hasCanonFactEventContainmentDuplicate(factText, eventSummary);
}

function hasCanonFactEventContainmentDuplicate(factText: string, eventSummary: string): boolean {
  const factRoots = new Set(canonDedupTextRoots(factText));
  const eventRoots = new Set(canonDedupTextRoots(eventSummary));

  if (factRoots.size === 0 || eventRoots.size === 0) {
    return false;
  }

  const sharedRootCount = [...factRoots].filter((root) => eventRoots.has(root)).length;

  if (sharedRootCount < FACT_VS_EVENT_CONTAINMENT_MIN_SHARED_ROOTS) {
    return false;
  }

  const containment = sharedRootCount / Math.min(factRoots.size, eventRoots.size);

  if (containment < FACT_VS_EVENT_CONTAINMENT_THRESHOLD) {
    return false;
  }

  const factHeadVerbRoot = canonDedupHeadVerbRoot(factText);
  const eventHeadVerbRoot = canonDedupHeadVerbRoot(eventSummary);

  return factHeadVerbRoot !== null && factHeadVerbRoot === eventHeadVerbRoot;
}

// Ф4 (H-D) — намеренное зеркало корневого стемминга story-scene-memory-reflection.ts (tokenize/
// normalizeRoot/stopWords, там же считается Jaccard для areStoryTextsNearDuplicate). Этот файл НЕ
// владеет story-scene-memory-reflection.ts (он в скоупе другой фазы плана, Ф2/H-B) и ничего из этой
// стемминг-инфраструктуры оттуда не экспортировано (кроме готового Jaccard-булева
// areStoryTextsNearDuplicate) — а containment нужны сами МНОЖЕСТВА корней, не готовый булев ответ.
// Копия СОЗНАТЕЛЬНАЯ и дословная (не второй стеммер с другим поведением): если стемминг в
// story-scene-memory-reflection.ts когда-нибудь изменится, эту копию нужно обновить синхронно.
const CANON_DEDUP_STOP_WORDS = new Set([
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

function canonDedupNormalizeComparableText(value: string): string {
  return value.toLocaleLowerCase('ru').replace(/ё/gu, 'е').trim();
}

function canonDedupTokenize(value: string): string[] {
  return canonDedupNormalizeComparableText(value).match(/[\p{L}\p{N}_]+/gu) ?? [];
}

function canonDedupNormalizeRoot(value: string): string {
  const normalized = canonDedupNormalizeComparableText(value);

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

function canonDedupTextRoots(text: string): readonly string[] {
  return canonDedupTokenize(text)
    .map(canonDedupNormalizeRoot)
    .filter((root) => root.length > 1 && !CANON_DEDUP_STOP_WORDS.has(root));
}

// Ф4 (H-D) — грубый морфо-гейт «похоже на глагол в прош. вр. / краткое причастие» (заключиЛИ,
// сталЛ→стал, признан→ан, признана→ана). НЕ POS-тэггер: короткие имена/топонимы теоретически могут
// случайно попасть под эти окончания. Осознанно используется ТОЛЬКО как AND-гейт поверх уже высокого
// containment в hasCanonFactEventContainmentDuplicate — ложное срабатывание здесь не создаёт дубль
// само по себе, только усиливает уже сильный лексический сигнал.
const CANON_DEDUP_VERB_SUFFIX_PATTERN = /(?:лись|лось|лась|лся|ли|ла|ло|л|ена|аны|ана|ены|ен|ан)$/u;

function canonDedupHeadVerbRoot(text: string): string | null {
  const verbToken = canonDedupTokenize(text).find((token) =>
    CANON_DEDUP_VERB_SUFFIX_PATTERN.test(token),
  );

  return verbToken === undefined ? null : canonDedupNormalizeRoot(verbToken);
}

/**
 * Fix 10-real Шаг 3 (C.2): контент, который attribute-экстрактор форвардит вместо дропа (relationship-
 * ключи `отношение_к_X` + не-allowlisted/не-существующие ключи), превращаем в create-рефлексии памяти,
 * скоупленные на держателя (subject.kind='character', entityId держателя → его же memberEntityIds).
 *
 * КРИТИЧНО (см. hasMemoryReflectionApplyPath в story-scenes-service): применение памяти на завершении
 * сцены — это ЛИБО рефлексии, ЛИБО промоушены, никогда оба сразу (промоушены применяются только когда
 * рефлексий вообще нет). Поэтому форвард ОБЯЗАН влиться как create-рефлексия в review.memoryReflections,
 * а не как memoryPromotion — промоушен просто проигнорируется, если рефлексии уже есть.
 */
export function buildForwardedMemoryReflections(
  forwards: readonly StoryAttributeForward[],
  existingMemoryContents: readonly string[],
): StoryCompletionMemoryReflection[] {
  const result: StoryCompletionMemoryReflection[] = [];
  const seen: string[] = [...existingMemoryContents];

  for (const fwd of forwards) {
    const humanKey = fwd.attributeKey.replace(/[_-]+/gu, ' ').trim();
    const value = fwd.value.trim();

    if (value.length === 0) {
      continue;
    }

    const content = `${fwd.holderLabel}: ${humanKey.length > 0 ? `${humanKey} — ` : ''}${value}`;

    if (seen.some((existing) => areStoryTextsNearDuplicate(content, existing))) {
      continue;
    }

    seen.push(content);
    result.push({
      id: createId(),
      subject: {
        kind: 'character',
        entityId: fwd.holderEntityId,
        label: fwd.holderLabel,
        refSlug: fwd.holderRefSlug,
        memberEntityIds: [fwd.holderEntityId],
      },
      topic: humanKey.length > 0 ? humanKey.slice(0, 500) : 'атрибут',
      relation: 'new',
      action: 'create',
      existingMemory: [],
      candidatePromotionIds: [],
      result: { content, type: 'note', priority: 0, pinned: false, confidence: 0.6 },
      decision: 'approved',
      supersededMemoryItemIds: [],
    });
  }

  return result;
}

function readStoryCompletionMemorySubjectFromMetadata(
  metadata: unknown,
): StoryCompletionMemorySubject | null {
  const decoded = decodeJson<unknown>(metadata);

  if (!isRecord(decoded)) {
    return null;
  }

  const value = decoded.storyMemorySubject ?? decoded.memorySubject ?? decoded.subject;

  if (!isRecord(value)) {
    return null;
  }

  if (value.kind === 'world') {
    return worldMemorySubject();
  }

  if (value.kind === 'group') {
    const label = typeof value.label === 'string' ? value.label.trim() : '';

    if (label.length === 0) {
      return null;
    }

    return {
      kind: 'group',
      entityId: null,
      label,
      refSlug: null,
      // Метадата не несёт id участников группы → держатели неизвестны; reach упадёт в приватный
      // (не в мир). Путь мёртв (storyMemorySubject никто не пишет), держим ради безопасности.
      memberEntityIds: [],
    };
  }

  if (value.kind !== 'character') {
    return null;
  }

  const entityId = typeof value.entityId === 'string' ? value.entityId.trim() : '';
  const label = typeof value.label === 'string' ? value.label.trim() : '';
  const refSlug = typeof value.refSlug === 'string' ? value.refSlug.trim() : '';

  if (entityId.length === 0 || label.length === 0) {
    return null;
  }

  return {
    kind: 'character',
    entityId,
    label,
    refSlug: refSlug.length === 0 ? null : refSlug,
    // Fix 8-reach: держатель — сам субъект (метадата character всегда несёт entityId).
    memberEntityIds: [entityId],
  };
}

function contentMentionsEntity(content: string, entity: StoryEntityRow): boolean {
  return entitySubjectTerms(entity).some((term) => containsStandaloneTerm(content, term));
}

function entitySubjectTerms(entity: StoryEntityRow): readonly string[] {
  const attributes = decodeJson<unknown>(entity.attributes_json);
  const name = readStoryEntityNameAttribute(attributes);
  const terms = [name, entity.label, entity.ref_slug]
    .filter((term): term is string => term !== undefined && term.trim().length > 1)
    .map((term) => term.trim());
  // Fix 8 (00plans/story-fixes-plan.md): локальная модель пишет память ПЕРВЫМ именем («Лика убеждена…»),
  // а name/label — полные («Лика Верес»); containsStandaloneTerm по полному имени с пробелом не даёт
  // склонений и не матчит «Лику»/«Лике» → всё уходило в «мир». Добавляем ПЕРВЫЙ токен имени/label как
  // отдельный терм: одно слово → entityTermForms порождает и падежи. refSlug (CH_*) не дробим.
  const firstNameTerms = [name, entity.label]
    .filter((term): term is string => term !== undefined)
    .map((term) => term.trim().split(/\s+/u)[0] ?? '')
    .filter((token) => token.length > 1);

  return [...new Set([...terms, ...firstNameTerms])];
}

function containsStandaloneTerm(content: string, term: string): boolean {
  const escapedForms = entityTermForms(term).map((form) =>
    form.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'),
  );

  if (escapedForms.length === 0) {
    return false;
  }

  const pattern = new RegExp(
    `(^|[^\\p{L}\\p{N}_])(?:${escapedForms.join('|')})($|[^\\p{L}\\p{N}_])`,
    'iu',
  );

  return pattern.test(content);
}

function entityTermForms(term: string): readonly string[] {
  const trimmed = term.trim();

  if (trimmed.length === 0 || trimmed.includes('_')) {
    return [trimmed];
  }

  if (!/^[\p{L}-]+$/u.test(trimmed)) {
    return [trimmed];
  }

  const lower = trimmed.toLocaleLowerCase('ru');
  const forms = new Set([trimmed]);

  for (const suffix of ['а', 'у', 'ом', 'е', 'ом', 'ой', 'ы', 'и']) {
    forms.add(`${trimmed}${suffix}`);
  }

  if (lower.endsWith('а') || lower.endsWith('я')) {
    const base = trimmed.slice(0, -1);

    if (base.length >= 2) {
      for (const suffix of ['ы', 'и', 'е', 'у', 'ю', 'ой', 'ей']) {
        forms.add(`${base}${suffix}`);
      }
    }
  }

  return [...forms];
}

function orderEntitiesByMention(
  content: string,
  entities: readonly StoryEntityRow[],
): readonly StoryEntityRow[] {
  return [...entities].sort((first, second) => {
    const firstIndex = firstEntityMentionIndex(content, first);
    const secondIndex = firstEntityMentionIndex(content, second);

    return firstIndex - secondIndex;
  });
}

function firstEntityMentionIndex(content: string, entity: StoryEntityRow): number {
  const indexes = entitySubjectTerms(entity).flatMap((term) =>
    entityTermForms(term).map((form) =>
      content.toLocaleLowerCase('ru').indexOf(form.toLocaleLowerCase('ru')),
    ),
  );
  const found = indexes.filter((index) => index >= 0);

  return found.length === 0 ? Number.MAX_SAFE_INTEGER : Math.min(...found);
}

function characterMemorySubject(entity: StoryEntityRow): StoryCompletionMemorySubject {
  const attributes = decodeJson<unknown>(entity.attributes_json);
  const name = readStoryEntityNameAttribute(attributes);

  return {
    kind: 'character',
    entityId: entity.id,
    label: name ?? entity.label,
    refSlug: entity.ref_slug,
    // Fix 8-reach: держатель памяти о персонаже — сам персонаж (из него выводится reach).
    memberEntityIds: [entity.id],
  };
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

function groupMemorySubject(entities: readonly StoryEntityRow[]): StoryCompletionMemorySubject {
  return {
    kind: 'group',
    entityId: null,
    label: formatGroupSubjectLabel(entities),
    refSlug: null,
    // Fix 8-reach: держатели групповой памяти — все её участники (из них выводится reach).
    memberEntityIds: entities.map((entity) => entity.id),
  };
}

function formatGroupSubjectLabel(entities: readonly StoryEntityRow[]): string {
  const labels = entities.map((entity) => characterMemorySubject(entity).label);

  if (labels.length <= 2) {
    return labels.join(' и ');
  }

  return `${labels.slice(0, -1).join(', ')} и ${labels.at(-1)}`;
}

function normalizeCompletionMemoryType(
  type: StoryCompletionMemoryPromotion['type'],
  content: string,
  subject: StoryCompletionMemorySubject,
): StoryCompletionMemoryPromotion['type'] {
  if (type !== 'fact' || subject.kind === 'world') {
    return type;
  }

  return isPreferenceMemoryContent(content) ? 'preference' : 'note';
}

function isPreferenceMemoryContent(content: string): boolean {
  return /(^|[^\p{L}\p{N}_])(?:любит|не любит|предпочитает|нравится|нравятся|ненавидит|избегает)($|[^\p{L}\p{N}_])/iu.test(
    content,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

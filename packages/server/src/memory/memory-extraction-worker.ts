import type { CreateMemoryCandidateInput, Repositories } from '@main/db/repositories';
import { decodeJson } from '@main/db/json';
import type { JsonValue, MessageRow, ProviderModelRow, ProviderRow } from '@main/db/schema';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';
import type { EmbeddingRuntime } from '@main/rag/embedding-runtime';
import { resolveRuntimeChatModel } from '@main/chat/runtime-model-selection';
import { projectStoryMessagesForMemoryVisible } from '@main/story/story-message-projection';
import { candidateReviewConfidenceThreshold, parseMemorySettings } from '@shared/memory-settings';
import { reachSharedWith, reachWorldKnown } from '@shared/story-knowledge-reach';
import { storySceneSessionSettingsSchema } from '@shared/story-settings';
import {
  extractMemoryCandidatesFromMessages,
  type MemoryExtractionKnownItem,
  type MemoryCandidateExtractor,
} from './memory-candidate-extractor';
import {
  dedupeMemoryCandidatesBySimilarity,
  resolveMemoryDedupCosineThreshold,
} from './memory-semantic-dedupe';

export type MemoryExtractionWorkerDependencies = {
  readonly repositories: Repositories;
  readonly jobQueue: PostgresJobQueue;
  readonly extractors?: readonly MemoryCandidateExtractor[];
  readonly llmExtractor?: MemoryCandidateLlmExtractor;
  // Реальный (не hash) рантайм эмбеддингов для семантического дедупа кандидатов: ловит парафраз-
  // повторы, которые токенный near-duplicate пропускает. Undefined/fallback → дедуп пропускается.
  readonly embeddingRuntime?: EmbeddingRuntime;
};

export type MemoryExtractionWorkerResult = {
  readonly candidateCount: number;
  readonly createdCount: number;
  readonly reusedCount: number;
  readonly skippedReason?: 'stale-story-turn';
};

export type MemoryCandidateLlmExtractorInput = {
  readonly messages: readonly MessageRow[];
  readonly scope: {
    readonly projectId: string;
    readonly sessionId: string;
  };
  readonly knownMemory?: readonly MemoryExtractionKnownItem[];
  readonly provider: ProviderRow;
  readonly chatModel: ProviderModelRow;
};

export type MemoryCandidateLlmExtractor = {
  readonly extract: (
    input: MemoryCandidateLlmExtractorInput,
  ) => Promise<readonly CreateMemoryCandidateInput[]>;
};

const defaultRecentMessageLimit = 30;
const maxRecentMessageLimit = 80;
const staleStoryTurnResult = {
  candidateCount: 0,
  createdCount: 0,
  reusedCount: 0,
  skippedReason: 'stale-story-turn',
} as const satisfies MemoryExtractionWorkerResult;

type StoryExtractionJobValidation =
  | {
      readonly status: 'fresh';
      readonly sourceMessages?: readonly MessageRow[];
      readonly fallbackSourceMessageId?: string;
      // Проба свежести (откат перегенерации): контент хода игрока на момент claim. Валидация в
      // claim не спасает от редактирования хода ВО ВРЕМЯ многосекундного LLM-вызова — перед
      // персистом кандидаты сверяются с актуальным контентом и при расхождении отбрасываются
      // (иначе stale-кандидаты из прежнего текста «воскресали» после чистки rollback-каскада).
      readonly freshnessProbe?: { readonly messageId: string; readonly content: string };
    }
  | { readonly status: 'stale' };

function isJsonObject(value: JsonValue): value is Readonly<Record<string, JsonValue>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clampRecentMessageLimit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return defaultRecentMessageLimit;
  }

  return Math.min(Math.max(Math.floor(value), 1), maxRecentMessageLimit);
}

function getRecentMessageLimit(details: JsonValue): number {
  if (!isJsonObject(details)) {
    return defaultRecentMessageLimit;
  }

  return clampRecentMessageLimit(details.limit);
}

function isStoryNarratorTurnJob(details: JsonValue): boolean {
  return isJsonObject(details) && details.source === 'story-narrator-turn';
}

function getStringDetail(details: JsonValue, key: string): string | null {
  if (!isJsonObject(details)) {
    return null;
  }

  const value = details[key];

  return typeof value === 'string' && value.length > 0 ? value : null;
}

function getStringArrayDetail(details: JsonValue, key: string): readonly string[] {
  if (!isJsonObject(details)) {
    return [];
  }

  const value = details[key];

  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
}

export async function claimAndRunMemoryExtractionJob(
  dependencies: MemoryExtractionWorkerDependencies,
): Promise<MemoryExtractionWorkerResult | null> {
  const job = await dependencies.jobQueue.claimNext(['memory.extract']);

  if (job === null) {
    return null;
  }

  try {
    if (job.project_id === null || job.session_id === null) {
      throw new Error('Memory extraction job requires project and session scope.');
    }

    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.2,
      userStatus: 'Читаем последние сообщения',
    });

    const storyValidation = await validateStoryExtractionJob(
      dependencies.repositories,
      job.project_id,
      job.session_id,
      job.details_json,
    );

    if (storyValidation.status === 'stale') {
      await dependencies.jobQueue.updateProgress(job.id, {
        progress: 1,
        userStatus: 'Ход истории больше не требует извлечения памяти',
        detailsPatch: staleStoryTurnResult,
      });
      await dependencies.jobQueue.complete(job.id, staleStoryTurnResult);

      return staleStoryTurnResult;
    }

    const messages =
      storyValidation.sourceMessages ??
      (await dependencies.repositories.messages.listRecentMessages(
        job.session_id,
        getRecentMessageLimit(job.details_json),
      ));
    const scope = {
      projectId: job.project_id,
      sessionId: job.session_id,
    };
    // Ф-M2: кто воспринял ход — reach новой story-памяти ставится на них (write-side изоляция).
    const perceiverEntityIds = getStringArrayDetail(job.details_json, 'perceiverEntityIds');
    const knownMemory = await listKnownMemoryForExtraction(dependencies.repositories, scope);
    const extractedCandidates = await extractCandidatesForJob(
      dependencies,
      messages,
      scope,
      knownMemory,
    );
    const candidates = isStoryNarratorTurnJob(job.details_json)
      ? extractedCandidates.map((candidate) =>
          downgradeStoryProceduralNoiseCandidate(
            normalizeStoryCandidate(
              candidate,
              scope,
              storyValidation.fallbackSourceMessageId,
              perceiverEntityIds,
            ),
          ),
        )
      : extractedCandidates;
    const memorySettings = parseMemorySettings(
      await dependencies.repositories.appSettings.get('memorySettings'),
    );
    const confidenceThreshold = candidateReviewConfidenceThreshold(
      memorySettings.candidateReviewStrictness,
    );
    const candidatesForReview = filterCandidatesAgainstKnownMemory(
      candidates.filter((candidate) => (candidate.confidence ?? 1) >= confidenceThreshold),
      knownMemory,
    );
    // Семантический дедуп поверх токенного: убирает парафраз-повторы (главная боль story-режима).
    // Только при реальном (не fallback) рантайме эмбеддингов; иначе оставляем token-результат.
    const dedupedForReview =
      dependencies.embeddingRuntime !== undefined && !dependencies.embeddingRuntime.isFallback
        ? await dedupeMemoryCandidatesBySimilarity({
            candidates: candidatesForReview,
            knownMemory,
            embeddingRuntime: dependencies.embeddingRuntime,
            threshold: resolveMemoryDedupCosineThreshold(process.env.INFINITY_MEMORY_DEDUP_COSINE),
          })
        : candidatesForReview;

    // Проба свежести перед персистом (откат перегенерации): пока крутился LLM-вызов, ход игрока
    // могли отредактировать (rollback) — кандидаты из ПРЕЖНЕГО текста больше не валидны, а чистка
    // rollback-каскада уже прошла и их не увидит.
    if (storyValidation.status === 'fresh' && storyValidation.freshnessProbe !== undefined) {
      const probe = storyValidation.freshnessProbe;
      const liveMessage = await dependencies.repositories.messages.getMessage(probe.messageId);

      if (liveMessage === null || liveMessage.content !== probe.content) {
        await dependencies.jobQueue.updateProgress(job.id, {
          progress: 1,
          userStatus: 'Ход истории изменился во время извлечения памяти',
          detailsPatch: staleStoryTurnResult,
        });
        await dependencies.jobQueue.complete(job.id, staleStoryTurnResult);

        return staleStoryTurnResult;
      }
    }

    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.65,
      userStatus: 'Сохраняем кандидаты памяти',
      detailsPatch: { candidateCount: dedupedForReview.length },
    });

    const persisted =
      await dependencies.repositories.memory.createMemoryCandidatesFromExtraction(
        dedupedForReview,
      );
    const result = {
      candidateCount: persisted.matchedCount,
      createdCount: persisted.createdCount,
      reusedCount: persisted.reusedCount,
    };
    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.65,
      userStatus: 'Сохраняем кандидаты памяти',
      detailsPatch: result,
    });
    await dependencies.jobQueue.complete(job.id, result);

    return result;
  } catch (error) {
    await dependencies.jobQueue.fail(job.id, error);

    return null;
  }
}

async function validateStoryExtractionJob(
  repositories: Repositories,
  projectId: string,
  sessionId: string,
  details: JsonValue,
): Promise<StoryExtractionJobValidation> {
  if (!isStoryNarratorTurnJob(details)) {
    return { status: 'fresh' };
  }

  const userMessageId = getStringDetail(details, 'userMessageId');
  const assistantMessageId = getStringDetail(details, 'assistantMessageId');

  if (userMessageId === null || assistantMessageId === null) {
    return { status: 'stale' };
  }

  const [session, userMessage, assistantMessage] = await Promise.all([
    repositories.sessions.getSession(sessionId),
    repositories.messages.getMessage(userMessageId),
    repositories.messages.getMessage(assistantMessageId),
  ]);

  if (session === null || session.project_id !== projectId) {
    return { status: 'stale' };
  }

  if (!isStoryScenePlayableForExtraction(session.settings_json)) {
    return { status: 'stale' };
  }

  if (
    userMessage === null ||
    assistantMessage === null ||
    userMessage.project_id !== projectId ||
    userMessage.session_id !== sessionId ||
    assistantMessage.project_id !== projectId ||
    assistantMessage.session_id !== sessionId ||
    userMessage.role !== 'user' ||
    assistantMessage.role !== 'assistant' ||
    userMessage.status !== 'complete' ||
    assistantMessage.status !== 'complete' ||
    assistantMessage.order_index <= userMessage.order_index
  ) {
    return { status: 'stale' };
  }

  // Ф-M4 / №6 A1: generic-память на story-ходах мелет ТОЛЬКО ввод игрока, НЕ прозу нарратора. Проза —
  // это выдумка модели; нарративное знание owns субъективка (per-holder belief/phantom) + экстракторы
  // завершения сцены. Так закрывается дубль «личная↔мировая» (FM2) в корне и режется слоп контекста НПС
  // (№9): фикшен больше не оседает «фактами». assistantMessage всё ещё фетчится/валидируется выше для
  // проверки свежести хода — но в экстракцию не идёт.
  return {
    status: 'fresh',
    sourceMessages: projectStoryMessagesForMemoryVisible([userMessage]),
    fallbackSourceMessageId: userMessage.id,
    freshnessProbe: { messageId: userMessage.id, content: userMessage.content },
  };
}

function isStoryScenePlayableForExtraction(settingsJson: JsonValue): boolean {
  const settings = decodeJson<unknown>(settingsJson);

  if (!isUnknownRecord(settings)) {
    return false;
  }

  const parsed = storySceneSessionSettingsSchema.safeParse(settings.story);

  if (!parsed.success) {
    return false;
  }

  return (
    (parsed.data.phase === 'ready' || parsed.data.phase === 'playing') &&
    !parsed.data.preparationRequired &&
    parsed.data.sceneSetup?.confirmed === true
  );
}

function normalizeStoryCandidate(
  candidate: CreateMemoryCandidateInput,
  scope: {
    readonly projectId: string;
    readonly sessionId: string;
  },
  fallbackSourceMessageId: string | undefined,
  perceiverEntityIds: readonly string[],
): CreateMemoryCandidateInput {
  return {
    ...candidate,
    scopeType: 'session',
    projectId: scope.projectId,
    sessionId: scope.sessionId,
    // Ф-M2: память хода известна только воспринявшим. Пусто (не story-агентная сцена) → мирознаемо, как было.
    reach: perceiverEntityIds.length > 0 ? reachSharedWith(perceiverEntityIds) : reachWorldKnown(),
    ...(candidate.sourceMessageId !== undefined
      ? { sourceMessageId: candidate.sourceMessageId }
      : fallbackSourceMessageId === undefined
        ? {}
        : { sourceMessageId: fallbackSourceMessageId }),
    metadata: withStoryExtractionMetadata(candidate.metadata),
  };
}

function withStoryExtractionMetadata(metadata: unknown): unknown {
  if (!isUnknownRecord(metadata)) {
    return { storySource: 'story-narrator-turn' };
  }

  return {
    ...metadata,
    storySource: 'story-narrator-turn',
  };
}

function isUnknownRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Ф3 (H-C): ~25-30% memoryReflections на story-ходах — процедурный шум переговоров («проявляет
// нетерпение», «планирует начать завтра»), а не исходы. Промпт запрещает это в тексте, но локалка
// его игнорирует — нужна кодовая страховка. Словарь корней узкий/консервативный (лучше пропустить
// шум, чем даунгрейдить легитимный исход) и НЕ импортирован из story/* (чужой скоуп) — префикс-
// матчинг по нижнему регистру реализован здесь локально.
const storyProceduralNoiseRootMarkers = [
  'проявля',
  'иниции',
  'требу',
  'настаива',
  'обсужда',
  'выража',
] as const;
const storyDecisionRootMarkers = [
  'решил',
  'договорил',
  'согласил',
  'пообещал',
  'признал',
] as const;

function tokenizeMemoryCandidateContentWords(content: string): readonly string[] {
  const normalized = content.toLocaleLowerCase('ru').replace(/ё/gu, 'е');

  return normalized.match(/\p{L}+/gu) ?? [];
}

function hasWordStartingWithRoot(
  words: readonly string[],
  roots: readonly string[],
): boolean {
  return words.some((word) => roots.some((root) => word.startsWith(root)));
}

// «Планирует/собирается/намерен» — легитимное знание о намерении НПС само по себе (не дропаем!),
// но БЕЗ маркера принятого решения рядом это тоже процедурный шум одного хода переговоров.
// Формы сужены от ложных срабатываний: голый префикс «намерен» ловил наречие «намеренно»
// («Осип намеренно погасил свет» — durable-истина о прошлом, не намерение), а префикс «собира» —
// нерефлексивное «собирает» («Марта собирает слухи» — устойчивая привычка). Интенциональный смысл
// у «собираться» всегда рефлексивен (собирается/собирался/собираюсь), у «намерен» — краткая форма.
function isStoryUnresolvedIntentionWord(word: string): boolean {
  if (word.startsWith('планир') || word.startsWith('намерева')) {
    return true;
  }

  if (word === 'намерен' || word === 'намерена' || word === 'намерены') {
    return true;
  }

  return word.startsWith('собира') && (word.endsWith('ся') || word.endsWith('сь'));
}

function classifyStoryProceduralNoiseDowngradeReason(content: string): string | null {
  const words = tokenizeMemoryCandidateContentWords(content);

  if (hasWordStartingWithRoot(words, storyProceduralNoiseRootMarkers)) {
    return 'procedural-negotiation-marker';
  }

  if (
    words.some(isStoryUnresolvedIntentionWord) &&
    !hasWordStartingWithRoot(words, storyDecisionRootMarkers)
  ) {
    return 'unresolved-intention-without-decision';
  }

  return null;
}

// НЕ жёсткий дроп: даунгрейд оставляет кандидата видимым (низкий приоритет/заметка), потому что
// «Осип планирует снести причал» — легитимное знание о намерениях НПС, просто не исход этого хода.
function downgradeStoryProceduralNoiseCandidate(
  candidate: CreateMemoryCandidateInput,
): CreateMemoryCandidateInput {
  const downgradeReason = classifyStoryProceduralNoiseDowngradeReason(candidate.content);

  if (downgradeReason === null) {
    return candidate;
  }

  return {
    ...candidate,
    type: 'note',
    confidence: 0.3,
    metadata: withProceduralNoiseDowngradeMetadata(candidate.metadata, downgradeReason),
  };
}

function withProceduralNoiseDowngradeMetadata(
  metadata: unknown,
  downgradeReason: string,
): unknown {
  const base = isUnknownRecord(metadata) ? metadata : {};

  return {
    ...base,
    downgradeReason,
  };
}

async function extractCandidatesForJob(
  dependencies: MemoryExtractionWorkerDependencies,
  messages: readonly MessageRow[],
  scope: {
    readonly projectId: string;
    readonly sessionId: string;
  },
  knownMemory: readonly MemoryExtractionKnownItem[],
): Promise<readonly CreateMemoryCandidateInput[]> {
  if (dependencies.llmExtractor !== undefined) {
    try {
      const project = await dependencies.repositories.projects.getProject(scope.projectId);
      const session = await dependencies.repositories.sessions.getSession(scope.sessionId);

      if (project === null || session === null || session.project_id !== project.id) {
        throw new Error('Memory extraction project or session is unavailable.');
      }

      const modelSelection = await resolveRuntimeChatModel({
        repositories: dependencies.repositories,
        project,
        session,
      });

      if (modelSelection !== null) {
        const llmCandidates = await dependencies.llmExtractor.extract({
          messages,
          scope,
          knownMemory,
          provider: modelSelection.provider,
          chatModel: modelSelection.chatModel,
        });

        if (llmCandidates.length > 0) {
          return llmCandidates;
        }
      }
    } catch {
      // Fall through to deterministic markers so extraction jobs remain best-effort.
    }
  }

  return dependencies.extractors === undefined
    ? extractMemoryCandidatesFromMessages(messages, scope)
    : extractMemoryCandidatesFromMessages(messages, scope, {
        extractors: dependencies.extractors,
      });
}

async function listKnownMemoryForExtraction(
  repositories: Repositories,
  scope: {
    readonly projectId: string;
    readonly sessionId: string;
  },
): Promise<readonly MemoryExtractionKnownItem[]> {
  const [projectMemory, sessionMemory, pendingCandidates] = await Promise.all([
    repositories.memory.listActiveMemory({
      scopeType: 'project',
      projectId: scope.projectId,
    }),
    repositories.memory.listActiveMemory({
      scopeType: 'session',
      projectId: scope.projectId,
      sessionId: scope.sessionId,
    }),
    repositories.memory.listCandidates({
      projectId: scope.projectId,
      sessionId: scope.sessionId,
      status: 'pending',
    }),
  ]);
  const knownItems: MemoryExtractionKnownItem[] = [
    ...projectMemory.map((item) => ({
      source: 'active-memory' as const,
      type: item.type,
      content: item.content,
    })),
    ...sessionMemory.map((item) => ({
      source: 'active-memory' as const,
      type: item.type,
      content: item.content,
    })),
    ...pendingCandidates.map((candidate) => ({
      source: 'pending-candidate' as const,
      type: candidate.type,
      content: candidate.content,
    })),
  ];

  return dedupeKnownMemoryItems(knownItems);
}

function dedupeKnownMemoryItems(
  items: readonly MemoryExtractionKnownItem[],
): readonly MemoryExtractionKnownItem[] {
  const seen = new Set<string>();
  const result: MemoryExtractionKnownItem[] = [];

  for (const item of items) {
    const content = item.content.trim();

    if (content.length === 0) {
      continue;
    }

    const key = `${item.type}:${normalizeMemoryText(content)}`;

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    result.push({ ...item, content });
  }

  return result;
}

function filterCandidatesAgainstKnownMemory(
  candidates: readonly CreateMemoryCandidateInput[],
  knownMemory: readonly MemoryExtractionKnownItem[],
): readonly CreateMemoryCandidateInput[] {
  const acceptedKnown = [...knownMemory];
  const result: CreateMemoryCandidateInput[] = [];

  for (const candidate of candidates) {
    if (isKnownMemoryDuplicate(candidate, acceptedKnown)) {
      continue;
    }

    result.push(candidate);
    acceptedKnown.push({
      source: 'pending-candidate',
      type: candidate.type,
      content: candidate.content,
    });
  }

  return result;
}

function isKnownMemoryDuplicate(
  candidate: CreateMemoryCandidateInput,
  knownMemory: readonly MemoryExtractionKnownItem[],
): boolean {
  return knownMemory.some((item) => {
    if (item.type !== candidate.type) {
      return false;
    }

    const candidateContent = normalizeMemoryText(candidate.content);
    const knownContent = normalizeMemoryText(item.content);

    if (candidateContent.length === 0 || knownContent.length === 0) {
      return false;
    }

    if (candidateContent === knownContent) {
      return item.source !== 'pending-candidate';
    }

    return areNormalizedMemoryContentsNearDuplicate(candidateContent, knownContent);
  });
}

const memoryDuplicateStopwords = new Set([
  'а',
  'без',
  'бы',
  'в',
  'во',
  'для',
  'до',
  'его',
  'ее',
  'её',
  'же',
  'за',
  'и',
  'из',
  'им',
  'их',
  'к',
  'как',
  'ко',
  'на',
  'не',
  'но',
  'о',
  'об',
  'он',
  'она',
  'от',
  'по',
  'с',
  'со',
  'так',
  'то',
  'у',
  'что',
  'это',
]);

function areNormalizedMemoryContentsNearDuplicate(first: string, second: string): boolean {
  const firstTokens = memoryTokenSet(first);
  const secondTokens = memoryTokenSet(second);

  if (firstTokens.size < 3 || secondTokens.size < 3) {
    return false;
  }

  const overlap = countTokenOverlap(firstTokens, secondTokens);
  const containment = overlap / Math.min(firstTokens.size, secondTokens.size);
  const jaccard = overlap / (firstTokens.size + secondTokens.size - overlap);

  return containment >= 0.82 && jaccard >= 0.68;
}

function normalizeMemoryText(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase('ru')
    .replace(/ё/gu, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function memoryTokenSet(value: string): ReadonlySet<string> {
  const tokens = value
    .split(' ')
    .map((token) => stemMemoryToken(token))
    .filter((token) => token.length > 2 && !memoryDuplicateStopwords.has(token));

  return new Set(tokens);
}

const memoryTokenSuffixes = [
  'ированием',
  'ирование',
  'ировании',
  'ировать',
  'ениями',
  'ение',
  'ением',
  'ениях',
  'иями',
  'ями',
  'ами',
  'ого',
  'ему',
  'ими',
  'ыми',
  'ая',
  'яя',
  'ый',
  'ой',
  'ых',
  'их',
  'ом',
  'ем',
  'ам',
  'ям',
  'ах',
  'ях',
  'ое',
  'ее',
  'ые',
  'ие',
  'а',
  'я',
  'ы',
  'и',
  'у',
  'ю',
  'е',
  'о',
];

function stemMemoryToken(token: string): string {
  if (token.length <= 5) {
    return token;
  }

  for (const suffix of memoryTokenSuffixes) {
    if (token.endsWith(suffix) && token.length - suffix.length >= 4) {
      return token.slice(0, -suffix.length);
    }
  }

  return token;
}

function countTokenOverlap(first: ReadonlySet<string>, second: ReadonlySet<string>): number {
  let overlap = 0;

  for (const token of first) {
    if (hasSimilarToken(token, second)) {
      overlap += 1;
    }
  }

  return overlap;
}

function hasSimilarToken(token: string, tokens: ReadonlySet<string>): boolean {
  for (const candidate of tokens) {
    if (token === candidate || areTokensSimilar(token, candidate)) {
      return true;
    }
  }

  return false;
}

function areTokensSimilar(first: string, second: string): boolean {
  const shortest = Math.min(first.length, second.length);

  if (shortest < 6) {
    return false;
  }

  let prefixLength = 0;

  while (
    prefixLength < shortest &&
    first[prefixLength] !== undefined &&
    first[prefixLength] === second[prefixLength]
  ) {
    prefixLength += 1;
  }

  return prefixLength >= 6 && prefixLength / shortest >= 0.75;
}

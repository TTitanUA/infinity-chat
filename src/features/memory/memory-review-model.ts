import type { IpcResponse } from '@shared/ipc';

type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];
type MemoryCandidate = IpcResponse<'memory:listCandidates'>[number];
type MemoryType = MemoryItem['type'];
type MemoryScope = MemoryItem['scopeType'];
type MemorySourceType = MemoryItem['sourceType'];
type CandidateStatus = IpcResponse<'memory:listCandidates'>[number]['status'];
type WritableMemoryScope = Extract<MemoryScope, 'project' | 'session' | 'user'>;
type JournalEntry = IpcResponse<'journal:list'>['entries'][number];
type JsonRecord = Readonly<Record<string, unknown>>;

export type CandidateConfidenceFilter = 'all' | 'high' | 'medium' | 'low' | 'unknown';
export type CandidateSourceFilter = 'all' | MemoryCandidate['sourceType'];
export type CandidateTypeFilter = 'all' | MemoryType;

export type CandidateReviewFilters = {
  readonly confidence: CandidateConfidenceFilter;
  readonly query: string;
  readonly sourceType: CandidateSourceFilter;
  readonly type: CandidateTypeFilter;
};

export type CandidateProvenance = {
  readonly confidence: string | null;
  readonly createdAt: string;
  readonly extractor: string | null;
  readonly source: string;
  readonly sourceRef: string;
};

export type MemoryDebugMemoryRef = {
  readonly id: string;
  readonly scopeType: MemoryScope | null;
  readonly type: MemoryType | null;
  readonly sourceType: MemorySourceType | null;
  readonly pinned: boolean | null;
  readonly priority: number | null;
  readonly confidence: number | null;
  readonly preview: string | null;
};

export type MemoryDebugFailure = {
  readonly area: 'memory' | 'files';
  readonly message: string;
};

export type MemoryContextDebugRun = {
  readonly runId: string;
  readonly createdAt: string;
  readonly memoryEnabled: boolean | null;
  readonly pinnedMemory: readonly MemoryDebugMemoryRef[];
  readonly relevantMemory: readonly MemoryDebugMemoryRef[];
  readonly activeSummaryId: string | null;
  readonly fileContextCount: number | null;
  readonly retrievalFailures: readonly MemoryDebugFailure[];
};

export type MemoryContextDebugState = {
  readonly latest: MemoryContextDebugRun | null;
};

const memoryTypeLabels: Record<MemoryType, string> = {
  fact: 'Факт',
  note: 'Заметка',
  preference: 'Предпочтение',
  'project-state': 'Состояние проекта',
  rule: 'Правило',
  'session-state': 'Состояние сессии',
};

const memoryScopeLabels: Record<MemoryScope, string> = {
  file: 'Файл',
  project: 'Проект',
  session: 'Сессия',
  user: 'Пользователь',
};

const memorySourceLabels: Record<MemorySourceType, string> = {
  file: 'Из файла',
  manual: 'Вручную',
  message: 'Из сообщения',
  summary: 'Из summary',
};

const candidateStatusLabels: Record<CandidateStatus, string> = {
  approved: 'Подтвержден',
  edited: 'Изменен',
  pending: 'Ждет проверки',
  rejected: 'Отклонен',
};

const candidateConfidenceFilterLabels: Record<CandidateConfidenceFilter, string> = {
  all: 'Любая',
  high: 'Высокая',
  low: 'Низкая',
  medium: 'Средняя',
  unknown: 'Без оценки',
};

const writableScopeDescriptions: Record<WritableMemoryScope, string> = {
  project: 'Запись будет доступна всему проекту и будущим сессиям.',
  session: 'Запись будет привязана к текущей сессии и ее контексту.',
  user: 'Запись описывает пользователя и может использоваться шире проекта.',
};

const memoryTypesByScope: Record<WritableMemoryScope, readonly MemoryType[]> = {
  project: ['fact', 'preference', 'rule', 'note', 'project-state'],
  session: ['fact', 'note', 'rule', 'session-state'],
  user: ['preference', 'fact', 'note'],
};

const memoryContextDebugEvents = new Set([
  'chat.memory_context.retrieved',
  'chat.memory_context.failed',
  'chat.file_context.retrieved',
  'chat.file_context.failed',
]);

const genericContextRetrievalFailureMessage = 'Ошибка извлечения контекста.';
const sensitiveFailureMessagePatterns: readonly RegExp[] = [
  /[a-z]:\\[^\s]+/i,
  /local[\s_-]*path/i,
  /storage[\s_-]*key/i,
  /api[\s_-]*key/i,
  /password/i,
  /secret/i,
  /token/i,
  /qdrant/i,
  /hash/i,
  /sha[\s_-]*256/i,
];

export function describeMemoryType(type: MemoryType): string {
  return memoryTypeLabels[type];
}

export function describeMemoryScope(scope: MemoryScope): string {
  return memoryScopeLabels[scope];
}

export function describeMemoryScopeDetails(scope: WritableMemoryScope): string {
  return writableScopeDescriptions[scope];
}

export function describeCandidateStatus(status: CandidateStatus): string {
  return candidateStatusLabels[status];
}

export function describeCandidateConfidenceFilter(filter: CandidateConfidenceFilter): string {
  return candidateConfidenceFilterLabels[filter];
}

export function buildMemorySourceLabel(input: { readonly sourceType: MemorySourceType }): string {
  return memorySourceLabels[input.sourceType];
}

export function sortMemoryItemsForReview(items: readonly MemoryItem[]): MemoryItem[] {
  return [...items].sort((left, right) => {
    if (left.pinned !== right.pinned) {
      return left.pinned ? -1 : 1;
    }

    if (left.priority !== right.priority) {
      return right.priority - left.priority;
    }

    return right.updatedAt.localeCompare(left.updatedAt);
  });
}

export const sortMemoryItems = sortMemoryItemsForReview;

export function filterMemoryItemsForReview(
  items: readonly MemoryItem[],
  query: string,
): MemoryItem[] {
  const normalizedQuery = normalizeSearch(query);

  if (normalizedQuery.length === 0) {
    return [...items];
  }

  return items.filter((item) =>
    normalizeSearch(
      [
        item.content,
        describeMemoryType(item.type),
        describeMemoryScope(item.scopeType),
        buildMemorySourceLabel(item),
      ].join(' '),
    ).includes(normalizedQuery),
  );
}

export function filterMemoryCandidatesForReview(
  candidates: readonly MemoryCandidate[],
  filtersOrQuery: CandidateReviewFilters | string,
): MemoryCandidate[] {
  const filters =
    typeof filtersOrQuery === 'string'
      ? ({
          confidence: 'all',
          query: filtersOrQuery,
          sourceType: 'all',
          type: 'all',
        } satisfies CandidateReviewFilters)
      : filtersOrQuery;
  const normalizedQuery = normalizeSearch(filters.query);

  return candidates.filter((candidate) => {
    if (filters.sourceType !== 'all' && candidate.sourceType !== filters.sourceType) {
      return false;
    }

    if (filters.type !== 'all' && candidate.type !== filters.type) {
      return false;
    }

    if (!matchesCandidateConfidenceFilter(candidate.confidence, filters.confidence)) {
      return false;
    }

    if (normalizedQuery.length === 0) {
      return true;
    }

    return normalizeSearch(buildCandidateSearchText(candidate)).includes(normalizedQuery);
  });
}

export function getMemoryTypesForScope(scope: WritableMemoryScope): readonly MemoryType[] {
  return memoryTypesByScope[scope];
}

export function describePriority(priority: number): string {
  if (priority < 0) {
    return 'низкий приоритет';
  }

  if (priority > 0) {
    return 'высокий приоритет';
  }

  return 'обычный приоритет';
}

export function describeMemoryCombination(input: {
  readonly priority: number;
  readonly scopeType: WritableMemoryScope;
  readonly type: MemoryType;
}): string {
  const priority =
    input.priority < 0
      ? 'низким приоритетом'
      : input.priority > 0
        ? 'высоким приоритетом'
        : 'обычным приоритетом';

  return `${describeMemoryType(input.type)} с ${priority} в области "${describeMemoryScope(input.scopeType)}".`;
}

export function formatConfidence(confidence: number | null): string | null {
  if (confidence === null) {
    return null;
  }

  return `${Math.round(confidence * 100)}%`;
}

export function getCandidateExtractorName(candidate: MemoryCandidate): string | null {
  const metadata = toRecord(candidate.metadata);

  if (metadata === null) {
    return null;
  }

  return readString(metadata.extractor);
}

export function buildCandidateProvenance(candidate: MemoryCandidate): CandidateProvenance {
  const source = buildMemorySourceLabel(candidate);

  return {
    confidence: formatConfidence(candidate.confidence),
    createdAt: candidate.createdAt,
    extractor: getCandidateExtractorName(candidate),
    source,
    sourceRef: candidate.sourceMessageId ?? candidate.sourceFileId ?? source,
  };
}

export function describeMemoryEventType(eventType: string): string {
  const eventLabels: Record<string, string> = {
    'memory.candidate.approved': 'Кандидат подтвержден',
    'memory.candidate.created': 'Кандидат найден',
    'memory.candidate.rejected': 'Кандидат отклонен',
    'memory.created': 'Запись создана',
    'memory.deleted': 'Запись удалена',
    'memory.pinned': 'Запись закреплена',
    'memory.unpinned': 'Запись откреплена',
    'memory.updated': 'Запись изменена',
  };

  return eventLabels[eventType] ?? 'Событие памяти';
}

export function buildMemoryContextDebugState(input: {
  readonly entries: IpcResponse<'journal:list'>['entries'];
  readonly memoryItems: IpcResponse<'memory:listProjectMemory'>;
}): MemoryContextDebugState {
  const previewsById = new Map<string, string>();

  for (const item of input.memoryItems) {
    previewsById.set(item.id, normalizeShortText(item.content));
  }

  const runs = new Map<string, MutableMemoryContextDebugRun>();

  for (const entry of input.entries) {
    const runId = entry.runId;

    if (!memoryContextDebugEvents.has(entry.event) || runId === null) {
      continue;
    }

    const run = getOrCreateDebugRun(runs, runId, entry.createdAt);

    if (entry.createdAt.localeCompare(run.createdAt) > 0) {
      run.createdAt = entry.createdAt;
    }

    if (entry.event === 'chat.memory_context.retrieved') {
      applyMemoryContextRetrieved(run, entry, previewsById);
      continue;
    }

    if (entry.event === 'chat.file_context.retrieved') {
      applyFileContextRetrieved(run, entry);
      continue;
    }

    if (entry.event === 'chat.memory_context.failed') {
      run.retrievalFailures.push({
        area: 'memory',
        message: getFailureMessage(entry),
      });
      continue;
    }

    run.retrievalFailures.push({
      area: 'files',
      message: getFailureMessage(entry),
    });
  }

  const latest = [...runs.values()].sort((left, right) =>
    right.createdAt.localeCompare(left.createdAt),
  )[0];

  if (latest === undefined) {
    return { latest: null };
  }

  return {
    latest: {
      runId: latest.runId,
      createdAt: latest.createdAt,
      memoryEnabled: latest.memoryEnabled,
      pinnedMemory: latest.pinnedMemory,
      relevantMemory: latest.relevantMemory,
      activeSummaryId: latest.activeSummaryId,
      fileContextCount: latest.fileContextCount,
      retrievalFailures: latest.retrievalFailures,
    },
  };
}

export function describeMemoryDebugRunStatus(enabled: boolean | null | undefined): string {
  if (enabled === true) {
    return 'Память включена';
  }

  if (enabled === false) {
    return 'Память отключена';
  }

  return 'Статус памяти неизвестен';
}

export function describeMemoryDebugFailureArea(area: MemoryDebugFailure['area']): string {
  return area === 'memory' ? 'Память' : 'Файлы';
}

function normalizeSearch(value: string): string {
  return value.trim().toLocaleLowerCase('ru-RU');
}

function matchesCandidateConfidenceFilter(
  confidence: number | null,
  filter: CandidateConfidenceFilter,
): boolean {
  if (filter === 'all') {
    return true;
  }

  if (filter === 'unknown') {
    return confidence === null;
  }

  if (confidence === null) {
    return false;
  }

  if (filter === 'high') {
    return confidence >= 0.8;
  }

  if (filter === 'medium') {
    return confidence >= 0.5 && confidence < 0.8;
  }

  return confidence < 0.5;
}

function buildCandidateSearchText(candidate: MemoryCandidate): string {
  const confidenceLabel =
    formatConfidence(candidate.confidence) ?? describeCandidateConfidenceFilter('unknown');

  return [
    candidate.content,
    describeMemoryType(candidate.type),
    describeMemoryScope(candidate.scopeType),
    buildMemorySourceLabel(candidate),
    describeCandidateStatus(candidate.status),
    candidate.sourceMessageId,
    candidate.sourceFileId,
    confidenceLabel,
    getCandidateExtractorName(candidate),
  ]
    .filter((value): value is string => typeof value === 'string')
    .join(' ');
}

type MutableMemoryContextDebugRun = {
  runId: string;
  createdAt: string;
  memoryEnabled: boolean | null;
  pinnedMemory: MemoryDebugMemoryRef[];
  relevantMemory: MemoryDebugMemoryRef[];
  activeSummaryId: string | null;
  fileContextCount: number | null;
  retrievalFailures: MemoryDebugFailure[];
};

function getOrCreateDebugRun(
  runs: Map<string, MutableMemoryContextDebugRun>,
  runId: string,
  createdAt: string,
): MutableMemoryContextDebugRun {
  const existing = runs.get(runId);

  if (existing !== undefined) {
    return existing;
  }

  const run: MutableMemoryContextDebugRun = {
    runId,
    createdAt,
    memoryEnabled: null,
    pinnedMemory: [],
    relevantMemory: [],
    activeSummaryId: null,
    fileContextCount: null,
    retrievalFailures: [],
  };

  runs.set(runId, run);

  return run;
}

function applyMemoryContextRetrieved(
  run: MutableMemoryContextDebugRun,
  entry: JournalEntry,
  previewsById: ReadonlyMap<string, string>,
): void {
  const details = toRecord(entry.details);
  const enabled = details === null ? null : details.enabled;

  if (typeof enabled === 'boolean') {
    run.memoryEnabled = enabled;
  }

  const payload = toRecord(entry.payload);
  const memoryContext = payload === null ? null : toRecord(payload.memoryContext);

  if (memoryContext === null) {
    return;
  }

  run.pinnedMemory = readMemoryDebugRefs(memoryContext.pinned, previewsById);
  run.relevantMemory = readMemoryDebugRefs(memoryContext.relevant, previewsById);

  const summary = toRecord(memoryContext.summary);
  const payloadSummaryId = summary === null ? null : readString(summary.id);
  const detailsSummaryId = details === null ? null : readString(details.summaryId);

  run.activeSummaryId = payloadSummaryId ?? detailsSummaryId;
}

function applyFileContextRetrieved(run: MutableMemoryContextDebugRun, entry: JournalEntry): void {
  const details = toRecord(entry.details);
  const chunkCount = details === null ? null : details.chunkCount;

  if (typeof chunkCount === 'number' && Number.isFinite(chunkCount)) {
    run.fileContextCount = chunkCount;
  }
}

function readMemoryDebugRefs(
  value: unknown,
  previewsById: ReadonlyMap<string, string>,
): MemoryDebugMemoryRef[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item) => {
    const record = toRecord(item);

    if (record === null) {
      return [];
    }

    const id = readString(record.id);

    if (id === null) {
      return [];
    }

    return [
      {
        id,
        scopeType: readMemoryScope(record.scopeType),
        type: readMemoryType(record.type),
        sourceType: readMemorySourceType(record.sourceType),
        pinned: typeof record.pinned === 'boolean' ? record.pinned : null,
        priority: typeof record.priority === 'number' ? record.priority : null,
        confidence:
          typeof record.confidence === 'number' || record.confidence === null
            ? record.confidence
            : null,
        preview: previewsById.get(id) ?? null,
      },
    ];
  });
}

function getFailureMessage(entry: JournalEntry): string {
  const error = toRecord(entry.error);
  const errorMessage = error === null ? null : readString(error.message);

  return sanitizeFailureMessage(errorMessage ?? entry.message);
}

function sanitizeFailureMessage(value: string): string {
  const normalized = normalizeShortText(value);

  if (sensitiveFailureMessagePatterns.some((pattern) => pattern.test(normalized))) {
    return genericContextRetrievalFailureMessage;
  }

  return normalized;
}

function normalizeShortText(value: string): string {
  const normalized = value.trim().replace(/\s+/g, ' ');

  if (normalized.length <= 120) {
    return normalized;
  }

  return `${normalized.slice(0, 120)}...`;
}

function toRecord(value: unknown): JsonRecord | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  return value as JsonRecord;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readMemoryScope(value: unknown): MemoryScope | null {
  return typeof value === 'string' && value in memoryScopeLabels ? (value as MemoryScope) : null;
}

function readMemoryType(value: unknown): MemoryType | null {
  return typeof value === 'string' && value in memoryTypeLabels ? (value as MemoryType) : null;
}

function readMemorySourceType(value: unknown): MemorySourceType | null {
  return typeof value === 'string' && value in memorySourceLabels
    ? (value as MemorySourceType)
    : null;
}

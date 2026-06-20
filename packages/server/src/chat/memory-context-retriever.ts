import type { Repositories } from '@main/db/repositories';
import type { MemoryItemRow, SummaryRow } from '@main/db/schema';
import type { ProjectMemoryFilters } from '@main/projects/project-configuration';
import type { ProviderChatMessage } from '@main/providers/types';
import { qdrantCollections } from '@main/rag/qdrant-collections';
import type { SemanticIndex } from '@main/rag/semantic-index';
import type { MemoryEmbeddingRuntime } from '@main/memory/memory-semantic-indexer';
import { estimateTextTokens, trimTextToTokenBudget } from './context-budget';

const SEARCH_LIMIT = 32;
const MAX_PINNED_ITEMS = 12;
const MAX_RELEVANT_ITEMS = 6;

export const DEFAULT_MEMORY_RETRIEVAL_BUDGET: MemoryRetrievalBudget = {
  pinnedMemoryTokens: 1200,
  relevantMemoryTokens: 280,
  summaryTokens: 1500,
  maxPinnedItems: MAX_PINNED_ITEMS,
  maxRelevantItems: MAX_RELEVANT_ITEMS,
};

export type MemoryRetrievalBudget = {
  readonly pinnedMemoryTokens: number;
  readonly relevantMemoryTokens: number;
  readonly summaryTokens: number;
  readonly maxPinnedItems: number;
  readonly maxRelevantItems: number;
};

export type MemoryRetrievalDecisionReason =
  | 'pinned'
  | 'semantic-hit'
  | 'summary'
  | 'inactive'
  | 'superseded'
  | 'not-visible'
  | 'pinned-duplicate'
  | 'budget-exhausted'
  | 'reranked';

export type MemoryRetrievalDecision = {
  readonly id: string;
  readonly scopeType: MemoryItemRow['scope_type'];
  readonly type: MemoryItemRow['type'];
  readonly sourceType: MemoryItemRow['source_type'];
  readonly reason: MemoryRetrievalDecisionReason;
  readonly tokenEstimate: number;
  readonly score?: number;
  readonly truncated?: boolean;
};

export type MemoryRerankerSelection = {
  readonly modelId: string;
  readonly providerModelId: string;
  readonly contextWindow: number | null;
  readonly endpoint?: string;
  readonly apiKey?: string;
  readonly model?: string;
};

export type MemoryRerankerCandidate = {
  readonly id: string;
  readonly score: number;
  readonly content: string;
  readonly scopeType: MemoryItemRow['scope_type'];
  readonly type: MemoryItemRow['type'];
  readonly sourceType: MemoryItemRow['source_type'];
  readonly priority: number;
  readonly confidence: number | null;
  readonly metadataJson: MemoryItemRow['metadata_json'];
};

export type MemoryRerankerResult = {
  readonly id: string;
  readonly score?: number;
};

export type MemoryReranker = {
  readonly rerankMemory: (input: {
    readonly query: string;
    readonly reranker: MemoryRerankerSelection;
    readonly candidates: readonly MemoryRerankerCandidate[];
  }) => Promise<readonly MemoryRerankerResult[]>;
};

export type MemoryRerankerDebug =
  | {
      readonly configured: false;
      readonly applied: false;
    }
  | {
      readonly configured: true;
      readonly applied: false;
      readonly modelId: string;
      readonly reason?: 'no-local-reranker-runtime' | 'reranker-failed';
    }
  | {
      readonly configured: true;
      readonly applied: true;
      readonly modelId: string;
    };

export type MemoryRetrievalDebug = {
  readonly budget: MemoryRetrievalBudget;
  readonly selected: readonly MemoryRetrievalDecision[];
  readonly dropped: readonly MemoryRetrievalDecision[];
  readonly reranker: MemoryRerankerDebug;
};

export type RetrievedMemoryContext = {
  readonly pinnedItems: readonly MemoryItemRow[];
  readonly relevantItems: readonly MemoryItemRow[];
  readonly summary: SummaryRow | null;
  readonly pinnedMessage: ProviderChatMessage | null;
  readonly relevantMessage: ProviderChatMessage | null;
  readonly summaryMessage: ProviderChatMessage | null;
  readonly messages: readonly ProviderChatMessage[];
  readonly debug: MemoryRetrievalDebug;
};

export type RetrieveMemoryContextInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly query: string;
  readonly enabled: boolean;
  readonly selectedModelContextWindow?: number | null;
  readonly filters?: ProjectMemoryFilters;
  readonly referencedFileIds?: readonly string[];
  readonly budget?: MemoryRetrievalBudget;
  readonly reranker?: MemoryRerankerSelection;
};

export type MemoryContextRetriever = {
  readonly retrieve: (input: RetrieveMemoryContextInput) => Promise<RetrievedMemoryContext>;
};

export type MemoryContextRetrieverDependencies = {
  readonly repositories: Pick<Repositories, 'memory' | 'summaries'>;
  readonly embeddingRuntime: MemoryEmbeddingRuntime;
  readonly semanticIndex: SemanticIndex;
  readonly reranker?: MemoryReranker;
};

type SemanticMemoryHit = {
  readonly id: string;
  readonly score: number;
};

type RelevantMemoryCandidate = {
  readonly row: MemoryItemRow;
  readonly score: number;
  readonly rerankerScore?: number;
  readonly reranked?: boolean;
};

export function createMemoryContextRetriever(
  dependencies: MemoryContextRetrieverDependencies,
): MemoryContextRetriever {
  return {
    async retrieve(input) {
      const budget = normalizeMemoryRetrievalBudget(input.budget);

      if (!input.enabled) {
        return emptyMemoryContext(createMemoryRetrievalDebug(budget, [], [], input.reranker));
      }

      const referencedFileIds = normalizeReferencedFileIds(input.referencedFileIds);
      const visibleMemory = filterFileMemoryByReferencedFileIds(
        filterMemoryItemsForProjectSettings(
          filterSupersededMemoryItems(
            await dependencies.repositories.memory.listProjectMemory({
              projectId: input.projectId,
              sessionId: input.sessionId,
            }),
          ),
          input.filters,
        ),
        referencedFileIds,
      );
      const selected: MemoryRetrievalDecision[] = [];
      const dropped: MemoryRetrievalDecision[] = [];
      const pinnedItems = selectPinnedMemoryItems(visibleMemory, budget, selected, dropped);
      const pinnedIds = new Set(visibleMemory.filter((item) => item.pinned).map((item) => item.id));
      const [vector] = await dependencies.embeddingRuntime.embed([input.query]);
      const relevantResult =
        vector === undefined
          ? {
              items: [],
              reranker: createRerankerDebug(input.reranker, dependencies.reranker),
            }
          : await retrieveRelevantItems(
              dependencies,
              input,
              visibleMemory,
              pinnedIds,
              vector,
              budget,
              selected,
              dropped,
            );
      const summary = selectSummary(
        await dependencies.repositories.summaries.getActiveSessionSummary(input.sessionId),
        budget,
        selected,
      );
      const pinnedMessage = buildPinnedMemoryMessage(pinnedItems);
      const relevantMessage = buildRelevantMemoryMessage(relevantResult.items);
      const summaryMessage = buildSummaryMessage(summary);
      const messages = [
        optionalMessage(pinnedMessage),
        optionalMessage(relevantMessage),
        optionalMessage(summaryMessage),
      ].filter((message): message is ProviderChatMessage => message !== null);

      return {
        pinnedItems,
        relevantItems: relevantResult.items,
        summary,
        pinnedMessage,
        relevantMessage,
        summaryMessage,
        messages,
        debug: createMemoryRetrievalDebug(budget, selected, dropped, input.reranker, {
          reranker: relevantResult.reranker,
        }),
      };
    },
  };
}

async function retrieveRelevantItems(
  dependencies: MemoryContextRetrieverDependencies,
  input: RetrieveMemoryContextInput,
  visibleMemory: readonly MemoryItemRow[],
  pinnedIds: ReadonlySet<string>,
  vector: readonly number[],
  budget: MemoryRetrievalBudget,
  selected: MemoryRetrievalDecision[],
  dropped: MemoryRetrievalDecision[],
): Promise<{ readonly items: MemoryItemRow[]; readonly reranker: MemoryRerankerDebug }> {
  const hits = await searchVisibleMemoryHits(dependencies, input, visibleMemory, vector);

  if (hits.length === 0) {
    return {
      items: [],
      reranker: createRerankerDebug(input.reranker, dependencies.reranker),
    };
  }

  const hitScoreById = new Map(hits.map((hit) => [hit.id, hit.score]));
  const visibleIds = new Set(visibleMemory.map((item) => item.id));
  const rows = await dependencies.repositories.memory.listMemoryItemsByIds(
    hits.map((hit) => hit.id),
  );
  const candidates: RelevantMemoryCandidate[] = [];

  for (const row of rows) {
    const score = hitScoreById.get(row.id) ?? 0;

    if (isSupersededMemoryItem(row)) {
      dropped.push(
        toMemoryRetrievalDecision(row, 'superseded', estimateTextTokens(row.content), {
          score,
        }),
      );
      continue;
    }

    if (row.status !== 'active') {
      dropped.push(
        toMemoryRetrievalDecision(row, 'inactive', estimateTextTokens(row.content), {
          score,
        }),
      );
      continue;
    }

    if (pinnedIds.has(row.id)) {
      dropped.push(
        toMemoryRetrievalDecision(row, 'pinned-duplicate', estimateTextTokens(row.content), {
          score,
        }),
      );
      continue;
    }

    if (!visibleIds.has(row.id) || !isVisibleToSession(row, input)) {
      dropped.push(
        toMemoryRetrievalDecision(row, 'not-visible', estimateTextTokens(row.content), {
          score,
        }),
      );
      continue;
    }

    candidates.push({ row, score });
  }

  const rerankResult = await rerankRelevantCandidates(
    dependencies,
    input,
    candidates,
    createRerankerDebug(input.reranker, dependencies.reranker),
  );

  return {
    items: selectRelevantMemoryItems(rerankResult.candidates, budget, selected, dropped),
    reranker: rerankResult.reranker,
  };
}

async function searchVisibleMemoryHits(
  dependencies: MemoryContextRetrieverDependencies,
  input: RetrieveMemoryContextInput,
  visibleMemory: readonly MemoryItemRow[],
  vector: readonly number[],
): Promise<SemanticMemoryHit[]> {
  const hasGlobalUserMemory = visibleMemory.some((item) => item.scope_type === 'user');
  const hasProjectMemory = visibleMemory.some((item) => item.scope_type === 'project');
  const hasSessionMemory = visibleMemory.some((item) => item.scope_type === 'session');
  const referencedFileIds = normalizeReferencedFileIds(input.referencedFileIds);
  const searches: Promise<readonly SemanticMemoryHit[]>[] = [];

  if (hasGlobalUserMemory) {
    searches.push(
      dependencies.semanticIndex.search(qdrantCollections.memories, {
        vector,
        limit: SEARCH_LIMIT,
        filter: { scopeType: 'user', status: 'active' },
      }),
    );
  }

  if (hasProjectMemory) {
    searches.push(
      dependencies.semanticIndex.search(qdrantCollections.memories, {
        vector,
        limit: SEARCH_LIMIT,
        filter: { scopeType: 'project', projectId: input.projectId, status: 'active' },
      }),
    );
  }

  if (hasSessionMemory) {
    searches.push(
      dependencies.semanticIndex.search(qdrantCollections.memories, {
        vector,
        limit: SEARCH_LIMIT,
        filter: {
          scopeType: 'session',
          projectId: input.projectId,
          sessionId: input.sessionId,
          status: 'active',
        },
      }),
    );
  }

  for (const sourceFileId of referencedFileIds) {
    searches.push(
      dependencies.semanticIndex.search(qdrantCollections.memories, {
        vector,
        limit: SEARCH_LIMIT,
        filter: {
          scopeType: 'file',
          projectId: input.projectId,
          sourceFileId,
          status: 'active',
        },
      }),
    );
    searches.push(
      dependencies.semanticIndex.search(qdrantCollections.memories, {
        vector,
        limit: SEARCH_LIMIT,
        filter: { scopeType: 'file', sourceFileId, status: 'active' },
      }),
    );
  }

  return mergeSemanticMemoryHits(await Promise.all(searches));
}

function mergeSemanticMemoryHits(
  hitGroups: readonly (readonly SemanticMemoryHit[])[],
): SemanticMemoryHit[] {
  const byId = new Map<string, SemanticMemoryHit>();

  for (const hit of hitGroups.flat()) {
    const existing = byId.get(hit.id);

    if (existing === undefined || hit.score > existing.score) {
      byId.set(hit.id, hit);
    }
  }

  return [...byId.values()].sort((left, right) => right.score - left.score);
}

function isVisibleToSession(row: MemoryItemRow, input: RetrieveMemoryContextInput): boolean {
  if (row.scope_type === 'user') {
    return true;
  }

  if (row.scope_type === 'file') {
    return true;
  }

  if (row.project_id !== input.projectId) {
    return false;
  }

  if (row.scope_type === 'project') {
    return true;
  }

  if (row.scope_type === 'session') {
    return row.session_id === input.sessionId;
  }

  return false;
}

function filterMemoryItemsForProjectSettings(
  items: readonly MemoryItemRow[],
  filters: ProjectMemoryFilters | undefined,
): MemoryItemRow[] {
  if (filters === undefined) {
    return [...items];
  }

  const allowedScopes = new Set(filters.scopes);
  const allowedTypes = new Set(filters.types);
  const selectedIds = new Set(filters.selectedMemoryIds);
  const hasSelectedIds = selectedIds.size > 0;

  if (allowedScopes.size === 0 || allowedTypes.size === 0) {
    return [];
  }

  return items.filter((item) => {
    if (!allowedScopes.has(item.scope_type)) {
      return false;
    }

    if (!allowedTypes.has(item.type)) {
      return false;
    }

    return !hasSelectedIds || selectedIds.has(item.id);
  });
}

function filterFileMemoryByReferencedFileIds(
  items: readonly MemoryItemRow[],
  referencedFileIds: readonly string[],
): MemoryItemRow[] {
  const referencedFileIdSet = new Set(referencedFileIds);

  return items.filter((item) => {
    if (item.scope_type !== 'file') {
      return true;
    }

    return item.source_file_id !== null && referencedFileIdSet.has(item.source_file_id);
  });
}

function filterSupersededMemoryItems(items: readonly MemoryItemRow[]): MemoryItemRow[] {
  return items.filter((item) => !isSupersededMemoryItem(item));
}

function isSupersededMemoryItem(item: MemoryItemRow): boolean {
  const metadata = item.metadata_json;

  return (
    metadata !== null &&
    typeof metadata === 'object' &&
    !Array.isArray(metadata) &&
    (metadata.superseded === true || metadata.superseded === 'true')
  );
}

function normalizeReferencedFileIds(fileIds: readonly string[] | undefined): string[] {
  const normalized: string[] = [];
  const seen = new Set<string>();

  for (const fileId of fileIds ?? []) {
    if (fileId.length === 0 || seen.has(fileId)) {
      continue;
    }

    normalized.push(fileId);
    seen.add(fileId);
  }

  return normalized;
}

function emptyMemoryContext(debug: MemoryRetrievalDebug): RetrievedMemoryContext {
  return {
    pinnedItems: [],
    relevantItems: [],
    summary: null,
    pinnedMessage: null,
    relevantMessage: null,
    summaryMessage: null,
    messages: [],
    debug,
  };
}

function optionalMessage(message: ProviderChatMessage | null): ProviderChatMessage | null {
  return message;
}

function buildPinnedMemoryMessage(items: readonly MemoryItemRow[]): ProviderChatMessage | null {
  if (items.length === 0) {
    return null;
  }

  return {
    role: 'system',
    content: [
      'Закрепленная память Infinity Chat.',
      'Учитывай эти записи как устойчивые пользовательские или проектные факты. Если запись конфликтует с последними сообщениями, явно уточни у пользователя.',
      '',
      formatMemoryItems(items),
    ].join('\n'),
  };
}

function buildRelevantMemoryMessage(items: readonly MemoryItemRow[]): ProviderChatMessage | null {
  if (items.length === 0) {
    return null;
  }

  return {
    role: 'system',
    content: [
      'Релевантная память Infinity Chat.',
      'Используй эти записи только если они помогают ответить на текущий запрос. Если память конфликтует с последними сообщениями, явно уточни у пользователя.',
      '',
      formatMemoryItems(items),
    ].join('\n'),
  };
}

function buildSummaryMessage(summary: SummaryRow | null): ProviderChatMessage | null {
  if (summary === null) {
    return null;
  }

  return {
    role: 'system',
    content: [
      'Активное summary текущей сессии.',
      'Используй его как сжатый контекст старой части диалога.',
      '',
      summary.content,
    ].join('\n'),
  };
}

function formatMemoryItems(items: readonly MemoryItemRow[]): string {
  return items
    .map((item, index) => `${index + 1}. [${item.type}; priority ${item.priority}] ${item.content}`)
    .join('\n');
}

function normalizeMemoryRetrievalBudget(
  budget: MemoryRetrievalBudget | undefined,
): MemoryRetrievalBudget {
  return budget ?? DEFAULT_MEMORY_RETRIEVAL_BUDGET;
}

function selectPinnedMemoryItems(
  visibleMemory: readonly MemoryItemRow[],
  budget: MemoryRetrievalBudget,
  selected: MemoryRetrievalDecision[],
  dropped: MemoryRetrievalDecision[],
): MemoryItemRow[] {
  const items: MemoryItemRow[] = [];
  let remainingTokens = Math.max(0, budget.pinnedMemoryTokens);

  for (const item of visibleMemory) {
    if (!item.pinned) {
      continue;
    }

    if (item.status !== 'active') {
      dropped.push(toMemoryRetrievalDecision(item, 'inactive', estimateTextTokens(item.content)));
      continue;
    }

    if (items.length >= budget.maxPinnedItems) {
      dropped.push(
        toMemoryRetrievalDecision(item, 'budget-exhausted', estimateTextTokens(item.content)),
      );
      continue;
    }

    if (remainingTokens <= 0) {
      dropped.push(
        toMemoryRetrievalDecision(item, 'budget-exhausted', estimateTextTokens(item.content)),
      );
      continue;
    }

    const trimmed = trimTextToTokenBudget(item.content, remainingTokens);

    if (trimmed.content.length === 0 && item.content.length > 0) {
      dropped.push(
        toMemoryRetrievalDecision(item, 'budget-exhausted', estimateTextTokens(item.content)),
      );
      continue;
    }

    const budgetedItem =
      trimmed.content === item.content ? item : { ...item, content: trimmed.content };

    remainingTokens = Math.max(0, remainingTokens - trimmed.tokenEstimate);
    items.push(budgetedItem);
    selected.push(
      toMemoryRetrievalDecision(item, 'pinned', trimmed.tokenEstimate, {
        truncated: trimmed.truncated,
      }),
    );
  }

  return items;
}

function selectRelevantMemoryItems(
  candidates: readonly RelevantMemoryCandidate[],
  budget: MemoryRetrievalBudget,
  selected: MemoryRetrievalDecision[],
  dropped: MemoryRetrievalDecision[],
): MemoryItemRow[] {
  const items: MemoryItemRow[] = [];
  let remainingTokens = Math.max(0, budget.relevantMemoryTokens);

  for (const candidate of candidates) {
    const { row } = candidate;

    if (items.length >= budget.maxRelevantItems || remainingTokens <= 0) {
      dropped.push(
        toMemoryRetrievalDecision(row, 'budget-exhausted', estimateTextTokens(row.content), {
          score: candidate.rerankerScore ?? candidate.score,
        }),
      );
      continue;
    }

    const trimmed = trimTextToTokenBudget(row.content, remainingTokens);

    if (trimmed.content.length === 0 && row.content.length > 0) {
      dropped.push(
        toMemoryRetrievalDecision(row, 'budget-exhausted', estimateTextTokens(row.content), {
          score: candidate.rerankerScore ?? candidate.score,
        }),
      );
      continue;
    }

    remainingTokens = Math.max(0, remainingTokens - trimmed.tokenEstimate);
    items.push(trimmed.content === row.content ? row : { ...row, content: trimmed.content });
    selected.push(
      toMemoryRetrievalDecision(
        row,
        candidate.reranked === true ? 'reranked' : 'semantic-hit',
        trimmed.tokenEstimate,
        {
          score: candidate.rerankerScore ?? candidate.score,
          truncated: trimmed.truncated,
        },
      ),
    );
  }

  return items;
}

function selectSummary(
  summary: SummaryRow | null,
  budget: MemoryRetrievalBudget,
  selected: MemoryRetrievalDecision[],
): SummaryRow | null {
  if (summary === null) {
    return null;
  }

  if (budget.summaryTokens <= 0) {
    return null;
  }

  const trimmed = trimTextToTokenBudget(summary.content, Math.max(0, budget.summaryTokens));

  if (trimmed.content.length === 0) {
    return null;
  }

  const budgetedSummary =
    trimmed.content === summary.content ? summary : { ...summary, content: trimmed.content };

  selected.push(toSummaryRetrievalDecision(summary, trimmed.tokenEstimate, trimmed.truncated));

  return budgetedSummary;
}

async function rerankRelevantCandidates(
  dependencies: MemoryContextRetrieverDependencies,
  input: RetrieveMemoryContextInput,
  candidates: readonly RelevantMemoryCandidate[],
  fallbackDebug: MemoryRerankerDebug,
): Promise<{
  readonly candidates: readonly RelevantMemoryCandidate[];
  readonly reranker: MemoryRerankerDebug;
}> {
  if (input.reranker === undefined || dependencies.reranker === undefined) {
    return { candidates, reranker: fallbackDebug };
  }

  let results: readonly MemoryRerankerResult[];

  try {
    results = await dependencies.reranker.rerankMemory({
      query: input.query,
      reranker: input.reranker,
      candidates: candidates.map(toRerankerCandidate),
    });
  } catch {
    return {
      candidates,
      reranker: {
        configured: true,
        applied: false,
        modelId: input.reranker.modelId,
        reason: 'reranker-failed',
      },
    };
  }

  return {
    candidates: applyRerankerOrder(candidates, results),
    reranker: {
      configured: true,
      applied: true,
      modelId: input.reranker.modelId,
    },
  };
}

function applyRerankerOrder(
  candidates: readonly RelevantMemoryCandidate[],
  results: readonly MemoryRerankerResult[],
): RelevantMemoryCandidate[] {
  const byId = new Map(candidates.map((candidate) => [candidate.row.id, candidate]));
  const usedIds = new Set<string>();
  const ordered: RelevantMemoryCandidate[] = [];

  for (const result of results) {
    const candidate = byId.get(result.id);

    if (candidate === undefined || usedIds.has(result.id)) {
      continue;
    }

    ordered.push({
      ...candidate,
      reranked: true,
      ...(result.score === undefined ? {} : { rerankerScore: result.score }),
    });
    usedIds.add(result.id);
  }

  for (const candidate of candidates) {
    if (!usedIds.has(candidate.row.id)) {
      ordered.push(candidate);
    }
  }

  return ordered;
}

function toRerankerCandidate(candidate: RelevantMemoryCandidate): MemoryRerankerCandidate {
  return {
    id: candidate.row.id,
    score: candidate.score,
    content: candidate.row.content,
    scopeType: candidate.row.scope_type,
    type: candidate.row.type,
    sourceType: candidate.row.source_type,
    priority: candidate.row.priority,
    confidence: candidate.row.confidence,
    metadataJson: candidate.row.metadata_json,
  };
}

function createMemoryRetrievalDebug(
  budget: MemoryRetrievalBudget,
  selected: readonly MemoryRetrievalDecision[],
  dropped: readonly MemoryRetrievalDecision[],
  rerankerSelection: MemoryRerankerSelection | undefined,
  options?: { readonly reranker?: MemoryRerankerDebug },
): MemoryRetrievalDebug {
  return {
    budget,
    selected,
    dropped,
    reranker: options?.reranker ?? createRerankerDebug(rerankerSelection),
  };
}

function createRerankerDebug(
  rerankerSelection: MemoryRerankerSelection | undefined,
  reranker?: MemoryReranker,
): MemoryRerankerDebug {
  if (rerankerSelection === undefined) {
    return { configured: false, applied: false };
  }

  if (reranker === undefined) {
    return {
      configured: true,
      applied: false,
      modelId: rerankerSelection.modelId,
      reason: 'no-local-reranker-runtime',
    };
  }

  return {
    configured: true,
    applied: false,
    modelId: rerankerSelection.modelId,
  };
}

function toMemoryRetrievalDecision(
  item: MemoryItemRow,
  reason: MemoryRetrievalDecisionReason,
  tokenEstimate: number,
  options: { readonly score?: number; readonly truncated?: boolean } = {},
): MemoryRetrievalDecision {
  return {
    id: item.id,
    scopeType: item.scope_type,
    type: item.type,
    sourceType: item.source_type,
    reason,
    tokenEstimate,
    ...(options.score === undefined ? {} : { score: options.score }),
    ...(options.truncated === undefined ? {} : { truncated: options.truncated }),
  };
}

function toSummaryRetrievalDecision(
  summary: SummaryRow,
  tokenEstimate: number,
  truncated: boolean,
): MemoryRetrievalDecision {
  return {
    id: summary.id,
    scopeType: summary.session_id === null ? 'project' : 'session',
    type: 'session-state',
    sourceType: 'summary',
    reason: 'summary',
    tokenEstimate,
    ...(truncated ? { truncated } : {}),
  };
}

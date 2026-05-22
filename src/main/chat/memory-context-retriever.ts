import type { Repositories } from '@main/db/repositories';
import type { MemoryItemRow, SummaryRow } from '@main/db/schema';
import type { ProjectMemoryFilters } from '@main/projects/project-configuration';
import type { ProviderChatMessage } from '@main/providers/types';
import { qdrantCollections } from '@main/rag/qdrant-collections';
import type { SemanticIndex } from '@main/rag/semantic-index';
import type { MemoryEmbeddingRuntime } from '@main/memory/memory-semantic-indexer';

const SEARCH_LIMIT = 32;
const MAX_LEGACY_FILE_SOURCE_SEARCHES = 8;
const MAX_PINNED_ITEMS = 12;
const MAX_RELEVANT_ITEMS = 6;
const MAX_MEMORY_CONTENT_CHARS = 6000;

export type RetrievedMemoryContext = {
  readonly pinnedItems: readonly MemoryItemRow[];
  readonly relevantItems: readonly MemoryItemRow[];
  readonly summary: SummaryRow | null;
  readonly pinnedMessage: ProviderChatMessage | null;
  readonly relevantMessage: ProviderChatMessage | null;
  readonly summaryMessage: ProviderChatMessage | null;
  readonly messages: readonly ProviderChatMessage[];
};

export type RetrieveMemoryContextInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly query: string;
  readonly enabled: boolean;
  readonly filters?: ProjectMemoryFilters;
};

export type MemoryContextRetriever = {
  readonly retrieve: (input: RetrieveMemoryContextInput) => Promise<RetrievedMemoryContext>;
};

export type MemoryContextRetrieverDependencies = {
  readonly repositories: Pick<Repositories, 'memory' | 'summaries'>;
  readonly embeddingRuntime: MemoryEmbeddingRuntime;
  readonly semanticIndex: SemanticIndex;
};

type SemanticMemoryHit = {
  readonly id: string;
  readonly score: number;
};

export function createMemoryContextRetriever(
  dependencies: MemoryContextRetrieverDependencies,
): MemoryContextRetriever {
  return {
    async retrieve(input) {
      if (!input.enabled) {
        return emptyMemoryContext();
      }

      const visibleMemory = filterMemoryItemsForProjectSettings(
        await dependencies.repositories.memory.listProjectMemory({
          projectId: input.projectId,
          sessionId: input.sessionId,
        }),
        input.filters,
      );
      const budget = createMemoryBudget(MAX_MEMORY_CONTENT_CHARS);
      const pinnedItems = applyMemoryBudget(
        visibleMemory
          .filter((item) => item.status === 'active' && item.pinned)
          .slice(0, MAX_PINNED_ITEMS),
        budget,
        { keepEmptyItems: true },
      );
      const pinnedIds = new Set(pinnedItems.map((item) => item.id));
      const [vector] = await dependencies.embeddingRuntime.embed([input.query]);
      const relevantItems =
        vector === undefined
          ? []
          : await retrieveRelevantItems(
              dependencies,
              input,
              visibleMemory,
              pinnedIds,
              vector,
              budget,
            );
      const summary = await dependencies.repositories.summaries.getActiveSessionSummary(
        input.sessionId,
      );
      const pinnedMessage = buildPinnedMemoryMessage(pinnedItems);
      const relevantMessage = buildRelevantMemoryMessage(relevantItems);
      const summaryMessage = buildSummaryMessage(summary);
      const messages = [
        optionalMessage(pinnedMessage),
        optionalMessage(relevantMessage),
        optionalMessage(summaryMessage),
      ].filter((message): message is ProviderChatMessage => message !== null);

      return {
        pinnedItems,
        relevantItems,
        summary,
        pinnedMessage,
        relevantMessage,
        summaryMessage,
        messages,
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
  budget: MemoryBudget,
): Promise<MemoryItemRow[]> {
  const hits = await searchVisibleMemoryHits(dependencies, input, visibleMemory, vector);

  if (hits.length === 0) {
    return [];
  }

  const visibleIds = new Set(visibleMemory.map((item) => item.id));
  const rows = await dependencies.repositories.memory.listMemoryItemsByIds(
    hits.map((hit) => hit.id),
  );
  const relevantItems: MemoryItemRow[] = [];

  for (const row of rows) {
    if (
      row.status !== 'active' ||
      pinnedIds.has(row.id) ||
      !visibleIds.has(row.id) ||
      !isVisibleToSession(row, input)
    ) {
      continue;
    }

    if (relevantItems.length >= MAX_RELEVANT_ITEMS || budget.remaining <= 0) {
      break;
    }

    relevantItems.push(applyBudgetToItem(row, budget));
  }

  return relevantItems;
}

async function searchVisibleMemoryHits(
  dependencies: MemoryContextRetrieverDependencies,
  input: RetrieveMemoryContextInput,
  visibleMemory: readonly MemoryItemRow[],
  vector: readonly number[],
): Promise<SemanticMemoryHit[]> {
  const hasGlobalUserMemory = visibleMemory.some((item) => item.scope_type === 'user');
  const hasProjectLinkedMemory = visibleMemory.some(
    (item) =>
      item.scope_type === 'project' || item.scope_type === 'session' || item.project_id !== null,
  );
  const legacyFileSourceIds = new Set<string>();
  let hasLegacyFileMemoryWithoutSourceFile = false;

  for (const item of visibleMemory) {
    if (item.scope_type !== 'file' || item.project_id !== null) {
      continue;
    }

    if (item.source_file_id === null) {
      hasLegacyFileMemoryWithoutSourceFile = true;
    } else {
      legacyFileSourceIds.add(item.source_file_id);
    }
  }
  const targetedLegacyFileSourceIds = [...legacyFileSourceIds].slice(
    0,
    MAX_LEGACY_FILE_SOURCE_SEARCHES,
  );
  const hasLegacyFileSourceOverflow = legacyFileSourceIds.size > MAX_LEGACY_FILE_SOURCE_SEARCHES;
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

  if (hasProjectLinkedMemory) {
    searches.push(
      dependencies.semanticIndex.search(qdrantCollections.memories, {
        vector,
        limit: SEARCH_LIMIT,
        filter: { projectId: input.projectId, status: 'active' },
      }),
    );
  }

  for (const sourceFileId of targetedLegacyFileSourceIds) {
    searches.push(
      dependencies.semanticIndex.search(qdrantCollections.memories, {
        vector,
        limit: SEARCH_LIMIT,
        filter: { sourceFileId, status: 'active' },
      }),
    );
  }

  if (hasLegacyFileMemoryWithoutSourceFile || hasLegacyFileSourceOverflow) {
    searches.push(
      dependencies.semanticIndex.search(qdrantCollections.memories, {
        vector,
        limit: SEARCH_LIMIT,
        filter: { scopeType: 'file', status: 'active' },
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

function emptyMemoryContext(): RetrievedMemoryContext {
  return {
    pinnedItems: [],
    relevantItems: [],
    summary: null,
    pinnedMessage: null,
    relevantMessage: null,
    summaryMessage: null,
    messages: [],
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

type MemoryBudget = {
  remaining: number;
};

function createMemoryBudget(maxChars: number): MemoryBudget {
  return { remaining: maxChars };
}

function applyMemoryBudget(
  items: readonly MemoryItemRow[],
  budget: MemoryBudget,
  options: { readonly keepEmptyItems: boolean },
): MemoryItemRow[] {
  const budgetedItems: MemoryItemRow[] = [];

  for (const item of items) {
    if (budget.remaining <= 0) {
      if (options.keepEmptyItems) {
        budgetedItems.push({ ...item, content: '' });
      }

      continue;
    }

    budgetedItems.push(applyBudgetToItem(item, budget));
  }

  return budgetedItems;
}

function applyBudgetToItem(item: MemoryItemRow, budget: MemoryBudget): MemoryItemRow {
  const content =
    item.content.length > budget.remaining ? item.content.slice(0, budget.remaining) : item.content;

  budget.remaining -= content.length;

  return content.length === item.content.length ? item : { ...item, content };
}

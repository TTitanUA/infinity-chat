import type { Repositories } from '@main/db/repositories';
import type { MemoryItemRow, SummaryRow } from '@main/db/schema';
import type { ProviderChatMessage } from '@main/providers/types';
import { qdrantCollections } from '@main/rag/qdrant-collections';
import type { SemanticIndex } from '@main/rag/semantic-index';
import type { MemoryEmbeddingRuntime } from '@main/memory/memory-semantic-indexer';

const SEARCH_LIMIT = 12;
const MAX_PINNED_ITEMS = 12;
const MAX_RELEVANT_ITEMS = 6;
const MAX_RELEVANT_CHARS = 6000;

export type RetrievedMemoryContext = {
  readonly pinnedItems: readonly MemoryItemRow[];
  readonly relevantItems: readonly MemoryItemRow[];
  readonly summary: SummaryRow | null;
  readonly messages: readonly ProviderChatMessage[];
};

export type RetrieveMemoryContextInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly query: string;
  readonly enabled: boolean;
};

export type MemoryContextRetriever = {
  readonly retrieve: (input: RetrieveMemoryContextInput) => Promise<RetrievedMemoryContext>;
};

export type MemoryContextRetrieverDependencies = {
  readonly repositories: Pick<Repositories, 'memory' | 'summaries'>;
  readonly embeddingRuntime: MemoryEmbeddingRuntime;
  readonly semanticIndex: SemanticIndex;
};

export function createMemoryContextRetriever(
  dependencies: MemoryContextRetrieverDependencies,
): MemoryContextRetriever {
  return {
    async retrieve(input) {
      if (!input.enabled) {
        return emptyMemoryContext();
      }

      const visibleMemory = await dependencies.repositories.memory.listProjectMemory({
        projectId: input.projectId,
        sessionId: input.sessionId,
      });
      const pinnedItems = visibleMemory
        .filter((item) => item.status === 'active' && item.pinned)
        .slice(0, MAX_PINNED_ITEMS);
      const pinnedIds = new Set(pinnedItems.map((item) => item.id));
      const [vector] = await dependencies.embeddingRuntime.embed([input.query]);
      const relevantItems =
        vector === undefined
          ? []
          : await retrieveRelevantItems(dependencies, input, visibleMemory, pinnedIds, vector);
      const summary = await dependencies.repositories.summaries.getActiveSessionSummary(
        input.sessionId,
      );
      const messages = [
        optionalMessage(buildPinnedMemoryMessage(pinnedItems)),
        optionalMessage(buildRelevantMemoryMessage(relevantItems)),
        optionalMessage(buildSummaryMessage(summary)),
      ].filter((message): message is ProviderChatMessage => message !== null);

      return {
        pinnedItems,
        relevantItems,
        summary,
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
): Promise<MemoryItemRow[]> {
  const hits = await dependencies.semanticIndex.search(qdrantCollections.memories, {
    vector,
    limit: SEARCH_LIMIT,
    filter: { projectId: input.projectId, status: 'active' },
  });

  if (hits.length === 0) {
    return [];
  }

  const visibleIds = new Set(visibleMemory.map((item) => item.id));
  const rows = await dependencies.repositories.memory.listMemoryItemsByIds(
    hits.map((hit) => hit.id),
  );
  const relevantItems: MemoryItemRow[] = [];
  let totalChars = 0;

  for (const row of rows) {
    if (
      row.status !== 'active' ||
      pinnedIds.has(row.id) ||
      !visibleIds.has(row.id) ||
      !isVisibleToSession(row, input)
    ) {
      continue;
    }

    if (relevantItems.length >= MAX_RELEVANT_ITEMS || totalChars >= MAX_RELEVANT_CHARS) {
      break;
    }

    const remainingChars = MAX_RELEVANT_CHARS - totalChars;

    relevantItems.push(
      row.content.length > remainingChars ? { ...row, content: row.content.slice(0, remainingChars) } : row,
    );
    totalChars += Math.min(row.content.length, remainingChars);
  }

  return relevantItems;
}

function isVisibleToSession(row: MemoryItemRow, input: RetrieveMemoryContextInput): boolean {
  if (row.scope_type === 'user') {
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

  return row.scope_type === 'file';
}

function emptyMemoryContext(): RetrievedMemoryContext {
  return {
    pinnedItems: [],
    relevantItems: [],
    summary: null,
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
    content: ['Активное summary текущей сессии.', summary.content].join('\n'),
  };
}

function formatMemoryItems(items: readonly MemoryItemRow[]): string {
  return items
    .map((item, index) => `${index + 1}. [${item.type}; priority ${item.priority}] ${item.content}`)
    .join('\n');
}

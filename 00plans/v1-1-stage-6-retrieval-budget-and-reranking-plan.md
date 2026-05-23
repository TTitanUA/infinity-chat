# Infinity Chat v1.1 Stage 6 Retrieval Budget And Reranking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Follow TDD: write or update the failing test first, run it red, implement, then run it green.

**Goal:** make chat context assembly respect the selected chat model context window, keep pinned memory higher priority than relevant memory, and journal why memory was included or dropped.

**Architecture:** add a small token-estimation and budget-planning layer in `src/main/chat`, pass model-aware budgets from `chat-runtime-service` into memory retrieval and context assembly, and keep Qdrant/file retrieval behavior unchanged. Memory retrieval will expose safe debug metadata with selected/dropped memory ids and optional reranker status; the provider request journal remains content-redacted.

**Tech Stack:** Electron main process, TypeScript, Kysely/Postgres, Qdrant semantic search, local embedding runtime, optional local reranker hook, Vitest.

---

## Product Decisions

- Work stays in the current branch `v1.1-chat-memory`.
- Token budgeting uses a deterministic local estimate: `Math.ceil(text.length / 4)` with a minimum of 1 token for non-empty strings. This matches the existing file chunking heuristic and avoids adding a tokenizer dependency in v1.1.
- Selected chat model `provider_models.context_window` is the primary context-window source. When it is `null`, use a conservative `8192` token fallback and record `contextWindowSource: 'fallback'`.
- Provider input budget is `85%` of the model context window, leaving `15%` output/headroom. The assembler must never intentionally build a provider prompt above that input budget.
- Stage 6 does not implement or download a real reranker model. The repository currently stores `reranker_model_id`, but there is no local reranker runtime. This stage adds an optional `MemoryReranker` hook and journals `applied: false, reason: 'no-local-reranker-runtime'` when a reranker is selected but no hook is wired.
- Memory debug payloads must include ids, scopes, source types, scores, token estimates, and reasons only. They must not include raw memory content.
- File RAG search stays broad and unchanged in `file-context-retriever`; only final provider message assembly may trim file context if the selected model window is too small.

## Current Baseline

- `src/main/chat/memory-context-retriever.ts` uses a fixed `MAX_MEMORY_CONTENT_CHARS = 6000` shared across pinned and relevant memory.
- `src/main/chat/context-assembler.ts` only caps by recent message count, not tokens or selected model context window.
- `src/main/chat/recent-window.ts` can select newest complete user/assistant messages by count only.
- `src/main/services/chat-runtime-service.ts` resolves the selected chat model but does not pass `context_window` into context retrieval or assembly.
- The memory journal event `chat.memory_context.retrieved` records counts plus selected pinned/relevant ids, but not dropped ids or budget reasons.
- `projects.reranker_model_id` exists and can be selected, but no main-process local reranker runtime exists.

## File Structure

- Create: `src/main/chat/context-budget.ts`
  - Shared token estimate, model context-window normalization, category reservations, text/message trimming helpers.
- Modify: `src/main/chat/recent-window.ts`
  - Add optional token-budget selection while preserving count-based behavior.
- Modify: `src/main/chat/context-assembler.ts`
  - Add model-aware assembly options and final provider-message budget enforcement.
- Modify: `src/main/chat/memory-context-retriever.ts`
  - Replace char budget with token budgets, add selected/dropped debug records, and add optional reranker hook.
- Modify: `src/main/services/chat-runtime-service.ts`
  - Pass selected model context window and project reranker id into memory retrieval/assembly; journal budget/debug payload.
- Modify: `src/main/services/index.ts`
  - Wire the retriever with no reranker hook for now and rely on runtime input to mark configured-but-skipped reranker state.
- Test: `tests/main/chat/context-assembler.test.ts`
- Test: `tests/main/chat/recent-window.test.ts`
- Test: `tests/main/chat/memory-context-retriever.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`
- Test: `tests/main/chat/file-context-retriever.test.ts`

## Task 1: Token Budget Utilities

**Files:**

- Create: `src/main/chat/context-budget.ts`
- Modify: `tests/main/chat/context-assembler.test.ts`
- Modify: `00plans/v1-1-stage-6-retrieval-budget-and-reranking-plan.md`

- [x] **Step 1: Add failing token budget tests**

Add a `describe('chat context budget')` block in `tests/main/chat/context-assembler.test.ts`:

```ts
import {
  createChatContextBudget,
  estimateTextTokens,
  trimTextToTokenBudget,
} from '@main/chat/context-budget';

describe('chat context budget', () => {
  it('uses the selected model context window with reserved provider output headroom', () => {
    const budget = createChatContextBudget({ contextWindow: 1000 });

    expect(budget.contextWindow).toBe(1000);
    expect(budget.contextWindowSource).toBe('model');
    expect(budget.inputBudget).toBe(850);
    expect(budget.reservations.pinnedMemory).toBeGreaterThan(budget.reservations.relevantMemory);
    expect(
      Object.values(budget.reservations).reduce((sum, value) => sum + value, 0),
    ).toBeLessThanOrEqual(budget.inputBudget);
  });

  it('falls back to a conservative context window when the selected model has no limit', () => {
    const budget = createChatContextBudget({ contextWindow: null });

    expect(budget.contextWindow).toBe(8192);
    expect(budget.contextWindowSource).toBe('fallback');
    expect(budget.inputBudget).toBe(Math.floor(8192 * 0.85));
  });

  it('estimates and trims text by tokens without cutting empty text into one token', () => {
    expect(estimateTextTokens('')).toBe(0);
    expect(estimateTextTokens('12345')).toBe(2);

    const trimmed = trimTextToTokenBudget('abcdefghijklmnop', 2);

    expect(trimmed.content).toBe('abcdefgh');
    expect(trimmed.tokenEstimate).toBe(2);
    expect(trimmed.truncated).toBe(true);
  });
});
```

- [x] **Step 2: Run red token budget tests**

Run:

```powershell
npm test -- tests/main/chat/context-assembler.test.ts
```

Expected: FAIL because `@main/chat/context-budget` does not exist.

- [x] **Step 3: Implement budget helpers**

Create `src/main/chat/context-budget.ts` with these exports:

```ts
import type { ProviderChatMessage } from '@main/providers/types';

export type ContextWindowSource = 'model' | 'fallback';

export type ContextBudgetReservations = {
  readonly systemPrompt: number;
  readonly projectSettings: number;
  readonly pinnedMemory: number;
  readonly activeSummary: number;
  readonly recentWindow: number;
  readonly fileContext: number;
  readonly relevantMemory: number;
};

export type ChatContextBudget = {
  readonly contextWindow: number;
  readonly contextWindowSource: ContextWindowSource;
  readonly inputBudget: number;
  readonly outputHeadroom: number;
  readonly reservations: ContextBudgetReservations;
};

const DEFAULT_CONTEXT_WINDOW = 8192;
const OUTPUT_HEADROOM_RATIO = 0.15;

export function estimateTextTokens(text: string): number {
  return text.length === 0 ? 0 : Math.max(1, Math.ceil(text.length / 4));
}

export function estimateMessageTokens(message: ProviderChatMessage): number {
  return estimateTextTokens(message.content) + 4;
}

export function createChatContextBudget(input: {
  readonly contextWindow?: number | null;
}): ChatContextBudget {
  const hasModelWindow = typeof input.contextWindow === 'number' && input.contextWindow > 0;
  const contextWindow = hasModelWindow ? input.contextWindow : DEFAULT_CONTEXT_WINDOW;
  const outputHeadroom = Math.max(128, Math.floor(contextWindow * OUTPUT_HEADROOM_RATIO));
  const inputBudget = Math.max(256, contextWindow - outputHeadroom);

  return {
    contextWindow,
    contextWindowSource: hasModelWindow ? 'model' : 'fallback',
    inputBudget,
    outputHeadroom,
    reservations: {
      systemPrompt: Math.max(128, Math.floor(inputBudget * 0.12)),
      projectSettings: Math.max(96, Math.floor(inputBudget * 0.06)),
      pinnedMemory: Math.max(128, Math.floor(inputBudget * 0.18)),
      activeSummary: Math.max(128, Math.floor(inputBudget * 0.12)),
      recentWindow: Math.max(256, Math.floor(inputBudget * 0.28)),
      fileContext: Math.max(128, Math.floor(inputBudget * 0.14)),
      relevantMemory: Math.max(96, Math.floor(inputBudget * 0.1)),
    },
  };
}

export function trimTextToTokenBudget(
  content: string,
  maxTokens: number,
): { readonly content: string; readonly tokenEstimate: number; readonly truncated: boolean } {
  if (maxTokens <= 0 || content.length === 0) {
    return { content: '', tokenEstimate: 0, truncated: content.length > 0 };
  }

  if (estimateTextTokens(content) <= maxTokens) {
    return { content, tokenEstimate: estimateTextTokens(content), truncated: false };
  }

  const trimmed = content.slice(0, maxTokens * 4).trimEnd();

  return {
    content: trimmed,
    tokenEstimate: estimateTextTokens(trimmed),
    truncated: true,
  };
}
```

- [x] **Step 4: Run green token budget tests**

Run:

```powershell
npm test -- tests/main/chat/context-assembler.test.ts
```

Expected: PASS.

## Task 2: Model-Aware Context Assembly

**Files:**

- Modify: `src/main/chat/recent-window.ts`
- Modify: `src/main/chat/context-assembler.ts`
- Modify: `tests/main/chat/recent-window.test.ts`
- Modify: `tests/main/chat/context-assembler.test.ts`
- Modify: `00plans/v1-1-stage-6-retrieval-budget-and-reranking-plan.md`

- [x] **Step 1: Add failing recent-window token tests**

Add to `tests/main/chat/recent-window.test.ts`:

```ts
it('keeps the newest complete messages that fit the token budget', () => {
  const messages = [
    message({ id: 'old', order_index: 1, content: 'o'.repeat(80) }),
    message({ id: 'middle', order_index: 2, content: 'm'.repeat(40) }),
    message({ id: 'new', order_index: 3, content: 'n'.repeat(20) }),
  ];

  const window = buildRecentMessageWindow(messages, { maxMessages: 10, maxTokens: 20 });

  expect(window.map((row) => row.id)).toEqual(['middle', 'new']);
});
```

- [x] **Step 2: Add failing assembler budget tests**

Add to `tests/main/chat/context-assembler.test.ts`:

```ts
it('respects the selected model context window and preserves pinned memory before relevant memory', () => {
  const providerMessages = assembleChatContextV0({
    project: project(),
    session: session(),
    selectedModelContextWindow: 320,
    pinnedMemoryContextMessage: {
      role: 'system',
      content: `Закрепленная память Infinity Chat.\n${'p'.repeat(720)}`,
    },
    relevantMemoryContextMessage: {
      role: 'system',
      content: `Релевантная память Infinity Chat.\n${'r'.repeat(720)}`,
    },
    summaryContextMessage: {
      role: 'system',
      content: `Активное summary текущей сессии.\n${'s'.repeat(320)}`,
    },
    fileContextMessage: {
      role: 'system',
      content: `Контекст из индексированных файлов проекта.\n${'f'.repeat(720)}`,
    },
    recentMessages: [
      message({ id: 'old', order_index: 1, role: 'user', content: 'old '.repeat(100) }),
      message({ id: 'new', order_index: 2, role: 'user', content: 'new question' }),
    ],
  });
  const joined = providerMessages.map((providerMessage) => providerMessage.content).join('\n');

  expect(joined).toContain('Закрепленная память Infinity Chat.');
  expect(joined).toContain('new question');
  expect(joined.length).toBeLessThan(320 * 4);
  expect(joined).not.toContain('old '.repeat(50));
});
```

- [x] **Step 3: Run red assembler tests**

Run:

```powershell
npm test -- tests/main/chat/recent-window.test.ts tests/main/chat/context-assembler.test.ts
```

Expected: FAIL because `maxTokens` and `selectedModelContextWindow` are not implemented.

- [x] **Step 4: Implement token-aware recent window**

Update `RecentWindowOptions` in `src/main/chat/recent-window.ts`:

```ts
import { estimateTextTokens } from './context-budget';

type RecentWindowOptions = {
  readonly maxMessages: number;
  readonly maxTokens?: number;
};
```

After sorting/filtering and applying the count cap, walk from newest to oldest and keep messages while `estimateTextTokens(message.content)` stays within `maxTokens`. Return the kept rows in display order. If `maxTokens` is `undefined`, preserve current behavior.

- [x] **Step 5: Implement model-aware context assembly**

Update `AssembleChatContextInput` in `src/main/chat/context-assembler.ts`:

```ts
readonly selectedModelContextWindow?: number | null;
```

Inside `assembleChatContextV0()`:

1. Create `const budget = createChatContextBudget({ contextWindow: selectedModelContextWindow });`.
2. Build system prompt and settings prompt first.
3. Use `trimTextToTokenBudget()` for optional system messages by category reservation:
   - pinned memory: `budget.reservations.pinnedMemory`;
   - relevant memory: `budget.reservations.relevantMemory`;
   - active summary: `budget.reservations.activeSummary`;
   - file context: `budget.reservations.fileContext`.
4. Build recent messages with `buildRecentMessageWindow(recentMessages, { maxMessages, maxTokens: budget.reservations.recentWindow })`.
5. If estimated final messages still exceed `budget.inputBudget`, drop optional messages in this order: relevant memory, file context, active summary, then trim pinned memory. Never drop the system prompt, settings prompt, or the newest user message if it is present in the recent window.

- [x] **Step 6: Run green assembler tests**

Run:

```powershell
npm test -- tests/main/chat/recent-window.test.ts tests/main/chat/context-assembler.test.ts
```

Expected: PASS.

## Task 3: Memory Retrieval Budget, Drop Reasons, And Reranker Hook

**Files:**

- Modify: `src/main/chat/memory-context-retriever.ts`
- Modify: `tests/main/chat/memory-context-retriever.test.ts`
- Modify: `00plans/v1-1-stage-6-retrieval-budget-and-reranking-plan.md`

- [x] **Step 1: Add failing memory budget/debug tests**

Add to `tests/main/chat/memory-context-retriever.test.ts`:

```ts
it('uses token budgets so pinned memory outranks relevant memory and dropped ids are explained', async () => {
  const pinned = memoryRow({
    id: 'memory-pinned-budget',
    pinned: true,
    content: 'Pinned '.repeat(160),
  });
  const relevant = Array.from({ length: 3 }, (_, index) =>
    memoryRow({
      id: `memory-relevant-budget-${index}`,
      content: `Relevant ${index} ${'x'.repeat(500)}`,
    }),
  );
  const deps = createDependencies({
    visibleMemory: [pinned, ...relevant],
    byIds: relevant,
    searchIds: relevant.map((item) => item.id),
  });
  const retriever = createMemoryContextRetriever(deps);

  const context = await retriever.retrieve({
    projectId: 'project-1',
    sessionId: 'session-1',
    query: 'budget',
    enabled: true,
    budget: {
      pinnedMemoryTokens: 32,
      relevantMemoryTokens: 16,
      summaryTokens: 16,
      maxPinnedItems: 12,
      maxRelevantItems: 6,
    },
  });

  expect(context.pinnedItems).toHaveLength(1);
  expect(context.pinnedItems[0]?.content.length).toBeLessThan(pinned.content.length);
  expect(context.relevantItems.length).toBeLessThan(relevant.length);
  expect(context.debug.selected.map((entry) => entry.id)).toContain('memory-pinned-budget');
  expect(context.debug.dropped).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: 'memory-relevant-budget-1',
        reason: 'budget-exhausted',
      }),
    ]),
  );
});
```

- [x] **Step 2: Add failing reranker hook test**

Add:

```ts
it('reranks semantic candidates through the optional local reranker hook', async () => {
  const first = memoryRow({ id: 'memory-first', content: 'First semantic hit.' });
  const second = memoryRow({ id: 'memory-second', content: 'Second semantic hit.' });
  const reranker = {
    rerankMemory: vi.fn(async () => [
      { id: second.id, score: 0.99 },
      { id: first.id, score: 0.1 },
    ]),
  };
  const deps = createDependencies({
    visibleMemory: [first, second],
    byIds: [first, second],
    searchIds: [first.id, second.id],
  });
  const retriever = createMemoryContextRetriever({ ...deps, reranker });

  const context = await retriever.retrieve({
    projectId: 'project-1',
    sessionId: 'session-1',
    query: 'rerank',
    enabled: true,
    reranker: {
      modelId: 'reranker-1',
      providerModelId: 'local-reranker',
      contextWindow: 4096,
    },
  });

  expect(reranker.rerankMemory).toHaveBeenCalledWith(
    expect.objectContaining({
      query: 'rerank',
      reranker: expect.objectContaining({ modelId: 'reranker-1' }),
      candidates: expect.arrayContaining([
        expect.objectContaining({ id: first.id }),
        expect.objectContaining({ id: second.id }),
      ]),
    }),
  );
  expect(context.relevantItems.map((item) => item.id)).toEqual([second.id, first.id]);
  expect(context.debug.reranker).toEqual(
    expect.objectContaining({ configured: true, applied: true, modelId: 'reranker-1' }),
  );
});
```

- [x] **Step 3: Run red memory retrieval tests**

Run:

```powershell
npm test -- tests/main/chat/memory-context-retriever.test.ts
```

Expected: FAIL because budget input, debug output, and reranker hook do not exist.

- [x] **Step 4: Add memory retrieval budget/debug types**

In `src/main/chat/memory-context-retriever.ts`, add:

```ts
export type MemoryRetrievalBudget = {
  readonly pinnedMemoryTokens: number;
  readonly relevantMemoryTokens: number;
  readonly summaryTokens: number;
  readonly maxPinnedItems: number;
  readonly maxRelevantItems: number;
};

export type MemoryRetrievalDebug = {
  readonly budget: MemoryRetrievalBudget;
  readonly selected: readonly MemoryRetrievalDecision[];
  readonly dropped: readonly MemoryRetrievalDecision[];
  readonly reranker: MemoryRerankerDebug;
};

export type MemoryRetrievalDecision = {
  readonly id: string;
  readonly scopeType: MemoryItemRow['scope_type'];
  readonly type: MemoryItemRow['type'];
  readonly sourceType: MemoryItemRow['source_type'];
  readonly reason:
    | 'pinned'
    | 'semantic-hit'
    | 'summary'
    | 'inactive'
    | 'not-visible'
    | 'pinned-duplicate'
    | 'budget-exhausted'
    | 'reranked';
  readonly tokenEstimate: number;
  readonly score?: number;
  readonly truncated?: boolean;
};
```

Extend `RetrievedMemoryContext` with `debug: MemoryRetrievalDebug`.

- [x] **Step 5: Replace char budget with token budget**

Use `trimTextToTokenBudget()` and `estimateTextTokens()` from `context-budget.ts` in `memory-context-retriever.ts`.

Rules:

1. Pinned memory uses `budget.pinnedMemoryTokens`; relevant memory uses `budget.relevantMemoryTokens`.
2. Pinned items are processed before semantic relevant items.
3. When a pinned item exceeds its remaining token budget, include a trimmed copy and mark `truncated: true`.
4. When no budget remains for relevant items, drop the rest with reason `budget-exhausted`.
5. Existing active/visibility/pinned-duplicate filters remain intact and add dropped debug records where an id is known.
6. Summary content is trimmed with `budget.summaryTokens` and `debug.selected` gets a `reason: 'summary'` entry only if a summary exists.

- [x] **Step 6: Add optional reranker hook**

Add dependency type:

```ts
export type MemoryReranker = {
  readonly rerankMemory: (input: {
    readonly query: string;
    readonly reranker: MemoryRerankerSelection;
    readonly candidates: readonly MemoryRerankerCandidate[];
  }) => Promise<readonly MemoryRerankerResult[]>;
};
```

Add `reranker?: MemoryReranker` to `MemoryContextRetrieverDependencies`, add `reranker?: MemoryRerankerSelection` to `RetrieveMemoryContextInput`, and apply reranked order only when both input selection and dependency hook exist. If a selection exists but no hook exists, set debug:

```ts
reranker: {
  configured: true,
  applied: false,
  modelId: input.reranker.modelId,
  reason: 'no-local-reranker-runtime',
}
```

- [x] **Step 7: Run green memory retrieval tests**

Run:

```powershell
npm test -- tests/main/chat/memory-context-retriever.test.ts
```

Expected: PASS.

## Task 4: Runtime Wiring And Journal Payloads

**Files:**

- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `src/main/services/index.ts`
- Modify: `tests/main/services/chat-runtime-service.test.ts`
- Modify: `00plans/v1-1-stage-6-retrieval-budget-and-reranking-plan.md`

- [x] **Step 1: Add failing runtime context-window test**

Add to `tests/main/services/chat-runtime-service.test.ts`:

```ts
it('passes selected model context window into memory retrieval and context assembly', async () => {
  const fixture = await createBackendFixture();
  const capturedMessages: ProviderChatMessage[][] = [];
  const fakeAdapter: ProviderAdapter = {
    kind: 'mock',
    listModels: async () => [],
    async *streamChat(input) {
      capturedMessages.push([...input.messages]);
      yield { type: 'delta', delta: 'budgeted' };
      yield { type: 'completed', finishReason: 'stop' };
    },
  };
  const memoryContextRetriever = {
    retrieve: vi.fn(async () => ({
      pinnedItems: [],
      relevantItems: [],
      summary: null,
      pinnedMessage: null,
      relevantMessage: null,
      summaryMessage: null,
      messages: [],
      debug: {
        budget: {
          pinnedMemoryTokens: 1,
          relevantMemoryTokens: 1,
          summaryTokens: 1,
          maxPinnedItems: 12,
          maxRelevantItems: 6,
        },
        selected: [],
        dropped: [],
        reranker: { configured: false, applied: false },
      },
    })),
  };

  try {
    const provider = await fixture.backend.repositories.providers.createProvider({
      kind: 'mock',
      name: 'Small Provider',
    });
    const chatModel = await fixture.backend.repositories.providers.createModel({
      modelType: 'chat',
      name: 'tiny-chat',
      providerId: provider.id,
      contextWindow: 512,
      supportsStreaming: true,
    });
    const project = await fixture.backend.services.projects.createChat({
      title: 'Small Context Project',
      providerId: provider.id,
      chatModelId: chatModel.id,
    });
    const runtime = createChatRuntimeService(
      fixture.backend.repositories,
      { get: () => fakeAdapter },
      undefined,
      { memoryContextRetriever },
    );

    await runtime.sendMessage(
      {
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        content: 'x'.repeat(1000),
      },
      vi.fn(),
    );

    expect(memoryContextRetriever.retrieve).toHaveBeenCalledWith(
      expect.objectContaining({
        selectedModelContextWindow: 512,
        budget: expect.objectContaining({
          pinnedMemoryTokens: expect.any(Number),
          relevantMemoryTokens: expect.any(Number),
        }),
      }),
    );
    expect(capturedMessages[0]?.map((message) => message.content).join('\n').length).toBeLessThan(
      512 * 4,
    );
  } finally {
    await fixture.cleanup();
  }
});
```

- [x] **Step 2: Add failing journal dropped-memory test**

Extend the existing memory-context journal test to expect:

```ts
payload: {
  memoryContext: {
    pinned: expect.any(Array),
    relevant: expect.any(Array),
    summary: expect.any(Object),
    selected: expect.arrayContaining([
      expect.objectContaining({ id: 'memory-pinned-1', reason: 'pinned' }),
    ]),
    dropped: expect.arrayContaining([
      expect.objectContaining({ id: 'memory-dropped-1', reason: 'budget-exhausted' }),
    ]),
    budget: expect.objectContaining({ contextWindow: expect.any(Number) }),
    reranker: expect.objectContaining({ configured: false, applied: false }),
  },
}
```

The fixture retriever should return a `debug.dropped` entry for `memory-dropped-1`.

- [x] **Step 3: Run red runtime tests**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts
```

Expected: FAIL because runtime does not pass model context window/budget and journal payload does not include selected/dropped details.

- [x] **Step 4: Pass model-aware retrieval inputs**

In `src/main/services/chat-runtime-service.ts`:

1. Create `const contextBudget = createChatContextBudget({ contextWindow: chatModel.context_window });`.
2. Derive memory retrieval budget from `contextBudget.reservations`:

```ts
const memoryRetrievalBudget = {
  pinnedMemoryTokens: contextBudget.reservations.pinnedMemory,
  relevantMemoryTokens: contextBudget.reservations.relevantMemory,
  summaryTokens: contextBudget.reservations.activeSummary,
  maxPinnedItems: 12,
  maxRelevantItems: 6,
};
```

3. Pass `selectedModelContextWindow: chatModel.context_window`, `budget: memoryRetrievalBudget`, and reranker selection when `project.reranker_model_id` resolves to an available reranker row.
4. Pass `selectedModelContextWindow: chatModel.context_window` to `assembleChatContextV0()`.

- [x] **Step 5: Journal selected and dropped memory ids**

Update `buildMemoryContextJournalPayload()` so `payload.memoryContext` includes:

```ts
budget: {
  contextWindow: contextBudget.contextWindow,
  contextWindowSource: contextBudget.contextWindowSource,
  inputBudget: contextBudget.inputBudget,
  outputHeadroom: contextBudget.outputHeadroom,
  reservations: contextBudget.reservations,
},
selected: memoryContext.debug.selected,
dropped: memoryContext.debug.dropped,
reranker: memoryContext.debug.reranker,
```

Keep the existing `pinned`, `relevant`, and `summary` arrays for backward-compatible debug UX.

- [x] **Step 6: Run green runtime tests**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts
```

Expected: PASS.

## Task 5: Targeted And Project Verification

**Files:**

- Modify: `00plans/v1-1-stage-6-retrieval-budget-and-reranking-plan.md`

- [x] **Step 1: Run targeted Stage 6 verification**

Run:

```powershell
npm test -- tests/main/chat/memory-context-retriever.test.ts tests/main/chat/context-assembler.test.ts tests/main/chat/recent-window.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/chat/file-context-retriever.test.ts
```

Expected: all listed tests pass.

- [x] **Step 2: Run project-required verification**

Run:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
git diff --check
```

Expected: all commands exit with code 0 and `git diff --check` prints nothing.

- [x] **Step 3: Inspect final diff**

Run:

```powershell
git diff -- src/main/chat/context-budget.ts src/main/chat/recent-window.ts src/main/chat/context-assembler.ts src/main/chat/memory-context-retriever.ts src/main/services/chat-runtime-service.ts src/main/services/index.ts tests/main/chat/context-assembler.test.ts tests/main/chat/recent-window.test.ts tests/main/chat/memory-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/chat/file-context-retriever.test.ts 00plans/v1-1-stage-6-retrieval-budget-and-reranking-plan.md
```

Expected: diff is limited to Stage 6 budget/reranking runtime code, focused tests, and this plan.

- [x] **Step 4: Commit**

After verification passes, stage and commit:

```powershell
git status --short
git add src/main/chat/context-budget.ts src/main/chat/recent-window.ts src/main/chat/context-assembler.ts src/main/chat/memory-context-retriever.ts src/main/services/chat-runtime-service.ts src/main/services/index.ts tests/main/chat/context-assembler.test.ts tests/main/chat/recent-window.test.ts tests/main/chat/memory-context-retriever.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/chat/file-context-retriever.test.ts 00plans/v1-1-stage-6-retrieval-budget-and-reranking-plan.md
git commit -m "feat: add model-aware retrieval budget"
```

## Acceptance Checklist

- [x] Fixed character-only memory budget is replaced with deterministic token estimates.
- [x] Selected chat model `context_window` controls the provider input budget.
- [x] Unknown model context window falls back to a safe documented value.
- [x] Provider prompt reserves budget for system prompt, project settings, pinned memory, active summary, recent window, file context, and relevant memory.
- [x] Pinned memory is selected and trimmed before relevant memory can consume budget.
- [x] Relevant memory drops are recorded with safe reasons.
- [x] Optional reranker hook can reorder semantic memory candidates in tests.
- [x] Runtime journal records selected and dropped memory ids with reasons and no raw memory content.
- [x] Provider request journal keeps memory-derived content redacted.
- [x] Existing broad file RAG retrieval behavior does not regress.
- [x] Targeted Stage 6 tests pass.
- [x] Project-required `typecheck`, `lint`, `test`, `build`, and `git diff --check` pass.

## Not In This Stage

- Real local reranker model implementation or model downloads.
- Reranker settings UI beyond the already existing model selection surface.
- Provider-backed reranking.
- Accurate provider-specific tokenization.
- UI changes for budget controls or memory debug rendering.
- File-scoped memory production from ingestion.

## Critical Analysis

- The rough plan says "optional reranker hook when a local reranker is configured", but the codebase only has model selection metadata, not a reranker runtime. Treating `reranker_model_id` as proof of an executable local reranker would create misleading behavior. The conservative path is to add a hook and journal explicit skip reasons until a real local reranker runtime is introduced.
- Token estimation by characters is intentionally approximate. It is useful for deterministic budgeting and tests, but not a guarantee against every provider-specific tokenizer edge case. The 15% headroom is meant to reduce this risk.
- Small context windows can force aggressive trimming. The assembler must preserve the latest user message and core system/settings prompts so chat remains coherent even when optional memory/file context is dropped.
- Broad file RAG retrieval currently searches by project and filters session visibility after Postgres lookup. Stage 6 must not alter that search/filter shape; any budget enforcement should happen after retrieval.

## Verification Notes

- Task 1 red: `npm test -- tests/main/chat/context-assembler.test.ts` exited 1 with the expected missing module error for `@main/chat/context-budget`.
- Task 1 green: `npm test -- tests/main/chat/context-assembler.test.ts` exited 0 with 1 passed test file and 11 passed tests.
- Task 1 review red: `npm test -- tests/main/chat/context-assembler.test.ts` exited 1 because a `320` token model window produced `inputBudget + outputHeadroom = 400`.
- Task 1 review green: `npm test -- tests/main/chat/context-assembler.test.ts` exited 0 with 1 passed test file and 12 passed tests after removing independent top-level budget minimums.
- Task 1 review verification: `npm run typecheck` exited 0; `git diff --check` exited 0 with no output.
- Task 2 red: `npm test -- tests/main/chat/recent-window.test.ts tests/main/chat/context-assembler.test.ts` exited 1 with expected failures: recent-window returned `old`, and assembler joined context length was `3556` for a `320` token model window.
- Task 2 green: `npm test -- tests/main/chat/recent-window.test.ts tests/main/chat/context-assembler.test.ts` exited 0 with 2 passed test files and 18 passed tests.
- Task 2 verification: `npm run typecheck` exited 0; `git diff --check` exited 0 with no output.
- Task 2 review red: `npm test -- tests/main/chat/recent-window.test.ts tests/main/chat/context-assembler.test.ts` exited 1 because the assembler dropped `latest-user` while keeping `older-short-user-content` when the newest user message exceeded the recent-window reservation.
- Task 2 review green: `npm test -- tests/main/chat/recent-window.test.ts tests/main/chat/context-assembler.test.ts` exited 0 with 2 passed test files and 19 passed tests after moving protected recent-message token filtering into the assembler.
- Task 2 review verification: `npm run typecheck` exited 0; `git diff --check` exited 0 with no output.
- Task 2 second review red: `npm test -- tests/main/chat/recent-window.test.ts tests/main/chat/context-assembler.test.ts` exited 1 with expected failures: the max-message cap omitted `protected-user`, and the long protected user produced `1393` estimated tokens for a `272` token input budget.
- Task 2 second review green: `npm test -- tests/main/chat/recent-window.test.ts tests/main/chat/context-assembler.test.ts` exited 0 with 2 passed test files and 21 passed tests after selecting the protected newest user from the full recent input and trimming it during final assembly.
- Task 2 second review verification: `npm run typecheck` exited 0; `git diff --check` exited 0 with no output.
- Task 2 code-quality review red: `npm test -- tests/main/chat/recent-window.test.ts tests/main/chat/context-assembler.test.ts` exited 1 because the oversized project system prompt caused the final protected latest-user message assertion to fail before required core messages were fitted to the input budget.
- Task 2 code-quality review green: `npm test -- tests/main/chat/recent-window.test.ts tests/main/chat/context-assembler.test.ts` exited 0 with 2 passed test files and 22 passed tests after adding a final required-message fitting pass.
- Task 2 code-quality review verification: `npm run typecheck` exited 0; `npm run lint` exited 0; `git diff --check` exited 0 with no output.
- Task 3 red: `npm test -- tests/main/chat/memory-context-retriever.test.ts` exited 1 with expected failures for missing disabled debug metadata, token-budget pinned trimming, reranker hook invocation, and configured-reranker skip debug.
- Task 3 implementation check: `npm test -- tests/main/chat/memory-context-retriever.test.ts` exited 1 because default token budgeting produced `6664` combined memory-message chars for the legacy `<= 6600` guard; the default relevant-memory budget was tightened.
- Task 3 green: `npm test -- tests/main/chat/memory-context-retriever.test.ts` exited 0 with 1 passed test file and 16 passed tests.
- Task 3 typecheck red: `npm run typecheck` exited 1 because the runtime fallback `RetrievedMemoryContext` was missing the new empty debug shape.
- Task 3 verification: `npm run typecheck` exited 0; `git diff --check` exited 0 with no output.
- Task 3 code-quality review red: `npm test -- tests/main/chat/memory-context-retriever.test.ts` exited 1 with 4 expected failures: zero pinned budget selected an empty pinned item, zero summary budget selected an empty summary, reranker hook errors failed retrieval, and partial reranker results labeled appended semantic candidates as `reranked`.
- Task 3 code-quality review green: `npm test -- tests/main/chat/memory-context-retriever.test.ts` exited 0 with 1 passed test file and 20 passed tests after dropping empty pinned/summary content, falling back on reranker failure with content-free debug, and labeling only returned reranker ids as `reranked`.
- Task 3 code-quality review verification: `npm run typecheck` exited 0; `npm run lint` exited 0; `git diff --check` exited 0 with no output.
- Task 4 red: `npm test -- tests/main/services/chat-runtime-service.test.ts` exited 1 with expected failures for missing runtime `selectedModelContextWindow`/budget retrieval inputs, missing reranker selection, missing journal budget/debug fields, and provider request memory-context redaction after assembly copied memory messages.
- Task 4 green: `npm test -- tests/main/services/chat-runtime-service.test.ts` exited 0 with 1 passed test file and 20 passed tests.
- Task 4 typecheck red: `npm run typecheck` exited 1 because `projects.reranker_model_id` is optional in the database row type and needed normalization before `providers.getModel()`.
- Task 4 verification: `npm run typecheck` exited 0; `git diff --check` exited 0 with no output.
- Task 4 code-quality review red: `npm test -- tests/main/services/chat-runtime-service.test.ts` exited 1 with the expected failure because `chat.memory_context.retrieved` journal payload included raw debug `content`/`snippet` fields from custom retriever decisions.
- Task 4 code-quality review green: `npm test -- tests/main/services/chat-runtime-service.test.ts` exited 0 with 1 passed test file and 20 passed tests after allow-list sanitizing debug selected/dropped decisions and aligning the empty memory-context test helper with runtime-derived budgets.
- Task 4 code-quality review verification: `npm run typecheck` exited 0; `npm run lint` exited 0; `git diff --check` exited 0 with no output.
- Task 4 final journal safety red: `npm test -- tests/main/services/chat-runtime-service.test.ts` exited 1 with the expected failure because a custom retriever reranker debug `content` field leaked into `payload.memoryContext.reranker`.
- Task 4 final journal safety green: `npm test -- tests/main/services/chat-runtime-service.test.ts` exited 0 with 1 passed test file and 20 passed tests after allow-list sanitizing reranker debug fields.
- Task 4 final journal safety verification: `npm run typecheck` exited 0; `npm run lint` exited 0; `git diff --check` exited 0 with no output.
- Task 5 targeted verification: `npm test -- tests/main/chat/memory-context-retriever.test.ts tests/main/chat/context-assembler.test.ts tests/main/chat/recent-window.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/chat/file-context-retriever.test.ts` exited 0 with 5 passed test files and 65 passed tests.
- Task 5 project verification: `npm run typecheck` exited 0.
- Task 5 project verification: `npm run lint` exited 0.
- Task 5 project verification: `npm run test` exited 0 with 100 passed test files and 748 passed tests; Node emitted the existing SQLite experimental warning.
- Task 5 project verification: `npm run build` exited 0.
- Task 5 project verification: `git diff --check` exited 0 with no output.
- Task 5 final code review: subagent review found no Critical, Important, or Minor issues; assessment was `Ready to merge? Yes`.

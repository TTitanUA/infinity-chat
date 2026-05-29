// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createMainBackend } from '@main/backend';
import { createChatContextBudget, estimateMessageTokens } from '@main/chat/context-budget';
import type { TokenizerRuntime } from '@main/chat/tokenizer-runtime';
import type {
  MemoryRetrievalBudget,
  MemoryRetrievalDecision,
  MemoryRerankerDebug,
} from '@main/chat/memory-context-retriever';
import type { Repositories } from '@main/db/repositories';
import type { MemoryItemRow } from '@main/db/schema';
import { ProviderError } from '@main/providers/provider-errors';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import { createChatRuntimeService } from '@main/services/chat-runtime-service';
import { createPostgresTestDb } from '../db/postgres-test-db';

const timestamp = '2026-05-20T10:00:00.000Z';

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return { promise, resolve, reject };
}

function memoryRow(overrides: Partial<MemoryItemRow> = {}): MemoryItemRow {
  return {
    id: crypto.randomUUID(),
    scope_type: 'project',
    project_id: 'project-1',
    session_id: null,
    type: 'fact',
    status: 'active',
    priority: 0,
    content: 'Runtime memory.',
    source_type: 'manual',
    source_message_id: null,
    source_file_id: null,
    pinned: false,
    confidence: null,
    metadata_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

function memoryRetrievalBudgetFixture(): MemoryRetrievalBudget {
  return {
    pinnedMemoryTokens: 64,
    relevantMemoryTokens: 32,
    summaryTokens: 48,
    maxPinnedItems: 12,
    maxRelevantItems: 6,
  };
}

function emptyMemoryDebug(budget: MemoryRetrievalBudget = memoryRetrievalBudgetFixture()) {
  return {
    budget,
    selected: [],
    dropped: [],
    reranker: { configured: false as const, applied: false as const },
  };
}

function emptyMemoryContext(budget: MemoryRetrievalBudget = memoryRetrievalBudgetFixture()) {
  return {
    pinnedItems: [],
    relevantItems: [],
    summary: null,
    pinnedMessage: null,
    relevantMessage: null,
    summaryMessage: null,
    messages: [],
    debug: emptyMemoryDebug(budget),
  };
}

function debugDecisionWithRawFields(
  entry: MemoryRetrievalDecision & {
    readonly content: string;
    readonly snippet: string;
  },
): MemoryRetrievalDecision {
  return entry;
}

function rerankerDebugWithRawFields(
  entry: MemoryRerankerDebug & {
    readonly content: string;
  },
): MemoryRerankerDebug {
  return entry;
}

function createTraceUpsertMock(): Repositories['messageTraces']['upsertTrace'] {
  return vi.fn(async (input) => ({
    id: 'trace-1',
    project_id: input.projectId,
    session_id: input.sessionId,
    assistant_message_id: input.assistantMessageId,
    run_id: input.runId,
    graph_json: input.graph,
    created_at: new Date(timestamp),
  }));
}

function withTraceUpsert(
  repositories: Repositories,
  upsertTrace: Repositories['messageTraces']['upsertTrace'],
): Repositories {
  return {
    ...repositories,
    messageTraces: {
      ...repositories.messageTraces,
      upsertTrace,
    },
  };
}

async function createBackendFixture() {
  const userDataPath = join(tmpdir(), `infinity-chat-runtime-${crypto.randomUUID()}`);
  await mkdir(userDataPath, { recursive: true });
  const postgres = await createPostgresTestDb();
  const backend = await createMainBackend({ postgresPool: postgres.pool, userDataPath });

  return {
    backend,
    cleanup: async () => {
      await backend.dispose();
      await postgres.cleanup();
      await rm(userDataPath, { force: true, recursive: true });
    },
  };
}

async function createMockChatProject(
  backend: Awaited<ReturnType<typeof createMainBackend>>,
  settings: { readonly memoryEnabled?: boolean; readonly filesEnabled?: boolean } = {},
) {
  const provider = await backend.repositories.providers.createProvider({
    kind: 'mock',
    name: 'Mock Provider',
  });
  const chatModel = await backend.repositories.providers.createModel({
    modelType: 'chat',
    name: 'mock-chat',
    providerId: provider.id,
    supportsStreaming: true,
  });

  return backend.services.projects.createChat({
    title: 'Runtime Project',
    providerId: provider.id,
    chatModelId: chatModel.id,
    settings: {
      memoryEnabled: settings.memoryEnabled ?? true,
      filesEnabled: settings.filesEnabled ?? true,
    },
  });
}

function contextAssemblyReportFixture(
  overrides: Partial<{
    readonly totalInputTokens: number;
    readonly segments: readonly [
      {
        readonly id: 'recentMessages';
        readonly label: string;
        readonly tokenCountBefore: number;
        readonly tokenCountAfter: number;
        readonly budget: number;
        readonly source: 'exact';
        readonly included: boolean;
      },
    ];
    readonly decisions: readonly [
      {
        readonly segmentId: 'recentMessages';
        readonly action: 'include';
        readonly reason: string;
      },
    ];
  }> = {},
) {
  return {
    version: 1,
    totalInputTokens: overrides.totalInputTokens ?? 42,
    inputBudget: 100,
    outputHeadroom: 16,
    contextWindow: 128,
    source: 'exact',
    tokenizerProfile: { kind: 'estimated' },
    tokenizer: {
      id: 'last-run-tokenizer',
      family: 'fixture',
      version: 'v1',
    },
    segments: overrides.segments ?? [
      {
        id: 'recentMessages',
        label: 'Recent messages',
        tokenCountBefore: 42,
        tokenCountAfter: 42,
        budget: 80,
        source: 'exact',
        included: true,
      },
    ],
    decisions: overrides.decisions ?? [
      {
        segmentId: 'recentMessages',
        action: 'include',
        reason: 'within budget',
      },
    ],
  } as const;
}

function createThrowingTextTokenizerRuntime(): TokenizerRuntime {
  return {
    countText: vi.fn(async () => {
      throw new Error('text tokenizer unavailable');
    }),
    countMessages: vi.fn(async (input) => ({
      tokens: input.messages.length,
      source: 'estimatedFallback',
      profile: input.profile ?? { kind: 'estimated' },
      tokenizer: {
        id: 'fake-message-count',
        family: 'fake',
        version: 1,
      },
    })),
  };
}

describe('chat runtime service', () => {
  it('persists a development trace graph for a successful assistant response', async () => {
    const fixture = await createBackendFixture();
    const upsertTrace = createTraceUpsertMock();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Ответ' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        withTraceUpsert(fixture.backend.repositories, upsertTrace),
        { get: () => fakeAdapter },
        undefined,
        { traceMode: 'development' },
      );

      const result = await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Что отправили модели?',
        },
        vi.fn(),
      );

      expect(upsertTrace).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: result.assistantMessage.id,
          runId: result.runId,
          graph: expect.objectContaining({
            version: 1,
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            assistantMessageId: result.assistantMessage.id,
            runId: result.runId,
            nodes: expect.arrayContaining([
              expect.objectContaining({
                kind: 'userInput',
                status: 'success',
                details: expect.objectContaining({
                  messageId: result.userMessage.id,
                  role: 'user',
                  status: 'complete',
                  contentLength: 'Что отправили модели?'.length,
                }),
              }),
              expect.objectContaining({ kind: 'modelSelection', status: 'success' }),
              expect.objectContaining({ kind: 'fileRetrieval', status: 'skipped' }),
              expect.objectContaining({ kind: 'memoryRetrieval', status: 'skipped' }),
              expect.objectContaining({ kind: 'contextAssembly', status: 'success' }),
              expect.objectContaining({ kind: 'providerRequest', status: 'success' }),
              expect.objectContaining({
                kind: 'providerResponse',
                status: 'success',
                payload: { content: 'Ответ' },
              }),
              expect.objectContaining({
                kind: 'memoryExtraction',
                status: 'skipped',
                details: expect.objectContaining({ reason: 'policy-absent' }),
              }),
            ]),
          }),
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('does not persist trace graphs in production mode', async () => {
    const fixture = await createBackendFixture();
    const upsertTrace = createTraceUpsertMock();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Ответ' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        withTraceUpsert(fixture.backend.repositories, upsertTrace),
        { get: () => fakeAdapter },
        undefined,
        { traceMode: 'production' },
      );

      await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Без трейса',
        },
        vi.fn(),
      );

      expect(upsertTrace).not.toHaveBeenCalled();
    } finally {
      await fixture.cleanup();
    }
  });

  it('persists a provider error trace when streaming fails after the assistant message exists', async () => {
    const fixture = await createBackendFixture();
    const upsertTrace = createTraceUpsertMock();
    const providerError = new ProviderError({
      code: 'provider_network',
      message: 'Network down',
      retryable: true,
      details: { status: 503 },
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Частичный ответ' };
        throw providerError;
      },
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        withTraceUpsert(fixture.backend.repositories, upsertTrace),
        { get: () => fakeAdapter },
        undefined,
        { traceMode: 'development' },
      );

      await expect(
        runtime.sendMessage(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Привет',
          },
          vi.fn(),
        ),
      ).rejects.toMatchObject({ code: 'provider_network' });

      expect(upsertTrace).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          graph: expect.objectContaining({
            nodes: expect.arrayContaining([
              expect.objectContaining({
                kind: 'providerError',
                status: 'error',
                details: expect.objectContaining({
                  code: 'provider_network',
                  retryable: true,
                }),
                payload: {
                  partialContent: 'Частичный ответ',
                },
              }),
            ]),
          }),
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('redacts raw memory-derived provider content in persisted trace graphs', async () => {
    const fixture = await createBackendFixture();
    const upsertTrace = createTraceUpsertMock();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield {
          type: 'delta',
          delta:
            'Ответ из памяти: DISTINCTIVE_PINNED_TRACE_SECRET DISTINCTIVE_RELEVANT_TRACE_SECRET DISTINCTIVE_SUMMARY_TRACE_SECRET',
        };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const pinnedMemory = memoryRow({
      id: 'memory-pinned-trace',
      scope_type: 'user',
      project_id: null,
      type: 'preference',
      pinned: true,
      content: 'DISTINCTIVE_PINNED_TRACE_SECRET пользователь любит краткость.',
    });
    const relevantMemory = memoryRow({
      id: 'memory-relevant-trace',
      type: 'fact',
      content: 'DISTINCTIVE_RELEVANT_TRACE_SECRET проект: Infinity Chat.',
    });
    const createMemoryContextRetriever = (projectId: string, sessionId: string) => ({
      retrieve: vi.fn(async () => ({
        pinnedItems: [pinnedMemory],
        relevantItems: [{ ...relevantMemory, project_id: projectId }],
        summary: {
          id: 'summary-trace',
          project_id: projectId,
          session_id: sessionId,
          kind: 'session' as const,
          status: 'active' as const,
          content: 'DISTINCTIVE_SUMMARY_TRACE_SECRET работа над трейсером.',
          range_start_message_id: null,
          range_end_message_id: null,
          metadata_json: {},
          created_at: timestamp,
          updated_at: timestamp,
        },
        pinnedMessage: {
          role: 'system' as const,
          content:
            'Закрепленная память Infinity Chat.\nDISTINCTIVE_PINNED_TRACE_SECRET пользователь любит краткость.',
        },
        relevantMessage: {
          role: 'system' as const,
          content:
            'Релевантная память Infinity Chat.\nDISTINCTIVE_RELEVANT_TRACE_SECRET проект: Infinity Chat.',
        },
        summaryMessage: {
          role: 'system' as const,
          content:
            'Активное summary текущей сессии.\n\nDISTINCTIVE_SUMMARY_TRACE_SECRET работа над трейсером.',
        },
        messages: [],
        debug: emptyMemoryDebug(),
      })),
    });

    try {
      const project = await createMockChatProject(fixture.backend);
      const memoryContextRetriever = createMemoryContextRetriever(
        project.project.id,
        project.defaultSession.id,
      );
      const runtime = createChatRuntimeService(
        withTraceUpsert(fixture.backend.repositories, upsertTrace),
        { get: () => fakeAdapter },
        undefined,
        { memoryContextRetriever, traceMode: 'development' },
      );

      await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Что ты помнишь?',
        },
        vi.fn(),
      );

      const traceJson = JSON.stringify(upsertTrace.mock.calls.at(-1)?.[0].graph);

      expect(traceJson).toContain('[redacted:memory-context]');
      expect(traceJson).toContain('[redacted:memory-derived-content]');
      expect(traceJson).not.toContain('DISTINCTIVE_PINNED_TRACE_SECRET');
      expect(traceJson).not.toContain('DISTINCTIVE_RELEVANT_TRACE_SECRET');
      expect(traceJson).not.toContain('DISTINCTIVE_SUMMARY_TRACE_SECRET');
    } finally {
      await fixture.cleanup();
    }
  });

  it('redacts raw file context text from persisted provider request trace messages', async () => {
    const fixture = await createBackendFixture();
    const upsertTrace = createTraceUpsertMock();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Файл учтен' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fileContextRetriever = {
      retrieve: vi.fn(async () => ({
        chunks: [
          {
            fileId: 'file-trace-1',
            originalName: 'trace-source.md',
            chunkIndex: 0,
            content: 'DISTINCTIVE_FILE_TRACE_SECRET raw file text must stay out of trace.',
            score: 0.94,
          },
        ],
        message: {
          role: 'system' as const,
          content:
            'Контекст из индексированных файлов проекта.\nФайл: trace-source.md\nDISTINCTIVE_FILE_TRACE_SECRET raw file text must stay out of trace.',
        },
      })),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        withTraceUpsert(fixture.backend.repositories, upsertTrace),
        { get: () => fakeAdapter },
        undefined,
        { fileContextRetriever, traceMode: 'development' },
      );

      await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Что в файле?',
        },
        vi.fn(),
      );

      const traceJson = JSON.stringify(upsertTrace.mock.calls.at(-1)?.[0].graph);

      expect(traceJson).toContain('[redacted:file-context]');
      expect(traceJson).toContain('file-trace-1');
      expect(traceJson).toContain('trace-source.md');
      expect(traceJson).not.toContain('DISTINCTIVE_FILE_TRACE_SECRET');
      expect(traceJson).not.toContain('raw file text must stay out of trace');
    } finally {
      await fixture.cleanup();
    }
  });

  it('redacts credential-bearing provider setting strings in persisted trace graphs', async () => {
    const fixture = await createBackendFixture();
    const upsertTrace = createTraceUpsertMock();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Ответ' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Credential Provider',
        settings: {
          baseUrl: 'https://trace-user:DISTINCTIVE_URL_PASSWORD@example.test/v1',
          callbackUrl: 'https://DISTINCTIVE_USERNAME_ONLY_TOKEN@callback.example.test/v1',
          harmlessNote: 'Bearer DISTINCTIVE_BEARER_TOKEN',
          nested: {
            proxy: 'http://proxy-user:DISTINCTIVE_PROXY_PASSWORD@proxy.example.test',
            headerPreview: 'Basic DISTINCTIVE_BASIC_TOKEN',
          },
        },
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'credential-chat',
        providerId: provider.id,
        supportsStreaming: true,
      });
      const project = await fixture.backend.services.projects.createChat({
        title: 'Credential Trace Project',
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      const runtime = createChatRuntimeService(
        withTraceUpsert(fixture.backend.repositories, upsertTrace),
        { get: () => fakeAdapter },
        undefined,
        { traceMode: 'development' },
      );

      await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Проверь настройки',
        },
        vi.fn(),
      );

      const traceJson = JSON.stringify(upsertTrace.mock.calls.at(-1)?.[0].graph);

      expect(traceJson).toContain('https://[redacted]@example.test/v1');
      expect(traceJson).toContain('https://[redacted]@callback.example.test/v1');
      expect(traceJson).toContain('http://[redacted]@proxy.example.test');
      expect(traceJson).toContain('[redacted:credential]');
      expect(traceJson).not.toContain('DISTINCTIVE_URL_PASSWORD');
      expect(traceJson).not.toContain('DISTINCTIVE_USERNAME_ONLY_TOKEN');
      expect(traceJson).not.toContain('DISTINCTIVE_PROXY_PASSWORD');
      expect(traceJson).not.toContain('DISTINCTIVE_BEARER_TOKEN');
      expect(traceJson).not.toContain('DISTINCTIVE_BASIC_TOKEN');
    } finally {
      await fixture.cleanup();
    }
  });

  it('sends system prompt and recent messages to the provider adapter', async () => {
    const fixture = await createBackendFixture();
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield { type: 'delta', delta: 'Контекст получен' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Первый вопрос',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Первый ответ',
      });

      const runtime = createChatRuntimeService(fixture.backend.repositories, fakeRegistry);

      await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Новый вопрос',
        },
        vi.fn(),
      );

      expect(capturedMessages[0]).toEqual([
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('Infinity Chat'),
        }),
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('Память проекта'),
        }),
        { role: 'user', content: 'Первый вопрос' },
        { role: 'assistant', content: 'Первый ответ' },
        { role: 'user', content: 'Новый вопрос' },
      ]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('can run a stateless one-shot message without previous session context', async () => {
    const fixture = await createBackendFixture();
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield { type: 'delta', delta: 'Свежий ответ' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fileContextRetriever = {
      retrieve: vi.fn(async () => ({
        chunks: [],
        message: {
          role: 'system' as const,
          content: 'OLD_FILE_CONTEXT_FROM_PREVIOUS_RUN',
        },
      })),
    };
    const memoryContextRetriever = {
      retrieve: vi.fn(async () => ({
        ...emptyMemoryContext(),
        relevantMessage: {
          role: 'system' as const,
          content: 'OLD_MEMORY_CONTEXT_FROM_PREVIOUS_RUN',
        },
      })),
    };
    const memoryExtractionPolicy = {
      afterAssistantCompletion: vi.fn(async () => ({
        status: 'skipped' as const,
        reason: 'memory-disabled' as const,
      })),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'OLD_TOOL_RUN_USER_CONTEXT',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'OLD_TOOL_RUN_ASSISTANT_CONTEXT',
      });
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        { get: () => fakeAdapter },
        undefined,
        { fileContextRetriever, memoryContextRetriever, memoryExtractionPolicy },
      );

      await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Свежий одноразовый запрос',
          contextMode: 'stateless',
        },
        vi.fn(),
      );

      const providerContext = JSON.stringify(capturedMessages[0]);

      expect(providerContext).toContain('Свежий одноразовый запрос');
      expect(providerContext).not.toContain('OLD_TOOL_RUN_USER_CONTEXT');
      expect(providerContext).not.toContain('OLD_TOOL_RUN_ASSISTANT_CONTEXT');
      expect(providerContext).not.toContain('OLD_FILE_CONTEXT_FROM_PREVIOUS_RUN');
      expect(providerContext).not.toContain('OLD_MEMORY_CONTEXT_FROM_PREVIOUS_RUN');
      expect(fileContextRetriever.retrieve).not.toHaveBeenCalled();
      expect(memoryContextRetriever.retrieve).not.toHaveBeenCalled();
      expect(memoryExtractionPolicy.afterAssistantCompletion).not.toHaveBeenCalled();
    } finally {
      await fixture.cleanup();
    }
  });

  it('records provider request and final response payloads in the journal', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Ответ ' };
        yield { type: 'delta', delta: 'готов' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const journal = {
      record: vi.fn(async () => null),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(fixture.backend.repositories, fakeRegistry, journal);

      const result = await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Что в контексте?',
        },
        vi.fn(),
      );

      const runId = result.runId;

      expect(journal.record).toHaveBeenCalledWith(
        expect.objectContaining({
          level: 'debug',
          source: 'provider',
          area: 'chat',
          event: 'provider.chat.request',
          providerId: project.project.providerId,
          projectId: project.project.id,
          runId,
          sessionId: project.defaultSession.id,
          details: expect.objectContaining({
            providerId: project.project.providerId,
            providerKind: 'mock',
            modelId: project.project.chatModelId,
            modelName: 'mock-chat',
          }),
          payload: expect.objectContaining({
            model: 'mock-chat',
            providerId: project.project.providerId,
            providerKind: 'mock',
            messages: expect.arrayContaining([
              expect.objectContaining({ role: 'user', content: 'Что в контексте?' }),
            ]),
          }),
        }),
      );
      expect(journal.record).toHaveBeenCalledWith(
        expect.objectContaining({
          level: 'debug',
          source: 'provider',
          area: 'chat',
          event: 'provider.chat.response',
          providerId: project.project.providerId,
          projectId: project.project.id,
          runId,
          sessionId: project.defaultSession.id,
          details: expect.objectContaining({
            providerKind: 'mock',
            modelId: project.project.chatModelId,
            modelName: 'mock-chat',
          }),
          payload: {
            content: 'Ответ готов',
          },
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('records redacted context assembly report before the provider request', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Ответ' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const journal = {
      record: vi.fn(async () => null),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        { get: () => fakeAdapter },
        journal,
      );

      const result = await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Секретная фраза пользователя',
        },
        vi.fn(),
      );
      const calls = journal.record.mock.calls.map(([entry]) => entry);
      const contextEntry = calls.find((entry) => entry.event === 'chat.context_assembled');
      const contextIndex = calls.findIndex((entry) => entry.event === 'chat.context_assembled');
      const providerRequestIndex = calls.findIndex(
        (entry) => entry.event === 'provider.chat.request',
      );

      expect(contextEntry).toEqual(
        expect.objectContaining({
          level: 'debug',
          source: 'main',
          area: 'chat',
          event: 'chat.context_assembled',
          message: 'Assembled chat context for provider request.',
          providerId: project.project.providerId,
          projectId: project.project.id,
          runId: result.runId,
          sessionId: project.defaultSession.id,
          details: expect.objectContaining({
            modelId: project.project.chatModelId,
            providerModelId: 'mock-chat',
            tokenizerSource: expect.any(String),
          }),
          payload: expect.objectContaining({
            totalInputTokens: expect.any(Number),
            segments: expect.arrayContaining([
              expect.objectContaining({ id: 'systemPrompt' }),
              expect.objectContaining({ id: 'recentMessages' }),
            ]),
          }),
        }),
      );
      expect(contextIndex).toBeGreaterThanOrEqual(0);
      expect(providerRequestIndex).toBeGreaterThan(contextIndex);
      expect(JSON.stringify(contextEntry?.payload)).not.toContain('Секретная фраза пользователя');
    } finally {
      await fixture.cleanup();
    }
  });

  it('passes hf tokenizer profile from the selected model to the tokenizer runtime', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Ответ' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const hfProfile = {
      kind: 'hf' as const,
      tokenizerId: 'org/test-tokenizer',
      revision: 'main',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto' as const,
    };
    const countMessages = vi.fn<TokenizerRuntime['countMessages']>(async (input) => ({
      tokens: input.messages.length,
      source: 'exact',
      profile: input.profile ?? { kind: 'estimated' },
      tokenizer: {
        id: input.profile?.kind === 'hf' ? input.profile.tokenizerId : 'estimated',
        family: 'fake',
        version: 1,
      },
    }));
    const countText = vi.fn<TokenizerRuntime['countText']>(async (input) => ({
      tokens: input.text.length,
      source: 'exact',
      profile: input.profile ?? { kind: 'estimated' },
      tokenizer: {
        id: input.profile?.kind === 'hf' ? input.profile.tokenizerId : 'estimated',
        family: 'fake',
        version: 1,
      },
    }));
    const tokenizerRuntime: TokenizerRuntime = {
      countText,
      countMessages,
    };

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'HF Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'hf-chat',
        providerId: provider.id,
        supportsStreaming: true,
        tokenizerProfile: hfProfile,
      });
      const project = await fixture.backend.services.projects.createChat({
        title: 'HF Tokenizer Project',
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        { get: () => fakeAdapter },
        undefined,
        { tokenizerRuntime },
      );

      await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Привет',
        },
        vi.fn(),
      );

      expect(countMessages).toHaveBeenCalledWith(
        expect.objectContaining({
          profile: hfProfile,
        }),
      );
      expect(countText).toHaveBeenCalledWith(
        expect.objectContaining({
          profile: hfProfile,
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('sends provider model id to the adapter while journaling the display name', async () => {
    const fixture = await createBackendFixture();
    const capturedModels: string[] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedModels.push(input.model);
        yield { type: 'delta', delta: 'Ответ friendly' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const journal = {
      record: vi.fn(async () => null),
    };

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Display Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        displayName: 'Friendly Chat Name',
        modelType: 'chat',
        name: 'Friendly Chat Name',
        providerId: provider.id,
        providerModelId: 'real-provider-chat-id',
        supportsStreaming: true,
      });
      const project = await fixture.backend.services.projects.createChat({
        title: 'Friendly Model Project',
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      const runtime = createChatRuntimeService(fixture.backend.repositories, fakeRegistry, journal);

      await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Привет',
        },
        vi.fn(),
      );

      expect(capturedModels).toEqual(['real-provider-chat-id']);
      expect(journal.record).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'provider.chat.request',
          details: expect.objectContaining({
            modelName: 'Friendly Chat Name',
            providerModelId: 'real-provider-chat-id',
          }),
          payload: expect.objectContaining({
            model: 'real-provider-chat-id',
            modelName: 'Friendly Chat Name',
            providerModelId: 'real-provider-chat-id',
          }),
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('uses the session chat model before the project chat model', async () => {
    const fixture = await createBackendFixture();
    const capturedModels: string[] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedModels.push(input.model);
        yield { type: 'delta', delta: 'ok' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const providerId = project.project.providerId;

      if (providerId === null) {
        throw new Error('Expected project provider id in test fixture.');
      }

      const sessionModel = await fixture.backend.repositories.providers.createModel({
        providerId,
        name: 'Session Chat',
        providerModelId: 'session-chat-id',
        displayName: 'Session Chat',
        modelType: 'chat',
        contextWindow: 4096,
        supportsStreaming: true,
        supportsVision: false,
        supportsEmbeddings: false,
      });

      await fixture.backend.services.sessions.update({
        id: project.defaultSession.id,
        settings: {
          model: { chatModelId: sessionModel.id },
        },
      });

      const runtime = createChatRuntimeService(fixture.backend.repositories, {
        get: () => fakeAdapter,
      });

      await runtime.sendMessage(
        { projectId: project.project.id, sessionId: project.defaultSession.id, content: 'Привет' },
        vi.fn(),
      );

      expect(capturedModels).toEqual(['session-chat-id']);
    } finally {
      await fixture.cleanup();
    }
  });

  it('returns tokenized context preview for the effective session model', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockChatProject(fixture.backend);
      const providerId = project.project.providerId;

      if (providerId === null) {
        throw new Error('Expected project provider id in test fixture.');
      }

      const sessionModel = await fixture.backend.repositories.providers.createModel({
        providerId,
        name: 'Session Context Chat',
        providerModelId: 'session-context-chat-id',
        displayName: 'Session Context Chat',
        modelType: 'chat',
        contextWindow: 4096,
        supportsStreaming: true,
        supportsVision: false,
        supportsEmbeddings: false,
      });

      await fixture.backend.services.sessions.update({
        id: project.defaultSession.id,
        settings: {
          model: { chatModelId: sessionModel.id },
        },
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Покажи примерный расход контекста.',
      });

      const state = await fixture.backend.services.chatRuntime.getContextState({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(state.model).toMatchObject({
        id: sessionModel.id,
        displayName: expect.any(String),
        providerModelId: 'session-context-chat-id',
        source: 'session',
        contextWindow: 4096,
      });
      expect(state.model.displayName.length).toBeGreaterThan(0);
      expect(state.budget.inputBudget).toBeGreaterThan(0);
      expect(state.usage.estimatedInputTokens).toBeGreaterThan(0);
      expect(state.tokenizer).toMatchObject({
        source: 'estimatedFallback',
        profile: { kind: 'estimated' },
        tokenizer: expect.objectContaining({
          id: expect.any(String),
          family: expect.any(String),
          version: expect.anything(),
        }),
      });
      expect(state.preview).toMatchObject({
        totalInputTokens: state.usage.estimatedInputTokens,
        source: 'estimatedFallback',
      });
      expect(state.usage.ratio).toBeCloseTo(
        state.preview.totalInputTokens / state.budget.inputBudget,
        6,
      );
      expect(state.preview.segments).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: 'systemPrompt',
            tokenCountBefore: expect.any(Number),
            tokenCountAfter: expect.any(Number),
            included: true,
          }),
          expect.objectContaining({
            id: 'recentMessages',
            tokenCountBefore: expect.any(Number),
            tokenCountAfter: expect.any(Number),
            included: true,
          }),
        ]),
      );
      expect(state.preview.decisions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            segmentId: 'recentMessages',
            action: expect.stringMatching(/include|trim|drop/),
          }),
        ]),
      );
      expect(JSON.stringify(state.preview)).not.toContain('Покажи примерный расход контекста.');
      expect(state.lastRun).toBeNull();
      expect(state.segments).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'recentMessages' }),
          expect.objectContaining({ id: 'reservedMemory' }),
        ]),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('returns latest journal context assembly payload as lastRun', async () => {
    const fixture = await createBackendFixture();
    const tokenizerRuntime: TokenizerRuntime = {
      countText: vi.fn(),
      countMessages: vi.fn(async (input) => ({
        tokens: input.messages.length * 7,
        source: 'exact',
        profile: input.profile ?? { kind: 'estimated' },
        tokenizer: {
          id: 'preview-tokenizer',
          family: 'fixture',
          version: 1,
        },
      })),
    };
    const latestReport = {
      version: 1,
      totalInputTokens: 42,
      inputBudget: 100,
      outputHeadroom: 16,
      contextWindow: 128,
      source: 'exact',
      tokenizerProfile: { kind: 'estimated' },
      tokenizer: {
        id: 'last-run-tokenizer',
        family: 'fixture',
        version: 'v1',
      },
      segments: [
        {
          id: 'recentMessages',
          label: 'Recent messages',
          tokenCountBefore: 42,
          tokenCountAfter: 42,
          budget: 80,
          source: 'exact',
          included: true,
        },
      ],
      decisions: [
        {
          segmentId: 'recentMessages',
          action: 'include',
          reason: 'within budget',
        },
      ],
    } as const;
    const journal = {
      record: vi.fn(async () => null),
      list: vi.fn(async () => [
        {
          id: 'journal-1',
          createdAt: timestamp,
          level: 'debug' as const,
          source: 'main' as const,
          area: 'chat',
          event: 'chat.context_assembled',
          message: 'Assembled chat context for provider request.',
          projectId: null,
          sessionId: null,
          fileId: null,
          jobId: null,
          providerId: null,
          runId: 'run-1',
          correlationId: null,
          durationMs: null,
          details: {},
          payload: latestReport,
          error: null,
        },
      ]),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        {
          get: () => {
            throw new Error('adapter not used by getContextState');
          },
        },
        journal,
        { tokenizerRuntime },
      );

      const state = await runtime.getContextState({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(journal.list).toHaveBeenCalledWith({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        areas: ['chat'],
        query: 'chat.context_assembled',
        limit: 20,
      });
      expect(state.tokenizer).toMatchObject({
        source: 'exact',
        profile: { kind: 'estimated' },
        tokenizer: {
          id: 'preview-tokenizer',
          family: 'fixture',
          version: 1,
        },
      });
      expect(state.preview).toMatchObject({
        source: 'exact',
        totalInputTokens: expect.any(Number),
      });
      expect(state.lastRun).toEqual({
        totalInputTokens: 42,
        source: 'exact',
        segments: [
          {
            id: 'recentMessages',
            label: 'Recent messages',
            tokenEstimate: 42,
            tokenCountBefore: 42,
            tokenCountAfter: 42,
            budget: 80,
            source: 'exact',
            included: true,
          },
        ],
        decisions: [
          {
            segmentId: 'recentMessages',
            action: 'include',
            reason: 'within budget',
          },
        ],
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('skips newer non-context journal matches when reading lastRun', async () => {
    const fixture = await createBackendFixture();
    const realContextReport = contextAssemblyReportFixture({ totalInputTokens: 42 });
    const journal = {
      record: vi.fn(async () => null),
      list: vi.fn(async () => [
        {
          id: 'journal-newer-provider-request',
          createdAt: timestamp,
          level: 'debug' as const,
          source: 'provider' as const,
          area: 'chat',
          event: 'provider.chat.request',
          message: 'A provider request mentioned chat.context_assembled.',
          projectId: null,
          sessionId: null,
          fileId: null,
          jobId: null,
          providerId: null,
          runId: 'run-2',
          correlationId: null,
          durationMs: null,
          details: {},
          payload: {
            messages: [
              {
                role: 'user',
                content: 'raw text containing chat.context_assembled',
              },
            ],
          },
          error: null,
        },
        {
          id: 'journal-real-context',
          createdAt: timestamp,
          level: 'debug' as const,
          source: 'main' as const,
          area: 'chat',
          event: 'chat.context_assembled',
          message: 'Assembled chat context for provider request.',
          projectId: null,
          sessionId: null,
          fileId: null,
          jobId: null,
          providerId: null,
          runId: 'run-1',
          correlationId: null,
          durationMs: null,
          details: {},
          payload: realContextReport,
          error: null,
        },
      ]),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        {
          get: () => {
            throw new Error('adapter not used by getContextState');
          },
        },
        journal,
      );

      const state = await runtime.getContextState({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(journal.list).toHaveBeenCalledWith({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        areas: ['chat'],
        query: 'chat.context_assembled',
        limit: expect.any(Number),
      });
      expect(state.lastRun).toMatchObject({
        totalInputTokens: 42,
        source: 'exact',
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('sanitizes persisted context assembly labels and reasons in lastRun', async () => {
    const fixture = await createBackendFixture();
    const secret = 'SECRET_RAW_USER_TEXT';
    const maliciousReport = contextAssemblyReportFixture({
      segments: [
        {
          id: 'recentMessages',
          label: `Recent messages ${secret}`,
          tokenCountBefore: 42,
          tokenCountAfter: 42,
          budget: 80,
          source: 'exact',
          included: true,
        },
      ],
      decisions: [
        {
          segmentId: 'recentMessages',
          action: 'include',
          reason: `within budget ${secret}`,
        },
      ],
    });
    const journal = {
      record: vi.fn(async () => null),
      list: vi.fn(async () => [
        {
          id: 'journal-1',
          createdAt: timestamp,
          level: 'debug' as const,
          source: 'main' as const,
          area: 'chat',
          event: 'chat.context_assembled',
          message: 'Assembled chat context for provider request.',
          projectId: null,
          sessionId: null,
          fileId: null,
          jobId: null,
          providerId: null,
          runId: 'run-1',
          correlationId: null,
          durationMs: null,
          details: {},
          payload: maliciousReport,
          error: null,
        },
      ]),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        {
          get: () => {
            throw new Error('adapter not used by getContextState');
          },
        },
        journal,
      );

      const state = await runtime.getContextState({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(JSON.stringify(state.lastRun)).not.toContain(secret);
      expect(state.lastRun?.segments[0]).toMatchObject({
        id: 'recentMessages',
        label: 'Recent messages',
      });
      expect(state.lastRun?.decisions[0]).toMatchObject({
        segmentId: 'recentMessages',
        action: 'include',
        reason: 'within budget',
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('returns null lastRun when latest journal context assembly payload is invalid', async () => {
    const fixture = await createBackendFixture();
    const journal = {
      record: vi.fn(async () => null),
      list: vi.fn(async () => [
        {
          id: 'journal-1',
          createdAt: timestamp,
          level: 'debug' as const,
          source: 'main' as const,
          area: 'chat',
          event: 'chat.context_assembled',
          message: 'Invalid payload.',
          projectId: null,
          sessionId: null,
          fileId: null,
          jobId: null,
          providerId: null,
          runId: 'run-1',
          correlationId: null,
          durationMs: null,
          details: {},
          payload: { totalInputTokens: 'not-a-number' },
          error: null,
        },
      ]),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        {
          get: () => {
            throw new Error('adapter not used by getContextState');
          },
        },
        journal,
      );

      const state = await runtime.getContextState({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(state.lastRun).toBeNull();
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects a session chat model that does not belong to the project provider', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Не должно быть вызвано' };
      },
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const otherProvider = await fixture.backend.repositories.providers.createProvider({
        name: 'Other',
        kind: 'mock',
        baseUrl: null,
        enabled: true,
        settings: {},
      });
      const otherModel = await fixture.backend.repositories.providers.createModel({
        providerId: otherProvider.id,
        name: 'Other Chat',
        providerModelId: 'other-chat-id',
        displayName: 'Other Chat',
        modelType: 'chat',
        contextWindow: 4096,
        supportsStreaming: true,
        supportsVision: false,
        supportsEmbeddings: false,
      });

      await fixture.backend.services.sessions.update({
        id: project.defaultSession.id,
        settings: {
          model: { chatModelId: otherModel.id },
        },
      });

      const runtime = createChatRuntimeService(fixture.backend.repositories, {
        get: () => fakeAdapter,
      });

      await expect(
        runtime.sendMessage(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Привет',
          },
          vi.fn(),
        ),
      ).rejects.toThrow('Выбранная модель сессии недоступна.');
    } finally {
      await fixture.cleanup();
    }
  });

  it('adds retrieved file context to provider messages and journals selected chunks', async () => {
    const fixture = await createBackendFixture();
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield { type: 'delta', delta: 'Файл учтен' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const journal = {
      record: vi.fn(async () => null),
    };
    const fileContextRetriever = {
      retrieve: vi.fn(async () => ({
        chunks: [
          {
            fileId: 'file-1',
            originalName: 'deep-research-briefs.md',
            chunkIndex: 0,
            content: 'В проекте есть deep research briefs.',
            score: 0.91,
          },
        ],
        message: {
          role: 'system' as const,
          content:
            'Контекст из индексированных файлов проекта.\nФайл: deep-research-briefs.md\nВ проекте есть deep research briefs.',
        },
      })),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        fakeRegistry,
        journal,
        { fileContextRetriever },
      );

      const result = await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Какие файлы доступны?',
        },
        vi.fn(),
      );

      expect(fileContextRetriever.retrieve).toHaveBeenCalledWith({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        query: 'Какие файлы доступны?',
      });
      expect(capturedMessages[0]).toEqual([
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('Infinity Chat'),
        }),
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('Память проекта'),
        }),
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('deep-research-briefs.md'),
        }),
        { role: 'user', content: 'Какие файлы доступны?' },
      ]);
      expect(journal.record).toHaveBeenCalledWith(
        expect.objectContaining({
          level: 'debug',
          source: 'qdrant',
          area: 'chat',
          event: 'chat.file_context.retrieved',
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          runId: result.runId,
          details: expect.objectContaining({
            chunkCount: 1,
            files: [
              {
                fileId: 'file-1',
                originalName: 'deep-research-briefs.md',
                chunkIndex: 0,
                score: 0.91,
              },
            ],
          }),
          payload: [
            {
              fileId: 'file-1',
              originalName: 'deep-research-briefs.md',
              chunkIndex: 0,
              content: 'В проекте есть deep research briefs.',
              score: 0.91,
            },
          ],
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('forwards validated referenced file ids into file and memory retrieval', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Файл выбран' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fileContextRetriever = {
      retrieve: vi.fn(async () => ({ chunks: [], message: null })),
    };
    const memoryContextRetriever = {
      retrieve: vi.fn(async (input: { readonly budget: MemoryRetrievalBudget }) =>
        emptyMemoryContext(input.budget),
      ),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const file = await fixture.backend.repositories.files.registerFile({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        originalName: 'referenced.md',
        mimeType: 'text/markdown',
        filePath: 'vault-referenced',
        storageKey: 'vault-referenced',
        kind: 'rag-text',
        sha256: 'referenced-file',
        sizeBytes: 1,
      });
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        { get: () => fakeAdapter },
        undefined,
        { fileContextRetriever, memoryContextRetriever },
      );

      await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Используй выбранный файл',
          referencedFileIds: [file.id, file.id],
        },
        vi.fn(),
      );

      expect(fileContextRetriever.retrieve).toHaveBeenCalledWith({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        query: 'Используй выбранный файл',
        referencedFileIds: [file.id],
      });
      expect(memoryContextRetriever.retrieve).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          query: 'Используй выбранный файл',
          referencedFileIds: [file.id],
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects referenced file ids that do not belong to the chat project', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      streamChat: vi.fn(async function* () {
        yield { type: 'delta', delta: 'Не должно быть вызвано' };
      }),
    };
    const fileContextRetriever = {
      retrieve: vi.fn(async () => ({ chunks: [], message: null })),
    };
    const memoryContextRetriever = {
      retrieve: vi.fn(async () => emptyMemoryContext()),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const otherProject = await fixture.backend.services.projects.createChat({
        title: 'Other Runtime Project',
        providerId: project.project.providerId,
        chatModelId: project.project.chatModelId,
      });
      const otherFile = await fixture.backend.repositories.files.registerFile({
        projectId: otherProject.project.id,
        originalName: 'other.md',
        mimeType: 'text/markdown',
        filePath: 'vault-other',
        storageKey: 'vault-other',
        kind: 'rag-text',
        sha256: 'other-file',
        sizeBytes: 1,
      });
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        { get: () => fakeAdapter },
        undefined,
        { fileContextRetriever, memoryContextRetriever },
      );

      await expect(
        runtime.sendMessage(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Используй чужой файл',
            referencedFileIds: [otherFile.id],
          },
          vi.fn(),
        ),
      ).rejects.toThrow(new RangeError('Файл недоступен.'));

      expect(fileContextRetriever.retrieve).not.toHaveBeenCalled();
      expect(memoryContextRetriever.retrieve).not.toHaveBeenCalled();
      expect(fakeAdapter.streamChat).not.toHaveBeenCalled();
    } finally {
      await fixture.cleanup();
    }
  });

  it('passes selected model context window into memory retrieval and context assembly', async () => {
    const fixture = await createBackendFixture();
    const capturedMessages: ProviderChatMessage[][] = [];
    const contextBudget = createChatContextBudget({ contextWindow: 512 });
    const expectedMemoryBudget: MemoryRetrievalBudget = {
      pinnedMemoryTokens: contextBudget.reservations.pinnedMemory,
      relevantMemoryTokens: contextBudget.reservations.relevantMemory,
      summaryTokens: contextBudget.reservations.activeSummary,
      maxPinnedItems: 12,
      maxRelevantItems: 6,
    };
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
      retrieve: vi.fn(async (input: { readonly budget: MemoryRetrievalBudget }) =>
        emptyMemoryContext(input.budget),
      ),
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
          content: 'x'.repeat(4000),
        },
        vi.fn(),
      );

      expect(memoryContextRetriever.retrieve).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          query: 'x'.repeat(4000),
          enabled: true,
          selectedModelContextWindow: 512,
          budget: expectedMemoryBudget,
        }),
      );
      const returnedMemoryContext = await memoryContextRetriever.retrieve.mock.results[0]?.value;

      expect(returnedMemoryContext?.debug.budget).toEqual(expectedMemoryBudget);
      const estimatedProviderInputTokens =
        capturedMessages[0]?.reduce((sum, message) => sum + estimateMessageTokens(message), 0) ??
        Number.POSITIVE_INFINITY;

      expect(estimatedProviderInputTokens).toBeLessThanOrEqual(contextBudget.inputBudget);
    } finally {
      await fixture.cleanup();
    }
  });

  it.each([
    ['compact', 0.65, 4],
    ['expanded', 1.35, 8],
  ] as const)(
    'applies %s app memory retrieval budget level to runtime memory retrieval',
    async (retrievalBudgetLevel, expectedMultiplier, expectedMaxRelevantItems) => {
      const fixture = await createBackendFixture();
      const contextBudget = createChatContextBudget({ contextWindow: 512 });
      const fakeAdapter: ProviderAdapter = {
        kind: 'mock',
        listModels: async () => [],
        async *streamChat() {
          yield { type: 'delta', delta: 'budgeted' };
          yield { type: 'completed', finishReason: 'stop' };
        },
      };
      const memoryContextRetriever = {
        retrieve: vi.fn(async (input: { readonly budget: MemoryRetrievalBudget }) =>
          emptyMemoryContext(input.budget),
        ),
      };

      try {
        const provider = await fixture.backend.repositories.providers.createProvider({
          kind: 'mock',
          name: 'Budget Provider',
        });
        const chatModel = await fixture.backend.repositories.providers.createModel({
          modelType: 'chat',
          name: `budget-${retrievalBudgetLevel}-chat`,
          providerId: provider.id,
          contextWindow: 512,
          supportsStreaming: true,
        });
        const project = await fixture.backend.services.projects.createChat({
          title: `Budget ${retrievalBudgetLevel} Project`,
          providerId: provider.id,
          chatModelId: chatModel.id,
        });
        await fixture.backend.repositories.appSettings.set('memorySettings', {
          automaticExtractionEnabled: true,
          summaryRefreshEnabled: false,
          retrievalBudgetLevel,
          candidateReviewStrictness: 'balanced',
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
            content: 'Настрой бюджет памяти',
          },
          vi.fn(),
        );

        expect(memoryContextRetriever.retrieve).toHaveBeenCalledWith(
          expect.objectContaining({
            budget: {
              pinnedMemoryTokens: Math.floor(
                contextBudget.reservations.pinnedMemory * expectedMultiplier,
              ),
              relevantMemoryTokens: Math.floor(
                contextBudget.reservations.relevantMemory * expectedMultiplier,
              ),
              summaryTokens: Math.floor(
                contextBudget.reservations.activeSummary * expectedMultiplier,
              ),
              maxPinnedItems: 12,
              maxRelevantItems: expectedMaxRelevantItems,
            },
          }),
        );
      } finally {
        await fixture.cleanup();
      }
    },
  );

  it('adds retrieved memory context to provider messages and journals selected memory ids', async () => {
    const fixture = await createBackendFixture();
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield {
          type: 'delta',
          delta:
            'Ответ из памяти: DISTINCTIVE_PINNED_MEMORY_SECRET DISTINCTIVE_RELEVANT_MEMORY_SECRET DISTINCTIVE_SUMMARY_MEMORY_SECRET',
        };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const journal = {
      record: vi.fn(async () => null),
    };
    const pinnedMemory = memoryRow({
      id: 'memory-pinned-1',
      scope_type: 'user',
      project_id: null,
      type: 'preference',
      priority: 5,
      pinned: true,
      content: 'DISTINCTIVE_PINNED_MEMORY_SECRET пользователь любит краткость.',
    });
    const relevantMemory = memoryRow({
      id: 'memory-relevant-1',
      scope_type: 'project',
      type: 'fact',
      source_type: 'message',
      source_message_id: 'message-source-1',
      confidence: 0.82,
      content: 'DISTINCTIVE_RELEVANT_MEMORY_SECRET проект: Infinity Chat.',
    });
    const createMemoryContextRetriever = (projectId: string) => ({
      retrieve: vi.fn(async () => ({
        pinnedItems: [pinnedMemory],
        relevantItems: [{ ...relevantMemory, project_id: projectId }],
        summary: {
          id: 'summary-1',
          project_id: projectId,
          session_id: null,
          kind: 'session' as const,
          status: 'active' as const,
          content: 'DISTINCTIVE_SUMMARY_MEMORY_SECRET работа над Stage 10.',
          range_start_message_id: null,
          range_end_message_id: null,
          metadata_json: {},
          created_at: timestamp,
          updated_at: timestamp,
        },
        pinnedMessage: {
          role: 'system' as const,
          content:
            'Закрепленная память Infinity Chat.\nDISTINCTIVE_PINNED_MEMORY_SECRET пользователь любит краткость.',
        },
        relevantMessage: {
          role: 'system' as const,
          content:
            'Релевантная память Infinity Chat.\nDISTINCTIVE_RELEVANT_MEMORY_SECRET проект: Infinity Chat.',
        },
        summaryMessage: {
          role: 'system' as const,
          content:
            'Активное summary текущей сессии.\n\nDISTINCTIVE_SUMMARY_MEMORY_SECRET работа над Stage 10.',
        },
        messages: [
          {
            role: 'system' as const,
            content:
              'Закрепленная память Infinity Chat.\nDISTINCTIVE_PINNED_MEMORY_SECRET пользователь любит краткость.',
          },
          {
            role: 'system' as const,
            content:
              'Релевантная память Infinity Chat.\nDISTINCTIVE_RELEVANT_MEMORY_SECRET проект: Infinity Chat.',
          },
          {
            role: 'system' as const,
            content:
              'Активное summary текущей сессии.\n\nDISTINCTIVE_SUMMARY_MEMORY_SECRET работа над Stage 10.',
          },
        ],
        debug: {
          ...emptyMemoryDebug(),
          selected: [
            debugDecisionWithRawFields({
              id: 'memory-pinned-1',
              scopeType: 'user' as const,
              type: 'preference' as const,
              sourceType: 'manual' as const,
              reason: 'pinned' as const,
              tokenEstimate: 16,
              content: 'DISTINCTIVE_DEBUG_MEMORY_SECRET',
              snippet: 'DISTINCTIVE_DEBUG_SNIPPET',
            }),
            {
              id: 'memory-relevant-1',
              scopeType: 'project' as const,
              type: 'fact' as const,
              sourceType: 'message' as const,
              reason: 'semantic-hit' as const,
              tokenEstimate: 14,
              score: 0.82,
            },
            {
              id: 'summary-1',
              scopeType: 'project' as const,
              type: 'session-state' as const,
              sourceType: 'summary' as const,
              reason: 'summary' as const,
              tokenEstimate: 12,
            },
          ],
          dropped: [
            debugDecisionWithRawFields({
              id: 'memory-dropped-1',
              scopeType: 'project' as const,
              type: 'fact' as const,
              sourceType: 'manual' as const,
              reason: 'budget-exhausted' as const,
              tokenEstimate: 42,
              content: 'DISTINCTIVE_DEBUG_MEMORY_SECRET',
              snippet: 'DISTINCTIVE_DEBUG_SNIPPET',
            }),
          ],
          reranker: rerankerDebugWithRawFields({
            configured: true,
            applied: false,
            modelId: 'reranker-1',
            reason: 'reranker-failed',
            content: 'DISTINCTIVE_RERANKER_DEBUG_SECRET',
          }),
        },
      })),
    });

    try {
      const project = await createMockChatProject(fixture.backend);
      const memoryContextRetriever = createMemoryContextRetriever(project.project.id);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        fakeRegistry,
        journal,
        { memoryContextRetriever },
      );

      const result = await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Что ты помнишь?',
        },
        vi.fn(),
      );

      expect(memoryContextRetriever.retrieve).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          query: 'Что ты помнишь?',
          enabled: true,
          selectedModelContextWindow: null,
          budget: expect.objectContaining({
            pinnedMemoryTokens: expect.any(Number),
            relevantMemoryTokens: expect.any(Number),
            summaryTokens: expect.any(Number),
            maxPinnedItems: 12,
            maxRelevantItems: 6,
          }),
        }),
      );
      expect(capturedMessages[0]).toEqual([
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('Infinity Chat'),
        }),
        {
          role: 'system',
          content:
            'Закрепленная память Infinity Chat.\nDISTINCTIVE_PINNED_MEMORY_SECRET пользователь любит краткость.',
        },
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('Память проекта'),
        }),
        {
          role: 'system',
          content:
            'Релевантная память Infinity Chat.\nDISTINCTIVE_RELEVANT_MEMORY_SECRET проект: Infinity Chat.',
        },
        {
          role: 'system',
          content:
            'Активное summary текущей сессии.\n\nDISTINCTIVE_SUMMARY_MEMORY_SECRET работа над Stage 10.',
        },
        { role: 'user', content: 'Что ты помнишь?' },
      ]);
      const providerRequestCall = journal.record.mock.calls.find(
        ([entry]) => entry.event === 'provider.chat.request',
      );
      const providerRequestPayload = JSON.stringify(providerRequestCall?.[0].payload);

      expect(providerRequestPayload).not.toContain('DISTINCTIVE_PINNED_MEMORY_SECRET');
      expect(providerRequestPayload).not.toContain('DISTINCTIVE_RELEVANT_MEMORY_SECRET');
      expect(providerRequestPayload).not.toContain('DISTINCTIVE_SUMMARY_MEMORY_SECRET');
      expect(providerRequestPayload).toContain('[redacted:memory-context]');
      expect(capturedMessages[0]?.map((message) => message.content).join('\n')).toContain(
        'DISTINCTIVE_PINNED_MEMORY_SECRET',
      );
      expect(capturedMessages[0]?.map((message) => message.content).join('\n')).toContain(
        'DISTINCTIVE_RELEVANT_MEMORY_SECRET',
      );
      expect(capturedMessages[0]?.map((message) => message.content).join('\n')).toContain(
        'DISTINCTIVE_SUMMARY_MEMORY_SECRET',
      );
      const providerResponseCall = journal.record.mock.calls.find(
        ([entry]) => entry.event === 'provider.chat.response',
      );

      expect(providerResponseCall?.[0].payload).toEqual({
        content: '[redacted:memory-derived-content]',
      });
      expect(journal.record).toHaveBeenCalledWith(
        expect.objectContaining({
          level: 'debug',
          source: 'qdrant',
          area: 'chat',
          event: 'chat.memory_context.retrieved',
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          runId: result.runId,
          details: expect.objectContaining({
            enabled: true,
            pinnedCount: 1,
            relevantCount: 1,
            summaryId: 'summary-1',
            debugVersion: 1,
          }),
          payload: {
            memoryContext: {
              pinned: [
                {
                  id: 'memory-pinned-1',
                  scopeType: 'user',
                  type: 'preference',
                  sourceType: 'manual',
                  sourceMessageId: null,
                  sourceFileId: null,
                  pinned: true,
                  priority: 5,
                  confidence: null,
                },
              ],
              relevant: [
                {
                  id: 'memory-relevant-1',
                  scopeType: 'project',
                  type: 'fact',
                  sourceType: 'message',
                  sourceMessageId: 'message-source-1',
                  sourceFileId: null,
                  pinned: false,
                  priority: 0,
                  confidence: 0.82,
                },
              ],
              summary: {
                id: 'summary-1',
                kind: 'session',
                status: 'active',
              },
              selected: expect.arrayContaining([
                expect.objectContaining({ id: 'memory-pinned-1', reason: 'pinned' }),
                expect.objectContaining({ id: 'memory-relevant-1', reason: 'semantic-hit' }),
                expect.objectContaining({ id: 'summary-1', reason: 'summary' }),
              ]),
              dropped: expect.arrayContaining([
                expect.objectContaining({
                  id: 'memory-dropped-1',
                  reason: 'budget-exhausted',
                }),
              ]),
              reranker: {
                configured: true,
                applied: false,
                modelId: 'reranker-1',
                reason: 'reranker-failed',
              },
              budget: expect.objectContaining({
                contextWindow: expect.any(Number),
                contextWindowSource: expect.any(String),
                inputBudget: expect.any(Number),
                outputHeadroom: expect.any(Number),
                reservations: expect.objectContaining({
                  pinnedMemory: expect.any(Number),
                  relevantMemory: expect.any(Number),
                  activeSummary: expect.any(Number),
                }),
              }),
            },
          },
        }),
      );
      const memoryContextCall = journal.record.mock.calls.find(
        ([entry]) => entry.event === 'chat.memory_context.retrieved',
      );
      const memoryContextJournalJson = JSON.stringify(memoryContextCall?.[0]);

      expect(memoryContextJournalJson).toContain('memory-pinned-1');
      expect(memoryContextJournalJson).toContain('memory-relevant-1');
      expect(memoryContextJournalJson).toContain('memory-dropped-1');
      expect(memoryContextJournalJson).not.toContain('DISTINCTIVE_PINNED_MEMORY_SECRET');
      expect(memoryContextJournalJson).not.toContain('DISTINCTIVE_RELEVANT_MEMORY_SECRET');
      expect(memoryContextJournalJson).not.toContain('DISTINCTIVE_SUMMARY_MEMORY_SECRET');
      expect(memoryContextJournalJson).not.toContain('DISTINCTIVE_DEBUG_MEMORY_SECRET');
      expect(memoryContextJournalJson).not.toContain('DISTINCTIVE_DEBUG_SNIPPET');
      expect(memoryContextJournalJson).not.toContain('DISTINCTIVE_RERANKER_DEBUG_SECRET');
      const journalJson = JSON.stringify(journal.record.mock.calls);

      expect(journalJson).not.toContain('DISTINCTIVE_PINNED_MEMORY_SECRET');
      expect(journalJson).not.toContain('DISTINCTIVE_RELEVANT_MEMORY_SECRET');
      expect(journalJson).not.toContain('DISTINCTIVE_SUMMARY_MEMORY_SECRET');
      expect(journalJson).not.toContain('DISTINCTIVE_DEBUG_MEMORY_SECRET');
      expect(journalJson).not.toContain('DISTINCTIVE_DEBUG_SNIPPET');
      expect(journalJson).not.toContain('DISTINCTIVE_RERANKER_DEBUG_SECRET');
    } finally {
      await fixture.cleanup();
    }
  });

  it('redacts memory-derived partial provider output from failure journals', async () => {
    const fixture = await createBackendFixture();
    const providerError = new ProviderError({
      code: 'provider_network',
      message:
        'Network down after echoing DISTINCTIVE_PINNED_MEMORY_SECRET from provider diagnostics.',
      retryable: true,
      details: {
        bodyText:
          'Provider diagnostic echo: DISTINCTIVE_RELEVANT_MEMORY_SECRET DISTINCTIVE_SUMMARY_MEMORY_SECRET',
      },
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield {
          type: 'delta',
          delta:
            'Partial memory echo: DISTINCTIVE_PINNED_MEMORY_SECRET DISTINCTIVE_RELEVANT_MEMORY_SECRET DISTINCTIVE_SUMMARY_MEMORY_SECRET',
        };
        throw providerError;
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const journal = {
      record: vi.fn(async () => null),
    };
    const pinnedMemory = memoryRow({
      id: 'memory-pinned-failed',
      scope_type: 'user',
      project_id: null,
      type: 'preference',
      pinned: true,
      content: 'DISTINCTIVE_PINNED_MEMORY_SECRET пользователь любит краткость.',
    });
    const relevantMemory = memoryRow({
      id: 'memory-relevant-failed',
      type: 'fact',
      content: 'DISTINCTIVE_RELEVANT_MEMORY_SECRET проект: Infinity Chat.',
    });
    const createMemoryContextRetriever = (projectId: string, sessionId: string) => ({
      retrieve: vi.fn(async () => ({
        pinnedItems: [pinnedMemory],
        relevantItems: [{ ...relevantMemory, project_id: projectId }],
        summary: {
          id: 'summary-failed',
          project_id: projectId,
          session_id: sessionId,
          kind: 'session' as const,
          status: 'active' as const,
          content: 'DISTINCTIVE_SUMMARY_MEMORY_SECRET работа над Stage 10.',
          range_start_message_id: null,
          range_end_message_id: null,
          metadata_json: {},
          created_at: timestamp,
          updated_at: timestamp,
        },
        pinnedMessage: {
          role: 'system' as const,
          content:
            'Закрепленная память Infinity Chat.\nDISTINCTIVE_PINNED_MEMORY_SECRET пользователь любит краткость.',
        },
        relevantMessage: {
          role: 'system' as const,
          content:
            'Релевантная память Infinity Chat.\nDISTINCTIVE_RELEVANT_MEMORY_SECRET проект: Infinity Chat.',
        },
        summaryMessage: {
          role: 'system' as const,
          content:
            'Активное summary текущей сессии.\n\nDISTINCTIVE_SUMMARY_MEMORY_SECRET работа над Stage 10.',
        },
        messages: [],
        debug: emptyMemoryDebug(),
      })),
    });

    try {
      const project = await createMockChatProject(fixture.backend);
      const memoryContextRetriever = createMemoryContextRetriever(
        project.project.id,
        project.defaultSession.id,
      );
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        fakeRegistry,
        journal,
        { memoryContextRetriever },
      );

      await expect(
        runtime.sendMessage(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Привет',
          },
          vi.fn(),
        ),
      ).rejects.toMatchObject({ code: 'provider_network' });

      const providerFailedCall = journal.record.mock.calls.find(
        ([entry]) => entry.event === 'provider.chat.failed',
      );

      expect(providerFailedCall?.[0].payload).toEqual({
        partialContent: '[redacted:memory-derived-content]',
      });
      expect(providerFailedCall?.[0].details).toEqual(
        expect.objectContaining({
          providerError: {
            code: 'provider_network',
            message: '[redacted:memory-derived-content]',
            retryable: true,
            status: null,
            details: '[redacted:memory-derived-content]',
          },
        }),
      );
      expect(providerFailedCall?.[0].error).toEqual({
        code: 'provider_network',
        message: '[redacted:memory-derived-content]',
        retryable: true,
        status: null,
        details: '[redacted:memory-derived-content]',
      });
      const journalJson = JSON.stringify(journal.record.mock.calls);

      expect(journalJson).not.toContain('DISTINCTIVE_PINNED_MEMORY_SECRET');
      expect(journalJson).not.toContain('DISTINCTIVE_RELEVANT_MEMORY_SECRET');
      expect(journalJson).not.toContain('DISTINCTIVE_SUMMARY_MEMORY_SECRET');
    } finally {
      await fixture.cleanup();
    }
  });

  it('logs failed memory retrieval and still streams without memory context', async () => {
    const fixture = await createBackendFixture();
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield { type: 'delta', delta: 'Ответ без памяти' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const journal = {
      record: vi.fn(async () => null),
    };
    const memoryContextRetriever = {
      retrieve: vi.fn(async () => {
        throw new Error('memory qdrant down');
      }),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        fakeRegistry,
        journal,
        { memoryContextRetriever },
      );

      const result = await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Привет',
        },
        vi.fn(),
      );

      expect(result.assistantMessage.content).toBe('Ответ без памяти');
      expect(capturedMessages[0]).toEqual([
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('Infinity Chat'),
        }),
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('Память проекта'),
        }),
        { role: 'user', content: 'Привет' },
      ]);
      expect(journal.record).toHaveBeenCalledWith(
        expect.objectContaining({
          level: 'warn',
          source: 'qdrant',
          area: 'chat',
          event: 'chat.memory_context.failed',
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          runId: result.runId,
          error: {
            name: 'Error',
            message: 'memory qdrant down',
          },
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('passes enabled false to memory retriever, skips memory messages, and journals the skip', async () => {
    const fixture = await createBackendFixture();
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield { type: 'delta', delta: 'Память выключена' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const journal = {
      record: vi.fn(async () => null),
    };
    const memoryContextRetriever = {
      retrieve: vi.fn(async () => emptyMemoryContext()),
    };

    try {
      const project = await createMockChatProject(fixture.backend, {
        memoryEnabled: false,
        filesEnabled: true,
      });
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        fakeRegistry,
        journal,
        { memoryContextRetriever },
      );

      const result = await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Привет',
        },
        vi.fn(),
      );

      expect(memoryContextRetriever.retrieve).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          query: 'Привет',
          enabled: false,
          selectedModelContextWindow: null,
          budget: expect.objectContaining({
            maxPinnedItems: 12,
            maxRelevantItems: 6,
          }),
        }),
      );
      expect(capturedMessages[0]).toEqual([
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('Infinity Chat'),
        }),
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('Память проекта'),
        }),
        { role: 'user', content: 'Привет' },
      ]);
      expect(journal.record).toHaveBeenCalledWith(
        expect.objectContaining({
          level: 'debug',
          source: 'qdrant',
          area: 'chat',
          event: 'chat.memory_context.retrieved',
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          runId: result.runId,
          details: {
            enabled: false,
            pinnedCount: 0,
            relevantCount: 0,
            summaryId: null,
            debugVersion: 1,
          },
          payload: {
            memoryContext: {
              pinned: [],
              relevant: [],
              summary: null,
              selected: [],
              dropped: [],
              reranker: { configured: false, applied: false },
              budget: expect.objectContaining({
                contextWindow: expect.any(Number),
                contextWindowSource: expect.any(String),
                inputBudget: expect.any(Number),
                outputHeadroom: expect.any(Number),
                reservations: expect.any(Object),
              }),
            },
          },
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('passes project memory filters to the memory retriever', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Память отфильтрована' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const memoryContextRetriever = {
      retrieve: vi.fn(async () => emptyMemoryContext()),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      await fixture.backend.services.projects.updateConfiguration({
        projectId: project.project.id,
        providerId: project.project.providerId,
        chatModelId: project.project.chatModelId,
        embeddingModelId: null,
        rerankerModelId: null,
        prompts: {
          systemPrompt: '',
        },
        memory: {
          enabled: true,
          scopes: ['project'],
          types: ['rule'],
          selectedMemoryIds: ['memory-1'],
        },
      });
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        fakeRegistry,
        undefined,
        { memoryContextRetriever },
      );

      await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Что помнить?',
        },
        vi.fn(),
      );

      expect(memoryContextRetriever.retrieve).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          query: 'Что помнить?',
          enabled: true,
          selectedModelContextWindow: null,
          budget: expect.objectContaining({
            maxPinnedItems: 12,
            maxRelevantItems: 6,
          }),
          filters: {
            scopes: ['project'],
            types: ['rule'],
            selectedMemoryIds: ['memory-1'],
          },
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('passes configured reranker model selection to the memory retriever', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Реранкер выбран' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const memoryContextRetriever = {
      retrieve: vi.fn(async () => emptyMemoryContext()),
    };

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Reranker Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'reranker-chat',
        providerId: provider.id,
        contextWindow: 2048,
        supportsStreaming: true,
      });
      const rerankerModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'reranker',
        name: 'provider-reranker',
        providerId: provider.id,
        providerModelId: 'real-reranker-id',
        contextWindow: 4096,
        settings: {
          reranker: {
            endpoint: 'https://rerank.example.test/v1/rerank',
            apiKey: 'secret-rerank-key',
            model: 'bge-reranker-v2-m3',
          },
        },
      } as Parameters<typeof fixture.backend.repositories.providers.createModel>[0] & {
        settings: {
          reranker: { endpoint: string; apiKey: string; model: string };
        };
      });
      const project = await fixture.backend.services.projects.createChat({
        title: 'Runtime Reranker Project',
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      await fixture.backend.services.projects.updateConfiguration({
        projectId: project.project.id,
        providerId: provider.id,
        chatModelId: chatModel.id,
        embeddingModelId: null,
        rerankerModelId: rerankerModel.id,
        prompts: {
          systemPrompt: '',
        },
        memory: {
          enabled: true,
          scopes: ['project', 'session', 'user', 'file'],
          types: ['fact', 'preference', 'rule', 'note', 'project-state', 'session-state'],
          selectedMemoryIds: [],
        },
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
          content: 'Реранжируй память',
        },
        vi.fn(),
      );

      expect(memoryContextRetriever.retrieve).toHaveBeenCalledWith(
        expect.objectContaining({
          selectedModelContextWindow: 2048,
          reranker: {
            modelId: rerankerModel.id,
            providerModelId: 'real-reranker-id',
            contextWindow: 4096,
            endpoint: 'https://rerank.example.test/v1/rerank',
            apiKey: 'secret-rerank-key',
            model: 'bge-reranker-v2-m3',
          },
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('calls memory extraction policy after successful assistant completion', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Готово' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const memoryExtractionPolicy = {
      afterAssistantCompletion: vi.fn(async () => ({
        status: 'skipped' as const,
        reason: 'already-queued' as const,
      })),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        fakeRegistry,
        undefined,
        { memoryExtractionPolicy },
      );

      const result = await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Запомни это',
        },
        vi.fn(),
      );

      expect(memoryExtractionPolicy.afterAssistantCompletion).toHaveBeenCalledTimes(1);
      expect(memoryExtractionPolicy.afterAssistantCompletion).toHaveBeenCalledWith({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        runId: result.runId,
        userMessageId: result.userMessage.id,
        assistantMessageId: result.assistantMessage.id,
        memoryEnabled: true,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('gates automatic extraction with app memory settings without disabling retrieval', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Готово' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const memoryContextRetriever = {
      retrieve: vi.fn(async (input: { readonly budget: MemoryRetrievalBudget }) =>
        emptyMemoryContext(input.budget),
      ),
    };
    const memoryExtractionPolicy = {
      afterAssistantCompletion: vi.fn(async () => ({
        status: 'skipped' as const,
        reason: 'already-queued' as const,
      })),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      await fixture.backend.repositories.appSettings.set('memorySettings', {
        automaticExtractionEnabled: false,
        summaryRefreshEnabled: false,
        retrievalBudgetLevel: 'balanced',
        candidateReviewStrictness: 'balanced',
      });
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        { get: () => fakeAdapter },
        undefined,
        { memoryContextRetriever, memoryExtractionPolicy },
      );

      await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Запомни это',
        },
        vi.fn(),
      );

      expect(memoryContextRetriever.retrieve).toHaveBeenCalledWith(
        expect.objectContaining({
          enabled: true,
        }),
      );
      expect(memoryExtractionPolicy.afterAssistantCompletion).toHaveBeenCalledWith(
        expect.objectContaining({
          memoryEnabled: false,
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('records provider response before invoking memory extraction policy', async () => {
    const fixture = await createBackendFixture();
    const events: string[] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Готово' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const journal = {
      record: vi.fn(async (entry: { readonly event: string }) => {
        events.push(entry.event);
        return null;
      }),
    };
    const memoryExtractionPolicy = {
      afterAssistantCompletion: vi.fn(async () => {
        events.push('memoryExtractionPolicy.afterAssistantCompletion');
        return { status: 'skipped' as const, reason: 'already-queued' as const };
      }),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        fakeRegistry,
        journal,
        { memoryExtractionPolicy },
      );

      await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Запомни это',
        },
        vi.fn(),
      );

      expect(events.indexOf('provider.chat.response')).toBeGreaterThan(-1);
      expect(events.indexOf('memoryExtractionPolicy.afterAssistantCompletion')).toBeGreaterThan(
        events.indexOf('provider.chat.response'),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('does not wait for slow memory extraction policy before resolving completed chat', async () => {
    const fixture = await createBackendFixture();
    const policyCompletion = deferred<{
      readonly status: 'skipped';
      readonly reason: 'already-queued';
    }>();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Ответ готов' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const journal = {
      record: vi.fn(async () => null),
    };
    const memoryExtractionPolicy = {
      afterAssistantCompletion: vi.fn(() => policyCompletion.promise),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        fakeRegistry,
        journal,
        { memoryExtractionPolicy },
      );
      const sendPromise = runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Запомни это',
        },
        vi.fn(),
      );

      await vi.waitFor(() => {
        expect(memoryExtractionPolicy.afterAssistantCompletion).toHaveBeenCalledTimes(1);
      });

      const raceResult = await Promise.race([
        sendPromise.then((result) => ({ status: 'resolved' as const, result })),
        new Promise<{ readonly status: 'pending' }>((resolve) => {
          setTimeout(() => resolve({ status: 'pending' }), 25);
        }),
      ]);

      expect(raceResult.status).toBe('resolved');
      if (raceResult.status === 'resolved') {
        expect(raceResult.result.assistantMessage).toMatchObject({
          status: 'complete',
          content: 'Ответ готов',
        });
      }

      policyCompletion.resolve({ status: 'skipped', reason: 'already-queued' });
      await policyCompletion.promise;
    } finally {
      policyCompletion.resolve({ status: 'skipped', reason: 'already-queued' });
      await fixture.cleanup();
    }
  });

  it('returns completed assistant message and journals warning when memory extraction policy fails', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Ответ сохранен' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const journal = {
      record: vi.fn(async () => null),
    };
    const memoryExtractionPolicy = {
      afterAssistantCompletion: vi.fn(async () => {
        throw new Error('queue unavailable');
      }),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        fakeRegistry,
        journal,
        { memoryExtractionPolicy },
      );

      const result = await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Запомни это',
        },
        vi.fn(),
      );

      expect(result.assistantMessage).toMatchObject({
        status: 'complete',
        content: 'Ответ сохранен',
      });
      await vi.waitFor(() => {
        expect(journal.record).toHaveBeenCalledWith(
          expect.objectContaining({
            level: 'warn',
            source: 'job',
            area: 'chat',
            event: 'chat.memory_extraction_policy.failed',
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            runId: result.runId,
            error: {
              name: 'Error',
              message: 'queue unavailable',
            },
          }),
        );
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('continues chat and logs a warning when file context retrieval fails', async () => {
    const fixture = await createBackendFixture();
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield { type: 'delta', delta: 'Ответ без файлов' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const journal = {
      record: vi.fn(async () => null),
    };
    const fileContextRetriever = {
      retrieve: vi.fn(async () => {
        throw new Error('qdrant down');
      }),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        fakeRegistry,
        journal,
        { fileContextRetriever },
      );

      const result = await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Привет',
        },
        vi.fn(),
      );

      expect(result.assistantMessage.content).toBe('Ответ без файлов');
      expect(capturedMessages[0]).toEqual([
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('Infinity Chat'),
        }),
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('Память проекта'),
        }),
        { role: 'user', content: 'Привет' },
      ]);
      expect(journal.record).toHaveBeenCalledWith(
        expect.objectContaining({
          level: 'warn',
          source: 'qdrant',
          area: 'chat',
          event: 'chat.file_context.failed',
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          runId: result.runId,
          error: {
            name: 'Error',
            message: 'qdrant down',
          },
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('streams through mock provider and persists token-aware user and assistant messages', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'ok' };
        yield { type: 'delta', delta: 'ay' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(fixture.backend.repositories, {
        get: () => fakeAdapter,
      });
      const emit = vi.fn();

      const result = await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'abcd',
        },
        emit,
      );
      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(result.userMessage).toMatchObject({
        role: 'user',
        status: 'complete',
        content: 'abcd',
        tokenCount: 1,
      });
      expect(result.assistantMessage).toMatchObject({
        role: 'assistant',
        status: 'complete',
        content: 'okay',
        tokenCount: 1,
      });
      expect(messages.map((message) => message.content)).toEqual(['abcd', 'okay']);
      expect(messages.map((message) => message.tokenCount)).toEqual([1, 1]);
      expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'started' }));
      expect(emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'delta',
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
        }),
      );
      expect(emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'completed',
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('falls back to estimated token counts when configured text counting fails', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'ok' };
        yield { type: 'delta', delta: 'ay' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const tokenizerRuntime = createThrowingTextTokenizerRuntime();

    try {
      const project = await createMockChatProject(fixture.backend);
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        { get: () => fakeAdapter },
        undefined,
        { tokenizerRuntime },
      );
      const emit = vi.fn();

      const result = await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'abcd',
        },
        emit,
      );
      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(result.userMessage).toMatchObject({
        role: 'user',
        status: 'complete',
        content: 'abcd',
        tokenCount: 1,
      });
      expect(result.assistantMessage).toMatchObject({
        role: 'assistant',
        status: 'complete',
        content: 'okay',
        tokenCount: 1,
      });
      expect(messages.map((message) => message.tokenCount)).toEqual([1, 1]);
      expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'completed' }));
      expect(emit).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'failed' }));
    } finally {
      await fixture.cleanup();
    }
  });

  it('rolls back to a user message, deletes later messages, and streams a new answer', async () => {
    const fixture = await createBackendFixture();
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield { type: 'delta', delta: 'Новый ' };
        yield { type: 'delta', delta: 'ответ' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const user = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Старый вопрос',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Старый ответ',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Позже',
      });
      const runtime = createChatRuntimeService(fixture.backend.repositories, {
        get: () => fakeAdapter,
      });
      const emit = vi.fn();

      const result = await runtime.rollbackToMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          targetUserMessageId: user.id,
          content: 'Новый вопрос',
        },
        emit,
      );
      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(result.userMessage).toMatchObject({
        id: user.id,
        content: 'Новый вопрос',
        tokenCount: 3,
      });
      expect(result.assistantMessage).toMatchObject({
        role: 'assistant',
        status: 'complete',
        content: 'Новый ответ',
        tokenCount: 3,
      });
      expect(messages.map((message) => message.content)).toEqual(['Новый вопрос', 'Новый ответ']);
      expect(messages.map((message) => message.tokenCount)).toEqual([3, 3]);
      expect(capturedMessages[0]).toEqual([
        expect.objectContaining({ role: 'system' }),
        expect.objectContaining({ role: 'system' }),
        { role: 'user', content: 'Новый вопрос' },
      ]);
      expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'started' }));
      expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'delta' }));
      expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'completed' }));
    } finally {
      await fixture.cleanup();
    }
  });

  it('rolls back and streams a new answer when configured text counting fails', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'ok' };
        yield { type: 'delta', delta: 'ay' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const tokenizerRuntime = createThrowingTextTokenizerRuntime();

    try {
      const project = await createMockChatProject(fixture.backend);
      const user = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Старый вопрос',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Старый ответ',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Позже',
      });
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        { get: () => fakeAdapter },
        undefined,
        { tokenizerRuntime },
      );
      const emit = vi.fn();

      const result = await runtime.rollbackToMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          targetUserMessageId: user.id,
          content: 'abcd',
        },
        emit,
      );
      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(result.userMessage).toMatchObject({
        id: user.id,
        content: 'abcd',
        tokenCount: 1,
      });
      expect(result.assistantMessage).toMatchObject({
        role: 'assistant',
        status: 'complete',
        content: 'okay',
        tokenCount: 1,
      });
      expect(messages.map((message) => message.content)).toEqual(['abcd', 'okay']);
      expect(messages.map((message) => message.tokenCount)).toEqual([1, 1]);
      expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'completed' }));
      expect(emit).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'failed' }));
    } finally {
      await fixture.cleanup();
    }
  });

  it('does not mutate rollback branch when runtime model selection fails before streaming', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Не должно быть вызвано' };
      },
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const user = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Старый вопрос',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Старый ответ',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Позже',
      });
      const otherProvider = await fixture.backend.repositories.providers.createProvider({
        name: 'Other',
        kind: 'mock',
        baseUrl: null,
        enabled: true,
        settings: {},
      });
      const otherModel = await fixture.backend.repositories.providers.createModel({
        providerId: otherProvider.id,
        name: 'Other Chat',
        providerModelId: 'other-chat-id',
        displayName: 'Other Chat',
        modelType: 'chat',
        contextWindow: 4096,
        supportsStreaming: true,
        supportsVision: false,
        supportsEmbeddings: false,
      });
      await fixture.backend.services.sessions.update({
        id: project.defaultSession.id,
        settings: {
          model: { chatModelId: otherModel.id },
        },
      });
      const runtime = createChatRuntimeService(fixture.backend.repositories, {
        get: () => fakeAdapter,
      });
      const emit = vi.fn();

      await expect(
        runtime.rollbackToMessage(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            targetUserMessageId: user.id,
            content: 'Новый вопрос',
          },
          emit,
        ),
      ).rejects.toThrow('Выбранная модель сессии недоступна.');

      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(messages.map((message) => message.content)).toEqual([
        'Старый вопрос',
        'Старый ответ',
        'Позже',
      ]);
      expect(emit).not.toHaveBeenCalled();
    } finally {
      await fixture.cleanup();
    }
  });

  it('regenerates an assistant message with transient instructions without persisting them', async () => {
    const fixture = await createBackendFixture();
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        yield { type: 'delta', delta: 'Мягкий ответ' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const journal = {
      record: vi.fn(async () => null),
    };
    const tokenizerRuntime: TokenizerRuntime = {
      countText: vi.fn(async () => ({
        tokens: 7,
        source: 'exact',
        profile: { kind: 'estimated' },
        tokenizer: {
          id: 'fake-text-count',
          family: 'fake',
          version: 1,
        },
      })),
      countMessages: vi.fn(async (input) => ({
        tokens: input.messages.length,
        source: 'exact',
        profile: { kind: 'estimated' },
        tokenizer: {
          id: 'fake-message-count',
          family: 'fake',
          version: 1,
        },
      })),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const user = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Вопрос',
      });
      const assistant = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Старый ответ',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Позже',
      });
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        {
          get: () => fakeAdapter,
        },
        journal,
        { tokenizerRuntime },
      );

      const result = await runtime.regenerateAssistantMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: assistant.id,
          instructions: 'Сделай мягче',
        },
        vi.fn(),
      );
      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(result.userMessage).toMatchObject({ id: user.id, content: 'Вопрос' });
      expect(result.assistantMessage).toMatchObject({
        role: 'assistant',
        status: 'complete',
        content: 'Мягкий ответ',
        tokenCount: 7,
      });
      expect(capturedMessages[0]).toEqual([
        expect.objectContaining({ role: 'system' }),
        expect.objectContaining({ role: 'system' }),
        { role: 'user', content: 'Вопрос' },
        {
          role: 'user',
          content: 'Инструкция для перегенерации ответа: Сделай мягче',
        },
      ]);
      expect(messages.map((message) => message.content)).toEqual(['Вопрос', 'Мягкий ответ']);
      expect(messages.map((message) => message.tokenCount)).toEqual([null, 7]);
      expect(messages.map((message) => message.content)).not.toContain(
        'Инструкция для перегенерации ответа: Сделай мягче',
      );
      const contextEntry = journal.record.mock.calls
        .map(([entry]) => entry)
        .find((entry) => entry.event === 'chat.context_assembled');

      expect(contextEntry?.payload).toEqual(
        expect.objectContaining({
          totalInputTokens: capturedMessages[0]?.length,
          source: 'exact',
          segments: expect.arrayContaining([
            expect.objectContaining({
              id: 'transientInstruction',
              tokenCountAfter: 1,
              source: 'estimatedFallback',
              included: true,
            }),
          ]),
        }),
      );
      expect(JSON.stringify(contextEntry?.payload)).not.toContain('Сделай мягче');
    } finally {
      await fixture.cleanup();
    }
  });

  it('does not mutate regenerate branch when runtime model selection fails before streaming', async () => {
    const fixture = await createBackendFixture();
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Не должно быть вызвано' };
      },
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Вопрос',
      });
      const assistant = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Старый ответ',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Позже',
      });
      const otherProvider = await fixture.backend.repositories.providers.createProvider({
        name: 'Other',
        kind: 'mock',
        baseUrl: null,
        enabled: true,
        settings: {},
      });
      const otherModel = await fixture.backend.repositories.providers.createModel({
        providerId: otherProvider.id,
        name: 'Other Chat',
        providerModelId: 'other-chat-id',
        displayName: 'Other Chat',
        modelType: 'chat',
        contextWindow: 4096,
        supportsStreaming: true,
        supportsVision: false,
        supportsEmbeddings: false,
      });
      await fixture.backend.services.sessions.update({
        id: project.defaultSession.id,
        settings: {
          model: { chatModelId: otherModel.id },
        },
      });
      const runtime = createChatRuntimeService(fixture.backend.repositories, {
        get: () => fakeAdapter,
      });
      const emit = vi.fn();

      await expect(
        runtime.regenerateAssistantMessage(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            assistantMessageId: assistant.id,
          },
          emit,
        ),
      ).rejects.toThrow('Выбранная модель сессии недоступна.');

      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });

      expect(messages.map((message) => message.content)).toEqual([
        'Вопрос',
        'Старый ответ',
        'Позже',
      ]);
      expect(emit).not.toHaveBeenCalled();
    } finally {
      await fixture.cleanup();
    }
  });

  it('emits started before failed when provider setup fails after the assistant message exists', async () => {
    const fixture = await createBackendFixture();
    const providerSetupError = new Error('Adapter registry unavailable');

    try {
      const project = await createMockChatProject(fixture.backend);
      const emit = vi.fn();
      const runtime = createChatRuntimeService(fixture.backend.repositories, {
        get: () => {
          throw providerSetupError;
        },
      });

      await expect(
        runtime.sendMessage(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Привет',
          },
          emit,
        ),
      ).rejects.toBe(providerSetupError);

      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const assistantMessage = messages.find((message) => message.role === 'assistant');

      expect(assistantMessage).toMatchObject({
        status: 'error',
        content: '',
        metadata: expect.objectContaining({
          error: {
            code: 'unavailable',
            message: 'Не удалось получить ответ провайдера.',
          },
        }),
      });
      expect(emit.mock.calls.map(([event]) => event.type)).toEqual(['started', 'failed']);
      expect(emit.mock.calls[0]?.[0]).toEqual(
        expect.objectContaining({
          type: 'started',
          assistantMessage: expect.objectContaining({
            id: assistantMessage?.id,
            status: 'streaming',
          }),
        }),
      );
      expect(emit.mock.calls[1]?.[0]).toEqual(
        expect.objectContaining({
          type: 'failed',
          assistantMessageId: assistantMessage?.id,
          error: {
            code: 'unavailable',
            message: 'Не удалось получить ответ провайдера.',
          },
        }),
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it('emits failed event and persists assistant error when provider stream fails', async () => {
    const fixture = await createBackendFixture();
    const providerError = new ProviderError({
      code: 'provider_network',
      message: 'Network down',
      retryable: true,
      details: { status: 503, bodyText: 'upstream unavailable' },
    });
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat() {
        yield { type: 'delta', delta: 'Частичный ответ' };
        throw providerError;
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };
    const journal = {
      record: vi.fn(async () => null),
    };
    const memoryExtractionPolicy = {
      afterAssistantCompletion: vi.fn(async () => ({
        status: 'skipped' as const,
        reason: 'already-queued' as const,
      })),
    };

    try {
      const project = await createMockChatProject(fixture.backend);
      const emit = vi.fn();
      const runtime = createChatRuntimeService(
        fixture.backend.repositories,
        fakeRegistry,
        journal,
        { memoryExtractionPolicy },
      );

      await expect(
        runtime.sendMessage(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Привет',
          },
          emit,
        ),
      ).rejects.toMatchObject({ code: 'provider_network' });

      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: project.defaultSession.id,
        limit: 10,
      });
      const assistantMessage = messages.find((message) => message.role === 'assistant');

      expect(assistantMessage).toMatchObject({
        status: 'error',
        content: 'Частичный ответ',
        metadata: expect.objectContaining({
          error: {
            code: 'unavailable',
            message: 'Не удалось подключиться к провайдеру.',
          },
        }),
      });
      expect(emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'delta',
          content: 'Частичный ответ',
        }),
      );
      expect(emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'failed',
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: assistantMessage?.id,
          error: {
            code: 'unavailable',
            message: 'Не удалось подключиться к провайдеру.',
          },
        }),
      );
      expect(journal.record).toHaveBeenCalledWith(
        expect.objectContaining({
          level: 'error',
          source: 'provider',
          area: 'chat',
          event: 'provider.chat.failed',
          providerId: project.project.providerId,
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          details: expect.objectContaining({
            providerError: {
              code: 'provider_network',
              message: 'Network down',
              retryable: true,
              status: null,
              details: { status: 503, bodyText: 'upstream unavailable' },
            },
          }),
          payload: {
            partialContent: 'Частичный ответ',
          },
          error: expect.objectContaining({
            code: 'provider_network',
            message: 'Network down',
          }),
        }),
      );
      expect(memoryExtractionPolicy.afterAssistantCompletion).not.toHaveBeenCalled();
    } finally {
      await fixture.cleanup();
    }
  });

  it('falls back to app default chat model when an existing project has no model selection', async () => {
    const fixture = await createBackendFixture();
    const capturedModels: string[] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedModels.push(input.model);
        yield { type: 'delta', delta: 'Ответ через default' };
        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fakeRegistry = {
      get: () => fakeAdapter,
    };

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Default Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'default-chat',
        providerId: provider.id,
      });
      const project = await fixture.backend.services.projects.createChat({
        title: 'Project Without Model',
      });
      await fixture.backend.services.models.setDefaultSelection({
        providerId: provider.id,
        chatModelId: chatModel.id,
        embeddingModelId: null,
      });
      const runtime = createChatRuntimeService(fixture.backend.repositories, fakeRegistry);

      const result = await runtime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Привет',
        },
        vi.fn(),
      );

      expect(result.assistantMessage.content).toBe('Ответ через default');
      expect(capturedModels).toEqual(['default-chat']);
    } finally {
      await fixture.cleanup();
    }
  });

  it('returns a clear error when project has no provider model', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await fixture.backend.services.projects.createChat({ title: 'No Provider' });

      await expect(
        fixture.backend.services.chatRuntime.sendMessage(
          {
            projectId: project.project.id,
            sessionId: project.defaultSession.id,
            content: 'Привет',
          },
          vi.fn(),
        ),
      ).rejects.toThrow(new RangeError('Для проекта не выбрана модель чата.'));

      await expect(
        fixture.backend.services.messages.listRecent({
          sessionId: project.defaultSession.id,
          limit: 10,
        }),
      ).resolves.toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });
});

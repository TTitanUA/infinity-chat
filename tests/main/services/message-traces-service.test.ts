// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { Repositories } from '@main/db/repositories';
import type { ChatMessageTraceRow, MessageRow } from '@main/db/schema';
import { createMessageTracesService } from '@main/services/message-traces-service';
import type { IpcResponse } from '@shared/ipc';

type TraceDto = NonNullable<IpcResponse<'messageTraces:get'>>;

const timestamp = '2026-05-20T10:00:00.000Z';

const graph = {
  version: 1,
  runId: 'run-1',
  projectId: 'project-1',
  sessionId: 'session-1',
  assistantMessageId: 'assistant-1',
  createdAt: timestamp,
  nodes: [
    {
      id: 'node-1',
      kind: 'providerResponse',
      title: 'Provider response',
      status: 'success',
      details: {},
    },
    // Story v2 pipeline kinds + composite node ids must pass schema validation.
    {
      id: 'storyPlanner',
      kind: 'storyPlanner',
      title: 'Планировщик',
      status: 'success',
      details: { dagNodeCount: 2 },
      payload: { input: { systemPrompt: 'sys' }, output: { rawResponse: 'raw' } },
    },
    {
      id: 'npcAgent:anna',
      kind: 'storyNpcAgent',
      title: 'НПС-агент: Анна',
      status: 'success',
      details: { entityId: 'anna' },
      payload: { input: {}, output: {} },
    },
    {
      id: 'storyWriter',
      kind: 'storyWriter',
      title: 'Писатель',
      status: 'success',
      details: {},
    },
    {
      id: 'sceneExtraction',
      kind: 'storySceneExtraction',
      title: 'Экстракция сцены',
      status: 'success',
      details: {},
    },
    {
      id: 'psycheExtract:anna',
      kind: 'storyPsycheExtraction',
      title: 'Экстракция психики: Анна',
      status: 'success',
      details: { holderEntityId: 'anna' },
    },
  ],
  edges: [
    { from: 'storyPlanner', to: 'npcAgent:anna' },
    { from: 'npcAgent:anna', to: 'storyWriter' },
  ],
} satisfies TraceDto['graph'];

function messageRow(overrides: Partial<MessageRow> = {}): MessageRow {
  return {
    id: 'assistant-1',
    project_id: 'project-1',
    session_id: 'session-1',
    order_index: 1,
    role: 'assistant',
    status: 'complete',
    content: 'Ответ',
    metadata_json: {},
    token_count: null,
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

function traceRow(overrides: Partial<ChatMessageTraceRow> = {}): ChatMessageTraceRow {
  return {
    id: 'trace-1',
    project_id: 'project-1',
    session_id: 'session-1',
    assistant_message_id: 'assistant-1',
    run_id: 'run-1',
    graph_json: graph,
    created_at: new Date(timestamp),
    ...overrides,
  };
}

function createRepositoriesMock(options: {
  readonly message?: MessageRow | null;
  readonly trace?: ChatMessageTraceRow | null;
}) {
  const getMessage = vi.fn(async () =>
    Object.hasOwn(options, 'message') ? (options.message ?? null) : messageRow(),
  );
  const getByAssistantMessageId = vi.fn(async () =>
    Object.hasOwn(options, 'trace') ? (options.trace ?? null) : traceRow(),
  );

  return {
    repositories: {
      messages: {
        getMessage,
      },
      messageTraces: {
        getByAssistantMessageId,
      },
    } as unknown as Repositories,
    getMessage,
    getByAssistantMessageId,
  };
}

describe('message traces service', () => {
  it('returns null in production without reading messages or traces', async () => {
    const { repositories, getMessage, getByAssistantMessageId } = createRepositoriesMock({
      message: messageRow(),
      trace: traceRow(),
    });
    const service = createMessageTracesService(repositories, { isDevelopment: false });

    await expect(
      service.get({ assistantMessageId: 'assistant-1', sessionId: 'session-1' }),
    ).resolves.toBeNull();

    expect(getMessage).not.toHaveBeenCalled();
    expect(getByAssistantMessageId).not.toHaveBeenCalled();
  });

  it('returns null in development when a trace is absent for an available assistant message', async () => {
    const { repositories, getByAssistantMessageId } = createRepositoriesMock({
      message: messageRow(),
      trace: null,
    });
    const service = createMessageTracesService(repositories, { isDevelopment: true });

    await expect(
      service.get({ assistantMessageId: 'assistant-1', sessionId: 'session-1' }),
    ).resolves.toBeNull();

    expect(getByAssistantMessageId).toHaveBeenCalledWith({
      assistantMessageId: 'assistant-1',
      sessionId: 'session-1',
    });
  });

  it('returns a validated trace DTO with an ISO createdAt timestamp in development', async () => {
    const { repositories } = createRepositoriesMock({
      message: messageRow(),
      trace: traceRow(),
    });
    const service = createMessageTracesService(repositories, { isDevelopment: true });

    await expect(
      service.get({ assistantMessageId: 'assistant-1', sessionId: 'session-1' }),
    ).resolves.toEqual({
      id: 'trace-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'assistant-1',
      runId: 'run-1',
      createdAt: timestamp,
      graph,
    });
  });

  it('rejects traces for assistant messages outside the requested session', async () => {
    const { repositories, getByAssistantMessageId } = createRepositoriesMock({
      message: messageRow({ session_id: 'session-2' }),
      trace: traceRow(),
    });
    const service = createMessageTracesService(repositories, { isDevelopment: true });

    await expect(
      service.get({ assistantMessageId: 'assistant-1', sessionId: 'session-1' }),
    ).rejects.toThrow(new RangeError('Трейс ответа недоступен.'));

    expect(getByAssistantMessageId).not.toHaveBeenCalled();
  });

  it('rejects traces for non-assistant messages', async () => {
    const { repositories, getByAssistantMessageId } = createRepositoriesMock({
      message: messageRow({ role: 'user' }),
      trace: traceRow(),
    });
    const service = createMessageTracesService(repositories, { isDevelopment: true });

    await expect(
      service.get({ assistantMessageId: 'assistant-1', sessionId: 'session-1' }),
    ).rejects.toThrow(new RangeError('Трейс ответа недоступен.'));

    expect(getByAssistantMessageId).not.toHaveBeenCalled();
  });
});

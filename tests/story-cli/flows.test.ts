import { describe, expect, it, vi } from 'vitest';
import type { RpcClient } from '../../packages/story-cli/src/client';
import { doctor, play } from '../../packages/story-cli/src/flows';

type MockResponses = Record<string, unknown>;

function createMockClient(responses: MockResponses): {
  client: RpcClient;
  calls: Array<{ channel: string; payload: unknown }>;
} {
  const calls: Array<{ channel: string; payload: unknown }> = [];

  const client: RpcClient = {
    rpc: vi.fn(async (channel: string, payload?: unknown) => {
      calls.push({ channel, payload });
      if (!(channel in responses)) {
        throw new Error(`No mock response configured for channel ${channel}`);
      }
      return responses[channel];
    }) as unknown as RpcClient['rpc'],
    rpcStream: vi.fn(async (channel: string, payload?: unknown) => {
      calls.push({ channel, payload });
      if (!(channel in responses)) {
        throw new Error(`No mock response configured for channel ${channel}`);
      }
      return responses[channel];
    }) as unknown as RpcClient['rpcStream'],
  };

  return { client, calls };
}

describe('doctor', () => {
  it('flags a null reranker (and other null model ids) as failing checks', async () => {
    const { client } = createMockClient({
      'health:get': {
        overall: 'ok',
        database: { status: 'ok' },
        qdrant: { status: 'ok' },
      },
      'models:getDefaultSelection': {
        providerId: 'prov-1',
        chatModelId: 'chat-1',
        embeddingModelId: 'embed-1',
        rerankerModelId: null,
      },
      'providers:list': [{ id: 'prov-1', enabled: true }],
    });

    const report = await doctor(client);

    expect(report.ok).toBe(false);
    const rerankerCheck = report.checks.find((check) => check.name === 'rerankerModel');
    expect(rerankerCheck?.ok).toBe(false);
    expect(report.hint).toBeDefined();
  });

  it('reports ok when every model id and an enabled provider are present', async () => {
    const { client } = createMockClient({
      'health:get': {
        overall: 'ok',
        database: { status: 'ok' },
        qdrant: { status: 'ok' },
      },
      'models:getDefaultSelection': {
        providerId: 'prov-1',
        chatModelId: 'chat-1',
        embeddingModelId: 'embed-1',
        rerankerModelId: 'rerank-1',
      },
      'providers:list': [{ id: 'prov-1', enabled: true }],
    });

    const report = await doctor(client);

    expect(report.ok).toBe(true);
    expect(report.hint).toBeUndefined();
    expect(report.checks.every((check) => check.ok)).toBe(true);
  });

  it('reads project configuration instead of the default selection when projectId is given', async () => {
    const { client, calls } = createMockClient({
      'health:get': { overall: 'ok', database: { status: 'ok' }, qdrant: { status: 'ok' } },
      'projects:getConfiguration': {
        providerId: 'prov-1',
        chatModelId: null,
        embeddingModelId: null,
        rerankerModelId: null,
      },
      'providers:list': [],
    });

    await doctor(client, { projectId: 'proj-1' });

    const configCall = calls.find((call) => call.channel === 'projects:getConfiguration');
    expect(configCall?.payload).toEqual({ projectId: 'proj-1' });
    expect(calls.some((call) => call.channel === 'models:getDefaultSelection')).toBe(false);
  });
});

describe('play', () => {
  it('sends a turn then fetches the trace for the resulting assistant message, in order', async () => {
    const { client, calls } = createMockClient({
      'storyRuntime:sendTurn': {
        runId: 'run-1',
        userMessage: { id: 'user-1' },
        assistantMessage: { id: 'assistant-1', content: 'Привет!' },
      },
      'messageTraces:get': {
        id: 'trace-1',
        assistantMessageId: 'assistant-1',
        graph: { runId: 'run-1', nodes: [], edges: [] },
      },
    });

    const result = await play(client, { projectId: 'proj-1', sessionId: 'sess-1', text: 'Привет' });

    expect(calls.map((call) => call.channel)).toEqual(['storyRuntime:sendTurn', 'messageTraces:get']);
    expect(calls[0]?.payload).toEqual({
      projectId: 'proj-1',
      sessionId: 'sess-1',
      content: 'Привет',
    });
    expect(calls[1]?.payload).toEqual({ sessionId: 'sess-1', assistantMessageId: 'assistant-1' });
    expect(result.proseText).toBe('Привет!');
    expect(result.assistantMessageId).toBe('assistant-1');
  });

  it('extracts reactors and prompt sizes from real storyNpcAgent trace nodes', async () => {
    // Realistic node shape from packages/server/src/story/story-runtime-narrator-trace.ts:
    // clean name lives in details.label; the prompt the NPC saw is
    // payload.input.systemPrompt + payload.input.userPrompt (both nullable).
    const systemPrompt = 'Ты — Алина, хозяйка кафе.';
    const userPrompt = 'Марк только что вошёл. Как ты реагируешь?';
    const expectedSize = systemPrompt.length + userPrompt.length;

    const { client } = createMockClient({
      'storyRuntime:sendTurn': {
        runId: 'run-1',
        userMessage: { id: 'user-1' },
        assistantMessage: { id: 'assistant-1', content: 'Ответ' },
      },
      'messageTraces:get': {
        id: 'trace-1',
        assistantMessageId: 'assistant-1',
        graph: {
          runId: 'run-1',
          nodes: [
            {
              id: 'n1',
              kind: 'storyNpcAgent',
              title: 'НПС-агент: Алина',
              status: 'success',
              details: { agentStatus: 'ok', entityId: 'char-alina', label: 'Алина', topK: 5 },
              payload: {
                input: { query: 'Марк вошёл', systemPrompt, topK: 5, userPrompt },
                output: { private: {}, public: {}, rawResponse: null },
              },
            },
            { id: 'n2', kind: 'storyWriter', title: 'Писатель', status: 'success', details: {} },
          ],
          edges: [],
        },
      },
    });

    const result = await play(client, { projectId: 'proj-1', sessionId: 'sess-1', text: 'Привет' });

    expect(result.reactors).toEqual(['Алина']);
    expect(result.promptSizes).toEqual({ Алина: expectedSize });
    expect(expectedSize).toBeGreaterThan(0);
  });
});

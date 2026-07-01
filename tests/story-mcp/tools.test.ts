import { describe, expect, it, vi } from 'vitest';
import type { RpcClient } from '../../packages/story-cli/src/client';
import { RpcError } from '../../packages/story-cli/src/client';
import { buildStoryTools } from '../../packages/story-mcp/src/tools';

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
    rpcStream: vi.fn(async (channel: string, payload?: unknown, onDelta?: (event: unknown) => void) => {
      calls.push({ channel, payload });
      onDelta?.({ note: 'delta ignored by test' });
      if (!(channel in responses)) {
        throw new Error(`No mock response configured for channel ${channel}`);
      }
      return responses[channel];
    }) as unknown as RpcClient['rpcStream'],
  };

  return { client, calls };
}

function findTool(tools: ReturnType<typeof buildStoryTools>, name: string) {
  const tool = tools.find((candidate) => candidate.name === name);
  if (tool === undefined) {
    throw new Error(`Tool not found: ${name}`);
  }
  return tool;
}

function textOf(result: { content: Array<{ type: string; text: string }> }): string {
  return result.content.map((entry) => entry.text).join('\n');
}

describe('story_play', () => {
  it('sends a turn via playTurnSync and returns prose + reactors + promptSizes', async () => {
    const systemPrompt = 'Ты — Алина, хозяйка кафе.';
    const userPrompt = 'Марк только что вошёл. Как ты реагируешь?';

    const { client, calls } = createMockClient({
      'storyRuntime:playTurnSync': {
        result: {
          runId: 'run-1',
          userMessage: { id: 'user-1' },
          assistantMessage: { id: 'assistant-1', content: 'Привет!' },
        },
        trace: {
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
                details: { label: 'Алина' },
                payload: { input: { systemPrompt, userPrompt } },
              },
            ],
            edges: [],
          },
        },
      },
    });

    const tools = buildStoryTools(client);
    const tool = findTool(tools, 'story_play');

    const result = await tool.handler({ projectId: 'proj-1', sessionId: 'sess-1', text: 'Привет' });

    expect(calls.map((call) => call.channel)).toEqual(['storyRuntime:playTurnSync']);
    expect(result.isError).toBeUndefined();
    const text = textOf(result);
    expect(text).toContain('Привет!');
    expect(text).toContain('Алина');
    expect(text).toContain('assistant-1');
  });
});

describe('story_doctor', () => {
  it('surfaces a null-reranker failure', async () => {
    const { client } = createMockClient({
      'health:get': { overall: 'ok', database: { status: 'ok' }, qdrant: { status: 'ok' } },
      'models:getDefaultSelection': {
        providerId: 'prov-1',
        chatModelId: 'chat-1',
        embeddingModelId: 'embed-1',
        rerankerModelId: null,
      },
      'providers:list': [{ id: 'prov-1', enabled: true }],
    });

    const tools = buildStoryTools(client);
    const tool = findTool(tools, 'story_doctor');

    const result = await tool.handler({});

    expect(result.isError).toBeUndefined();
    const text = textOf(result);
    expect(text).toContain('ПРОБЛЕМА');
    expect(text).toContain('rerankerModel');
  });
});

describe('story_describe', () => {
  it('returns a channel list when no channel is given', async () => {
    const { client } = createMockClient({});
    const tools = buildStoryTools(client);
    const tool = findTool(tools, 'story_describe');

    const result = await tool.handler({});

    expect(result.isError).toBeUndefined();
    const text = textOf(result);
    expect(text).toContain('health:get');
    expect(text).toContain('storyRuntime:sendTurn');
  });
});

describe('story_rpc', () => {
  it('routes a streaming channel to rpcStream', async () => {
    const { client, calls } = createMockClient({
      'storyRuntime:sendTurn': { runId: 'run-1', assistantMessage: { id: 'a1', content: 'ok' } },
    });
    const tools = buildStoryTools(client);
    const tool = findTool(tools, 'story_rpc');

    const result = await tool.handler({
      channel: 'storyRuntime:sendTurn',
      payload: { projectId: 'p1', sessionId: 's1', content: 'hi' },
    });

    expect(result.isError).toBeUndefined();
    expect(client.rpcStream).toHaveBeenCalledTimes(1);
    expect(client.rpc).not.toHaveBeenCalled();
    expect(calls[0]?.channel).toBe('storyRuntime:sendTurn');
  });

  it('routes a non-streaming channel to rpc', async () => {
    const { client } = createMockClient({
      'health:get': { overall: 'ok', database: { status: 'ok' }, qdrant: { status: 'ok' } },
    });
    const tools = buildStoryTools(client);
    const tool = findTool(tools, 'story_rpc');

    const result = await tool.handler({ channel: 'health:get' });

    expect(result.isError).toBeUndefined();
    expect(client.rpc).toHaveBeenCalledTimes(1);
    expect(client.rpcStream).not.toHaveBeenCalled();
  });

  it('maps a thrown RpcError to an isError tool result', async () => {
    const client: RpcClient = {
      rpc: vi.fn(async () => {
        throw new RpcError('not_found', 'Неизвестный канал: bogus:channel.');
      }) as unknown as RpcClient['rpc'],
      rpcStream: vi.fn() as unknown as RpcClient['rpcStream'],
    };

    const tools = buildStoryTools(client);
    const tool = findTool(tools, 'story_rpc');

    const result = await tool.handler({ channel: 'bogus:channel' });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('[not_found]');
    expect(textOf(result)).toContain('Неизвестный канал');
  });
});

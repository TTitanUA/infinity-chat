import { describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { RpcClient } from '../../packages/story-cli/src/client';
import { buildStoryTools } from '../../packages/story-mcp/src/tools';

/**
 * End-to-end check that `buildStoryTools` results register correctly on a real
 * `McpServer` and are callable through the actual MCP protocol layer (not just
 * as plain function calls). Uses `InMemoryTransport.createLinkedPair()` so no
 * child process / stdio is involved — a real `Client` talks to a real
 * `McpServer` in-process, exercising `tools/list` and `tools/call` framing.
 */
async function startLinkedServer(client: RpcClient): Promise<{
  mcpClient: Client;
  cleanup: () => Promise<void>;
}> {
  const server = new McpServer({ name: 'infinity-story-mcp-test', version: '0.1.0' });

  for (const tool of buildStoryTools(client)) {
    server.registerTool(
      tool.name,
      { title: tool.title, description: tool.description, inputSchema: tool.inputSchema },
      async (args: Record<string, unknown>) => tool.handler(args),
    );
  }

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const mcpClient = new Client({ name: 'test-client', version: '0.1.0' });

  await Promise.all([server.connect(serverTransport), mcpClient.connect(clientTransport)]);

  return {
    mcpClient,
    cleanup: async () => {
      await mcpClient.close();
      await server.close();
    },
  };
}

function createMockClient(responses: Record<string, unknown>): RpcClient {
  return {
    rpc: vi.fn(async (channel: string) => {
      if (!(channel in responses)) {
        throw new Error(`No mock response configured for channel ${channel}`);
      }
      return responses[channel];
    }) as unknown as RpcClient['rpc'],
    rpcStream: vi.fn(async (channel: string) => {
      if (!(channel in responses)) {
        throw new Error(`No mock response configured for channel ${channel}`);
      }
      return responses[channel];
    }) as unknown as RpcClient['rpcStream'],
  };
}

describe('story-mcp server (in-memory transport)', () => {
  it('lists all registered story_* tools via tools/list', async () => {
    const { mcpClient, cleanup } = await startLinkedServer(createMockClient({}));
    try {
      const { tools } = await mcpClient.listTools();
      const names = tools.map((tool) => tool.name).sort((a, b) => a.localeCompare(b));

      expect(names).toEqual(
        [
          'story_char_add',
          'story_describe',
          'story_doctor',
          'story_play',
          'story_project_new',
          'story_rel_add',
          'story_rpc',
          'story_scene_new',
          'story_trace',
        ].sort((a, b) => a.localeCompare(b)),
      );
    } finally {
      await cleanup();
    }
  });

  it('invokes story_doctor end-to-end through tools/call', async () => {
    const { mcpClient, cleanup } = await startLinkedServer(
      createMockClient({
        'health:get': { overall: 'ok', database: { status: 'ok' }, qdrant: { status: 'ok' } },
        'models:getDefaultSelection': {
          providerId: 'prov-1',
          chatModelId: 'chat-1',
          embeddingModelId: 'embed-1',
          rerankerModelId: 'rerank-1',
        },
        'providers:list': [{ id: 'prov-1', enabled: true }],
      }),
    );

    try {
      const result = await mcpClient.callTool({ name: 'story_doctor', arguments: {} });

      expect(result.isError).toBeFalsy();
      const content = result.content as Array<{ type: string; text: string }>;
      expect(content[0]?.text).toContain('OK: конфигурация в порядке');
    } finally {
      await cleanup();
    }
  });
});

#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createRpcClient } from '@infinity/story-cli/client';
import { buildStoryTools } from './tools.js';

/**
 * MCP stdio entrypoint for the story-runtime control plane. Thin: builds the
 * RPC client from env (`INFINITY_RPC_URL`/`INFINITY_API_TOKEN`, see
 * `@infinity/story-cli/client`), registers the tools from `tools.ts`, and
 * connects over stdio.
 *
 * IMPORTANT: stdout is the JSON-RPC transport for MCP stdio servers. Never
 * `console.log` here (or anywhere reachable from this process) — use
 * `console.error` (stderr) for diagnostics only. This is also why this file is
 * launched directly via `npx tsx` rather than an `npm run` script: npm prints
 * a banner to stdout that would corrupt the protocol stream.
 */
async function main(): Promise<void> {
  const client = createRpcClient();
  const tools = buildStoryTools(client);

  const server = new McpServer({ name: 'infinity-story-mcp', version: '0.1.0' });

  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
      },
      async (args: Record<string, unknown>) => tool.handler(args),
    );
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[story-mcp] connected over stdio');
}

main().catch((error: unknown) => {
  console.error('[story-mcp] fatal error', error);
  process.exitCode = 1;
});

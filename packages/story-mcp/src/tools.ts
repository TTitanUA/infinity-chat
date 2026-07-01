import { z } from 'zod';
import type { RpcClient } from '@infinity/story-cli/client';
import { RpcError, isStreamingChannel } from '@infinity/story-cli/client';
import { describeChannel, describeChannels } from '@infinity/story-cli/schema';
import {
  doctor,
  projectNew,
  charAdd,
  relAdd,
  sceneNew,
  play,
  trace as traceFlow,
} from '@infinity/story-cli/flows';
import { formatDoctorReport, formatTrace } from '@infinity/story-cli/format';
import { jsonValueSchema, type JsonValue } from '@infinity/shared/ipc/json';

export type ToolTextContent = { readonly type: 'text'; readonly text: string };

export type ToolResult = {
  readonly content: ToolTextContent[];
  readonly isError?: boolean;
};

export type StoryTool = {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: Record<string, z.ZodType>;
  readonly handler: (args: Record<string, unknown>) => Promise<ToolResult>;
};

function textResult(text: string): ToolResult {
  return { content: [{ type: 'text', text }] };
}

function jsonResult(data: unknown, summary?: string): ToolResult {
  const json = JSON.stringify(data, null, 2);
  const text = summary === undefined ? json : `${summary}\n\n${json}`;
  return { content: [{ type: 'text', text }] };
}

/** Maps a thrown error (typically `RpcError`) into an MCP `isError` tool result rather than crashing the server. */
function errorResult(error: unknown): ToolResult {
  if (error instanceof RpcError) {
    return { content: [{ type: 'text', text: `[${error.code}] ${error.message}` }], isError: true };
  }
  if (error instanceof Error) {
    return { content: [{ type: 'text', text: `[error] ${error.message}` }], isError: true };
  }
  return { content: [{ type: 'text', text: `[error] ${String(error)}` }], isError: true };
}

async function guarded(fn: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await fn();
  } catch (error) {
    return errorResult(error);
  }
}

/**
 * Builds the MCP tool definitions as thin adapters over the Phase 1
 * `@infinity/story-cli` core (`client.ts`/`flows.ts`/`schema.ts`/`format.ts`).
 * The `client` is injectable so tests can pass a mock `RpcClient` instead of a
 * real HTTP client (see `tests/story-mcp/tools.test.ts`).
 */
export function buildStoryTools(client: RpcClient): StoryTool[] {
  return [
    {
      name: 'story_doctor',
      title: 'Проверка здоровья конфигурации',
      description:
        'Проверяет здоровье конфигурации проекта (или глобальную по умолчанию): доступность сервера, ' +
        'выбранные модели (чат/embedding/reranker) и наличие включённого провайдера.',
      inputSchema: {
        projectId: z.string().optional(),
      },
      handler: (args) =>
        guarded(async () => {
          const projectId = typeof args.projectId === 'string' ? args.projectId : undefined;
          const report = await doctor(client, projectId === undefined ? {} : { projectId });
          return jsonResult(report, formatDoctorReport(report));
        }),
    },
    {
      name: 'story_describe',
      title: 'Описание RPC-каналов',
      description:
        'Без аргумента — список всех известных RPC-каналов (domain:method). С `channel` — JSON-схема ' +
        'входа/выхода конкретного канала.',
      inputSchema: {
        channel: z.string().optional(),
      },
      handler: (args) =>
        guarded(async () => {
          const channel = typeof args.channel === 'string' ? args.channel : undefined;
          if (channel === undefined) {
            return jsonResult(describeChannels());
          }
          return jsonResult(describeChannel(channel));
        }),
    },
    {
      name: 'story_project_new',
      title: 'Создать сюжетный проект',
      description:
        'Создаёт новый сюжетный проект и применяет шаблон (по умолчанию slice-of-life).',
      inputSchema: {
        title: z.string(),
        template: z.string().optional(),
      },
      handler: (args) =>
        guarded(async () => {
          const title = String(args.title);
          const template = typeof args.template === 'string' ? args.template : undefined;
          const result = await projectNew(client, template === undefined ? { title } : { title, template });
          return jsonResult(result.project);
        }),
    },
    {
      name: 'story_char_add',
      title: 'Добавить персонажа',
      description: 'Добавляет персонажа (character) в кодекс проекта.',
      inputSchema: {
        projectId: z.string(),
        name: z.string(),
        role: z.string().optional(),
        personality: z.string().optional(),
        secret: z.string().optional(),
      },
      handler: (args) =>
        guarded(async () => {
          const projectId = String(args.projectId);
          const name = String(args.name);
          const role = typeof args.role === 'string' ? args.role : undefined;
          const personality = typeof args.personality === 'string' ? args.personality : undefined;
          const secret = typeof args.secret === 'string' ? args.secret : undefined;
          const entity = await charAdd(client, {
            projectId,
            name,
            ...(role === undefined ? {} : { role }),
            ...(personality === undefined ? {} : { personality }),
            ...(secret === undefined ? {} : { secret }),
          });
          return jsonResult(entity);
        }),
    },
    {
      name: 'story_rel_add',
      title: 'Добавить связь',
      description: 'Добавляет одностороннюю связь (holder = from) между двумя сущностями кодекса.',
      inputSchema: {
        projectId: z.string(),
        from: z.string(),
        to: z.string(),
        type: z.string(),
        secret: z.boolean().optional(),
      },
      handler: (args) =>
        guarded(async () => {
          const projectId = String(args.projectId);
          const from = String(args.from);
          const to = String(args.to);
          const type = String(args.type);
          const secret = typeof args.secret === 'boolean' ? args.secret : undefined;
          const relation = await relAdd(client, {
            projectId,
            from,
            to,
            type,
            ...(secret === undefined ? {} : { secret }),
          });
          return jsonResult(relation);
        }),
    },
    {
      name: 'story_scene_new',
      title: 'Создать сцену',
      description:
        'Создаёт сцену (участники/актёры) и сразу подтверждает подготовку. Возвращает подтверждённую ' +
        'сессию — `session.id` используется как sessionId для story_play.',
      inputSchema: {
        projectId: z.string(),
        title: z.string(),
        present: z.array(z.string()),
        location: z.string().optional(),
        opening: z.string().optional(),
        maxReactors: z.number().optional(),
      },
      handler: (args) =>
        guarded(async () => {
          const projectId = String(args.projectId);
          const title = String(args.title);
          const present = Array.isArray(args.present) ? args.present.map((value) => String(value)) : [];
          const location = typeof args.location === 'string' ? args.location : undefined;
          const opening = typeof args.opening === 'string' ? args.opening : undefined;
          const maxReactors = typeof args.maxReactors === 'number' ? args.maxReactors : undefined;
          const session = await sceneNew(client, {
            projectId,
            title,
            present,
            ...(location === undefined ? {} : { location }),
            ...(opening === undefined ? {} : { opening }),
            ...(maxReactors === undefined ? {} : { maxReactors }),
          });
          return jsonResult(session);
        }),
    },
    {
      name: 'story_play',
      title: 'Отправить ход',
      description:
        'Отправляет один ход сюжета (реплику игрока) и возвращает текст ответа, список реакторов-НПС, ' +
        'размеры их промптов и человекочитаемую трассу хода.',
      inputSchema: {
        projectId: z.string(),
        sessionId: z.string(),
        text: z.string(),
      },
      handler: (args) =>
        guarded(async () => {
          const projectId = String(args.projectId);
          const sessionId = String(args.sessionId);
          const text = String(args.text);
          const result = await play(client, { projectId, sessionId, text });
          return jsonResult(
            {
              proseText: result.proseText,
              reactors: result.reactors,
              promptSizes: result.promptSizes,
              assistantMessageId: result.assistantMessageId,
            },
            formatTrace(result.trace),
          );
        }),
    },
    {
      name: 'story_trace',
      title: 'Показать трассу хода',
      description: 'Возвращает трассу хода (граф узлов/статусов) по sessionId и assistantMessageId.',
      inputSchema: {
        sessionId: z.string(),
        assistantMessageId: z.string(),
      },
      handler: (args) =>
        guarded(async () => {
          const sessionId = String(args.sessionId);
          const assistantMessageId = String(args.assistantMessageId);
          const result = await traceFlow(client, { sessionId, assistantMessageId });
          return jsonResult(result, formatTrace(result));
        }),
    },
    {
      name: 'story_rpc',
      title: 'Прямой вызов RPC-канала',
      description:
        'Escape hatch: вызывает произвольный RPC-канал напрямую. Стриминговые каналы (chat/story-turn) ' +
        'вызываются через rpcStream (дельты собираются и отбрасываются, возвращается финальный результат), ' +
        'остальные — через обычный rpc.',
      inputSchema: {
        channel: z.string(),
        payload: jsonValueSchema.optional(),
      },
      handler: (args) =>
        guarded(async () => {
          const channel = String(args.channel);
          const payload = args.payload as JsonValue | undefined;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- raw escape hatch, intentionally untyped
          const anyClient = client as any;
          const result = isStreamingChannel(channel)
            ? await anyClient.rpcStream(channel, payload, () => {
                /* deltas are dropped; only the final result is returned */
              })
            : await anyClient.rpc(channel, payload);
          return jsonResult(result);
        }),
    },
  ];
}

export { textResult };

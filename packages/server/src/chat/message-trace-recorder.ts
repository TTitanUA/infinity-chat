import { nowIso } from '@main/db/ids';
import type { JsonValue } from '@main/db/schema';

const MAX_TRACE_STRING_LENGTH = 12_000;
const MAX_TRACE_ARRAY_LENGTH = 200;
const MAX_TRACE_OBJECT_KEYS = 120;
const REDACTED_SECRET = '[redacted]';
const REDACTED_CREDENTIAL = '[redacted:credential]';

export type ChatMessageTraceMode = 'development' | 'production';

/**
 * Запись трейса хода/ответа включена только в режиме `development` (см. `createMessageTraceRecorder`).
 * Раньше режим выводился из `NODE_ENV`, но докер-образ сервера всегда `NODE_ENV=production`, из-за чего
 * трейс молча переставал писаться. Поэтому режим управляется отдельной переменной `INFINITY_TRACE_MODE`
 * (`development`/`production`); если она не задана — откатываемся к поведению по `NODE_ENV`. Dev/manual
 * compose выставляют её в `development`, прод по умолчанию остаётся `production`.
 */
export function resolveChatMessageTraceMode(
  env: NodeJS.ProcessEnv = process.env,
): ChatMessageTraceMode {
  const explicit = env.INFINITY_TRACE_MODE?.trim().toLowerCase();

  if (explicit === 'development' || explicit === 'production') {
    return explicit;
  }

  return env.NODE_ENV === 'production' ? 'production' : 'development';
}

export type ChatMessageTraceNodeKind =
  | 'userInput'
  | 'modelSelection'
  | 'memoryRetrieval'
  | 'fileRetrieval'
  | 'contextAssembly'
  | 'providerRequest'
  | 'providerResponse'
  | 'providerError'
  | 'memoryExtraction'
  | 'storyRetrieval'
  | 'storyPlanner'
  | 'storyNpcAgent'
  | 'storyWriter'
  | 'storySceneExtraction'
  | 'storyPsycheExtraction'
  | 'copilotDispatcher'
  | 'copilotOperationStage';

export type ChatMessageTraceNodeStatus = 'pending' | 'success' | 'skipped' | 'error';

export type ChatMessageTraceNode = {
  readonly id: string;
  readonly kind: ChatMessageTraceNodeKind;
  readonly title: string;
  readonly status: ChatMessageTraceNodeStatus;
  readonly details: JsonValue;
  readonly payload?: JsonValue;
};

export type ChatMessageTraceGraph = {
  readonly version: 1;
  readonly runId: string;
  readonly projectId: string;
  readonly sessionId: string;
  readonly assistantMessageId: string;
  readonly createdAt: string;
  readonly nodes: readonly ChatMessageTraceNode[];
  readonly edges: readonly {
    readonly from: string;
    readonly to: string;
  }[];
};

export type MessageTraceRecorder = {
  readonly enabled: boolean;
  readonly graph: () => ChatMessageTraceGraph | null;
  readonly recordNode: (node: {
    readonly id: string;
    readonly kind: ChatMessageTraceNodeKind;
    readonly title: string;
    readonly status: ChatMessageTraceNodeStatus;
    readonly details?: unknown;
    readonly payload?: unknown;
  }) => void;
  readonly addEdge: (from: string, to: string) => void;
};

export function createMessageTraceRecorder(input: {
  readonly mode: ChatMessageTraceMode;
  readonly projectId: string;
  readonly sessionId: string;
  readonly runId: string;
  readonly assistantMessageId: string;
}): MessageTraceRecorder {
  const enabled = input.mode === 'development';
  const nodes = new Map<string, ChatMessageTraceNode>();
  const edges = new Map<string, { readonly from: string; readonly to: string }>();
  const createdAt = nowIso();

  return {
    enabled,
    graph() {
      if (!enabled) {
        return null;
      }

      return {
        version: 1,
        runId: input.runId,
        projectId: input.projectId,
        sessionId: input.sessionId,
        assistantMessageId: input.assistantMessageId,
        createdAt,
        nodes: [...nodes.values()],
        edges: [...edges.values()],
      };
    },
    recordNode(node) {
      if (!enabled) {
        return;
      }

      const payload = node.payload === undefined ? undefined : toTraceJsonValue(node.payload);

      nodes.set(node.id, {
        id: node.id,
        kind: node.kind,
        title: node.title,
        status: node.status,
        details: toTraceJsonValue(node.details ?? {}),
        ...(payload === undefined ? {} : { payload }),
      });
    },
    addEdge(from, to) {
      if (!enabled) {
        return;
      }

      edges.set(`${from}->${to}`, { from, to });
    },
  };
}

export function traceGraphToJson(graph: ChatMessageTraceGraph): JsonValue {
  return toTraceJsonValue(graph);
}

export function redactProviderSettingsForTrace(settings: unknown): JsonValue {
  return toTraceJsonValue(redactSecrets(settings));
}

function toTraceJsonValue(value: unknown, depth = 0): JsonValue {
  if (value === null || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'string') {
    return limitTraceString(value);
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    if (depth >= 12) {
      return '[truncated:depth]';
    }

    const items = value
      .slice(0, MAX_TRACE_ARRAY_LENGTH)
      .map((item) => toTraceJsonValue(item, depth + 1));

    if (value.length > MAX_TRACE_ARRAY_LENGTH) {
      return [...items, `[truncated:${value.length - MAX_TRACE_ARRAY_LENGTH}:items]`];
    }

    return items;
  }

  if (typeof value === 'object') {
    if (depth >= 12) {
      return '[truncated:depth]';
    }

    const entries = Object.entries(value as Record<string, unknown>).slice(
      0,
      MAX_TRACE_OBJECT_KEYS,
    );
    const output: { [key: string]: JsonValue } = {};

    for (const [key, entryValue] of entries) {
      if (entryValue === undefined || typeof entryValue === 'function') {
        continue;
      }

      output[key] = toTraceJsonValue(entryValue, depth + 1);
    }

    const totalKeys = Object.keys(value as Record<string, unknown>).length;

    if (totalKeys > MAX_TRACE_OBJECT_KEYS) {
      output.__truncatedKeys = totalKeys - MAX_TRACE_OBJECT_KEYS;
    }

    return output;
  }

  return null;
}

function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactSecrets);
  }

  if (typeof value === 'string') {
    return redactCredentialString(value);
  }

  if (value === null || typeof value !== 'object') {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, entryValue]) => [
      key,
      isSecretKey(key) ? REDACTED_SECRET : redactSecrets(entryValue),
    ]),
  );
}

function isSecretKey(key: string): boolean {
  return /(?:api[-_]?key|secret|token|password|authorization|credential)/i.test(key);
}

function redactCredentialString(value: string): string {
  return redactBearerLikeString(redactUrlCredentials(value));
}

function redactUrlCredentials(value: string): string {
  return value.replace(
    /\b([a-z][a-z0-9+.-]*:\/\/)([^/?#@\s]+)@/gi,
    (_match, protocol: string) => `${protocol}[redacted]@`,
  );
}

function redactBearerLikeString(value: string): string {
  return value.replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, REDACTED_CREDENTIAL);
}

function limitTraceString(value: string): string {
  if (value.length <= MAX_TRACE_STRING_LENGTH) {
    return value;
  }

  return `${value.slice(0, MAX_TRACE_STRING_LENGTH)}...[truncated:${value.length - MAX_TRACE_STRING_LENGTH}:chars]`;
}

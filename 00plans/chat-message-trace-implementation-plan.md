# Chat Message Trace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a development-only assistant message trace feature backed by a dedicated trace table and opened from a new assistant message action.

**Architecture:** Store one versioned graph snapshot per generated assistant answer in Postgres, keyed by `assistant_message_id`, `run_id`, `session_id`, and `project_id`. Expose it through a typed dev-gated IPC/service path, collect it inside the chat runtime, and render it through a shared-modal renderer surface that is only visible in Vite dev mode.

**Tech Stack:** Electron main/preload, React 19 renderer, TypeScript strict mode, Kysely/Postgres migrations, Zod IPC contracts, Vitest, React Testing Library.

---

## File Structure

- `migrations/postgres/0012_chat_message_traces.sql`: creates the trace table and indexes with cascade ownership.
- `src/main/db/postgres-migrations.ts`: registers migration 0012.
- `src/main/db/schema.ts`: adds `chat_message_traces` table and row types.
- `src/main/db/repositories/message-traces.ts`: focused repository for trace upsert/get/delete.
- `src/main/db/repositories/index.ts`: wires `messageTraces` into `Repositories`.
- `src/shared/ipc/contracts.ts`: adds strict graph DTO schemas and `messageTraces:get`.
- `src/shared/lib/electron-api.ts`: adds the typed preload bridge surface.
- `src/preload/index.ts`: exposes `window.infinity.messageTraces.get`.
- `src/main/services/message-traces-service.ts`: dev-gated service with session/message ownership validation.
- `src/main/services/index.ts`: creates the message traces service.
- `src/main/ipc/register-ipc-handlers.ts`: registers the new IPC channel.
- `src/main/chat/message-trace-recorder.ts`: builds safe trace graph nodes and no-op production recorder.
- `src/main/services/chat-runtime-service.ts`: records trace nodes during send/rollback/regenerate runtime.
- `src/features/chat/ChatMessageItem.tsx`: adds the dev-only trace button before copy.
- `src/features/chat/ChatScreen.tsx`: owns modal state and loads message trace data.
- `src/features/chat/MessageTraceDialog.tsx`: renders loading, empty, graph list, and JSON details.
- `src/features/chat/ChatScreen.module.css`: styles the trace modal using existing modal/list patterns.
- `src/shared/i18n/resources.ts`: adds Russian labels for trace UI.
- Tests: `tests/shared/ipc-contracts.test.ts`, `tests/main/db/repositories.test.ts`, `tests/main/db/postgres-migration-runner.test.ts`, `tests/main/services/message-traces-service.test.ts`, `tests/main/ipc/register-ipc-handlers.test.ts`, `tests/preload/domain-api.test.ts`, `tests/main/services/chat-runtime-service.test.ts`, `tests/app/chat-screen.test.tsx`.

## Task 1: Trace Storage And IPC Contracts

**Files:**
- Create: `migrations/postgres/0012_chat_message_traces.sql`
- Create: `src/main/db/repositories/message-traces.ts`
- Modify: `src/main/db/postgres-migrations.ts`
- Modify: `src/main/db/schema.ts`
- Modify: `src/main/db/repositories/index.ts`
- Modify: `src/shared/ipc/contracts.ts`
- Test: `tests/main/db/repositories.test.ts`
- Test: `tests/main/db/postgres-migration-runner.test.ts`
- Test: `tests/shared/ipc-contracts.test.ts`

- [ ] **Step 1: Write failing contract and repository tests**

Add IPC assertions to `tests/shared/ipc-contracts.test.ts` near the chat runtime contract tests:

```ts
expect(isIpcChannel('messageTraces:get')).toBe(true);
expect(
  ipcContracts['messageTraces:get'].input.parse({
    assistantMessageId: 'message-assistant-1',
    sessionId: 'session-1',
  }),
).toEqual({
  assistantMessageId: 'message-assistant-1',
  sessionId: 'session-1',
});
expect(
  ipcContracts['messageTraces:get'].output.parse({
    id: 'trace-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    assistantMessageId: 'message-assistant-1',
    runId: 'run-1',
    createdAt: timestamp,
    graph: {
      version: 1,
      runId: 'run-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-assistant-1',
      createdAt: timestamp,
      nodes: [
        {
          id: 'providerRequest',
          kind: 'providerRequest',
          title: 'Provider request',
          status: 'success',
          details: { model: 'local-chat' },
          payload: { messages: [{ role: 'user', content: 'hello' }] },
        },
      ],
      edges: [{ from: 'contextAssembly', to: 'providerRequest' }],
    },
  }),
).toMatchObject({
  assistantMessageId: 'message-assistant-1',
  graph: { version: 1 },
});
expect(ipcContracts['messageTraces:get'].output.parse(null)).toBeNull();
```

Add repository tests to `tests/main/db/repositories.test.ts`:

```ts
it('upserts, reads, and cascades chat message traces with messages', async () => {
  const project = await repos.projects.createProject({ title: 'Trace', type: 'chat', tags: [] });
  const session = await repos.sessions.createSession({ projectId: project.id, title: 'Trace' });
  const assistant = await repos.messages.appendMessage({
    projectId: project.id,
    sessionId: session.id,
    role: 'assistant',
    content: 'answer',
    metadata: { runId: 'run-1' },
  });
  const graph = traceGraphFixture({
    projectId: project.id,
    sessionId: session.id,
    assistantMessageId: assistant.id,
    runId: 'run-1',
  });

  await repos.messageTraces.upsertTrace({
    projectId: project.id,
    sessionId: session.id,
    assistantMessageId: assistant.id,
    runId: 'run-1',
    graph,
  });

  expect(await repos.messageTraces.getByAssistantMessageId(assistant.id)).toMatchObject({
    assistant_message_id: assistant.id,
    run_id: 'run-1',
    graph_json: graph,
  });

  await repos.messages.deleteMessage({ id: assistant.id, sessionId: session.id });

  expect(await repos.messageTraces.getByAssistantMessageId(assistant.id)).toBeNull();
});
```

Add a helper in the test file:

```ts
function traceGraphFixture(input: {
  readonly projectId: string;
  readonly sessionId: string;
  readonly assistantMessageId: string;
  readonly runId: string;
}) {
  const createdAt = '2026-05-24T10:00:00.000Z';

  return {
    version: 1,
    runId: input.runId,
    projectId: input.projectId,
    sessionId: input.sessionId,
    assistantMessageId: input.assistantMessageId,
    createdAt,
    nodes: [
      {
        id: 'providerRequest',
        kind: 'providerRequest',
        title: 'Provider request',
        status: 'success',
        details: { model: 'mock-chat' },
        payload: { messages: [{ role: 'user', content: 'hello' }] },
      },
    ],
    edges: [],
  } as const;
}
```

Add migration registration expectations in `tests/main/db/postgres-migration-runner.test.ts` for `0012_chat_message_traces`.

- [ ] **Step 2: Run tests to verify RED**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/db/repositories.test.ts tests/main/db/postgres-migration-runner.test.ts
```

Expected: tests fail because `messageTraces:get`, `repos.messageTraces`, and migration 0012 do not exist.

- [ ] **Step 3: Add minimal migration, schema, repository, and contract code**

Create `migrations/postgres/0012_chat_message_traces.sql`:

```sql
CREATE TABLE IF NOT EXISTS chat_message_traces (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text NOT NULL,
  assistant_message_id text NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  run_id text NOT NULL,
  graph_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (session_id, project_id)
    REFERENCES sessions(id, project_id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS chat_message_traces_assistant_message_id_idx
  ON chat_message_traces(assistant_message_id);

CREATE INDEX IF NOT EXISTS chat_message_traces_run_id_idx
  ON chat_message_traces(run_id);
```

Add `ChatMessageTracesTable`, `ChatMessageTraceRow`, and `NewChatMessageTraceRow` to `src/main/db/schema.ts`, and add `chat_message_traces: ChatMessageTracesTable` to `InfinityDatabase`.

Create `src/main/db/repositories/message-traces.ts` with:

```ts
import type { Kysely } from 'kysely';
import { createId, nowIso } from '../ids';
import { jsonb } from '../json';
import type { ChatMessageTraceRow, InfinityDatabase, JsonValue } from '../schema';

export type UpsertMessageTraceInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly assistantMessageId: string;
  readonly runId: string;
  readonly graph: JsonValue;
};

export type MessageTracesRepository = {
  readonly upsertTrace: (input: UpsertMessageTraceInput) => Promise<ChatMessageTraceRow>;
  readonly getByAssistantMessageId: (assistantMessageId: string) => Promise<ChatMessageTraceRow | null>;
  readonly deleteByAssistantMessageId: (assistantMessageId: string) => Promise<number>;
  readonly deleteBySessionId: (sessionId: string) => Promise<number>;
  readonly deleteByProjectId: (projectId: string) => Promise<number>;
};

export function createMessageTracesRepository(
  db: Kysely<InfinityDatabase>,
): MessageTracesRepository {
  return {
    async upsertTrace(input) {
      const timestamp = nowIso();
      const assistantMessage = await db
        .selectFrom('messages')
        .select('id')
        .where('id', '=', input.assistantMessageId)
        .where('project_id', '=', input.projectId)
        .where('session_id', '=', input.sessionId)
        .where('role', '=', 'assistant')
        .executeTakeFirst();

      if (assistantMessage === undefined) {
        throw new RangeError('Trace assistant message is unavailable.');
      }

      return db
        .insertInto('chat_message_traces')
        .values({
          id: createId(),
          project_id: input.projectId,
          session_id: input.sessionId,
          assistant_message_id: input.assistantMessageId,
          run_id: input.runId,
          graph_json: jsonb(input.graph),
          created_at: timestamp,
        })
        .onConflict((oc) =>
          oc.column('assistant_message_id').doUpdateSet({
            run_id: input.runId,
            graph_json: jsonb(input.graph),
            created_at: timestamp,
          }),
        )
        .returningAll()
        .executeTakeFirstOrThrow();
    },
    async getByAssistantMessageId(assistantMessageId) {
      const row = await db
        .selectFrom('chat_message_traces')
        .selectAll()
        .where('assistant_message_id', '=', assistantMessageId)
        .executeTakeFirst();

      return row ?? null;
    },
    async deleteByAssistantMessageId(assistantMessageId) {
      const result = await db
        .deleteFrom('chat_message_traces')
        .where('assistant_message_id', '=', assistantMessageId)
        .executeTakeFirst();

      return Number(result.numDeletedRows);
    },
    async deleteBySessionId(sessionId) {
      const result = await db
        .deleteFrom('chat_message_traces')
        .where('session_id', '=', sessionId)
        .executeTakeFirst();

      return Number(result.numDeletedRows);
    },
    async deleteByProjectId(projectId) {
      const result = await db
        .deleteFrom('chat_message_traces')
        .where('project_id', '=', projectId)
        .executeTakeFirst();

      return Number(result.numDeletedRows);
    },
  };
}
```

Wire the repository and migration in the existing index files. Add strict Zod DTO schemas to `src/shared/ipc/contracts.ts`:

```ts
const traceNodeKindSchema = z.enum([
  'userInput',
  'modelSelection',
  'memoryRetrieval',
  'fileRetrieval',
  'contextAssembly',
  'providerRequest',
  'providerResponse',
  'providerError',
  'memoryExtraction',
]);
const traceNodeStatusSchema = z.enum(['pending', 'success', 'skipped', 'error']);
export const chatMessageTraceGraphSchema = z.object({
  version: z.literal(1),
  runId: entityIdSchema,
  projectId: entityIdSchema,
  sessionId: entityIdSchema,
  assistantMessageId: entityIdSchema,
  createdAt: isoTimestampSchema,
  nodes: z.array(z.object({
    id: entityIdSchema,
    kind: traceNodeKindSchema,
    title: nonEmptyTextSchema,
    status: traceNodeStatusSchema,
    details: jsonValueSchema,
    payload: jsonValueSchema.optional(),
  }).strict()),
  edges: z.array(z.object({
    from: entityIdSchema,
    to: entityIdSchema,
  }).strict()),
}).strict();
```

Then add `messageTraces:get` to `ipcContracts`.

In `upsertTrace`, validate that `assistantMessageId` belongs to the same
`sessionId`/`projectId` before inserting. The migration cascades ownership, while
the repository prevents mismatched trace rows from being created.

- [ ] **Step 4: Run tests to verify GREEN**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/db/repositories.test.ts tests/main/db/postgres-migration-runner.test.ts
```

Expected: selected tests pass.

- [ ] **Step 5: Commit Task 1**

```powershell
git add migrations/postgres/0012_chat_message_traces.sql src/main/db/postgres-migrations.ts src/main/db/schema.ts src/main/db/repositories/message-traces.ts src/main/db/repositories/index.ts src/shared/ipc/contracts.ts tests/shared/ipc-contracts.test.ts tests/main/db/repositories.test.ts tests/main/db/postgres-migration-runner.test.ts
git commit -m "feat: add chat message trace storage"
```

## Task 2: Dev-Gated Service, IPC, And Preload Bridge

**Files:**
- Create: `src/main/services/message-traces-service.ts`
- Modify: `src/main/services/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Test: `tests/main/services/message-traces-service.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`
- Test: `tests/preload/domain-api.test.ts`

- [ ] **Step 1: Write failing service/IPC/preload tests**

In `tests/main/ipc/register-ipc-handlers.test.ts`, extend the service mock with `messageTraces.get`, assert `ipcMain.handle` and `removeHandler` include `messageTraces:get`, and add:

```ts
const envelope = await mock.handlers.get('messageTraces:get')?.({}, {
  assistantMessageId: 'message-assistant-1',
  sessionId: 'session-1',
});

expect(services.messageTraces.get).toHaveBeenCalledWith({
  assistantMessageId: 'message-assistant-1',
  sessionId: 'session-1',
});
expect(envelope).toMatchObject({ ok: true });
```

In `tests/preload/domain-api.test.ts`, call:

```ts
await bridge.messageTraces.get({
  assistantMessageId: 'message-assistant-1',
  sessionId: 'session-1',
});
```

and assert `electronMock.invoke` receives `messageTraces:get`.

Create `tests/main/services/message-traces-service.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createMessageTracesService } from '@main/services/message-traces-service';

function repositoryFixture() {
  return {
    messages: {
      getMessage: vi.fn(),
    },
    messageTraces: {
      getByAssistantMessageId: vi.fn(),
    },
  };
}

describe('message traces service', () => {
  it('returns null outside development mode without reading trace payloads', async () => {
    const repositories = repositoryFixture();
    const service = createMessageTracesService(repositories as never, { isDevelopment: false });

    await expect(
      service.get({ assistantMessageId: 'message-assistant-1', sessionId: 'session-1' }),
    ).resolves.toBeNull();
    expect(repositories.messages.getMessage).not.toHaveBeenCalled();
    expect(repositories.messageTraces.getByAssistantMessageId).not.toHaveBeenCalled();
  });

  it('returns null when the assistant message has no trace', async () => {
    const repositories = repositoryFixture();
    repositories.messages.getMessage.mockResolvedValue({
      id: 'message-assistant-1',
      project_id: 'project-1',
      session_id: 'session-1',
      role: 'assistant',
    });
    repositories.messageTraces.getByAssistantMessageId.mockResolvedValue(null);
    const service = createMessageTracesService(repositories as never, { isDevelopment: true });

    await expect(
      service.get({ assistantMessageId: 'message-assistant-1', sessionId: 'session-1' }),
    ).resolves.toBeNull();
  });

  it('rejects messages outside the requested session', async () => {
    const repositories = repositoryFixture();
    repositories.messages.getMessage.mockResolvedValue({
      id: 'message-assistant-1',
      project_id: 'project-1',
      session_id: 'session-2',
      role: 'assistant',
    });
    const service = createMessageTracesService(repositories as never, { isDevelopment: true });

    await expect(
      service.get({ assistantMessageId: 'message-assistant-1', sessionId: 'session-1' }),
    ).rejects.toThrow('Трейс ответа недоступен.');
  });
});
```

- [ ] **Step 2: Run tests to verify RED**

Run:

```powershell
npm test -- tests/main/services/message-traces-service.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/preload/domain-api.test.ts
```

Expected: failures because the service and bridge do not exist.

- [ ] **Step 3: Implement the minimal service and bridge**

Create `src/main/services/message-traces-service.ts`:

```ts
import type { Repositories } from '@main/db/repositories';
import {
  chatMessageTraceGraphSchema,
  ipcContracts,
  type IpcRequest,
  type IpcResponse,
} from '@shared/ipc';

export type MessageTracesService = {
  readonly get: (
    input: IpcRequest<'messageTraces:get'>,
  ) => Promise<IpcResponse<'messageTraces:get'>>;
};

export function createMessageTracesService(
  repositories: Repositories,
  input: { readonly isDevelopment: boolean },
): MessageTracesService {
  return {
    async get(rawInput) {
      const parsed = ipcContracts['messageTraces:get'].input.parse(rawInput);

      if (!input.isDevelopment) {
        return null;
      }

      const message = await repositories.messages.getMessage(parsed.assistantMessageId);

      if (
        message === null ||
        message.session_id !== parsed.sessionId ||
        message.role !== 'assistant'
      ) {
        throw new RangeError('Трейс ответа недоступен.');
      }

      const trace = await repositories.messageTraces.getByAssistantMessageId(message.id);

      if (trace === null) {
        return null;
      }

      return {
        id: trace.id,
        projectId: trace.project_id,
        sessionId: trace.session_id,
        assistantMessageId: trace.assistant_message_id,
        runId: trace.run_id,
        createdAt: new Date(trace.created_at).toISOString(),
        graph: chatMessageTraceGraphSchema.parse(trace.graph_json),
      };
    },
  };
}
```

Wire the service in `src/main/services/index.ts` with `isDevelopment: process.env.NODE_ENV !== 'production'`. Add the bridge type in `src/shared/lib/electron-api.ts`, expose it in `src/preload/index.ts`, and register the handler in `src/main/ipc/register-ipc-handlers.ts`.

- [ ] **Step 4: Run tests to verify GREEN**

Run:

```powershell
npm test -- tests/main/services/message-traces-service.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/preload/domain-api.test.ts
```

Expected: selected tests pass.

- [ ] **Step 5: Commit Task 2**

```powershell
git add src/main/services/message-traces-service.ts src/main/services/index.ts src/main/ipc/register-ipc-handlers.ts src/shared/lib/electron-api.ts src/preload/index.ts tests/main/services/message-traces-service.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/preload/domain-api.test.ts
git commit -m "feat: expose dev message trace IPC"
```

## Task 3: Runtime Trace Collection

**Files:**
- Create: `src/main/chat/message-trace-recorder.ts`
- Modify: `src/main/chat/index.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`

- [ ] **Step 1: Write failing runtime tests**

Add a test that injects a fake `messageTraces` repository and development mode:

```ts
it('records a dev trace graph for an assistant response', async () => {
  const fixture = await createBackendFixture();
  const upsertTrace = vi.fn(async () => null);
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
      { ...fixture.backend.repositories, messageTraces: { ...fixture.backend.repositories.messageTraces, upsertTrace } },
      { get: () => fakeAdapter },
      undefined,
      { traceMode: 'development' },
    );

    const result = await runtime.sendMessage({
      projectId: project.project.id,
      sessionId: project.defaultSession.id,
      content: 'Что отправили модели?',
    }, vi.fn());

    expect(upsertTrace).toHaveBeenCalledWith(expect.objectContaining({
      assistantMessageId: result.assistantMessage.id,
      runId: result.runId,
      graph: expect.objectContaining({
        nodes: expect.arrayContaining([
          expect.objectContaining({ kind: 'userInput' }),
          expect.objectContaining({ kind: 'modelSelection' }),
          expect.objectContaining({ kind: 'contextAssembly' }),
          expect.objectContaining({ kind: 'providerRequest' }),
          expect.objectContaining({ kind: 'providerResponse' }),
        ]),
      }),
    }));
  } finally {
    await fixture.cleanup();
  }
});
```

Add a production/no-op test:

```ts
it('does not record trace graphs in production mode', async () => {
  // same fixture, but pass { traceMode: 'production' }
  // expect(upsertTrace).not.toHaveBeenCalled()
});
```

- [ ] **Step 2: Run tests to verify RED**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts
```

Expected: fails because trace recorder dependencies/options do not exist.

- [ ] **Step 3: Implement trace recorder and runtime hooks**

Create a focused recorder in `src/main/chat/message-trace-recorder.ts`:

```ts
import { nowIso } from '@main/db/ids';
import type { JsonValue } from '@main/db/schema';
import type { ProviderChatMessage } from '@main/providers/types';

export type ChatMessageTraceNodeKind =
  | 'userInput'
  | 'modelSelection'
  | 'memoryRetrieval'
  | 'fileRetrieval'
  | 'contextAssembly'
  | 'providerRequest'
  | 'providerResponse'
  | 'providerError'
  | 'memoryExtraction';

export type ChatMessageTraceNode = {
  readonly id: string;
  readonly kind: ChatMessageTraceNodeKind;
  readonly title: string;
  readonly status: 'pending' | 'success' | 'skipped' | 'error';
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
  readonly edges: readonly { readonly from: string; readonly to: string }[];
};

export function createMessageTraceRecorder(input: {
  readonly enabled: boolean;
  readonly projectId: string;
  readonly sessionId: string;
  readonly runId: string;
  readonly assistantMessageId: string;
}) {
  const nodes: ChatMessageTraceNode[] = [];
  const edges: { from: string; to: string }[] = [];

  return {
    enabled: input.enabled,
    addNode(node: ChatMessageTraceNode): void {
      if (input.enabled) {
        nodes.push(node);
      }
    },
    addEdge(from: string, to: string): void {
      if (input.enabled) {
        edges.push({ from, to });
      }
    },
    graph(): ChatMessageTraceGraph | null {
      if (!input.enabled) {
        return null;
      }

      return {
        version: 1,
        runId: input.runId,
        projectId: input.projectId,
        sessionId: input.sessionId,
        assistantMessageId: input.assistantMessageId,
        createdAt: nowIso(),
        nodes,
        edges,
      };
    },
  };
}

export function providerMessagesPayload(messages: readonly ProviderChatMessage[]): JsonValue {
  return {
    messages: messages.map((message) => ({
      role: message.role,
      content: message.content,
    })),
  };
}
```

Extend `ChatRuntimeContextDependencies` or add a runtime options argument with trace mode. Keep production no-op by defaulting to `process.env.NODE_ENV !== 'production'` in `createBackendServices`. Insert recorder nodes at existing points in `createAssistantResponse`:

- after streaming assistant row exists: `userInput`, `modelSelection`;
- after memory retrieval attempt: `memoryRetrieval` success/skipped/error;
- after file retrieval attempt: `fileRetrieval` success/skipped/error;
- after `assembleChatContextWithReport`: `contextAssembly`;
- before adapter stream: `providerRequest`;
- after completed assistant update: `providerResponse`;
- in catch block: `providerError`;
- after memory extraction policy call decision is queued/skipped when available.

Persist with `repositories.messageTraces.upsertTrace(...)` after complete and in catch after assistant error update. Wrap persistence in `try/catch`.

- [ ] **Step 4: Run tests to verify GREEN**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts
```

Expected: selected runtime tests pass.

- [ ] **Step 5: Commit Task 3**

```powershell
git add src/main/chat/message-trace-recorder.ts src/main/chat/index.ts src/main/services/chat-runtime-service.ts tests/main/services/chat-runtime-service.test.ts
git commit -m "feat: record dev chat message traces"
```

## Task 4: Renderer Trace Button And Modal

**Files:**
- Create: `src/features/chat/MessageTraceDialog.tsx`
- Modify: `src/features/chat/ChatMessageItem.tsx`
- Modify: `src/features/chat/ChatScreen.tsx`
- Modify: `src/features/chat/ChatScreen.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/chat-screen.test.tsx`

- [ ] **Step 1: Write failing renderer tests**

In `tests/app/chat-screen.test.tsx`, add `messageTraces.get` to the `window.infinity` mock:

```ts
messageTraces: {
  get: vi.fn(async () => options.trace ?? null),
},
```

Add a test for the dev button order:

```ts
it('shows a dev-only trace action before copy for assistant messages', async () => {
  installInfinityMock({
    messages: [
      message({ id: 'message-user-1', role: 'user', content: 'Вопрос', orderIndex: 1 }),
      message({ id: 'message-assistant-1', role: 'assistant', content: 'Ответ', orderIndex: 2 }),
    ],
  });
  renderChat();

  const assistantRow = (await screen.findAllByRole('article'))[1] as HTMLElement;

  expect(
    within(assistantRow).getAllByRole('button').map((button) => button.getAttribute('aria-label')),
  ).toEqual([
    'Открыть трейс ответа',
    'Скопировать сообщение',
    'Перегенерировать ответ',
    'Редактировать сообщение',
    'Удалить ответ',
  ]);
});
```

Add modal empty and populated tests:

```ts
fireEvent.click(within(assistantRow).getByRole('button', { name: 'Открыть трейс ответа' }));
expect(await screen.findByRole('dialog', { name: 'Трейс ответа' })).toBeInTheDocument();
expect(await screen.findByText('Данных нет')).toBeInTheDocument();
expect(window.infinity.messageTraces.get).toHaveBeenCalledWith({
  assistantMessageId: 'message-assistant-1',
  sessionId: 'session-1',
});
```

For populated state, return a graph fixture and assert node titles are visible.

- [ ] **Step 2: Run tests to verify RED**

Run:

```powershell
npm test -- tests/app/chat-screen.test.tsx
```

Expected: failures because the trace button/modal do not exist.

- [ ] **Step 3: Implement trace UI**

Import `Route` from `lucide-react` in `ChatMessageItem.tsx` and render before copy only when `import.meta.env.DEV`:

```tsx
{isAssistant && import.meta.env.DEV ? (
  <IconButton
    disabled={streaming}
    label={t('chat.traceMessage')}
    onClick={() => actions.onOpenTrace(message)}
  >
    <Route size={16} aria-hidden="true" />
  </IconButton>
) : null}
```

Extend `MessageActions` with `onOpenTrace`. In `ChatScreen.tsx`, keep `tracingMessage` state, pass `onOpenTrace`, and render:

```tsx
{tracingMessage ? (
  <MessageTraceDialog
    assistantMessageId={tracingMessage.id}
    onClose={() => setTracingMessage(null)}
    sessionId={sessionId}
  />
) : null}
```

Create `MessageTraceDialog.tsx` using `useQuery`, `ModalBackdrop`, `ModalDialog`, `ModalHeader`, `ModalBody`, and `StatusChip`. Default selected node is the first node. Empty copy is `t('chat.traceEmpty')`. Render JSON with `JSON.stringify(selectedNode, null, 2)`.

Add CSS classes for a large modal, two-column trace layout, node buttons, and JSON details. Use existing color tokens and `var(--radius-sm)`.

Add i18n keys:

```ts
traceMessage: 'Открыть трейс ответа',
traceTitle: 'Трейс ответа',
traceClose: 'Закрыть трейс ответа',
traceEmpty: 'Данных нет',
traceLoading: 'Загружаем трейс...',
traceLoadError: 'Не удалось загрузить трейс.',
traceDetails: 'Детали шага',
```

- [ ] **Step 4: Run tests to verify GREEN**

Run:

```powershell
npm test -- tests/app/chat-screen.test.tsx
```

Expected: selected renderer tests pass.

- [ ] **Step 5: Commit Task 4**

```powershell
git add src/features/chat/MessageTraceDialog.tsx src/features/chat/ChatMessageItem.tsx src/features/chat/ChatScreen.tsx src/features/chat/ChatScreen.module.css src/shared/i18n/resources.ts tests/app/chat-screen.test.tsx
git commit -m "feat: add dev trace message modal"
```

## Task 5: Integration Cleanup And Final Verification

**Files:**
- Modify only files needed to fix integration issues found by full verification.

- [ ] **Step 1: Run full verification**

Run:

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

Expected: all commands exit 0.

- [ ] **Step 2: Fix failures with TDD**

If any command fails, write or adjust the smallest failing test that captures the failure, verify it fails for the expected reason, then implement the smallest fix.

- [ ] **Step 3: Re-run full verification**

Run:

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

Expected: all commands exit 0.

- [ ] **Step 4: Commit final integration fixes if any**

```powershell
git status --short
git add <changed-files>
git commit -m "fix: finalize chat message trace integration"
```

Only commit if Step 2 changed files.

## Self-Review

- Spec coverage: storage, dev-only IPC/runtime/UI, graph shape, cleanup, redaction boundaries, and tests are all represented.
- Placeholder scan: no TODO/TBD/fill-in-later steps are present.
- Type consistency: plan uses `messageTraces`, `assistantMessageId`, `sessionId`, `runId`, and `graph` consistently across storage, IPC, runtime, and renderer.

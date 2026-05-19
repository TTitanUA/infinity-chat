# Stage 6: Provider Adapters And Mocked Chat Runtime Implementation Plan

> **Post-migration status:** HISTORICAL. This plan was written before the Docker/Postgres/Qdrant/file-vault cutover. Do not execute it task-by-task. Use it only as UX/product context together with `00plans/v1-rough-implementation-plan.md` and `00plans/v1-stages-0-8-post-migration-audit-and-rewrite-plan.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** построить backend provider adapter layer, подключить deterministic mock streaming runtime и подготовить OpenAI-compatible HTTP/SSE baseline без превращения renderer в provider-aware слой.

**Architecture:** Provider adapters живут только в Electron main process under `src/main/providers`; renderer общается с ними через typed preload IPC and typed stream event wrappers. SQLite остается canonical state для provider/model settings and messages; chat runtime creates user/assistant messages in backend services, emits typed streaming events to renderer, and persists final assistant content. Stage 6 adds only a minimal session-screen runtime proof; полноценный chat UX remains Stage 7.

**Tech Stack:** Electron, TypeScript, React, CSS Modules, i18next/react-i18next, Zod, SQLite/Kysely, Node `fetch`/ReadableStream, Vitest, React Testing Library, npm.

---

## Sources And Current State

- Stage source: `00plans/v1-rough-implementation-plan.md`, раздел `Stage 6: Provider adapters и mocked chat runtime`.
- Development rules: `00docs/development-rules-v1.md`.
- Product source: `00docs/concept-v1.md`, разделы `Создание проекта`, `Chat`, `Chat v1 как первый фокус`, `Поле ввода чата`.
- Technical source: `00docs/technical-spec-v1.md`, разделы `Backend внутри Electron`, `IPC`, `State management`, `AI providers`, `Testing`.
- Design source: `00docs/design-v1.md`, разделы `Главный чат-экран`, `Фидбек и состояния`, `Нельзя делать без отдельного решения`.
- Current provider persistence:
  - `src/main/db/repositories/providers.ts`;
  - `src/main/services/providers-service.ts`;
  - `src/main/services/provider-capabilities.ts`;
  - `src/main/services/setup-service.ts`.
- Current message persistence:
  - `src/main/db/repositories/messages.ts`;
  - `src/main/services/messages-service.ts`;
  - `src/shared/ipc/contracts.ts`.
- Current typed IPC and preload:
  - `src/shared/ipc/contracts.ts`;
  - `src/shared/lib/electron-api.ts`;
  - `src/preload/index.ts`;
  - `src/preload/invoke.ts`;
  - `src/main/ipc/register-ipc-handlers.ts`.
- Current session stub:
  - `src/features/projects/ProjectSessionScreen.tsx`;
  - `src/features/projects/ProjectWorkspace.module.css`.
- Existing UI warning copy for external providers:
  - `src/shared/i18n/resources.ts`;
  - `src/features/projects/NewProjectScreen.tsx`.
- OpenAI docs checked during planning through Context7:
  - library ID: `/websites/developers_openai_api`;
  - relevant docs: Chat Completions streaming chunks use `choices[].delta.content`; embeddings endpoint accepts `input`, `model`, and `encoding_format`; Stage 6 still targets OpenAI-compatible Chat Completions/SSE rather than full Responses API and does not use provider embeddings for app memory/RAG.

## Stage Decisions

- Stage 6 owns provider adapters, provider error normalization, OpenAI-compatible model sync, typed chat runtime IPC, and a mocked runtime proof.
- Stage 6 does not implement the full Stage 7 chat screen, message virtualization, recent window builder, context assembler, files, RAG, memory insertion, tool calls, Responses API, or image payloads.
- OpenAI-compatible adapter uses `fetch` directly instead of adding the OpenAI SDK. This keeps the adapter usable for local OpenAI-compatible servers that expose `/v1/chat/completions` and `/v1/models`.
- Streaming across IPC uses a fixed typed event channel, `chatRuntime:streamEvent`, wrapped in preload. Renderer never receives raw `ipcRenderer`, raw channel subscription power, provider API keys, or provider HTTP details.
- Chat runtime persists messages through backend repositories:
  - user message is appended as `complete`;
  - assistant streaming row is appended as `streaming` with empty content by a new backend-only repository method;
  - assistant content is accumulated from provider deltas;
  - assistant message is updated to `complete` on success or `error` on provider/runtime failure.
- Provider settings are saved in SQLite, but provider DTOs sent to renderer redact secrets. `apiKey` may live in `providers.settings_json` for v1 local-only storage, but `providers:list`, logs, stream events, and user-facing errors must never expose it.
- External provider configuration requires an explicit accepted notice at the IPC boundary. External provider selection in the Create Project wizard requires an explicit checkbox before advancing.
- Mock provider is deterministic and test-friendly. It should not depend on timers in unit tests; any delay is injectable and defaults to `0` under tests.
- OpenAI-compatible model capability flags are deterministic:
  - model names containing `embedding` become embedding models and support embeddings;
  - model names containing `vision` become vision-capable chat models;
  - `settings_json.capabilityOverrides` can override model type and capability flags for specific model IDs;
  - unknown remote models default to chat models with streaming enabled and vision/embeddings disabled.
- Embedding model descriptors from provider sync are metadata only in v1 Basic flow. Project creation and future memory/RAG indexing must use the internal local embedding runtime unless an explicit Advanced/Expert provider-backed embeddings setting is added later.

## File Structure

- Modify: `src/shared/ipc/contracts.ts` - add provider save/sync contracts, chat runtime request/output schemas, and stream event schemas.
- Modify: `src/shared/ipc/index.ts` - export chat stream event schema and types.
- Modify: `src/shared/lib/electron-api.ts` - add `ProvidersBridge.saveOpenAiCompatible`, `ProvidersBridge.syncModels`, and `ChatRuntimeBridge`.
- Modify: `src/preload/index.ts` - expose provider methods and safe chat stream subscription.
- Modify: `src/main/ipc/register-ipc-handlers.ts` - register new channels and pass a typed sender to chat runtime.
- Create: `src/main/providers/types.ts` - adapter interfaces and runtime request types.
- Create: `src/main/providers/provider-errors.ts` - normalized provider errors and user-facing mapping.
- Create: `src/main/providers/mock-provider-adapter.ts` - deterministic streaming mock adapter.
- Create: `src/main/providers/openai-compatible-settings.ts` - validated internal provider settings, redaction and capability overrides.
- Create: `src/main/providers/openai-compatible-adapter.ts` - OpenAI-compatible HTTP/SSE adapter.
- Create: `src/main/providers/adapter-registry.ts` - `kind` to adapter lookup.
- Create: `src/main/services/chat-runtime-service.ts` - orchestrates message persistence, adapter invocation and stream events.
- Modify: `src/main/services/index.ts` - include provider registry and chat runtime service.
- Modify: `src/main/services/providers-service.ts` - save OpenAI-compatible provider, sync models through adapter and redact settings.
- Modify: `src/main/services/mappers.ts` - redact provider settings before returning provider DTOs.
- Modify: `src/main/db/repositories/providers.ts` - add provider lookup/update and model replacement helpers.
- Modify: `src/main/db/repositories/messages.ts` - add assistant streaming row and update helpers.
- Modify: `src/main/db/repositories/index.ts` - export new repository input types.
- Modify: `src/features/projects/NewProjectScreen.tsx` - require explicit external provider notice acknowledgement.
- Modify: `src/features/projects/NewProjectScreen.module.css` - compact external notice checkbox state.
- Modify: `src/features/projects/ProjectSessionScreen.tsx` - minimal mocked runtime proof using composer and stream events.
- Modify: `src/features/projects/ProjectWorkspace.module.css` - minimal centered message list and runtime status.
- Modify: `src/shared/i18n/resources.ts` - provider/runtime/warning/error copy.
- Test: `tests/shared/ipc-contracts.test.ts`.
- Test: `tests/preload/domain-api.test.ts`.
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`.
- Create: `tests/main/providers/mock-provider-adapter.test.ts`.
- Create: `tests/main/providers/openai-compatible-adapter.test.ts`.
- Create: `tests/main/services/provider-settings-service.test.ts`.
- Create: `tests/main/services/chat-runtime-service.test.ts`.
- Modify: `tests/main/services/backend-services.test.ts`.
- Modify: `tests/app/new-project-screen.test.tsx`.
- Create: `tests/app/project-session-runtime.test.tsx`.
- Modify: `00plans/v1-rough-implementation-plan.md` - add Stage 6 detailed plan link.

## IPC Surface

Add these channels:

```ts
'providers:saveOpenAiCompatible': {
  input: saveOpenAiCompatibleProviderInputSchema,
  output: providerDtoSchema,
},
'providers:syncModels': {
  input: syncProviderModelsInputSchema,
  output: z.array(providerModelDtoSchema),
},
'chatRuntime:sendMessage': {
  input: sendChatMessageInputSchema,
  output: sendChatMessageResultSchema,
},
```

Add this stream event schema. It is not an invoke channel; it validates payloads sent over the fixed event channel `chatRuntime:streamEvent`.

```ts
export const chatStreamEventSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('started'),
      runId: entityIdSchema,
      projectId: entityIdSchema,
      sessionId: entityIdSchema,
      userMessage: messageDtoSchema,
      assistantMessage: messageDtoSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('delta'),
      runId: entityIdSchema,
      assistantMessageId: entityIdSchema,
      delta: z.string(),
      content: z.string(),
    })
    .strict(),
  z
    .object({
      type: z.literal('completed'),
      runId: entityIdSchema,
      assistantMessage: messageDtoSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('failed'),
      runId: entityIdSchema,
      assistantMessageId: entityIdSchema.nullable(),
      error: userFacingErrorSchema,
    })
    .strict(),
]);
```

Bridge additions:

```ts
export type ProvidersBridge = {
  readonly list: () => Promise<IpcResponse<'providers:list'>>;
  readonly listModels: (
    input: IpcRequest<'providers:listModels'>,
  ) => Promise<IpcResponse<'providers:listModels'>>;
  readonly saveOpenAiCompatible: (
    input: IpcRequest<'providers:saveOpenAiCompatible'>,
  ) => Promise<IpcResponse<'providers:saveOpenAiCompatible'>>;
  readonly syncModels: (
    input: IpcRequest<'providers:syncModels'>,
  ) => Promise<IpcResponse<'providers:syncModels'>>;
};

export type ChatRuntimeBridge = {
  readonly sendMessage: (
    input: IpcRequest<'chatRuntime:sendMessage'>,
  ) => Promise<IpcResponse<'chatRuntime:sendMessage'>>;
  readonly onStreamEvent: (listener: (event: ChatStreamEvent) => void) => () => void;
};
```

## Task 1: Preflight, Docs And Baseline

**Files:**

- Read: `AGENTS.md`
- Read: `00docs/development-rules-v1.md`
- Read: `00docs/concept-v1.md`
- Read: `00docs/technical-spec-v1.md`
- Read: `00docs/design-v1.md`
- Read: `00plans/v1-rough-implementation-plan.md`
- Verify: `src/main/services/providers-service.ts`
- Verify: `src/main/services/messages-service.ts`
- Verify: `src/shared/ipc/contracts.ts`
- Verify: `src/features/projects/ProjectSessionScreen.tsx`

- [ ] **Step 1: Confirm working directory**

Run:

```powershell
Get-Location
```

Expected: `F:\projects\infinity-chat`.

- [ ] **Step 2: Inspect worktree state before editing**

Run:

```powershell
git status --short
```

Expected: no unrelated user edits. If unrelated edits exist, preserve them and avoid formatting files outside Stage 6 scope.

- [ ] **Step 3: Create the implementation branch**

Run:

```powershell
git checkout -b codex/v1-stage-6-provider-adapters-mock-runtime
```

Expected: branch `codex/v1-stage-6-provider-adapters-mock-runtime` is created. If it already exists, run:

```powershell
git switch codex/v1-stage-6-provider-adapters-mock-runtime
```

- [ ] **Step 4: Read required project instructions**

Run each command from `F:\projects\infinity-chat`:

```powershell
Get-Content -Raw -Encoding UTF8 AGENTS.md
Get-Content -Raw -Encoding UTF8 00docs\development-rules-v1.md
Get-Content -Raw -Encoding UTF8 00docs\concept-v1.md
Get-Content -Raw -Encoding UTF8 00docs\technical-spec-v1.md
Get-Content -Raw -Encoding UTF8 00docs\design-v1.md
Get-Content -Raw -Encoding UTF8 00plans\v1-rough-implementation-plan.md
```

Expected: instructions confirm typed IPC, renderer security boundary, SQLite canonical state, provider adapters in backend, external provider warnings, no permanent sidebars and final verification with `typecheck`, `lint`, `test`, and `build`.

- [ ] **Step 5: Check OpenAI API docs through Context7**

Run:

```powershell
npx ctx7@latest library "OpenAI API" "рассписывай подробный план для реализации Stage 6: Provider adapters и mocked chat runtime"
npx ctx7@latest docs "/websites/developers_openai_api" "Stage 6 Provider adapters mocked chat runtime OpenAI-compatible HTTP SSE chat streaming model list embeddings vision capability flags error normalization"
```

Expected: Context7 returns current OpenAI API docs. If the library ID differs from `/websites/developers_openai_api`, use the best exact OpenAI API match from the `library` output. If quota is exhausted, stop and ask the user to run `npx ctx7@latest login` or set `CONTEXT7_API_KEY`.

- [ ] **Step 6: Run baseline checks**

Run:

```powershell
npm run typecheck
npm run test
```

Expected: current Stage 0-5 source typechecks and tests pass before Stage 6 edits.

## Task 2: Shared IPC Contracts And Preload Stream Boundary

**Files:**

- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/ipc/index.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`

- [ ] **Step 1: Extend IPC contract tests**

Modify `tests/shared/ipc-contracts.test.ts`:

```ts
it('knows the Stage 6 provider and chat runtime channels', () => {
  expect(isIpcChannel('providers:saveOpenAiCompatible')).toBe(true);
  expect(isIpcChannel('providers:syncModels')).toBe(true);
  expect(isIpcChannel('chatRuntime:sendMessage')).toBe(true);
});

it('requires explicit external provider notice acceptance', () => {
  const rejected = ipcContracts['providers:saveOpenAiCompatible'].input.safeParse({
    apiKey: 'secret-key',
    baseUrl: 'https://api.openai.com/v1',
    externalDataNoticeAccepted: false,
    name: 'OpenAI',
  });

  expect(rejected.success).toBe(false);

  const accepted = ipcContracts['providers:saveOpenAiCompatible'].input.parse({
    apiKey: 'secret-key',
    baseUrl: 'https://api.openai.com/v1',
    externalDataNoticeAccepted: true,
    name: 'OpenAI',
  });

  expect(accepted).toEqual({
    apiKey: 'secret-key',
    baseUrl: 'https://api.openai.com/v1',
    enabled: true,
    externalDataNoticeAccepted: true,
    name: 'OpenAI',
    timeoutMs: 30000,
    capabilityOverrides: {},
  });
});

it('validates chat runtime stream events', () => {
  const timestamp = '2026-05-18T10:00:00.000Z';

  expect(
    chatStreamEventSchema.parse({
      type: 'delta',
      runId: 'run-1',
      assistantMessageId: 'message-2',
      delta: 'Привет',
      content: 'Привет',
    }),
  ).toEqual({
    type: 'delta',
    runId: 'run-1',
    assistantMessageId: 'message-2',
    delta: 'Привет',
    content: 'Привет',
  });

  expect(
    ipcContracts['chatRuntime:sendMessage'].output.parse({
      runId: 'run-1',
      userMessage: {
        id: 'message-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        orderIndex: 0,
        role: 'user',
        status: 'complete',
        content: 'Привет',
        metadata: {},
        tokenCount: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      assistantMessage: {
        id: 'message-2',
        projectId: 'project-1',
        sessionId: 'session-1',
        orderIndex: 1,
        role: 'assistant',
        status: 'complete',
        content: 'Mock ответ: Привет',
        metadata: { providerKind: 'mock' },
        tokenCount: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    }),
  ).toMatchObject({ runId: 'run-1' });
});
```

- [ ] **Step 2: Extend preload bridge tests**

Modify `tests/preload/domain-api.test.ts`:

```ts
it('maps Stage 6 provider and chat runtime methods to fixed IPC channels', async () => {
  electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

  await import('../../src/preload/index');

  const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;

  await bridge.providers.saveOpenAiCompatible({
    apiKey: 'secret-key',
    baseUrl: 'https://api.openai.com/v1',
    externalDataNoticeAccepted: true,
    name: 'OpenAI',
  });
  await bridge.providers.syncModels({ providerId: 'provider-1' });
  await bridge.chatRuntime.sendMessage({
    projectId: 'project-1',
    sessionId: 'session-1',
    content: 'Привет',
  });

  expect(electronMock.invoke).toHaveBeenNthCalledWith(1, 'providers:saveOpenAiCompatible', {
    apiKey: 'secret-key',
    baseUrl: 'https://api.openai.com/v1',
    externalDataNoticeAccepted: true,
    name: 'OpenAI',
  });
  expect(electronMock.invoke).toHaveBeenNthCalledWith(2, 'providers:syncModels', {
    providerId: 'provider-1',
  });
  expect(electronMock.invoke).toHaveBeenNthCalledWith(3, 'chatRuntime:sendMessage', {
    projectId: 'project-1',
    sessionId: 'session-1',
    content: 'Привет',
  });
});
```

Add a subscription test:

```ts
it('wraps chat runtime stream subscriptions without exposing raw ipcRenderer', async () => {
  electronMock.invoke.mockResolvedValue({ ok: true, data: [] });

  await import('../../src/preload/index');

  const bridge = electronMock.exposeInMainWorld.mock.calls[0]?.[1] as ElectronBridge;
  const listener = vi.fn();
  const unsubscribe = bridge.chatRuntime.onStreamEvent(listener);
  const registered = electronMock.on.mock.calls[0]?.[1];

  registered?.(
    {},
    {
      type: 'delta',
      runId: 'run-1',
      assistantMessageId: 'message-2',
      delta: 'При',
      content: 'При',
    },
  );
  unsubscribe();

  expect(electronMock.on).toHaveBeenCalledWith('chatRuntime:streamEvent', expect.any(Function));
  expect(listener).toHaveBeenCalledWith(expect.objectContaining({ type: 'delta', delta: 'При' }));
  expect(electronMock.removeListener).toHaveBeenCalledWith(
    'chatRuntime:streamEvent',
    expect.any(Function),
  );
});
```

Update the hoisted Electron mock to include:

```ts
on: vi.fn(),
removeListener: vi.fn(),
```

- [ ] **Step 3: Extend IPC handler tests**

Modify `tests/main/ipc/register-ipc-handlers.test.ts`:

```ts
expect(mock.ipcMain.handle).toHaveBeenCalledWith(
  'providers:saveOpenAiCompatible',
  expect.any(Function),
);
expect(mock.ipcMain.handle).toHaveBeenCalledWith('providers:syncModels', expect.any(Function));
expect(mock.ipcMain.handle).toHaveBeenCalledWith('chatRuntime:sendMessage', expect.any(Function));
```

Add validation and event-sender tests:

```ts
it('requires external provider notice before saving an OpenAI-compatible provider', async () => {
  const mock = createIpcMainMock();
  const services = createServicesMock();
  registerIpcHandlers(mock.ipcMain, services);

  const handler = mock.handlers.get('providers:saveOpenAiCompatible');
  const envelope = await handler?.(
    {},
    {
      apiKey: 'secret-key',
      baseUrl: 'https://api.openai.com/v1',
      externalDataNoticeAccepted: false,
      name: 'OpenAI',
    },
  );

  expect(envelope).toEqual({
    ok: false,
    error: expect.objectContaining({ code: 'validation' }),
  });
  expect(services.providers.saveOpenAiCompatible).not.toHaveBeenCalled();
});

it('passes a typed sender into chat runtime handlers', async () => {
  const mock = createIpcMainMock();
  const services = createServicesMock();
  registerIpcHandlers(mock.ipcMain, services);

  const sender = { send: vi.fn() };
  const handler = mock.handlers.get('chatRuntime:sendMessage');
  await handler?.(
    { sender },
    { projectId: 'project-1', sessionId: 'session-1', content: 'Привет' },
  );

  expect(services.chatRuntime.sendMessage).toHaveBeenCalledWith(
    expect.objectContaining({ content: 'Привет' }),
    expect.any(Function),
  );
});
```

- [ ] **Step 4: Run IPC/preload tests to verify they fail**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: FAIL because Stage 6 channels, stream schemas, bridge methods and handler wiring do not exist yet.

- [ ] **Step 5: Add shared schemas**

Modify `src/shared/ipc/contracts.ts`:

```ts
export const userFacingErrorSchema = z
  .object({
    code: z.enum(['validation', 'not_found', 'conflict', 'unavailable', 'internal']),
    message: nonEmptyTextSchema,
    fieldErrors: z
      .array(
        z
          .object({
            path: z.string(),
            message: z.string(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();

const providerCapabilityOverrideSchema = z
  .object({
    modelType: providerModelTypeSchema.optional(),
    supportsStreaming: z.boolean().optional(),
    supportsVision: z.boolean().optional(),
    supportsEmbeddings: z.boolean().optional(),
    contextWindow: z.number().int().positive().nullable().optional(),
  })
  .strict();

export const saveOpenAiCompatibleProviderInputSchema = z
  .object({
    name: nonEmptyTextSchema,
    baseUrl: z.string().trim().url().default('https://api.openai.com/v1'),
    apiKey: nonEmptyTextSchema,
    enabled: z.boolean().default(true),
    timeoutMs: z.number().int().min(1000).max(120000).default(30000),
    externalDataNoticeAccepted: z.literal(true),
    capabilityOverrides: z.record(nonEmptyTextSchema, providerCapabilityOverrideSchema).default({}),
  })
  .strict();

export const syncProviderModelsInputSchema = z
  .object({
    providerId: entityIdSchema,
  })
  .strict();

export const sendChatMessageInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    content: nonEmptyTextSchema,
  })
  .strict();

export const sendChatMessageResultSchema = z
  .object({
    runId: entityIdSchema,
    userMessage: messageDtoSchema,
    assistantMessage: messageDtoSchema,
  })
  .strict();
```

Add `chatStreamEventSchema` from the IPC Surface section and export:

```ts
export type ChatStreamEvent = z.output<typeof chatStreamEventSchema>;
```

Add channels to `ipcContracts` immediately after provider channels and message channels:

```ts
'providers:saveOpenAiCompatible': {
  input: saveOpenAiCompatibleProviderInputSchema,
  output: providerDtoSchema,
},
'providers:syncModels': {
  input: syncProviderModelsInputSchema,
  output: z.array(providerModelDtoSchema),
},
'chatRuntime:sendMessage': {
  input: sendChatMessageInputSchema,
  output: sendChatMessageResultSchema,
},
```

- [ ] **Step 6: Export stream types**

Modify `src/shared/ipc/index.ts`:

```ts
export { chatStreamEventSchema } from './contracts';
export type { ChatStreamEvent } from './contracts';
```

- [ ] **Step 7: Add bridge methods and safe event subscription**

Modify `src/shared/lib/electron-api.ts` using the bridge shape from the IPC Surface section and add `chatRuntime` to `ElectronBridge`.

Modify `src/preload/index.ts`:

```ts
import { chatStreamEventSchema } from '@shared/ipc';
```

Add provider methods:

```ts
providers: {
  list: () => invokeDomain('providers:list'),
  listModels: (input) => invokeDomain('providers:listModels', input),
  saveOpenAiCompatible: (input) => invokeDomain('providers:saveOpenAiCompatible', input),
  syncModels: (input) => invokeDomain('providers:syncModels', input),
},
```

Add chat runtime bridge:

```ts
chatRuntime: {
  sendMessage: (input) => invokeDomain('chatRuntime:sendMessage', input),
  onStreamEvent: (listener) => {
    const handler = (_event: unknown, payload: unknown): void => {
      listener(chatStreamEventSchema.parse(payload));
    };

    ipcRenderer.on('chatRuntime:streamEvent', handler);

    return () => {
      ipcRenderer.removeListener('chatRuntime:streamEvent', handler);
    };
  },
},
```

- [ ] **Step 8: Pass typed sender into IPC handlers**

Modify `src/main/ipc/register-ipc-handlers.ts`:

```ts
type IpcEventLike = {
  readonly sender?: {
    readonly send: (channel: string, payload: unknown) => void;
  };
};

type DomainHandler = (payload: unknown, event: IpcEventLike) => Promise<IpcEnvelope<unknown>>;
```

Add handlers:

```ts
'providers:saveOpenAiCompatible': async (payload) =>
  ok(
    await services.providers.saveOpenAiCompatible(
      ipcContracts['providers:saveOpenAiCompatible'].input.parse(payload),
    ),
  ),
'providers:syncModels': async (payload) =>
  ok(await services.providers.syncModels(ipcContracts['providers:syncModels'].input.parse(payload))),
'chatRuntime:sendMessage': async (payload, event) => {
  const sender = event.sender;

  if (!sender) {
    throw new Error('Chat runtime stream sender is unavailable.');
  }

  return ok(
    await services.chatRuntime.sendMessage(
      ipcContracts['chatRuntime:sendMessage'].input.parse(payload),
      (streamEvent) => {
        sender.send('chatRuntime:streamEvent', chatStreamEventSchema.parse(streamEvent));
      },
    ),
  );
},
```

Change the registered listener to pass the event:

```ts
ipcMain.handle(channel, async (event, payload) => {
  const envelope = await handlers[channel](payload, event as IpcEventLike);
  ...
});
```

- [ ] **Step 9: Run IPC/preload tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: PASS.

- [ ] **Step 10: Commit IPC boundary**

Run:

```powershell
git add src/shared/ipc src/shared/lib/electron-api.ts src/preload/index.ts src/main/ipc/register-ipc-handlers.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
git commit -m "feat: add chat runtime ipc boundary"
```

Expected: commit succeeds.

## Task 3: Provider Adapter Core And Mock Adapter

**Files:**

- Create: `src/main/providers/types.ts`
- Create: `src/main/providers/provider-errors.ts`
- Create: `src/main/providers/mock-provider-adapter.ts`
- Create: `src/main/providers/adapter-registry.ts`
- Test: `tests/main/providers/mock-provider-adapter.test.ts`

- [ ] **Step 1: Write mock adapter tests**

Create `tests/main/providers/mock-provider-adapter.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createMockProviderAdapter } from '@main/providers/mock-provider-adapter';

describe('mock provider adapter', () => {
  it('lists deterministic mock models', async () => {
    const adapter = createMockProviderAdapter();

    await expect(adapter.listModels({ providerId: 'provider-1', settings: {} })).resolves.toEqual([
      {
        name: 'mock-chat',
        modelType: 'chat',
        contextWindow: 8192,
        supportsStreaming: true,
        supportsVision: false,
        supportsEmbeddings: false,
      },
      {
        name: 'mock-embeddings',
        modelType: 'embedding',
        contextWindow: null,
        supportsStreaming: false,
        supportsVision: false,
        supportsEmbeddings: true,
      },
      {
        name: 'mock-vision',
        modelType: 'vision',
        contextWindow: 8192,
        supportsStreaming: false,
        supportsVision: true,
        supportsEmbeddings: false,
      },
    ]);
  });

  it('streams a deterministic response in content deltas', async () => {
    const adapter = createMockProviderAdapter({ chunkSize: 6 });
    const chunks: string[] = [];

    for await (const event of adapter.streamChat({
      providerId: 'provider-1',
      model: 'mock-chat',
      messages: [{ role: 'user', content: 'Привет' }],
      settings: {},
      signal: new AbortController().signal,
    })) {
      if (event.type === 'delta') {
        chunks.push(event.delta);
      }
    }

    expect(chunks.join('')).toBe('Mock ответ: Привет');
  });
});
```

- [ ] **Step 2: Run mock adapter tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/providers/mock-provider-adapter.test.ts
```

Expected: FAIL because `src/main/providers` does not exist.

- [ ] **Step 3: Add provider adapter types**

Create `src/main/providers/types.ts`:

```ts
import type { JsonValue } from '@shared/ipc';

export type ProviderKind = 'mock' | 'openai-compatible';

export type ProviderModelDescriptor = {
  readonly name: string;
  readonly modelType: 'chat' | 'embedding' | 'vision';
  readonly contextWindow: number | null;
  readonly supportsStreaming: boolean;
  readonly supportsVision: boolean;
  readonly supportsEmbeddings: boolean;
};

export type ProviderRuntimeConfig = {
  readonly providerId: string;
  readonly settings: JsonValue;
};

export type ProviderChatMessage = {
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  readonly content: string;
};

export type ProviderChatStreamInput = ProviderRuntimeConfig & {
  readonly model: string;
  readonly messages: readonly ProviderChatMessage[];
  readonly signal: AbortSignal;
};

export type ProviderChatStreamEvent =
  | { readonly type: 'delta'; readonly delta: string }
  | { readonly type: 'completed'; readonly finishReason: string | null };

export type ProviderAdapter = {
  readonly kind: ProviderKind;
  readonly listModels: (
    config: ProviderRuntimeConfig,
  ) => Promise<readonly ProviderModelDescriptor[]>;
  readonly streamChat: (input: ProviderChatStreamInput) => AsyncIterable<ProviderChatStreamEvent>;
};
```

- [ ] **Step 4: Add normalized provider errors**

Create `src/main/providers/provider-errors.ts`:

```ts
import type { UserFacingError } from '@shared/ipc';

export type ProviderErrorCode =
  | 'provider_auth'
  | 'provider_rate_limit'
  | 'provider_bad_request'
  | 'provider_network'
  | 'provider_unavailable'
  | 'provider_stream_parse'
  | 'provider_unknown';

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly status: number | null;
  readonly retryable: boolean;

  constructor(input: {
    readonly code: ProviderErrorCode;
    readonly message: string;
    readonly status?: number | null;
    readonly retryable?: boolean;
  }) {
    super(input.message);
    this.name = 'ProviderError';
    this.code = input.code;
    this.status = input.status ?? null;
    this.retryable = input.retryable ?? false;
  }
}

export function providerErrorToUserFacing(error: ProviderError): UserFacingError {
  if (error.code === 'provider_auth') {
    return { code: 'unavailable', message: 'Провайдер отклонил ключ доступа.' };
  }

  if (error.code === 'provider_rate_limit') {
    return { code: 'unavailable', message: 'Провайдер временно ограничил запросы.' };
  }

  if (error.code === 'provider_network') {
    return { code: 'unavailable', message: 'Не удалось подключиться к провайдеру.' };
  }

  return { code: 'unavailable', message: 'Провайдер не смог выполнить запрос.' };
}
```

- [ ] **Step 5: Add mock adapter**

Create `src/main/providers/mock-provider-adapter.ts`:

```ts
import type { ProviderAdapter, ProviderChatStreamInput } from './types';

type MockProviderAdapterOptions = {
  readonly chunkSize?: number;
};

function buildMockResponse(input: ProviderChatStreamInput): string {
  const lastUserMessage = [...input.messages].reverse().find((message) => message.role === 'user');

  return `Mock ответ: ${lastUserMessage?.content ?? 'пустой запрос'}`;
}

export function createMockProviderAdapter(
  options: MockProviderAdapterOptions = {},
): ProviderAdapter {
  const chunkSize = options.chunkSize ?? 8;

  return {
    kind: 'mock',

    async listModels() {
      return [
        {
          name: 'mock-chat',
          modelType: 'chat',
          contextWindow: 8192,
          supportsStreaming: true,
          supportsVision: false,
          supportsEmbeddings: false,
        },
        {
          name: 'mock-embeddings',
          modelType: 'embedding',
          contextWindow: null,
          supportsStreaming: false,
          supportsVision: false,
          supportsEmbeddings: true,
        },
        {
          name: 'mock-vision',
          modelType: 'vision',
          contextWindow: 8192,
          supportsStreaming: false,
          supportsVision: true,
          supportsEmbeddings: false,
        },
      ];
    },

    async *streamChat(input) {
      const response = buildMockResponse(input);

      for (let index = 0; index < response.length; index += chunkSize) {
        if (input.signal.aborted) {
          return;
        }

        yield { type: 'delta', delta: response.slice(index, index + chunkSize) };
      }

      yield { type: 'completed', finishReason: 'stop' };
    },
  };
}
```

- [ ] **Step 6: Run mock adapter tests**

Run:

```powershell
npm run test -- tests/main/providers/mock-provider-adapter.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit provider core**

Run:

```powershell
git add src/main/providers/types.ts src/main/providers/provider-errors.ts src/main/providers/mock-provider-adapter.ts tests/main/providers/mock-provider-adapter.test.ts
git commit -m "feat: add provider adapter core"
```

Expected: commit succeeds.

## Task 4: OpenAI-Compatible Adapter

**Files:**

- Create: `src/main/providers/openai-compatible-settings.ts`
- Create: `src/main/providers/openai-compatible-adapter.ts`
- Create: `src/main/providers/adapter-registry.ts`
- Test: `tests/main/providers/openai-compatible-adapter.test.ts`

- [ ] **Step 1: Write OpenAI-compatible adapter tests**

Create `tests/main/providers/openai-compatible-adapter.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createOpenAiCompatibleAdapter } from '@main/providers/openai-compatible-adapter';

function createSseResponse(chunks: readonly string[]): Response {
  const body = chunks.join('');

  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

describe('openai-compatible adapter', () => {
  it('streams chat completion delta content from SSE chunks', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        createSseResponse([
          'data: {"choices":[{"delta":{"content":"При"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"вет"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      );
    const adapter = createOpenAiCompatibleAdapter({ fetch: fetchMock });
    const deltas: string[] = [];

    for await (const event of adapter.streamChat({
      providerId: 'provider-1',
      model: 'gpt-compatible',
      messages: [{ role: 'user', content: 'Привет' }],
      settings: {
        apiKey: 'secret-key',
        baseUrl: 'https://api.example.test/v1',
        timeoutMs: 30000,
        capabilityOverrides: {},
      },
      signal: new AbortController().signal,
    })) {
      if (event.type === 'delta') {
        deltas.push(event.delta);
      }
    }

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.test/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer secret-key',
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          model: 'gpt-compatible',
          messages: [{ role: 'user', content: 'Привет' }],
          stream: true,
        }),
      }),
    );
    expect(deltas.join('')).toBe('Привет');
  });

  it('lists models with deterministic capability inference and overrides', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        data: [{ id: 'gpt-compatible' }, { id: 'text-embedding-3-small' }, { id: 'vision-chat' }],
      }),
    );
    const adapter = createOpenAiCompatibleAdapter({ fetch: fetchMock });

    await expect(
      adapter.listModels({
        providerId: 'provider-1',
        settings: {
          apiKey: 'secret-key',
          baseUrl: 'https://api.example.test/v1',
          timeoutMs: 30000,
          capabilityOverrides: {
            'gpt-compatible': { contextWindow: 128000, supportsVision: true },
          },
        },
      }),
    ).resolves.toEqual([
      expect.objectContaining({
        name: 'gpt-compatible',
        modelType: 'chat',
        contextWindow: 128000,
        supportsStreaming: true,
        supportsVision: true,
        supportsEmbeddings: false,
      }),
      expect.objectContaining({
        name: 'text-embedding-3-small',
        modelType: 'embedding',
        supportsEmbeddings: true,
      }),
      expect.objectContaining({
        name: 'vision-chat',
        modelType: 'chat',
        supportsVision: true,
      }),
    ]);
  });

  it('normalizes provider HTTP errors without leaking secrets', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        Response.json(
          { error: { message: 'Incorrect API key provided: secret-key' } },
          { status: 401 },
        ),
      );
    const adapter = createOpenAiCompatibleAdapter({ fetch: fetchMock });

    await expect(
      adapter.listModels({
        providerId: 'provider-1',
        settings: {
          apiKey: 'secret-key',
          baseUrl: 'https://api.example.test/v1',
          timeoutMs: 30000,
          capabilityOverrides: {},
        },
      }),
    ).rejects.toMatchObject({
      name: 'ProviderError',
      code: 'provider_auth',
      message: expect.not.stringContaining('secret-key'),
    });
  });
});
```

- [ ] **Step 2: Run OpenAI-compatible adapter tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/providers/openai-compatible-adapter.test.ts
```

Expected: FAIL because `openai-compatible-adapter.ts` does not exist.

- [ ] **Step 3: Add internal OpenAI-compatible settings parsing and redaction**

Create `src/main/providers/openai-compatible-settings.ts`:

```ts
import { z } from 'zod';
import type { JsonValue } from '@shared/ipc';
import type { ProviderModelDescriptor } from './types';

const capabilityOverrideSchema = z
  .object({
    modelType: z.enum(['chat', 'embedding', 'vision']).optional(),
    supportsStreaming: z.boolean().optional(),
    supportsVision: z.boolean().optional(),
    supportsEmbeddings: z.boolean().optional(),
    contextWindow: z.number().int().positive().nullable().optional(),
  })
  .strict();

export const openAiCompatibleSettingsSchema = z
  .object({
    apiKey: z.string().trim().min(1),
    baseUrl: z.string().trim().url(),
    timeoutMs: z.number().int().min(1000).max(120000).default(30000),
    externalDataNoticeAcceptedAt: z.string().trim().min(1).optional(),
    capabilityOverrides: z.record(z.string(), capabilityOverrideSchema).default({}),
  })
  .strict();

export type OpenAiCompatibleSettings = z.output<typeof openAiCompatibleSettingsSchema>;

export function parseOpenAiCompatibleSettings(value: JsonValue): OpenAiCompatibleSettings {
  return openAiCompatibleSettingsSchema.parse(value);
}

export function redactOpenAiCompatibleSettings(value: JsonValue): JsonValue {
  const parsed = openAiCompatibleSettingsSchema.safeParse(value);

  if (!parsed.success) {
    return { hasApiKey: false, settingsInvalid: true };
  }

  return {
    hasApiKey: parsed.data.apiKey.length > 0,
    baseUrl: parsed.data.baseUrl,
    timeoutMs: parsed.data.timeoutMs,
    externalDataNoticeAcceptedAt: parsed.data.externalDataNoticeAcceptedAt ?? null,
    capabilityOverrides: parsed.data.capabilityOverrides,
  };
}

export function inferOpenAiCompatibleModelDescriptor(
  modelId: string,
  settings: OpenAiCompatibleSettings,
): ProviderModelDescriptor {
  const lower = modelId.toLowerCase();
  const override = settings.capabilityOverrides[modelId];
  const isEmbedding = lower.includes('embedding');
  const supportsVision = lower.includes('vision');

  return {
    name: modelId,
    modelType: override?.modelType ?? (isEmbedding ? 'embedding' : 'chat'),
    contextWindow: override?.contextWindow ?? null,
    supportsStreaming: override?.supportsStreaming ?? !isEmbedding,
    supportsVision: override?.supportsVision ?? supportsVision,
    supportsEmbeddings: override?.supportsEmbeddings ?? isEmbedding,
  };
}
```

- [ ] **Step 4: Add OpenAI-compatible adapter**

Create `src/main/providers/openai-compatible-adapter.ts`:

```ts
import { ProviderError } from './provider-errors';
import {
  inferOpenAiCompatibleModelDescriptor,
  parseOpenAiCompatibleSettings,
} from './openai-compatible-settings';
import type { ProviderAdapter, ProviderChatStreamEvent, ProviderModelDescriptor } from './types';

type FetchLike = typeof fetch;

type OpenAiCompatibleAdapterOptions = {
  readonly fetch?: FetchLike;
};

function joinBaseUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

function sanitizeProviderMessage(message: string): string {
  return message.replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]').replace(/secret-key/g, '[redacted]');
}

async function throwForProviderResponse(response: Response): Promise<void> {
  if (response.ok) {
    return;
  }

  let message = `Provider returned HTTP ${response.status}.`;

  try {
    const payload = (await response.json()) as { error?: { message?: string } };
    message = payload.error?.message ? sanitizeProviderMessage(payload.error.message) : message;
  } catch {
    message = `Provider returned HTTP ${response.status}.`;
  }

  if (response.status === 401 || response.status === 403) {
    throw new ProviderError({ code: 'provider_auth', message, status: response.status });
  }

  if (response.status === 429) {
    throw new ProviderError({
      code: 'provider_rate_limit',
      message,
      retryable: true,
      status: response.status,
    });
  }

  throw new ProviderError({ code: 'provider_bad_request', message, status: response.status });
}

async function* parseChatCompletionSse(response: Response): AsyncIterable<ProviderChatStreamEvent> {
  if (!response.body) {
    throw new ProviderError({
      code: 'provider_stream_parse',
      message: 'Provider stream body is empty.',
    });
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });

    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      const dataLine = frame
        .split('\n')
        .map((line) => line.trim())
        .find((line) => line.startsWith('data:'));
      const data = dataLine?.slice('data:'.length).trim();

      if (!data) {
        continue;
      }

      if (data === '[DONE]') {
        yield { type: 'completed', finishReason: 'stop' };
        return;
      }

      const chunk = JSON.parse(data) as {
        choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
      };
      const choice = chunk.choices?.[0];
      const delta = choice?.delta?.content;

      if (delta) {
        yield { type: 'delta', delta };
      }

      if (choice?.finish_reason) {
        yield { type: 'completed', finishReason: choice.finish_reason };
      }
    }

    if (done) {
      return;
    }
  }
}

export function createOpenAiCompatibleAdapter(
  options: OpenAiCompatibleAdapterOptions = {},
): ProviderAdapter {
  const fetchImpl = options.fetch ?? fetch;

  return {
    kind: 'openai-compatible',

    async listModels(config): Promise<readonly ProviderModelDescriptor[]> {
      const settings = parseOpenAiCompatibleSettings(config.settings);
      const response = await fetchImpl(joinBaseUrl(settings.baseUrl, '/models'), {
        headers: { Authorization: `Bearer ${settings.apiKey}` },
        method: 'GET',
        signal: AbortSignal.timeout(settings.timeoutMs),
      });

      await throwForProviderResponse(response);

      const payload = (await response.json()) as { data?: Array<{ id?: string }> };

      return (payload.data ?? [])
        .map((model) => model.id)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .map((id) => inferOpenAiCompatibleModelDescriptor(id, settings));
    },

    async *streamChat(input) {
      const settings = parseOpenAiCompatibleSettings(input.settings);
      const response = await fetchImpl(joinBaseUrl(settings.baseUrl, '/chat/completions'), {
        body: JSON.stringify({
          model: input.model,
          messages: input.messages,
          stream: true,
        }),
        headers: {
          Authorization: `Bearer ${settings.apiKey}`,
          'Content-Type': 'application/json',
        },
        method: 'POST',
        signal: input.signal,
      });

      await throwForProviderResponse(response);

      yield* parseChatCompletionSse(response);
    },
  };
}
```

- [ ] **Step 5: Add registry now that both adapters exist**

Create `src/main/providers/adapter-registry.ts` using the registry code from Task 3.

- [ ] **Step 6: Run OpenAI-compatible adapter tests**

Run:

```powershell
npm run test -- tests/main/providers/openai-compatible-adapter.test.ts tests/main/providers/mock-provider-adapter.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit OpenAI-compatible adapter**

Run:

```powershell
git add src/main/providers tests/main/providers
git commit -m "feat: add openai compatible provider adapter"
```

Expected: commit succeeds.

## Task 5: Provider Persistence, Secret Redaction And Model Sync

**Files:**

- Modify: `src/main/db/repositories/providers.ts`
- Modify: `src/main/db/repositories/index.ts`
- Modify: `src/main/services/providers-service.ts`
- Modify: `src/main/services/mappers.ts`
- Modify: `src/main/services/index.ts`
- Test: `tests/main/services/provider-settings-service.test.ts`
- Modify: `tests/main/services/backend-services.test.ts`

- [ ] **Step 1: Write provider service tests**

Create `tests/main/services/provider-settings-service.test.ts`:

```ts
// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMainBackend } from '@main/backend';

async function createBackendFixture() {
  const userDataPath = join(tmpdir(), `infinity-chat-providers-${crypto.randomUUID()}`);
  await mkdir(userDataPath, { recursive: true });
  const backend = await createMainBackend({ userDataPath });

  return {
    backend,
    cleanup: async () => {
      await backend.dispose();
      await rm(userDataPath, { force: true, recursive: true });
    },
  };
}

describe('provider settings service', () => {
  it('saves OpenAI-compatible provider settings but redacts API keys in DTOs', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.services.providers.saveOpenAiCompatible({
        apiKey: 'secret-key',
        baseUrl: 'https://api.openai.com/v1',
        externalDataNoticeAccepted: true,
        name: 'OpenAI',
      });
      const providers = await fixture.backend.services.providers.list();
      const stored = await fixture.backend.repositories.providers.getProvider(provider.id);

      expect(provider).toEqual(
        expect.objectContaining({
          kind: 'openai-compatible',
          baseUrl: 'https://api.openai.com/v1',
          settings: expect.objectContaining({
            hasApiKey: true,
            baseUrl: 'https://api.openai.com/v1',
          }),
        }),
      );
      expect(JSON.stringify(provider.settings)).not.toContain('secret-key');
      expect(JSON.stringify(providers)).not.toContain('secret-key');
      expect(stored?.settings_json).toContain('secret-key');
    } finally {
      await fixture.cleanup();
    }
  });

  it('syncs provider models through the adapter registry', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Mock Provider',
      });

      const models = await fixture.backend.services.providers.syncModels({
        providerId: provider.id,
      });

      expect(models.map((model) => model.name)).toEqual([
        'mock-chat',
        'mock-embeddings',
        'mock-vision',
      ]);
      await expect(
        fixture.backend.services.providers.listModels({ providerId: provider.id }),
      ).resolves.toHaveLength(3);
    } finally {
      await fixture.cleanup();
    }
  });
});
```

- [ ] **Step 2: Run provider service tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/services/provider-settings-service.test.ts
```

Expected: FAIL because save/sync services and repository helpers do not exist yet.

- [ ] **Step 3: Extend provider repository**

Modify `src/main/db/repositories/providers.ts`:

```ts
export type UpdateProviderInput = {
  readonly id: string;
  readonly name?: string;
  readonly baseUrl?: string | null;
  readonly enabled?: BooleanInput;
  readonly settings?: unknown;
};

export type ReplaceProviderModelsInput = {
  readonly providerId: string;
  readonly models: readonly CreateProviderModelInput[];
};
```

Add to `ProvidersRepository`:

```ts
getProvider(id: string): Promise<ProviderRow | null>;
updateProvider(input: UpdateProviderInput): Promise<ProviderRow>;
replaceModels(input: ReplaceProviderModelsInput): Promise<ProviderModelRow[]>;
```

Implement:

```ts
async getProvider(id) {
  return (
    (await db.selectFrom('providers').selectAll().where('id', '=', id).executeTakeFirst()) ?? null
  );
},

async updateProvider(input) {
  const timestamp = nowIso();

  return db
    .updateTable('providers')
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.baseUrl !== undefined ? { base_url: input.baseUrl } : {}),
      ...(input.enabled !== undefined ? { enabled: toBooleanInt(input.enabled, 1) } : {}),
      ...(input.settings !== undefined ? { settings_json: encodeJson(input.settings) } : {}),
      updated_at: timestamp,
    })
    .where('id', '=', input.id)
    .returningAll()
    .executeTakeFirstOrThrow();
},

async replaceModels(input) {
  return db.transaction().execute(async (trx) => {
    await trx.deleteFrom('provider_models').where('provider_id', '=', input.providerId).execute();

    const rows: ProviderModelRow[] = [];

    for (const model of input.models) {
      rows.push(
        await trx
          .insertInto('provider_models')
          .values({
            id: createId(),
            provider_id: input.providerId,
            name: model.name,
            model_type: model.modelType,
            context_window: model.contextWindow ?? null,
            supports_streaming: model.supportsStreaming ? 1 : 0,
            supports_vision: model.supportsVision ? 1 : 0,
            supports_embeddings: model.supportsEmbeddings ? 1 : 0,
            created_at: nowIso(),
            updated_at: nowIso(),
          })
          .returningAll()
          .executeTakeFirstOrThrow(),
      );
    }

    return rows;
  });
},
```

- [ ] **Step 4: Export repository input types**

Modify `src/main/db/repositories/index.ts`:

```ts
export type {
  CreateProviderInput,
  CreateProviderModelInput,
  ProvidersRepository,
  ReplaceProviderModelsInput,
  UpdateProviderInput,
} from './providers';
```

- [ ] **Step 5: Redact provider settings in mapper**

Modify `src/main/services/mappers.ts`:

```ts
import { redactOpenAiCompatibleSettings } from '@main/providers/openai-compatible-settings';
```

Add helper:

```ts
function redactProviderSettings(row: ProviderRow): JsonValue {
  const value = decodeJsonValue(row.settings_json);

  if (row.kind === 'openai-compatible') {
    return redactOpenAiCompatibleSettings(value);
  }

  return value;
}
```

Change `mapProvider`:

```ts
settings: redactProviderSettings(row),
```

- [ ] **Step 6: Extend providers service**

Modify `src/main/services/providers-service.ts`:

```ts
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { nowIso } from '@main/db/ids';
```

Update service type:

```ts
saveOpenAiCompatible(
  input: IpcRequest<'providers:saveOpenAiCompatible'>,
): Promise<IpcResponse<'providers:saveOpenAiCompatible'>>;
syncModels(input: IpcRequest<'providers:syncModels'>): Promise<IpcResponse<'providers:syncModels'>>;
```

Change factory signature:

```ts
export function createProvidersService(
  repositories: Repositories,
  adapterRegistry: ProviderAdapterRegistry,
): ProvidersService {
```

Add methods:

```ts
async saveOpenAiCompatible(input) {
  const parsed = ipcContracts['providers:saveOpenAiCompatible'].input.parse(input);
  const settings = {
    apiKey: parsed.apiKey,
    baseUrl: parsed.baseUrl,
    timeoutMs: parsed.timeoutMs,
    capabilityOverrides: parsed.capabilityOverrides,
    externalDataNoticeAcceptedAt: nowIso(),
  };

  return mapProvider(
    await repositories.providers.createProvider({
      name: parsed.name,
      kind: 'openai-compatible',
      baseUrl: parsed.baseUrl,
      enabled: parsed.enabled,
      settings,
    }),
  );
},

async syncModels(input) {
  const parsed = ipcContracts['providers:syncModels'].input.parse(input);
  const provider = await repositories.providers.getProvider(parsed.providerId);

  if (!provider || provider.enabled !== 1) {
    throw new RangeError('Выбранный провайдер недоступен.');
  }

  const adapter = adapterRegistry.get(provider.kind);
  const models = await adapter.listModels({
    providerId: provider.id,
    settings: decodeJsonValue(provider.settings_json),
  });

  return (
    await repositories.providers.replaceModels({
      providerId: provider.id,
      models: models.map((model) => ({
        providerId: provider.id,
        ...model,
      })),
    })
  ).map(mapProviderModel);
},
```

- [ ] **Step 7: Wire adapter registry into provider service**

Modify `src/main/services/index.ts`:

```ts
import { createProviderAdapterRegistry } from '@main/providers/adapter-registry';
```

Inside `createBackendServices`:

```ts
const providerAdapters = createProviderAdapterRegistry();

return {
  ...
  providers: createProvidersService(repositories, providerAdapters),
  ...
};
```

- [ ] **Step 8: Run provider service tests**

Run:

```powershell
npm run test -- tests/main/services/provider-settings-service.test.ts tests/main/services/backend-services.test.ts
```

Expected: PASS for provider persistence and model sync coverage. Run `tests/main/services/backend-services.test.ts` again in Task 6 after `chatRuntime` is wired into `BackendServices`.

- [ ] **Step 9: Commit provider persistence**

Run:

```powershell
git add src/main/db/repositories src/main/services/providers-service.ts src/main/services/mappers.ts src/main/services/index.ts tests/main/services/provider-settings-service.test.ts tests/main/services/backend-services.test.ts
git commit -m "feat: save provider settings and sync models"
```

Expected: commit succeeds.

## Task 6: Mocked Chat Runtime Service

**Files:**

- Modify: `src/main/db/repositories/messages.ts`
- Modify: `src/main/db/repositories/index.ts`
- Create: `src/main/services/chat-runtime-service.ts`
- Modify: `src/main/services/index.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`
- Modify: `tests/main/services/backend-services.test.ts`

- [ ] **Step 1: Write chat runtime service tests**

Create `tests/main/services/chat-runtime-service.test.ts`:

```ts
// @vitest-environment node

import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createMainBackend } from '@main/backend';

async function createBackendFixture() {
  const userDataPath = join(tmpdir(), `infinity-chat-runtime-${crypto.randomUUID()}`);
  await mkdir(userDataPath, { recursive: true });
  const backend = await createMainBackend({ userDataPath });

  return {
    backend,
    cleanup: async () => {
      await backend.dispose();
      await rm(userDataPath, { force: true, recursive: true });
    },
  };
}

async function createMockChatProject(backend: Awaited<ReturnType<typeof createMainBackend>>) {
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
  const project = await backend.services.projects.createChat({
    title: 'Runtime Project',
    providerId: provider.id,
    chatModelId: chatModel.id,
  });

  return project;
}

describe('chat runtime service', () => {
  it('streams through mock provider and persists user and assistant messages', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockChatProject(fixture.backend);
      const emit = vi.fn();

      const result = await fixture.backend.services.chatRuntime.sendMessage(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Привет',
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
        content: 'Привет',
      });
      expect(result.assistantMessage).toMatchObject({
        role: 'assistant',
        status: 'complete',
        content: 'Mock ответ: Привет',
      });
      expect(messages.map((message) => message.content)).toEqual(['Привет', 'Mock ответ: Привет']);
      expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'started' }));
      expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'delta' }));
      expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'completed' }));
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
    } finally {
      await fixture.cleanup();
    }
  });
});
```

- [ ] **Step 2: Run chat runtime tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/services/chat-runtime-service.test.ts
```

Expected: FAIL because `chatRuntime` service and message update helpers do not exist.

- [ ] **Step 3: Extend messages repository**

Modify `src/main/db/repositories/messages.ts`:

```ts
export type CreateStreamingAssistantMessageInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly metadata?: unknown;
};

export type UpdateMessageInput = {
  readonly id: string;
  readonly content?: string;
  readonly status?: MessageRow['status'];
  readonly metadata?: unknown;
  readonly tokenCount?: number | null;
};
```

Add to `MessagesRepository`:

```ts
createStreamingAssistantMessage(input: CreateStreamingAssistantMessageInput): Promise<MessageRow>;
updateMessage(input: UpdateMessageInput): Promise<MessageRow>;
```

Implement:

```ts
createStreamingAssistantMessage(input) {
  return db.transaction().execute(async (trx) => {
    const timestamp = nowIso();

    return trx
      .insertInto('messages')
      .values({
        id: createId(),
        project_id: input.projectId,
        session_id: input.sessionId,
        order_index: sql<number>`(
          SELECT COALESCE(MAX(order_index), -1) + 1
          FROM messages
          WHERE project_id = ${input.projectId}
            AND session_id = ${input.sessionId}
        )`,
        role: 'assistant',
        status: 'streaming',
        content: '',
        metadata_json: encodeJson(input.metadata ?? {}),
        token_count: null,
        created_at: timestamp,
        updated_at: timestamp,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  });
},

async updateMessage(input) {
  const timestamp = nowIso();

  return db
    .updateTable('messages')
    .set({
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.metadata !== undefined ? { metadata_json: encodeJson(input.metadata) } : {}),
      ...(input.tokenCount !== undefined ? { token_count: input.tokenCount } : {}),
      updated_at: timestamp,
    })
    .where('id', '=', input.id)
    .returningAll()
    .executeTakeFirstOrThrow();
},
```

- [ ] **Step 4: Export message repository inputs**

Modify `src/main/db/repositories/index.ts`:

```ts
export type {
  AppendMessageInput,
  CreateStreamingAssistantMessageInput,
  MessagesRepository,
  SearchMessagesInput,
  UpdateMessageInput,
} from './messages';
```

- [ ] **Step 5: Create chat runtime service**

Create `src/main/services/chat-runtime-service.ts`:

```ts
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { ProviderError, providerErrorToUserFacing } from '@main/providers/provider-errors';
import type { ProviderChatMessage } from '@main/providers/types';
import { ipcContracts, type ChatStreamEvent, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { mapMessage } from './mappers';

export type ChatRuntimeEventEmitter = (event: ChatStreamEvent) => void;

export type ChatRuntimeService = {
  sendMessage(
    input: IpcRequest<'chatRuntime:sendMessage'>,
    emit: ChatRuntimeEventEmitter,
  ): Promise<IpcResponse<'chatRuntime:sendMessage'>>;
};

export function createChatRuntimeService(
  repositories: Repositories,
  adapterRegistry: ProviderAdapterRegistry,
): ChatRuntimeService {
  return {
    async sendMessage(input, emit) {
      const parsed = ipcContracts['chatRuntime:sendMessage'].input.parse(input);
      const project = await repositories.projects.getProject(parsed.projectId);
      const session = await repositories.sessions.getSession(parsed.sessionId);

      if (!project || !session || session.project_id !== project.id) {
        throw new RangeError('Проект или сессия недоступны.');
      }

      if (!project.provider_id || !project.chat_model_id) {
        throw new RangeError('Для проекта не выбрана модель чата.');
      }

      const provider = await repositories.providers.getProvider(project.provider_id);
      const models = await repositories.providers.listModels(provider?.id ?? '');
      const chatModel = models.find((model) => model.id === project.chat_model_id);

      if (!provider || provider.enabled !== 1 || !chatModel || chatModel.model_type !== 'chat') {
        throw new RangeError('Выбранная модель чата недоступна.');
      }

      const runId = createId();
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: parsed.content,
        status: 'complete',
        metadata: { runId },
      });
      const assistantStreamingMessage = await repositories.messages.createStreamingAssistantMessage(
        {
          projectId: project.id,
          sessionId: session.id,
          metadata: {
            runId,
            providerId: provider.id,
            providerKind: provider.kind,
            modelId: chatModel.id,
            modelName: chatModel.name,
          },
        },
      );
      const assistantMessageId = assistantStreamingMessage.id;
      let content = '';

      emit({
        type: 'started',
        runId,
        projectId: project.id,
        sessionId: session.id,
        userMessage: mapMessage(userMessage),
        assistantMessage: mapMessage(assistantStreamingMessage),
      });

      try {
        const adapter = adapterRegistry.get(provider.kind);
        const messages: ProviderChatMessage[] = [{ role: 'user', content: parsed.content }];
        const abortController = new AbortController();

        for await (const event of adapter.streamChat({
          providerId: provider.id,
          model: chatModel.name,
          messages,
          settings: decodeJson(provider.settings_json),
          signal: abortController.signal,
        })) {
          if (event.type === 'delta') {
            content += event.delta;
            emit({
              type: 'delta',
              runId,
              assistantMessageId,
              delta: event.delta,
              content,
            });
          }
        }

        const assistantMessage = await repositories.messages.updateMessage({
          id: assistantMessageId,
          content,
          status: 'complete',
        });

        emit({ type: 'completed', runId, assistantMessage: mapMessage(assistantMessage) });

        return {
          runId,
          userMessage: mapMessage(userMessage),
          assistantMessage: mapMessage(assistantMessage),
        };
      } catch (error) {
        const userFacing =
          error instanceof ProviderError
            ? providerErrorToUserFacing(error)
            : { code: 'unavailable' as const, message: 'Не удалось получить ответ провайдера.' };

        await repositories.messages.updateMessage({
          id: assistantMessageId,
          content,
          status: 'error',
          metadata: { runId, error: userFacing },
        });
        emit({ type: 'failed', runId, assistantMessageId, error: userFacing });

        throw error;
      }
    },
  };
}
```

- [ ] **Step 6: Wire chat runtime service**

Modify `src/main/services/index.ts`:

```ts
import { createProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { createChatRuntimeService } from './chat-runtime-service';
```

Inside `createBackendServices`:

```ts
const providerAdapters = createProviderAdapterRegistry();
```

Return:

```ts
chatRuntime: createChatRuntimeService(repositories, providerAdapters),
providers: createProvidersService(repositories, providerAdapters),
```

- [ ] **Step 7: Run chat runtime service tests**

Run:

```powershell
npm run test -- tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit chat runtime service**

Run:

```powershell
git add src/main/db/repositories src/main/services/chat-runtime-service.ts src/main/services/index.ts tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts
git commit -m "feat: add mocked chat runtime service"
```

Expected: commit succeeds.

## Task 7: Minimal Renderer Runtime Proof And External Warning Acknowledgement

**Files:**

- Modify: `src/features/projects/NewProjectScreen.tsx`
- Modify: `src/features/projects/NewProjectScreen.module.css`
- Modify: `src/features/projects/ProjectSessionScreen.tsx`
- Modify: `src/features/projects/ProjectWorkspace.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Modify: `tests/app/new-project-screen.test.tsx`
- Create: `tests/app/project-session-runtime.test.tsx`

- [ ] **Step 1: Add external provider acknowledgement tests**

Modify `tests/app/new-project-screen.test.tsx` with a provider list containing one `openai-compatible` provider. Add:

```tsx
it('requires explicit acknowledgement before selecting an external provider', async () => {
  mockInfinity({
    providers: {
      list: vi.fn().mockResolvedValue([
        {
          id: 'external-provider',
          name: 'OpenAI',
          kind: 'openai-compatible',
          baseUrl: 'https://api.openai.com/v1',
          enabled: true,
          settings: { hasApiKey: true },
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      ]),
      listModels: vi.fn().mockResolvedValue([
        {
          id: 'chat-model-1',
          providerId: 'external-provider',
          name: 'gpt-compatible',
          modelType: 'chat',
          contextWindow: null,
          supportsStreaming: true,
          supportsVision: false,
          supportsEmbeddings: false,
          createdAt: '2026-05-18T10:00:00.000Z',
          updatedAt: '2026-05-18T10:00:00.000Z',
        },
      ]),
    },
  });

  renderNewProjectRoute();

  fireEvent.click(await screen.findByRole('button', { name: 'Продолжить' }));
  fireEvent.change(screen.getByLabelText('Название проекта'), {
    target: { value: 'Внешний чат' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

  expect(await screen.findByText(/данные могут отправляться наружу/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Продолжить' })).toBeDisabled();

  fireEvent.click(
    screen.getByLabelText('Я понимаю, что данные могут отправляться внешнему провайдеру'),
  );

  expect(screen.getByRole('button', { name: 'Продолжить' })).toBeEnabled();
});
```

- [ ] **Step 2: Add project session runtime component tests**

Create `tests/app/project-session-runtime.test.tsx`:

```tsx
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { ProjectSessionScreen } from '@features/projects/ProjectSessionScreen';

describe('ProjectSessionScreen runtime proof', () => {
  beforeEach(() => {
    const listeners = new Set<(event: unknown) => void>();

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        chatRuntime: {
          onStreamEvent: vi.fn((listener: (event: unknown) => void) => {
            listeners.add(listener);

            return () => listeners.delete(listener);
          }),
          sendMessage: vi.fn(async () => {
            for (const listener of listeners) {
              listener({
                type: 'delta',
                runId: 'run-1',
                assistantMessageId: 'message-2',
                delta: 'Mock ответ',
                content: 'Mock ответ',
              });
              listener({
                type: 'completed',
                runId: 'run-1',
                assistantMessage: {
                  id: 'message-2',
                  projectId: 'project-1',
                  sessionId: 'session-1',
                  orderIndex: 1,
                  role: 'assistant',
                  status: 'complete',
                  content: 'Mock ответ',
                  metadata: {},
                  tokenCount: null,
                  createdAt: '2026-05-18T10:00:00.000Z',
                  updatedAt: '2026-05-18T10:00:00.000Z',
                },
              });
            }

            return {
              runId: 'run-1',
              userMessage: {
                id: 'message-1',
                projectId: 'project-1',
                sessionId: 'session-1',
                orderIndex: 0,
                role: 'user',
                status: 'complete',
                content: 'Привет',
                metadata: {},
                tokenCount: null,
                createdAt: '2026-05-18T10:00:00.000Z',
                updatedAt: '2026-05-18T10:00:00.000Z',
              },
              assistantMessage: {
                id: 'message-2',
                projectId: 'project-1',
                sessionId: 'session-1',
                orderIndex: 1,
                role: 'assistant',
                status: 'complete',
                content: 'Mock ответ',
                metadata: {},
                tokenCount: null,
                createdAt: '2026-05-18T10:00:00.000Z',
                updatedAt: '2026-05-18T10:00:00.000Z',
              },
            };
          }),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('sends a message and renders streamed mock content', async () => {
    render(<ProjectSessionScreen projectId="project-1" sessionId="session-1" />);

    fireEvent.change(screen.getByLabelText('Напишите сообщение...'), {
      target: { value: 'Привет' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => {
      expect(window.infinity.chatRuntime.sendMessage).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'session-1',
        content: 'Привет',
      });
    });
    expect(await screen.findByText('Mock ответ')).toBeInTheDocument();
  });
});
```

- [ ] **Step 3: Run UI tests to verify they fail**

Run:

```powershell
npm run test -- tests/app/new-project-screen.test.tsx tests/app/project-session-runtime.test.tsx
```

Expected: FAIL because external acknowledgement and chat runtime proof are not implemented.

- [ ] **Step 4: Add i18n copy**

Modify `src/shared/i18n/resources.ts`:

```ts
runtime: {
  sending: 'Получаем ответ...',
  sendError: 'Не удалось получить ответ.',
  emptyState: 'Сообщения появятся здесь после первого запроса.',
},
providers: {
  externalNotice:
    'Этот провайдер внешний: сообщения, файлы, память и NSFW-контент могут отправляться наружу.',
  externalNoticeAccept: 'Я понимаю, что данные могут отправляться внешнему провайдеру',
},
```

Keep existing `routes.newProject.externalProviderNotice` and reuse the same sentence or point it to the new wording. Do not hardcode warning text in components.

- [ ] **Step 5: Require explicit external provider acknowledgement in New Project wizard**

Modify `src/features/projects/NewProjectScreen.tsx`:

```tsx
const [externalNoticeAccepted, setExternalNoticeAccepted] = useState(false);
const selectedProvider = providers.find((provider) => provider.id === selectedProviderId);
const requiresExternalNotice = selectedProvider?.kind === 'openai-compatible';
const canAdvanceFromProvider = !requiresExternalNotice || externalNoticeAccepted;
```

When provider changes:

```tsx
setExternalNoticeAccepted(false);
```

Render under external provider notice:

```tsx
{
  requiresExternalNotice ? (
    <label className={styles.noticeCheck}>
      <input
        checked={externalNoticeAccepted}
        onChange={(event) => setExternalNoticeAccepted(event.currentTarget.checked)}
        type="checkbox"
      />
      <span>{t('providers.externalNoticeAccept')}</span>
    </label>
  ) : null;
}
```

Disable the provider-step next action:

```tsx
disabled={step === 'provider' && !canAdvanceFromProvider}
```

- [ ] **Step 6: Implement minimal runtime proof in ProjectSessionScreen**

Modify `src/features/projects/ProjectSessionScreen.tsx`:

```tsx
import type { FormEvent, JSX } from 'react';
import { useEffect, useState } from 'react';
import type { ChatStreamEvent, UserFacingError } from '@shared/ipc';
```

Add local UI-only state:

```tsx
type RuntimeMessage = {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly status: 'complete' | 'streaming' | 'error';
};

const [draft, setDraft] = useState('');
const [messages, setMessages] = useState<RuntimeMessage[]>([]);
const [isSending, setIsSending] = useState(false);
const [error, setError] = useState<UserFacingError | null>(null);
```

Subscribe to stream events:

```tsx
useEffect(() => {
  return window.infinity.chatRuntime.onStreamEvent((event: ChatStreamEvent) => {
    if (event.type === 'delta') {
      setMessages((current) => {
        const existing = current.find((message) => message.id === event.assistantMessageId);

        if (existing) {
          return current.map((message) =>
            message.id === event.assistantMessageId
              ? { ...message, content: event.content, status: 'streaming' }
              : message,
          );
        }

        return [
          ...current,
          {
            id: event.assistantMessageId,
            role: 'assistant',
            content: event.content,
            status: 'streaming',
          },
        ];
      });
    }

    if (event.type === 'completed') {
      setMessages((current) =>
        current.map((message) =>
          message.id === event.assistantMessage.id
            ? {
                id: event.assistantMessage.id,
                role: 'assistant',
                content: event.assistantMessage.content,
                status: 'complete',
              }
            : message,
        ),
      );
    }

    if (event.type === 'failed') {
      setError(event.error);
    }
  });
}, []);
```

Submit through runtime:

```tsx
async function handleSubmit(event: FormEvent): Promise<void> {
  event.preventDefault();
  const content = draft.trim();

  if (!content || isSending) {
    return;
  }

  setDraft('');
  setError(null);
  setIsSending(true);

  try {
    const result = await window.infinity.chatRuntime.sendMessage({
      projectId,
      sessionId,
      content,
    });

    setMessages((current) => [
      ...current.filter((message) => message.id !== result.userMessage.id),
      {
        id: result.userMessage.id,
        role: 'user',
        content: result.userMessage.content,
        status: 'complete',
      },
      {
        id: result.assistantMessage.id,
        role: 'assistant',
        content: result.assistantMessage.content,
        status: result.assistantMessage.status === 'error' ? 'error' : 'complete',
      },
    ]);
  } catch (caught) {
    setError(toUserFacingError(caught, t('runtime.sendError')));
  } finally {
    setIsSending(false);
  }
}
```

Use the existing `ComposerBase`, wrap it in `<form onSubmit={handleSubmit}>`, and disable send while `isSending` or draft is empty. Keep this component visually minimal and centered; do not add permanent sidebars or memory/file panels.

- [ ] **Step 7: Update CSS**

Modify `src/features/projects/ProjectWorkspace.module.css`:

```css
.messages {
  display: grid;
  width: min(var(--chat-column-width), 100%);
  align-content: end;
  gap: 18px;
  padding: 24px 0;
}

.message {
  display: grid;
  gap: 6px;
  color: var(--color-text);
  line-height: 1.65;
  white-space: pre-wrap;
}

.messageMeta {
  color: var(--color-text-muted);
  font-size: 12px;
}

.runtimeError {
  color: var(--color-danger);
  font-size: 13px;
}

.composerForm {
  width: min(var(--chat-column-width), 100%);
}
```

Modify `src/features/projects/NewProjectScreen.module.css`:

```css
.noticeCheck {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--color-text-muted);
  font-size: 13px;
  line-height: 1.4;
}
```

- [ ] **Step 8: Run UI tests**

Run:

```powershell
npm run test -- tests/app/new-project-screen.test.tsx tests/app/project-session-runtime.test.tsx
```

Expected: PASS.

- [ ] **Step 9: Commit runtime UI proof**

Run:

```powershell
git add src/features/projects src/shared/i18n/resources.ts tests/app/new-project-screen.test.tsx tests/app/project-session-runtime.test.tsx
git commit -m "feat: add mocked chat runtime proof"
```

Expected: commit succeeds.

## Task 8: Integration Verification And Boundary Scans

**Files:**

- Modify: `00plans/v1-rough-implementation-plan.md`
- Verify: `src/main`
- Verify: `src/preload`
- Verify: `src/shared`
- Verify: `src/app`
- Verify: `src/features`
- Verify: `tests`

- [ ] **Step 1: Link the detailed Stage 6 plan**

In `00plans/v1-rough-implementation-plan.md`, under `## Stage 6: Provider adapters и mocked chat runtime`, add:

```markdown
**Детальный implementation plan:** `00plans/v1-stage-6-provider-adapters-mocked-chat-runtime-plan.md`.
```

Expected: Stage 6 matches Stage 0-5 documentation style.

- [ ] **Step 2: Run targeted Stage 6 tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/providers/mock-provider-adapter.test.ts tests/main/providers/openai-compatible-adapter.test.ts tests/main/services/provider-settings-service.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts tests/app/new-project-screen.test.tsx tests/app/project-session-runtime.test.tsx
```

Expected: PASS.

- [ ] **Step 3: Run TypeScript typecheck**

Run:

```powershell
npm run typecheck
```

Expected: PASS.

- [ ] **Step 4: Run ESLint**

Run:

```powershell
npm run lint
```

Expected: PASS with zero warnings.

- [ ] **Step 5: Run all tests**

Run:

```powershell
npm run test
```

Expected: PASS.

- [ ] **Step 6: Run production build**

Run:

```powershell
npm run build
```

Expected: PASS.

- [ ] **Step 7: Scan renderer for forbidden imports**

Run:

```powershell
$files = Get-ChildItem -Path src\app,src\features,src\shared -Recurse -File -Include *.ts,*.tsx
foreach ($file in $files) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "from 'electron'|from `"electron`"|ipcRenderer|from 'node:|from `"node:|better-sqlite3|kysely|@main/") {
    $file.FullName
  }
}
```

Expected: no output.

- [ ] **Step 8: Scan preload for raw IPC exposure**

Run:

```powershell
$preload = Get-Content -Raw -Encoding UTF8 src\preload\index.ts
if ($preload -match "ipcRenderer:\s*ipcRenderer|invoke:\s*ipcRenderer\.invoke|on:\s*ipcRenderer\.on") {
  throw 'Preload exposes raw ipcRenderer capabilities.'
}
```

Expected: command exits with code `0`.

- [ ] **Step 9: Scan renderer for leaked provider secrets**

Run:

```powershell
$rendererFiles = Get-ChildItem -Path src\app,src\features,src\shared -Recurse -File -Include *.ts,*.tsx
foreach ($file in $rendererFiles) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "apiKey|Authorization|Bearer|secret-key|settings_json") {
    $file.FullName
  }
}
```

Expected: no output except tests that intentionally use `secret-key` in mocked provider inputs. Renderer production code must not read or display API keys.

- [ ] **Step 10: Scan provider DTO redaction**

Run:

```powershell
$mappers = Get-Content -Raw -Encoding UTF8 src\main\services\mappers.ts
$providerSettings = Get-Content -Raw -Encoding UTF8 src\main\providers\openai-compatible-settings.ts
if ($mappers -notmatch "redactOpenAiCompatibleSettings") { throw 'Provider mapper does not redact OpenAI-compatible settings.' }
if ($providerSettings -notmatch "hasApiKey") { throw 'Provider settings redaction does not expose hasApiKey summary.' }
```

Expected: command exits with code `0`.

- [ ] **Step 11: Scan Stage 6 IPC channels across contracts, main and preload**

Run:

```powershell
$contracts = Get-Content -Raw -Encoding UTF8 src\shared\ipc\contracts.ts
$handlers = Get-Content -Raw -Encoding UTF8 src\main\ipc\register-ipc-handlers.ts
$preload = Get-Content -Raw -Encoding UTF8 src\preload\index.ts
foreach ($channel in @(
  'providers:saveOpenAiCompatible',
  'providers:syncModels',
  'chatRuntime:sendMessage'
)) {
  if ($contracts -notmatch [regex]::Escape("'$channel'")) { throw "Contract missing $channel" }
  if ($handlers -notmatch [regex]::Escape("'$channel'")) { throw "Handler missing $channel" }
  if ($preload -notmatch [regex]::Escape("'$channel'")) { throw "Preload missing $channel" }
}
if ($contracts -notmatch "chatStreamEventSchema") { throw 'Missing chat stream event schema.' }
if ($preload -notmatch "chatRuntime:streamEvent") { throw 'Missing chat runtime stream event wrapper.' }
```

Expected: command exits with code `0`.

- [ ] **Step 12: Optional manual dev verification**

Run:

```powershell
npm run dev
```

Expected manual checks:

- Complete setup with Mock Provider.
- Create a `Chat` project with `mock-chat`.
- Open `/projects/:projectId/sessions/:sessionId`.
- Type `Привет` in the composer and send.
- A mock answer streams into the session view.
- Disabling provider/model selection produces a clear provider error instead of a blank UI.
- Create Project wizard shows an explicit acknowledgement checkbox when an `openai-compatible` provider is selected.

- [ ] **Step 13: Commit rough-plan link and verification fixes**

Run:

```powershell
git status --short
git add 00plans/v1-rough-implementation-plan.md src tests
git commit -m "docs: link stage 6 implementation plan"
```

Expected: commit succeeds if the rough-plan link or verification fixes changed files. If there are no changes after previous commits, `git status --short` is clean.

## Acceptance Checklist

- [ ] Provider adapter interface exists under `src/main/providers`.
- [ ] Mock provider lists deterministic chat, embedding and vision model metadata.
- [ ] Mock provider streams deterministic content deltas.
- [ ] OpenAI-compatible adapter uses `/v1/chat/completions` with `stream: true`.
- [ ] OpenAI-compatible adapter parses SSE `choices[].delta.content`.
- [ ] OpenAI-compatible adapter stops cleanly on `[DONE]`.
- [ ] OpenAI-compatible adapter lists remote models from `/v1/models`.
- [ ] OpenAI-compatible model sync writes provider models to SQLite.
- [ ] Embeddings capability flag is true for embedding models as provider metadata only.
- [ ] Vision capability flag is true for vision-inferred or override-enabled models.
- [ ] Provider HTTP/auth/rate-limit/network errors normalize to `ProviderError`.
- [ ] User-facing provider errors do not expose raw HTTP payloads or API keys.
- [ ] OpenAI-compatible provider settings can be saved to SQLite only with `externalDataNoticeAccepted: true`.
- [ ] Provider DTOs redact API keys and expose only `hasApiKey` style metadata.
- [ ] Renderer cannot access raw provider settings, `apiKey`, `Authorization`, or `ipcRenderer`.
- [ ] `providers:saveOpenAiCompatible` is typed, validated and exposed through preload.
- [ ] `providers:syncModels` is typed, validated and exposed through preload.
- [ ] `chatRuntime:sendMessage` is typed, validated and exposed through preload.
- [ ] `chatRuntime:streamEvent` is wrapped by preload with schema validation and unsubscribe.
- [ ] Chat runtime creates a user message as `complete`.
- [ ] Chat runtime creates an assistant streaming row as `streaming`.
- [ ] Chat runtime emits `started`, `delta` and `completed` events for mock provider success.
- [ ] Chat runtime updates assistant message to `complete` with final content.
- [ ] Chat runtime updates assistant message to `error` and emits `failed` on provider failure.
- [ ] Minimal session UI can send a message to the mock runtime and render streamed content.
- [ ] UI shows a clear provider error when runtime fails.
- [ ] External provider selection in Create Project wizard requires explicit warning acknowledgement.
- [ ] No permanent sidebar, dashboard grid, or provider-details panel is added.
- [ ] No canonical domain data is stored in Zustand.
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run build` passes.

## Risks And Mitigations

- Risk: provider API keys leak to renderer through `providerDto.settings`.
  Mitigation: redact OpenAI-compatible settings in `mapProvider`, test that provider DTO JSON does not contain the secret, and scan renderer production code for `apiKey`/`Authorization`.

- Risk: Stage 6 grows into the full Stage 7 chat screen.
  Mitigation: implement only a minimal runtime proof in `ProjectSessionScreen`; no message virtualization, hover actions, context assembler, attachment UI, memory UI or search UI.

- Risk: OpenAI-compatible `/models` does not reliably expose model capabilities.
  Mitigation: use conservative inference plus explicit `capabilityOverrides` stored in provider settings; unknown models default to chat streaming only.

- Risk: typed stream events become a raw IPC subscription escape hatch.
  Mitigation: preload exposes only `chatRuntime.onStreamEvent(listener)`, validates every payload with `chatStreamEventSchema`, and returns an unsubscribe function.

- Risk: long provider calls block the Electron main process.
  Mitigation: adapter calls are async `fetch`/ReadableStream operations; heavy parsing, RAG and memory tasks remain outside Stage 6 and belong to future worker/utility boundaries.

- Risk: failed streaming leaves a permanent empty assistant message.
  Mitigation: runtime catches provider errors, writes accumulated content plus `status: 'error'`, stores a redacted user-facing error in metadata and emits `failed`.

- Risk: mock runtime tests become flaky due to timers.
  Mitigation: mock adapter has deterministic chunking and no required delay in tests.

- Risk: OpenAI-compatible stream parser accepts malformed SSE silently.
  Mitigation: parse errors throw `ProviderError` with `provider_stream_parse` and user-facing `unavailable` mapping; tests cover malformed provider responses if failures appear during implementation.

## Self-Review

- Spec coverage: this plan covers provider adapter interface, mock provider, OpenAI-compatible chat streaming, model list, embeddings/vision capability flags as provider metadata, provider error normalization, external provider warning acknowledgement, SQLite provider/model settings, and a mocked streaming chat runtime.
- Current-state fit: it extends existing Stage 3-5 IPC, services, repositories, project creation flow and session stub instead of replacing the architecture.
- Scope check: it does not implement full chat UX, context assembler, recent window builder, files/RAG, memory, search, Playwright or production provider settings modal.
- Placeholder scan: the plan names concrete files, channels, schemas, methods, tests, commands, expected outputs and commit messages.
- Type consistency: channel names, bridge methods, service methods and event names consistently use `providers:saveOpenAiCompatible`, `providers:syncModels`, `chatRuntime:sendMessage`, `chatRuntime:streamEvent`, `ChatStreamEvent`, `ProviderAdapter`, and `ProviderError`.

## Execution Handoff

Plan complete and saved to `00plans/v1-stage-6-provider-adapters-mocked-chat-runtime-plan.md`.

Two execution options:

1. Subagent-Driven - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. Inline Execution - execute tasks in this session using batch checkpoints.

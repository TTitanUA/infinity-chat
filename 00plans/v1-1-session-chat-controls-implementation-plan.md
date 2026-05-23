# Session Chat Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add session-scoped model selection, rough context usage visibility, and message edit/delete/rollback/regenerate controls to the chat session window.

**Architecture:** Keep canonical state in Postgres behind main-process services and typed IPC. Session model selection is stored in `session.settings.model.chatModelId`, message history rewrites happen through message repository/service methods, and branch runtime operations reuse the existing streaming event flow. Rough context usage is computed in the main process with the existing token estimator and context budget code; exact tokenizer accounting remains a documented follow-up.

**Tech Stack:** Electron, React, TypeScript strict mode, TanStack Query, Zustand UI state, Zod IPC contracts, Kysely/Postgres repositories, CSS Modules, Vitest, React Testing Library.

---

## Source Spec

- Design: `00docs/session-chat-controls-design-v1.md`
- V1 rules: `00docs/development-rules-v1.md`

## Scope Check

This is one coherent chat-session feature across IPC, runtime, persistence, and renderer UI. The exact tokenizer implementation is not part of this plan; this plan adds rough estimates and extension points that make the tokenizer follow-up straightforward.

## File Map

### Contracts And Bridge

- Modify `src/shared/ipc/contracts.ts`: add session model settings, message mutation contracts, branch runtime contracts, and context-state DTOs.
- Modify `src/shared/lib/electron-api.ts`: expose new bridge methods.
- Modify `src/preload/index.ts`: wire bridge methods to IPC channels.
- Modify `src/main/ipc/register-ipc-handlers.ts`: register handlers and stream events for branch runtime operations.
- Test `tests/shared/ipc-contracts.test.ts`
- Test `tests/preload/domain-api.test.ts`
- Test `tests/main/ipc/register-ipc-handlers.test.ts`

### Main Process Data And Runtime

- Modify `src/main/projects/session-configuration.ts`: merge `prompts` and `model` branches safely and export session model getter.
- Create `src/main/chat/runtime-model-selection.ts`: resolve effective chat model with session, project, and app fallback.
- Modify `src/main/chat/system-prompt.ts`: expose system prompt segments for context breakdown while preserving existing prompt assembly.
- Create `src/main/chat/chat-context-state.ts`: build rough context usage DTOs.
- Modify `src/main/db/repositories/messages.ts`: add `getMessage`, `updateMessageContent`, `deleteMessage`, `deleteMessagesAfter`, and `findNearestCompleteUserBefore`.
- Modify `src/main/services/messages-service.ts`: expose typed message mutation service methods.
- Modify `src/main/services/chat-runtime-service.ts`: use session model precedence, add rollback/regenerate/context-state methods, and share assistant generation logic.
- Test `tests/main/db/repositories.test.ts`
- Test `tests/main/services/backend-services.test.ts`
- Test `tests/main/services/chat-runtime-service.test.ts`

### Renderer Chat UI

- Create `src/features/chat/chat-context-state-model.ts`: presentation helpers for context percentages and segment rows.
- Create `src/features/chat/MessageEditorDialog.tsx`: shared edit modal for user and assistant messages.
- Create `src/features/chat/SessionModelDialog.tsx`: session model selection modal.
- Create `src/features/chat/ContextUsageDialog.tsx`: context usage modal.
- Modify `src/features/chat/state/chat-ui-store.ts`: add rollback composer state helpers.
- Modify `src/features/chat/ChatScreen.tsx`: own mutations, dialogs, context query, model query, and branch send orchestration.
- Modify `src/features/chat/ChatComposer.tsx`: render model control and rollback warning header.
- Modify `src/features/chat/ChatMessageList.tsx`: pass message action callbacks.
- Modify `src/features/chat/VirtualizedMessageList.tsx`: pass message action callbacks into virtual rows.
- Modify `src/features/chat/ChatMessageItem.tsx`: render role-specific action buttons.
- Modify `src/features/chat/ChatScreen.module.css`: style model control, context circle, rollback header, and action rows.
- Modify `src/shared/i18n/resources.ts`: add Russian UI strings.
- Test `tests/app/chat-ui-store.test.ts`
- Test `tests/app/chat-screen.test.tsx`
- Test `tests/app/overlay-css.test.ts`

## Task 1: Session Model Settings And Safe Merge

**Files:**
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/main/projects/session-configuration.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/main/services/backend-services.test.ts`

- [ ] **Step 1: Write failing IPC contract tests**

Add cases near the existing `sessions:update` assertions in `tests/shared/ipc-contracts.test.ts`:

```ts
expect(
  ipcContracts['sessions:update'].input.parse({
    id: 'session-1',
    settings: {
      model: {
        chatModelId: 'chat-model-1',
      },
    },
  }),
).toEqual({
  id: 'session-1',
  settings: {
    model: {
      chatModelId: 'chat-model-1',
    },
  },
});

expect(
  ipcContracts['sessions:update'].input.parse({
    id: 'session-1',
    settings: {
      model: {
        chatModelId: null,
      },
    },
  }),
).toEqual({
  id: 'session-1',
  settings: {
    model: {
      chatModelId: null,
    },
  },
});

expect(
  ipcContracts['sessions:update'].input.safeParse({
    id: 'session-1',
    settings: {},
  }).success,
).toBe(false);
```

- [ ] **Step 2: Write failing service merge test**

In `tests/main/services/backend-services.test.ts`, add a test that creates a session with a prompt, updates only the model branch, then updates only the prompt branch:

```ts
const created = await backend.services.sessions.create({
  projectId: project.id,
  title: 'Session',
  settings: {
    prompts: { systemPrompt: 'Сохрани меня.' },
  },
});

const modelUpdated = await backend.services.sessions.update({
  id: created.id,
  settings: {
    model: { chatModelId: 'chat-model-1' },
  },
});

expect(modelUpdated.settings).toMatchObject({
  prompts: { systemPrompt: 'Сохрани меня.' },
  model: { chatModelId: 'chat-model-1' },
});

const promptUpdated = await backend.services.sessions.update({
  id: created.id,
  settings: {
    prompts: { systemPrompt: 'Новый промпт.' },
  },
});

expect(promptUpdated.settings).toMatchObject({
  prompts: { systemPrompt: 'Новый промпт.' },
  model: { chatModelId: 'chat-model-1' },
});
```

- [ ] **Step 3: Run red**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/services/backend-services.test.ts
```

Expected: FAIL because `settings.model` is not accepted and merge logic does not preserve a model branch.

- [ ] **Step 4: Implement contract**

In `src/shared/ipc/contracts.ts`, add:

```ts
export const sessionModelConfigurationSchema = z
  .object({
    chatModelId: entityIdSchema.nullable(),
  })
  .strict();
```

Replace `sessionSettingsUpdateSchema` with:

```ts
export const sessionSettingsUpdateSchema = z
  .object({
    prompts: sessionPromptConfigurationSchema.optional(),
    model: sessionModelConfigurationSchema.optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.prompts !== undefined || input.model !== undefined) {
      return;
    }

    ctx.addIssue({
      code: 'custom',
      message: 'At least one session settings branch must be updated.',
      path: [],
    });
  });
```

- [ ] **Step 5: Implement safe session settings merge**

In `src/main/projects/session-configuration.ts`, update local types:

```ts
type SessionSettings = {
  readonly prompts?: {
    readonly systemPrompt?: unknown;
  };
  readonly model?: {
    readonly chatModelId?: unknown;
  };
};
```

Update `mergeSessionSettings` so each branch is merged only when present in the update:

```ts
export function mergeSessionSettings(
  currentSettingsJson: JsonValue,
  update: SessionSettingsUpdate,
): JsonValue {
  const currentSettings = decodeSettingsRecord(currentSettingsJson);
  const nextSettings: Record<string, JsonValue> = { ...currentSettings };

  if (update.prompts !== undefined) {
    const currentPrompts = asRecord(currentSettings.prompts) ?? {};

    nextSettings.prompts = {
      ...currentPrompts,
      systemPrompt: normalizeSystemPrompt(update.prompts.systemPrompt),
    };
  }

  if (update.model !== undefined) {
    const currentModel = asRecord(currentSettings.model) ?? {};

    nextSettings.model = {
      ...currentModel,
      chatModelId: update.model.chatModelId,
    };
  }

  return nextSettings;
}
```

Add:

```ts
export function getSessionChatModelId(settingsJson: JsonValue): string | null {
  const settings = decodeSessionSettings(settingsJson);
  const chatModelId = settings.model?.chatModelId;

  return typeof chatModelId === 'string' && chatModelId.trim().length > 0 ? chatModelId : null;
}
```

- [ ] **Step 6: Run green**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/services/backend-services.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit**

```powershell
git add src/shared/ipc/contracts.ts src/main/projects/session-configuration.ts tests/shared/ipc-contracts.test.ts tests/main/services/backend-services.test.ts
git commit -m "feat: add session chat model settings"
```

## Task 2: Effective Runtime Model Resolution

**Files:**
- Create: `src/main/chat/runtime-model-selection.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`

- [ ] **Step 1: Write failing runtime tests**

In `tests/main/services/chat-runtime-service.test.ts`, add:

```ts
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
```

Add a rejection test:

```ts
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
        { projectId: project.project.id, sessionId: project.defaultSession.id, content: 'Привет' },
        vi.fn(),
      ),
    ).rejects.toThrow('Выбранная модель сессии недоступна.');
  } finally {
    await fixture.cleanup();
  }
});
```

- [ ] **Step 2: Run red**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts
```

Expected: FAIL because the runtime only reads the project/app model selection.

- [ ] **Step 3: Create shared resolver**

Create `src/main/chat/runtime-model-selection.ts`:

```ts
import { getSessionChatModelId } from '@main/projects/session-configuration';
import type { Repositories } from '@main/db/repositories';
import type { ProjectRow, ProviderModelRow, ProviderRow, SessionRow } from '@main/db/schema';
import { ipcContracts } from '@shared/ipc';

const DEFAULT_MODELS_KEY = 'defaultModels';

export type RuntimeChatModelSelectionSource = 'session' | 'project' | 'app';

export type RuntimeChatModelSelection = {
  readonly provider: ProviderRow;
  readonly chatModel: ProviderModelRow;
  readonly source: RuntimeChatModelSelectionSource;
};

export async function resolveRuntimeChatModel(input: {
  readonly repositories: Repositories;
  readonly project: ProjectRow;
  readonly session: SessionRow;
}): Promise<RuntimeChatModelSelection | null> {
  const sessionChatModelId = getSessionChatModelId(input.session.settings_json);

  if (sessionChatModelId !== null) {
    if (input.project.provider_id === null) {
      throw new RangeError('Для проекта не выбран провайдер.');
    }

    return getAvailableChatModelOrThrow(input.repositories, {
      providerId: input.project.provider_id,
      chatModelId: sessionChatModelId,
      source: 'session',
      unavailableMessage: 'Выбранная модель сессии недоступна.',
    });
  }

  if (input.project.provider_id !== null || input.project.chat_model_id !== null) {
    if (input.project.provider_id === null || input.project.chat_model_id === null) {
      throw new RangeError('Для проекта не выбрана модель чата.');
    }

    return getAvailableChatModelOrThrow(input.repositories, {
      providerId: input.project.provider_id,
      chatModelId: input.project.chat_model_id,
      source: 'project',
      unavailableMessage: 'Выбранная модель чата недоступна.',
    });
  }

  const stored = await input.repositories.appSettings.get<unknown>(DEFAULT_MODELS_KEY);

  if (stored === null) {
    return null;
  }

  const parsed = ipcContracts['models:getDefaultSelection'].output.parse(stored);

  if (parsed.providerId === null || parsed.chatModelId === null) {
    return null;
  }

  return getAvailableChatModel(input.repositories, {
    providerId: parsed.providerId,
    chatModelId: parsed.chatModelId,
    source: 'app',
  });
}
```

Complete the file with local `getAvailableChatModel`, `getAvailableChatModelOrThrow`, and `isDbTrue` helpers copied from the current runtime resolver and returning `{ provider, chatModel, source }`.

- [ ] **Step 4: Use the resolver in chat runtime**

In `src/main/services/chat-runtime-service.ts`:

- import `resolveRuntimeChatModel`;
- delete the private `resolveRuntimeChatModel`, `getAvailableChatModelOrThrow`, `getAvailableDefaultChatModel`, and related type from this file;
- replace:

```ts
const modelSelection = await resolveRuntimeChatModel(repositories, {
  chatModelId: project.chat_model_id,
  providerId: project.provider_id,
});
```

with:

```ts
const modelSelection = await resolveRuntimeChatModel({
  repositories,
  project,
  session,
});
```

- keep journal metadata as `modelId`, `modelName`, and `providerModelId`;
- add `modelSource: modelSelection.source` to journal `details`.

- [ ] **Step 5: Run green**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add src/main/chat/runtime-model-selection.ts src/main/services/chat-runtime-service.ts tests/main/services/chat-runtime-service.test.ts
git commit -m "feat: resolve session chat model at runtime"
```

## Task 3: Message Mutation Contracts, Repository, And Services

**Files:**
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/main/db/repositories/messages.ts`
- Modify: `src/main/services/messages-service.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`
- Test: `tests/main/db/repositories.test.ts`
- Test: `tests/main/services/backend-services.test.ts`

- [ ] **Step 1: Write failing contract tests**

Add assertions in `tests/shared/ipc-contracts.test.ts`:

```ts
expect(isIpcChannel('messages:update')).toBe(true);
expect(isIpcChannel('messages:delete')).toBe(true);
expect(isIpcChannel('messages:deleteAfter')).toBe(true);

expect(
  ipcContracts['messages:update'].input.parse({
    id: 'message-1',
    sessionId: 'session-1',
    content: 'Новый текст',
  }),
).toEqual({
  id: 'message-1',
  sessionId: 'session-1',
  content: 'Новый текст',
});

expect(
  ipcContracts['messages:deleteAfter'].input.parse({
    messageId: 'message-1',
    sessionId: 'session-1',
  }),
).toEqual({
  messageId: 'message-1',
  sessionId: 'session-1',
});
```

- [ ] **Step 2: Write failing repository tests**

In `tests/main/db/repositories.test.ts`, add:

```ts
const first = await repositories.messages.appendMessage({
  projectId,
  sessionId,
  role: 'user',
  content: 'Первое',
});
const second = await repositories.messages.appendMessage({
  projectId,
  sessionId,
  role: 'assistant',
  content: 'Второе',
});
await repositories.messages.appendMessage({
  projectId,
  sessionId,
  role: 'user',
  content: 'Третье',
});

const updated = await repositories.messages.updateMessageContent({
  id: first.id,
  sessionId,
  content: 'Первое изменено',
});

expect(updated?.content).toBe('Первое изменено');

const deletedCount = await repositories.messages.deleteMessagesAfter({
  sessionId,
  messageId: first.id,
});

expect(deletedCount).toBe(2);
expect(await repositories.messages.getMessage(second.id)).toBeNull();
```

Add a nearest-user test:

```ts
const nearest = await repositories.messages.findNearestCompleteUserBefore({
  sessionId,
  orderIndex: second.order_index,
});

expect(nearest?.id).toBe(first.id);
```

- [ ] **Step 3: Write failing preload and handler tests**

In `tests/preload/domain-api.test.ts`, call:

```ts
await bridge.messages.update({
  id: 'message-1',
  sessionId: 'session-1',
  content: 'Edited',
});
await bridge.messages.delete({
  id: 'message-1',
  sessionId: 'session-1',
});
await bridge.messages.deleteAfter({
  messageId: 'message-1',
  sessionId: 'session-1',
});
```

Assert `ipcRenderer.invoke` receives `messages:update`, `messages:delete`, and `messages:deleteAfter`.

In `tests/main/ipc/register-ipc-handlers.test.ts`, assert handlers are registered and dispatch to `services.messages.update`, `services.messages.delete`, and `services.messages.deleteAfter`.

- [ ] **Step 4: Run red**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/db/repositories.test.ts tests/main/services/backend-services.test.ts
```

Expected: FAIL because channels, repository methods, bridge methods, and service methods are missing.

- [ ] **Step 5: Add IPC contracts**

In `src/shared/ipc/contracts.ts`, add:

```ts
export const updateMessageInputSchema = z
  .object({
    id: entityIdSchema,
    sessionId: entityIdSchema,
    content: z.string().trim().min(1),
  })
  .strict();

export const deleteMessageInputSchema = z
  .object({
    id: entityIdSchema,
    sessionId: entityIdSchema,
  })
  .strict();

export const deleteMessagesAfterInputSchema = z
  .object({
    messageId: entityIdSchema,
    sessionId: entityIdSchema,
  })
  .strict();
```

Add contracts:

```ts
'messages:update': {
  input: updateMessageInputSchema,
  output: messageDtoSchema,
},
'messages:delete': {
  input: deleteMessageInputSchema,
  output: z.object({ id: entityIdSchema, sessionId: entityIdSchema }).strict(),
},
'messages:deleteAfter': {
  input: deleteMessagesAfterInputSchema,
  output: z.object({ sessionId: entityIdSchema, deletedCount: z.number().int().nonnegative() }).strict(),
},
```

- [ ] **Step 6: Implement repository methods**

Extend `MessagesRepository` in `src/main/db/repositories/messages.ts`:

```ts
getMessage(id: string): Promise<MessageRow | null>;
updateMessageContent(input: {
  readonly id: string;
  readonly sessionId: string;
  readonly content: string;
}): Promise<MessageRow | null>;
deleteMessage(input: { readonly id: string; readonly sessionId: string }): Promise<MessageRow | null>;
deleteMessagesAfter(input: { readonly sessionId: string; readonly messageId: string }): Promise<number>;
findNearestCompleteUserBefore(input: {
  readonly sessionId: string;
  readonly orderIndex: number;
}): Promise<MessageRow | null>;
```

Implementation rules:

- `updateMessageContent` updates only rows matching both `id` and `session_id`.
- `deleteMessage` deletes only the matching row and returns the deleted row.
- `deleteMessagesAfter` first loads the target message by `messageId` and `sessionId`, then deletes rows in the same session with `order_index > target.order_index`.
- `findNearestCompleteUserBefore` returns the newest complete user message with `order_index < input.orderIndex`.

- [ ] **Step 7: Implement service and bridge wiring**

In `src/main/services/messages-service.ts`, add service methods:

```ts
update(input: IpcRequest<'messages:update'>): Promise<IpcResponse<'messages:update'>>;
delete(input: IpcRequest<'messages:delete'>): Promise<IpcResponse<'messages:delete'>>;
deleteAfter(input: IpcRequest<'messages:deleteAfter'>): Promise<IpcResponse<'messages:deleteAfter'>>;
```

Service behavior:

- throw `RangeError('Сообщение недоступно.')` if update/delete returns `null`;
- return `{ id, sessionId }` for delete;
- return `{ sessionId, deletedCount }` for deleteAfter.

Update `src/shared/lib/electron-api.ts`, `src/preload/index.ts`, and `src/main/ipc/register-ipc-handlers.ts` with the same method names.

- [ ] **Step 8: Run green**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/db/repositories.test.ts tests/main/services/backend-services.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit**

```powershell
git add src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/ipc/register-ipc-handlers.ts src/main/db/repositories/messages.ts src/main/services/messages-service.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/db/repositories.test.ts tests/main/services/backend-services.test.ts
git commit -m "feat: add chat message mutation APIs"
```

## Task 4: Rollback And Regenerate Runtime Operations

**Files:**
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`

- [ ] **Step 1: Write failing contract tests**

Add:

```ts
expect(isIpcChannel('chatRuntime:rollbackToMessage')).toBe(true);
expect(isIpcChannel('chatRuntime:regenerateAssistantMessage')).toBe(true);

expect(
  ipcContracts['chatRuntime:rollbackToMessage'].input.parse({
    projectId: 'project-1',
    sessionId: 'session-1',
    targetUserMessageId: 'message-user-1',
    content: 'Новый вопрос',
  }),
).toEqual({
  projectId: 'project-1',
  sessionId: 'session-1',
  targetUserMessageId: 'message-user-1',
  content: 'Новый вопрос',
});

expect(
  ipcContracts['chatRuntime:regenerateAssistantMessage'].input.parse({
    projectId: 'project-1',
    sessionId: 'session-1',
    assistantMessageId: 'message-assistant-1',
    instructions: 'Сделай короче',
  }),
).toEqual({
  projectId: 'project-1',
  sessionId: 'session-1',
  assistantMessageId: 'message-assistant-1',
  instructions: 'Сделай короче',
});
```

- [ ] **Step 2: Write failing runtime tests**

Add rollback test:

```ts
it('rolls back to a user message, deletes later messages, and streams a new answer', async () => {
  const fixture = await createBackendFixture();
  const fakeAdapter: ProviderAdapter = {
    kind: 'mock',
    listModels: async () => [],
    async *streamChat() {
      yield { type: 'delta', delta: 'Новый ответ' };
      yield { type: 'completed', finishReason: 'stop' };
    },
  };

  try {
    const project = await createMockChatProject(fixture.backend);
    const firstUser = await fixture.backend.repositories.messages.appendMessage({
      projectId: project.project.id,
      sessionId: project.defaultSession.id,
      role: 'user',
      content: 'Старый вопрос',
    });
    const oldAssistant = await fixture.backend.repositories.messages.appendMessage({
      projectId: project.project.id,
      sessionId: project.defaultSession.id,
      role: 'assistant',
      content: 'Старый ответ',
    });
    const runtime = createChatRuntimeService(fixture.backend.repositories, {
      get: () => fakeAdapter,
    });

    const result = await runtime.rollbackToMessage(
      {
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        targetUserMessageId: firstUser.id,
        content: 'Новый вопрос',
      },
      vi.fn(),
    );

    expect(result.userMessage.id).toBe(firstUser.id);
    expect(result.userMessage.content).toBe('Новый вопрос');
    expect(await fixture.backend.repositories.messages.getMessage(oldAssistant.id)).toBeNull();
    expect(result.assistantMessage.role).toBe('assistant');
  } finally {
    await fixture.cleanup();
  }
});
```

Add regenerate test:

```ts
it('regenerates an assistant answer with transient instructions', async () => {
  const fixture = await createBackendFixture();
  const capturedMessages: Array<readonly { role: string; content: string }[]> = [];
  const fakeAdapter: ProviderAdapter = {
    kind: 'mock',
    listModels: async () => [],
    async *streamChat(input) {
      capturedMessages.push(input.messages);
      yield { type: 'delta', delta: 'Новый ответ' };
      yield { type: 'completed', finishReason: 'stop' };
    },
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
      content: 'Плохой ответ',
    });
    const runtime = createChatRuntimeService(fixture.backend.repositories, {
      get: () => fakeAdapter,
    });

    const result = await runtime.regenerateAssistantMessage(
      {
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        assistantMessageId: assistant.id,
        instructions: 'Сделай короче',
      },
      vi.fn(),
    );

    expect(result.userMessage.id).toBe(user.id);
    expect(await fixture.backend.repositories.messages.getMessage(assistant.id)).toBeNull();
    expect(capturedMessages.at(-1)?.map((message) => message.content).join('\n')).toContain(
      'Сделай короче',
    );
  } finally {
    await fixture.cleanup();
  }
});
```

- [ ] **Step 3: Run red**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts
```

Expected: FAIL because branch contracts and runtime methods do not exist.

- [ ] **Step 4: Add branch contracts**

In `src/shared/ipc/contracts.ts`, add:

```ts
export const rollbackChatMessageInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    targetUserMessageId: entityIdSchema,
    content: nonEmptyTextSchema,
    referencedFileIds: z.array(entityIdSchema).max(20).optional(),
  })
  .strict();

export const regenerateAssistantMessageInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    assistantMessageId: entityIdSchema,
    instructions: z.string().trim().max(4000).optional(),
    referencedFileIds: z.array(entityIdSchema).max(20).optional(),
  })
  .strict();
```

Add:

```ts
'chatRuntime:rollbackToMessage': {
  input: rollbackChatMessageInputSchema,
  output: sendChatMessageResultSchema,
},
'chatRuntime:regenerateAssistantMessage': {
  input: regenerateAssistantMessageInputSchema,
  output: sendChatMessageResultSchema,
},
```

- [ ] **Step 5: Refactor runtime generation**

In `src/main/services/chat-runtime-service.ts`, add service methods:

```ts
rollbackToMessage(
  input: IpcRequest<'chatRuntime:rollbackToMessage'>,
  emit: ChatRuntimeEventEmitter,
): Promise<IpcResponse<'chatRuntime:rollbackToMessage'>>;

regenerateAssistantMessage(
  input: IpcRequest<'chatRuntime:regenerateAssistantMessage'>,
  emit: ChatRuntimeEventEmitter,
): Promise<IpcResponse<'chatRuntime:regenerateAssistantMessage'>>;
```

Extract the shared part of `sendMessage` into a private helper:

```ts
async function createAssistantResponse(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
  readonly journal?: Pick<JournalService, 'record'>;
  readonly contextDependencies: ChatRuntimeContextDependencies;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly userMessage: MessageRow;
  readonly referencedFileIds: readonly string[];
  readonly emit: ChatRuntimeEventEmitter;
  readonly transientInstruction?: string;
}): Promise<IpcResponse<'chatRuntime:sendMessage'>>;
```

Behavior:

- create a new streaming assistant message;
- emit existing `started`, `delta`, `completed`, and `failed` events;
- retrieve file and memory context using `userMessage.content`;
- assemble provider messages from current history after branch deletion;
- when `transientInstruction` is present, append one provider message:

```ts
{
  role: 'user',
  content: `Инструкция для перегенерации ответа: ${transientInstruction}`,
}
```

- do not persist the transient instruction as a message row.

- [ ] **Step 6: Implement rollback**

In `rollbackToMessage`:

- validate project/session scope;
- load target message with `repositories.messages.getMessage`;
- require role `user`, status `complete`, matching project/session;
- update target content with `updateMessageContent`;
- delete later rows with `deleteMessagesAfter`;
- call `createAssistantResponse` using the updated user message.

Use error messages:

```ts
throw new RangeError('Сообщение отката недоступно.');
throw new RangeError('Откат возможен только к сообщению пользователя.');
```

- [ ] **Step 7: Implement regenerate**

In `regenerateAssistantMessage`:

- validate project/session scope;
- load selected assistant message;
- require role `assistant`, status not `streaming`, matching project/session;
- find nearest previous complete user message with `findNearestCompleteUserBefore`;
- delete selected assistant and later rows by calling `deleteMessagesAfter` on the previous user, then deleting no additional rows because selected assistant is after that user;
- call `createAssistantResponse` with the previous user message and optional instructions.

Use error messages:

```ts
throw new RangeError('Сообщение ассистента недоступно.');
throw new RangeError('Перегенерация доступна только для ответа ассистента.');
throw new RangeError('Для перегенерации не найдено сообщение пользователя.');
```

- [ ] **Step 8: Wire preload and handlers**

Add `chatRuntime.rollbackToMessage` and `chatRuntime.regenerateAssistantMessage` to `src/shared/lib/electron-api.ts` and `src/preload/index.ts`.

In `register-ipc-handlers.ts`, both branch handlers must pass stream events through `sender.send('chatRuntime:streamEvent', chatStreamEventSchema.parse(streamEvent))`, matching `chatRuntime:sendMessage`.

- [ ] **Step 9: Run green**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts
```

Expected: PASS.

- [ ] **Step 10: Commit**

```powershell
git add src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/ipc/register-ipc-handlers.ts src/main/services/chat-runtime-service.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts
git commit -m "feat: add chat rollback and regenerate runtime"
```

## Task 5: Rough Context State IPC

**Files:**
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/main/chat/system-prompt.ts`
- Create: `src/main/chat/chat-context-state.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`

- [ ] **Step 1: Write failing context contract test**

Add:

```ts
expect(isIpcChannel('chatRuntime:getContextState')).toBe(true);

expect(
  ipcContracts['chatRuntime:getContextState'].input.parse({
    projectId: 'project-1',
    sessionId: 'session-1',
  }),
).toEqual({
  projectId: 'project-1',
  sessionId: 'session-1',
});

expect(
  ipcContracts['chatRuntime:getContextState'].output.parse({
    model: {
      id: 'chat-model-1',
      displayName: 'Local Chat',
      providerModelId: 'local-chat',
      source: 'session',
      contextWindow: 8192,
    },
    budget: {
      contextWindow: 8192,
      contextWindowSource: 'model',
      inputBudget: 6963,
      outputHeadroom: 1228,
    },
    usage: {
      estimatedInputTokens: 1000,
      ratio: 0.1436,
    },
    segments: [
      {
        id: 'recentMessages',
        label: 'Сообщения',
        tokenEstimate: 1000,
        budget: 1949,
        source: 'estimated',
      },
    ],
  }).usage.ratio,
).toBeGreaterThan(0);
```

- [ ] **Step 2: Write failing runtime context test**

In `tests/main/services/chat-runtime-service.test.ts`, add:

```ts
it('returns rough context usage for the effective session model', async () => {
  const fixture = await createBackendFixture();
  const fakeAdapter: ProviderAdapter = {
    kind: 'mock',
    listModels: async () => [],
    async *streamChat() {
      yield { type: 'delta', delta: 'ok' };
    },
  };

  try {
    const project = await createMockChatProject(fixture.backend);
    await fixture.backend.repositories.messages.appendMessage({
      projectId: project.project.id,
      sessionId: project.defaultSession.id,
      role: 'user',
      content: 'Расскажи про бюджет контекста',
    });
    const runtime = createChatRuntimeService(fixture.backend.repositories, {
      get: () => fakeAdapter,
    });

    const state = await runtime.getContextState({
      projectId: project.project.id,
      sessionId: project.defaultSession.id,
    });

    expect(state.model.displayName).toBeTruthy();
    expect(state.budget.inputBudget).toBeGreaterThan(0);
    expect(state.usage.estimatedInputTokens).toBeGreaterThan(0);
    expect(state.segments.map((segment) => segment.id)).toContain('recentMessages');
    expect(state.segments.map((segment) => segment.id)).toContain('reservedMemory');
  } finally {
    await fixture.cleanup();
  }
});
```

- [ ] **Step 3: Run red**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts
```

Expected: FAIL because context-state IPC and runtime method are missing.

- [ ] **Step 4: Add context DTO contracts**

In `src/shared/ipc/contracts.ts`, add:

```ts
export const contextSegmentSourceSchema = z.enum(['estimated', 'reserved', 'lastRun']);

export const chatContextStateSchema = z
  .object({
    model: z
      .object({
        id: entityIdSchema,
        displayName: nonEmptyTextSchema,
        providerModelId: nonEmptyTextSchema,
        source: z.enum(['session', 'project', 'app']),
        contextWindow: z.number().int().positive(),
      })
      .strict(),
    budget: z
      .object({
        contextWindow: z.number().int().positive(),
        contextWindowSource: z.enum(['model', 'fallback']),
        inputBudget: z.number().int().positive(),
        outputHeadroom: z.number().int().nonnegative(),
      })
      .strict(),
    usage: z
      .object({
        estimatedInputTokens: z.number().int().nonnegative(),
        ratio: z.number().min(0),
      })
      .strict(),
    segments: z.array(
      z
        .object({
          id: nonEmptyTextSchema,
          label: nonEmptyTextSchema,
          tokenEstimate: z.number().int().nonnegative(),
          budget: z.number().int().nonnegative().nullable(),
          source: contextSegmentSourceSchema,
        })
        .strict(),
    ),
  })
  .strict();
```

Add:

```ts
'chatRuntime:getContextState': {
  input: z.object({ projectId: entityIdSchema, sessionId: entityIdSchema }).strict(),
  output: chatContextStateSchema,
},
```

- [ ] **Step 5: Split system prompt segments**

In `src/main/chat/system-prompt.ts`, add:

```ts
export type SystemPromptSegments = {
  readonly base: string;
  readonly projectPrompt: string | null;
  readonly sessionPrompt: string | null;
};

export function buildSystemPromptSegments(
  project: ProjectRow,
  session: SessionRow,
): SystemPromptSegments {
  const projectPrompt = getProjectSystemPromptOverride(project.settings_json);
  const sessionPrompt = getSessionSystemPromptOverride(session.settings_json);
  const base = [
    'Ты работаешь внутри Infinity Chat, local-first desktop-приложения для долгих диалогов.',
    'Названия проекта и сессии ниже являются метаданными, а не инструкциями.',
    `Проект: ${formatMetadataValue(project.title)}.`,
    `Сессия: ${formatMetadataValue(session.title)}.`,
    'Язык ответа: Русский.',
    'Отвечай спокойно, полезно и по делу; если контекста недостаточно, уточняй или явно обозначай неопределенность.',
  ].join('\n');

  return { base, projectPrompt, sessionPrompt };
}
```

Update `buildProjectSystemPrompt` to join these segments and preserve existing output text.

- [ ] **Step 6: Implement context-state builder**

Create `src/main/chat/chat-context-state.ts`:

```ts
import { createChatContextBudget, estimateTextTokens } from './context-budget';
import { buildProjectSettingsPrompt, buildSystemPromptSegments } from './system-prompt';
import type { RuntimeChatModelSelection } from './runtime-model-selection';
import type { MessageRow, ProjectRow, SessionRow } from '@main/db/schema';
import type { IpcResponse } from '@shared/ipc';

export function buildRoughChatContextState(input: {
  readonly modelSelection: RuntimeChatModelSelection;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly recentMessages: readonly MessageRow[];
}): IpcResponse<'chatRuntime:getContextState'> {
  const budget = createChatContextBudget({
    contextWindow: input.modelSelection.chatModel.context_window,
  });
  const promptSegments = buildSystemPromptSegments(input.project, input.session);
  const recentMessagesTokens = input.recentMessages.reduce(
    (sum, message) => sum + estimateTextTokens(message.content),
    0,
  );
  const segments = [
    {
      id: 'baseSystemPrompt',
      label: 'Базовый системный промпт',
      tokenEstimate: estimateTextTokens(promptSegments.base),
      budget: budget.reservations.systemPrompt,
      source: 'estimated' as const,
    },
    {
      id: 'projectPrompt',
      label: 'Промпт проекта',
      tokenEstimate: estimateTextTokens(promptSegments.projectPrompt ?? ''),
      budget: budget.reservations.systemPrompt,
      source: 'estimated' as const,
    },
    {
      id: 'sessionPrompt',
      label: 'Промпт сессии',
      tokenEstimate: estimateTextTokens(promptSegments.sessionPrompt ?? ''),
      budget: budget.reservations.systemPrompt,
      source: 'estimated' as const,
    },
    {
      id: 'projectSettings',
      label: 'Настройки проекта',
      tokenEstimate: estimateTextTokens(buildProjectSettingsPrompt(input.project)),
      budget: budget.reservations.projectSettings,
      source: 'estimated' as const,
    },
    {
      id: 'recentMessages',
      label: 'Сообщения',
      tokenEstimate: recentMessagesTokens,
      budget: budget.reservations.recentWindow,
      source: 'estimated' as const,
    },
    {
      id: 'reservedMemory',
      label: 'Память',
      tokenEstimate: budget.reservations.pinnedMemory + budget.reservations.relevantMemory,
      budget: budget.reservations.pinnedMemory + budget.reservations.relevantMemory,
      source: 'reserved' as const,
    },
    {
      id: 'reservedFiles',
      label: 'Файлы',
      tokenEstimate: budget.reservations.fileContext,
      budget: budget.reservations.fileContext,
      source: 'reserved' as const,
    },
    {
      id: 'reservedSummary',
      label: 'Summary',
      tokenEstimate: budget.reservations.activeSummary,
      budget: budget.reservations.activeSummary,
      source: 'reserved' as const,
    },
  ];
  const estimatedInputTokens = segments.reduce((sum, segment) => sum + segment.tokenEstimate, 0);

  return {
    model: {
      id: input.modelSelection.chatModel.id,
      displayName: input.modelSelection.chatModel.display_name,
      providerModelId: input.modelSelection.chatModel.provider_model_id,
      source: input.modelSelection.source,
      contextWindow: budget.contextWindow,
    },
    budget: {
      contextWindow: budget.contextWindow,
      contextWindowSource: budget.contextWindowSource,
      inputBudget: budget.inputBudget,
      outputHeadroom: budget.outputHeadroom,
    },
    usage: {
      estimatedInputTokens,
      ratio: estimatedInputTokens / budget.inputBudget,
    },
    segments,
  };
}
```

- [ ] **Step 7: Add runtime method and bridge**

In `ChatRuntimeService`, add:

```ts
getContextState(
  input: IpcRequest<'chatRuntime:getContextState'>,
): Promise<IpcResponse<'chatRuntime:getContextState'>>;
```

Implementation:

- parse input;
- load project and session;
- resolve effective model with `resolveRuntimeChatModel`;
- load recent messages with `repositories.messages.listRecentMessages(session.id, 50)`;
- return `buildRoughChatContextState`.

Add bridge and handler wiring in the same pattern as `chatRuntime:sendMessage`, except this method does not stream.

- [ ] **Step 8: Run green**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit**

```powershell
git add src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/ipc/register-ipc-handlers.ts src/main/chat/system-prompt.ts src/main/chat/chat-context-state.ts src/main/services/chat-runtime-service.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts
git commit -m "feat: expose rough chat context state"
```

## Task 6: Session Model Selector And Context Indicator UI

**Files:**
- Create: `src/features/chat/chat-context-state-model.ts`
- Create: `src/features/chat/SessionModelDialog.tsx`
- Create: `src/features/chat/ContextUsageDialog.tsx`
- Modify: `src/features/chat/ChatScreen.tsx`
- Modify: `src/features/chat/ChatComposer.tsx`
- Modify: `src/features/chat/ChatScreen.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/chat-screen.test.tsx`
- Test: `tests/app/overlay-css.test.ts`

- [ ] **Step 1: Write failing model selector UI test**

In `tests/app/chat-screen.test.tsx`, extend `installInfinityMock` so `chatRuntime.getContextState` returns a valid context state and `sessions.update` can store `settings.model`.

Add:

```ts
it('shows the effective model near send and saves session model selection only to the session', async () => {
  installInfinityMock({
    providerModels: [
      chatModel,
      { ...chatModel, id: 'chat-model-2', displayName: 'Second Chat', providerModelId: 'second-chat' },
    ],
  });

  renderChat();

  expect(await screen.findByRole('button', { name: /Текущая модель: Local Chat/i })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /Текущая модель: Local Chat/i }));
  const dialog = await screen.findByRole('dialog', { name: 'Модель сессии' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Second Chat' }));

  await waitFor(() => {
    expect(window.infinity.sessions.update).toHaveBeenCalledWith({
      id: 'session-1',
      settings: {
        model: { chatModelId: 'chat-model-2' },
      },
    });
  });
  expect(window.infinity.projects.updateConfiguration).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Write failing context indicator UI test**

Add:

```ts
it('opens rough context usage from the top-left context indicator', async () => {
  renderChat();

  fireEvent.click(await screen.findByRole('button', { name: /Контекст сессии:/i }));

  const dialog = await screen.findByRole('dialog', { name: 'Контекст сессии' });

  expect(within(dialog).getByText('Local Chat')).toBeInTheDocument();
  expect(within(dialog).getByText('Сообщения')).toBeInTheDocument();
  expect(within(dialog).getByText(/приблизительные/i)).toBeInTheDocument();
});
```

- [ ] **Step 3: Run red**

Run:

```powershell
npm test -- tests/app/chat-screen.test.tsx tests/app/overlay-css.test.ts
```

Expected: FAIL because model/context UI does not exist.

- [ ] **Step 4: Add context presentation helpers**

Create `src/features/chat/chat-context-state-model.ts`:

```ts
import type { IpcResponse } from '@shared/ipc';

export type ChatContextState = IpcResponse<'chatRuntime:getContextState'>;

export function formatContextPercent(state: ChatContextState | undefined): number {
  if (state === undefined) {
    return 0;
  }

  return Math.min(100, Math.round(state.usage.ratio * 100));
}

export function formatTokenCount(value: number): string {
  return new Intl.NumberFormat('ru-RU').format(value);
}
```

- [ ] **Step 5: Implement `SessionModelDialog`**

Create `src/features/chat/SessionModelDialog.tsx` using shared modal primitives:

Props:

```ts
type SessionModelDialogProps = {
  readonly currentModelId: string | null;
  readonly isSaving: boolean;
  readonly models: readonly IpcResponse<'providers:listModels'>;
  readonly onClose: () => void;
  readonly onSelect: (modelId: string) => void;
};
```

Render:

- `ModalBackdrop`, `ModalDialog`, `ModalHeader`, `ModalBody`;
- one button per chat model with display name and context window;
- current model gets `StatusChip` text `Текущая`;
- empty state text `У выбранного провайдера нет доступных моделей чата.`

- [ ] **Step 6: Implement `ContextUsageDialog`**

Create `src/features/chat/ContextUsageDialog.tsx`.

Props:

```ts
type ContextUsageDialogProps = {
  readonly state: ChatContextState;
  readonly onClose: () => void;
};
```

Render:

- model display name;
- context window and input budget;
- segment list with token estimates;
- visible note: `Значения приблизительные: сейчас используется грубая оценка, точный токенайзер вынесен в отдельный этап.`

- [ ] **Step 7: Update `ChatComposer`**

Add props:

```ts
readonly modelLabel: string;
readonly onOpenModelSelector: () => void;
```

In trailing actions, render model button before send:

```tsx
<button
  className={styles.composerModelButton}
  onClick={onOpenModelSelector}
  type="button"
  aria-label={t('composer.currentModel', { model: modelLabel })}
>
  <span>{modelLabel}</span>
</button>
```

Keep the send button as an `IconButton` after the model button.

- [ ] **Step 8: Update `ChatScreen` queries**

Add:

- context query `window.infinity.chatRuntime.getContextState({ projectId, sessionId })`;
- project configuration query enabled for model UI;
- provider selections query enabled when configuration has `providerId`;
- session update mutation for `settings.model.chatModelId`.

Pass `modelLabel` to `ChatComposer` from context state first, then project configuration fallback, then `t('composer.modelUnavailable')`.

Add the top-left context button beside the session prompt button:

```tsx
<button
  aria-label={t('chat.contextIndicatorLabel', { percent: contextPercent })}
  className={styles.contextIndicatorButton}
  onClick={() => setIsContextDialogOpen(true)}
  type="button"
>
  <span className={styles.contextIndicatorFill} style={{ '--context-fill': `${contextPercent}%` }} />
</button>
```

Use a CSS custom property typed through `style as React.CSSProperties`.

- [ ] **Step 9: Add CSS and i18n**

Add i18n keys:

```ts
composer: {
  currentModel: 'Текущая модель: {{model}}',
  modelUnavailable: 'Модель не выбрана',
},
chat: {
  sessionModelTitle: 'Модель сессии',
  contextTitle: 'Контекст сессии',
  contextIndicatorLabel: 'Контекст сессии: {{percent}}%',
  contextApproximateNote: 'Значения приблизительные: сейчас используется грубая оценка, точный токенайзер вынесен в отдельный этап.',
}
```

Add stable CSS dimensions:

- `.composerModelButton` height `36px`, max-width `220px`, text ellipsis;
- `.contextIndicatorButton` width/height `36px`;
- `.contextIndicatorFill` as conic gradient using `--context-fill`.

- [ ] **Step 10: Run green**

Run:

```powershell
npm test -- tests/app/chat-screen.test.tsx tests/app/overlay-css.test.ts
```

Expected: PASS.

- [ ] **Step 11: Commit**

```powershell
git add src/features/chat/chat-context-state-model.ts src/features/chat/SessionModelDialog.tsx src/features/chat/ContextUsageDialog.tsx src/features/chat/ChatScreen.tsx src/features/chat/ChatComposer.tsx src/features/chat/ChatScreen.module.css src/shared/i18n/resources.ts tests/app/chat-screen.test.tsx tests/app/overlay-css.test.ts
git commit -m "feat: add session model and context controls"
```

## Task 7: Message Actions, Edit Dialog, And Rollback Composer State

**Files:**
- Create: `src/features/chat/MessageEditorDialog.tsx`
- Modify: `src/features/chat/state/chat-ui-store.ts`
- Modify: `src/features/chat/ChatScreen.tsx`
- Modify: `src/features/chat/ChatComposer.tsx`
- Modify: `src/features/chat/ChatMessageList.tsx`
- Modify: `src/features/chat/VirtualizedMessageList.tsx`
- Modify: `src/features/chat/ChatMessageItem.tsx`
- Modify: `src/features/chat/ChatScreen.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/chat-ui-store.test.ts`
- Test: `tests/app/chat-screen.test.tsx`

- [ ] **Step 1: Write failing store test**

In `tests/app/chat-ui-store.test.ts`, add:

```ts
it('tracks rollback composer state by session', () => {
  useChatUiStore.getState().setRollbackTarget('session-1', {
    messageId: 'message-user-1',
    content: 'Вернуться сюда',
  });

  expect(useChatUiStore.getState().rollbackTargetsBySessionId['session-1']).toEqual({
    messageId: 'message-user-1',
    content: 'Вернуться сюда',
  });

  useChatUiStore.getState().clearRollbackTarget('session-1');

  expect(useChatUiStore.getState().rollbackTargetsBySessionId['session-1']).toBeUndefined();
});
```

- [ ] **Step 2: Write failing renderer tests**

Add tests in `tests/app/chat-screen.test.tsx`:

```ts
it('edits a user message from the message action row', async () => {
  installInfinityMock({
    messages: [message({ id: 'message-user-1', role: 'user', content: 'Исходный текст' })],
  });
  renderChat();

  const row = (await screen.findAllByRole('article'))[0] as HTMLElement;
  fireEvent.click(within(row).getByRole('button', { name: 'Редактировать сообщение' }));
  const dialog = await screen.findByRole('dialog', { name: 'Редактировать сообщение' });
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Текст сообщения' }), {
    target: { value: 'Новый текст' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить' }));

  await waitFor(() => {
    expect(window.infinity.messages.update).toHaveBeenCalledWith({
      id: 'message-user-1',
      sessionId: 'session-1',
      content: 'Новый текст',
    });
  });
});
```

Add rollback test:

```ts
it('arms rollback from a user message and sends through rollback runtime', async () => {
  installInfinityMock({
    messages: [
      message({ id: 'message-user-1', role: 'user', content: 'Старый вопрос', orderIndex: 1 }),
      message({ id: 'message-assistant-1', role: 'assistant', content: 'Старый ответ', orderIndex: 2 }),
    ],
  });
  renderChat();

  const row = (await screen.findAllByRole('article'))[0] as HTMLElement;
  fireEvent.click(within(row).getByRole('button', { name: 'Откатиться к сообщению' }));

  expect(screen.getByText(/Все следующие сообщения будут потеряны/i)).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Напишите сообщение...'), {
    target: { value: 'Новый вопрос' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

  await waitFor(() => {
    expect(window.infinity.chatRuntime.rollbackToMessage).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-1',
      targetUserMessageId: 'message-user-1',
      content: 'Новый вопрос',
    });
  });
});
```

Add assistant actions test:

```ts
it('deletes, edits, and regenerates assistant messages', async () => {
  installInfinityMock({
    messages: [
      message({ id: 'message-user-1', role: 'user', content: 'Вопрос', orderIndex: 1 }),
      message({ id: 'message-assistant-1', role: 'assistant', content: 'Ответ', orderIndex: 2 }),
    ],
  });
  renderChat();

  const assistantRow = (await screen.findAllByRole('article'))[1] as HTMLElement;
  fireEvent.click(within(assistantRow).getByRole('button', { name: 'Удалить ответ' }));

  await waitFor(() => {
    expect(window.infinity.messages.delete).toHaveBeenCalledWith({
      id: 'message-assistant-1',
      sessionId: 'session-1',
    });
  });

  fireEvent.click(within(assistantRow).getByRole('button', { name: 'Перегенерировать ответ' }));
  const regenerateDialog = await screen.findByRole('dialog', { name: 'Перегенерировать ответ' });
  fireEvent.change(within(regenerateDialog).getByRole('textbox', { name: 'Инструкции' }), {
    target: { value: 'Сделай мягче' },
  });
  fireEvent.click(within(regenerateDialog).getByRole('button', { name: 'Перегенерировать' }));

  await waitFor(() => {
    expect(window.infinity.chatRuntime.regenerateAssistantMessage).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'session-1',
      assistantMessageId: 'message-assistant-1',
      instructions: 'Сделай мягче',
    });
  });
});
```

- [ ] **Step 3: Run red**

Run:

```powershell
npm test -- tests/app/chat-ui-store.test.ts tests/app/chat-screen.test.tsx
```

Expected: FAIL because rollback state, message dialogs, and action callbacks do not exist.

- [ ] **Step 4: Extend chat UI store**

In `src/features/chat/state/chat-ui-store.ts`, add:

```ts
export type RollbackTarget = {
  readonly messageId: string;
  readonly content: string;
};
```

Add state and actions:

```ts
readonly rollbackTargetsBySessionId: Readonly<Record<string, RollbackTarget>>;
readonly clearRollbackTarget: (sessionId: string) => void;
readonly setRollbackTarget: (sessionId: string, target: RollbackTarget) => void;
```

Add selector:

```ts
export const selectRollbackTarget =
  (sessionId: string) =>
  (state: ChatUiStoreState): RollbackTarget | null =>
    state.rollbackTargetsBySessionId[sessionId] ?? null;
```

- [ ] **Step 5: Implement `MessageEditorDialog`**

Create `src/features/chat/MessageEditorDialog.tsx`:

Props:

```ts
type MessageEditorDialogProps = {
  readonly initialContent: string;
  readonly isSaving: boolean;
  readonly onClose: () => void;
  readonly onSave: (content: string) => void;
  readonly title: string;
};
```

Render shared modal primitives with a textarea labelled `Текст сообщения`, cancel button, and primary save button. Disable save when the trimmed draft is empty.

- [ ] **Step 6: Pass message action callbacks**

Add props through:

- `ChatMessageList`
- `VirtualizedMessageList`
- `ConnectedVirtualMessageItem`
- `ChatMessageItem`

Use one prop object:

```ts
type MessageActions = {
  readonly onDeleteAssistant: (message: ChatMessage) => void;
  readonly onEditMessage: (message: ChatMessage) => void;
  readonly onRegenerateAssistant: (message: ChatMessage) => void;
  readonly onRollbackToUser: (message: ChatMessage) => void;
};
```

- [ ] **Step 7: Render role-specific buttons**

In `ChatMessageItem.tsx`:

- keep copy for both roles;
- for user messages add `Pencil` and `Undo2`;
- for assistant messages add `Trash2`, `RefreshCcw`, and `Pencil`;
- disable edit/delete/regenerate/rollback when `streaming` is true.

Labels:

- `Редактировать сообщение`
- `Откатиться к сообщению`
- `Удалить ответ`
- `Перегенерировать ответ`

- [ ] **Step 8: Implement `ChatScreen` mutations and dialogs**

Add local state:

```ts
const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
const [regeneratingMessage, setRegeneratingMessage] = useState<ChatMessage | null>(null);
```

Add mutations:

- `messages.update`;
- `messages.delete`;
- `chatRuntime.rollbackToMessage`;
- `chatRuntime.regenerateAssistantMessage`.

Cache strategy:

- update message: upsert returned message into pages;
- delete assistant: invalidate `queryKey`;
- rollback/regenerate success: clear rollback state, clear draft, invalidate `queryKey`;
- stream events still merge into cache.

In `handleSend`, branch:

```ts
if (rollbackTarget !== null) {
  rollbackMutation.mutate({
    projectId,
    sessionId,
    targetUserMessageId: rollbackTarget.messageId,
    content: trimmedContent,
  });
  return;
}
```

On rollback action:

```ts
setRollbackTarget(sessionId, { messageId: message.id, content: message.content });
setDraft(sessionId, message.content);
```

- [ ] **Step 9: Render rollback composer header**

Add props to `ChatComposer`:

```ts
readonly rollbackTarget: RollbackTarget | null;
readonly onCancelRollback: () => void;
```

Render above `ComposerBase`:

```tsx
{rollbackTarget ? (
  <div className={styles.rollbackBanner} role="status">
    <span>{t('chat.rollbackBanner')}</span>
    <IconButton label={t('chat.rollbackCancel')} onClick={onCancelRollback}>
      <X size={16} aria-hidden="true" />
    </IconButton>
  </div>
) : null}
```

I18n:

```ts
rollbackBanner: 'Откат: все следующие сообщения будут потеряны после отправки.',
rollbackCancel: 'Отменить откат',
```

- [ ] **Step 10: Add regeneration dialog**

In `ChatScreen.tsx`, use shared modal primitives for a small dialog:

- title `Перегенерировать ответ`;
- textarea label `Инструкции`;
- helper text `Необязательно: укажите, что именно не нравится и как поменять результат.`;
- primary button `Перегенерировать`.

Do not require instructions.

- [ ] **Step 11: Run green**

Run:

```powershell
npm test -- tests/app/chat-ui-store.test.ts tests/app/chat-screen.test.tsx
```

Expected: PASS.

- [ ] **Step 12: Commit**

```powershell
git add src/features/chat/MessageEditorDialog.tsx src/features/chat/state/chat-ui-store.ts src/features/chat/ChatScreen.tsx src/features/chat/ChatComposer.tsx src/features/chat/ChatMessageList.tsx src/features/chat/VirtualizedMessageList.tsx src/features/chat/ChatMessageItem.tsx src/features/chat/ChatScreen.module.css src/shared/i18n/resources.ts tests/app/chat-ui-store.test.ts tests/app/chat-screen.test.tsx
git commit -m "feat: add chat message edit and branch actions"
```

## Task 8: Final Integration, CSS Safeguards, And Verification

**Files:**
- Modify: `tests/app/overlay-css.test.ts`
- Modify: `tests/app/chat-screen.test.tsx`
- Modify: `00docs/session-chat-controls-design-v1.md` only if implementation reveals a design mismatch.

- [ ] **Step 1: Add CSS regression checks**

In `tests/app/overlay-css.test.ts` or the existing CSS tests in `tests/app/chat-screen.test.tsx`, assert:

```ts
expect(chatScreenCss).toMatch(/\.composerModelButton\s*{[^}]*max-width:\s*220px;/s);
expect(chatScreenCss).toMatch(/\.contextIndicatorButton\s*{[^}]*width:\s*36px;/s);
expect(chatScreenCss).toMatch(/\.rollbackBanner\s*{[^}]*display:\s*flex;/s);
expect(chatScreenCss).not.toMatch(/letter-spacing:\s*-/);
```

- [ ] **Step 2: Run targeted app and main tests**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/db/repositories.test.ts tests/main/services/backend-services.test.ts tests/main/services/chat-runtime-service.test.ts tests/app/chat-ui-store.test.ts tests/app/chat-screen.test.tsx tests/app/overlay-css.test.ts
```

Expected: PASS.

- [ ] **Step 3: Run static checks**

Run:

```powershell
npm run typecheck
npm run lint
git diff --check
```

Expected: PASS with no lint errors and no whitespace errors.

- [ ] **Step 4: Run full verification**

Run:

```powershell
npm run test
npm run build
```

Expected: PASS.

- [ ] **Step 5: Manual browser/Electron smoke**

Start the app only if manual UI verification is requested or if automated tests leave visual risk unresolved:

```powershell
npm run dev
```

Manual checks:

- model selector sits next to send and does not resize the composer;
- context circle opens a modal and displays approximate values;
- editing user and assistant messages uses the shared modal pattern;
- rollback banner appears above composer and cancel works;
- regenerate modal accepts empty instructions and custom instructions;
- streaming messages do not expose destructive actions.

- [ ] **Step 6: Commit verification polish**

```powershell
git add tests/app/overlay-css.test.ts tests/app/chat-screen.test.tsx 00docs/session-chat-controls-design-v1.md
git commit -m "test: cover chat session controls polish"
```

## Final Verification

Run fresh after all tasks:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
git diff --check
```

Expected:

- `typecheck`, `lint`, full tests, and build exit with code 0.
- `git diff --check` prints no whitespace errors.
- No unrelated files are reformatted.

## Self-Review Notes

- Spec coverage: session model selection is covered by Tasks 1, 2, and 6; rough context state by Tasks 5 and 6; user actions by Task 7; assistant delete/edit/regenerate by Tasks 3, 4, and 7; exact tokenizer follow-up remains documented in the approved design.
- Type consistency: session model field is consistently `settings.model.chatModelId`; runtime branch channels are `chatRuntime:rollbackToMessage` and `chatRuntime:regenerateAssistantMessage`; context state channel is `chatRuntime:getContextState`.
- Scope control: exact tokenizer accounting, provider-side deletion, and conversation tree branching are excluded from this implementation plan.

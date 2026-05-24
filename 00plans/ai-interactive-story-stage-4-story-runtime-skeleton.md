# AI Interactive Story - Stage 4 Story Runtime Skeleton

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the first playable backend runtime for prepared `interactive-story` scenes.

**Architecture:** Keep chat behavior intact while extracting the provider streaming lifecycle into a shared conversation runner. Add `storyRuntime:*` IPC/preload/backend methods that validate ready story scenes, build a narrator context from story project settings plus scene preparation, and persist story turns as normal user/assistant rows in the existing messages table.

**Tech Stack:** Electron IPC, TypeScript, Zod, Kysely repositories, provider adapters, Vitest, Postgres integration test harness.

---

## Stage Scope

Stage 4 is backend/runtime skeleton only. It does not implement choices, mechanics deltas, character agents, codex retrieval, or the final Story UI. A confirmed scene can receive a player action through `storyRuntime:sendTurn`, stream narration, and persist the result as ordinary messages.

Required behavior:

- `storyRuntime` has its own IPC invoke channels and its own stream event channel.
- Story stream events reuse the current chat stream event shape for this stage.
- Story runtime rejects non-story projects, non-scene sessions, and draft/unconfirmed scenes before writing messages.
- Story runtime accepts ready or playing scenes.
- Story runtime includes story project setup and scene preparation in narrator provider context.
- Story runtime writes user and assistant messages into the existing messages table.
- Chat runtime keeps existing behavior after the runner extraction.
- Rollback and regenerate are exposed on the story runtime and reuse the same message-table semantics as chat.

Out of scope:

- Generated choices.
- Mechanics state parsing/application.
- Per-turn debug UI.
- Agent-controlled NPC orchestration.
- Scene completion/canon promotion.
- New story state tables.

## Task 1: Shared IPC Contract And Preload Bridge

**Files:**

- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`

- [x] **Step 1: Write failing IPC/preload tests**

Add tests proving:

- `isIpcChannel('storyRuntime:sendTurn')` is true.
- `storyRuntime:sendTurn` accepts `{ projectId, sessionId, content, referencedFileIds? }` and returns the same result shape as `chatRuntime:sendMessage`.
- `storyRuntime:rollbackToMessage`, `storyRuntime:regenerateAssistantMessage`, and `storyRuntime:getContextState` parse the same payload/output shapes as the corresponding chat runtime channels.
- `storyStreamEventSchema` parses the same payload shape as `chatStreamEventSchema`.
- `window.infinity.storyRuntime.*` maps to fixed `storyRuntime:*` channels.
- `storyRuntime.onStreamEvent` subscribes to and unsubscribes from `storyRuntime:streamEvent`, not `chatRuntime:streamEvent`.

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts
```

Expected RED: story runtime schemas and preload bridge do not exist.

- [x] **Step 2: Implement contracts and bridge**

In `src/shared/ipc/contracts.ts`, add:

- `storyStreamEventSchema = chatStreamEventSchema`;
- `type StoryStreamEvent = ChatStreamEvent`;
- `storyRuntime:sendTurn`;
- `storyRuntime:rollbackToMessage`;
- `storyRuntime:regenerateAssistantMessage`;
- `storyRuntime:getContextState`.

Use existing chat runtime input/output schemas where possible:

- `storyRuntime:sendTurn.input = sendChatMessageInputSchema`;
- `storyRuntime:sendTurn.output = sendChatMessageResultSchema`;
- rollback/regenerate/context state reuse the corresponding chat schemas.

In `src/shared/lib/electron-api.ts`, add `StoryRuntimeBridge` and `ElectronBridge.storyRuntime`.

In `src/preload/index.ts`, add the bridge mapping and validate `storyRuntime:streamEvent` through `storyStreamEventSchema`.

- [x] **Step 3: Verify Task 1**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts
```

Expected GREEN.

## Task 2: Shared Conversation Runner Extraction

**Files:**

- Create: `src/main/runtime/conversation-runner.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Test: `tests/main/runtime/conversation-runner.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`

- [x] **Step 1: Write failing runner tests**

Create tests proving the shared runner:

- streams provider deltas into `delta` events and updates the assistant message to `complete`;
- returns `{ runId, userMessage, assistantMessage }`;
- updates the assistant message to `error`, emits `failed`, and preserves partial content when the provider throws.

Use a minimal repository mock plus fake provider adapter. Do not depend on story runtime yet.

Run:

```powershell
npm run test -- tests/main/runtime/conversation-runner.test.ts
```

Expected RED: runner file/function missing.

- [x] **Step 2: Implement the runner**

Create `runProviderConversation(input)` with these responsibilities only:

- accept an already-created streaming assistant message;
- emit `started`;
- call `adapter.streamChat`;
- accumulate streamed content and emit `delta`;
- token-count final assistant content using the provided tokenizer runtime/profile;
- update assistant message to `complete` and emit `completed`;
- on provider failure, map the error to the current user-facing stream error shape, update the assistant message to `error`, emit `failed`, call an optional error hook, and rethrow.

The runner must not:

- validate projects/sessions;
- create user messages;
- delete rollback/regenerate branches;
- assemble chat or story context;
- retrieve memory/files;
- write chat-specific journal entries.

- [x] **Step 3: Move chat provider streaming to the runner**

In `chat-runtime-service.ts`, keep all chat-specific retrieval, context assembly, traces, journal entries, memory extraction, rollback, and regenerate orchestration in place. Replace only the provider streaming/update block with `runProviderConversation`.

Keep existing chat metadata and events identical. Use runner hooks for current trace/journal provider response/error side effects.

- [x] **Step 4: Verify chat compatibility**

Run:

```powershell
npm run test -- tests/main/runtime/conversation-runner.test.ts tests/main/services/chat-runtime-service.test.ts
```

Expected GREEN.

## Task 3: Story Narrator Context And Runtime Service

**Files:**

- Create: `src/main/story/story-runtime-context.ts`
- Create: `src/main/services/story-runtime-service.ts`
- Modify: `src/main/services/index.ts`
- Test: `tests/main/services/story-runtime-service.test.ts`

- [x] **Step 1: Write failing story runtime service tests**

Add tests proving:

- a confirmed ready scene streams a narrator response and persists exactly one user message plus one assistant message in the existing messages table;
- provider context includes story premise, tone, player role, narration preference, response mode, scene location, participants, opening situation, possible developments, soft length target, and selected reference ids;
- draft/unconfirmed/preparation-required scenes reject before writing messages or calling the provider;
- non-story projects reject before writing messages or calling the provider;
- rollback and regenerate work on story messages using the same delete-after semantics as chat.

Run:

```powershell
npm run test -- tests/main/services/story-runtime-service.test.ts
```

Expected RED: story runtime service missing.

- [x] **Step 2: Implement story context builder**

In `src/main/story/story-runtime-context.ts`, add helpers to:

- parse `projects.settings_json.story` with `storyProjectSettingsSchema`;
- parse `sessions.settings_json.story` with `storySceneSessionSettingsSchema`;
- require `project.type === 'interactive-story'`;
- require `sessionKind === 'scene'`;
- require `phase === 'ready' || phase === 'playing'`;
- require `preparationRequired === false`;
- require `sceneSetup.confirmed === true`;
- build a narrator system message in Russian that says the AI is the narrator, the user controls the player/director action, mechanics/debug metadata should not be printed as prose, and choices are not generated inline in Stage 4;
- append recent complete user/assistant messages using existing recent-window helpers.

- [x] **Step 3: Implement story runtime service**

In `src/main/services/story-runtime-service.ts`, implement:

- `sendTurn(input, emit)`;
- `rollbackToMessage(input, emit)`;
- `regenerateAssistantMessage(input, emit)`;
- `getContextState(input)`.

For `sendTurn`:

- parse `storyRuntime:sendTurn`;
- validate story project/session/prepared scene;
- resolve the same chat model selection path used by chat runtime;
- count user message tokens;
- append a complete user message with `metadata: { runId, story: { mode: 'interactive-story', turnKind: 'player-action' } }`;
- create a streaming assistant message with provider/model metadata and `story: { mode: 'interactive-story', turnKind: 'narrator' }`;
- build story provider messages;
- run `runProviderConversation`.

For rollback/regenerate:

- validate story project/session/prepared scene;
- reuse the same message lookup/delete-after rules as chat;
- rebuild the story narrator context from the selected user message;
- use the shared runner.

For `getContextState`:

- validate story project/session;
- return the same `chatContextStateSchema` output for now, using existing context-state helpers.

- [x] **Step 4: Wire backend services**

Add `storyRuntime` to `BackendServices` and `createBackendServices`, sharing the same provider adapters, journal, tokenizer runtime, and trace mode configuration as chat where applicable.

- [x] **Step 5: Verify Task 3**

Run:

```powershell
npm run test -- tests/main/services/story-runtime-service.test.ts
```

Expected GREEN.

## Task 4: Story Runtime IPC Handlers

**Files:**

- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`

- [x] **Step 1: Write failing handler tests**

Add tests proving:

- handlers are registered and disposed for all four story runtime invoke channels;
- `storyRuntime:sendTurn` forwards parsed input to `services.storyRuntime.sendTurn`;
- story stream events are sent on `storyRuntime:streamEvent`;
- rollback/regenerate forward to story runtime methods and stream on `storyRuntime:streamEvent`;
- missing `event.sender` returns the same user-facing error style as chat runtime.

Run:

```powershell
npm run test -- tests/main/ipc/register-ipc-handlers.test.ts
```

Expected RED: handlers missing.

- [x] **Step 2: Implement handlers and mocks**

Update `register-ipc-handlers.ts` to route story runtime channels to `services.storyRuntime`.

Update test service mocks with a complete `storyRuntime` object.

- [x] **Step 3: Verify Task 4**

Run:

```powershell
npm run test -- tests/main/ipc/register-ipc-handlers.test.ts
```

Expected GREEN.

## Final Verification

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/runtime/conversation-runner.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/services/story-runtime-service.test.ts tests/main/ipc/register-ipc-handlers.test.ts
npm run typecheck
npm run lint
npm exec prettier -- --check 00plans/ai-interactive-story-stage-4-story-runtime-skeleton.md src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/runtime/conversation-runner.ts src/main/services/chat-runtime-service.ts src/main/story/story-runtime-context.ts src/main/services/story-runtime-service.ts src/main/services/index.ts src/main/ipc/register-ipc-handlers.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/runtime/conversation-runner.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/services/story-runtime-service.test.ts tests/main/ipc/register-ipc-handlers.test.ts
git diff --check
```

Expected GREEN.

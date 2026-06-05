# Non-Streaming LLM Service Calls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move non-user-visible LLM service passes from streamed chat collection to direct non-streaming completions.

**Architecture:** Add a `completeChat` provider adapter method beside `streamChat`. Keep `runProviderConversation` streaming for visible chat/story writer responses, but route planner, character agents, composer, choices, mechanics extraction, and memory extraction through `completeChat`.

**Tech Stack:** TypeScript, Electron main process services, Vitest, provider adapters.

---

### Task 1: Provider Adapter Completion Contract

**Files:**

- Modify: `src/main/providers/types.ts`
- Modify: `src/main/providers/openai-compatible-adapter.ts`
- Modify: `src/main/providers/mock-provider-adapter.ts`
- Test: `tests/main/providers/openai-compatible-adapter.test.ts`
- Test: `tests/main/providers/mock-provider-adapter.test.ts`

- [x] **Step 1: Write failing adapter tests**
  - Add an OpenAI-compatible test that calls `adapter.completeChat(...)`, expects POST `/chat/completions` with `stream: false`, and returns `choices[0].message.content`.
  - Add a mock adapter test that calls `adapter.completeChat(...)` and receives the full mock response without iterating `streamChat`.

- [x] **Step 2: Verify red**
  - Run: `npm test -- tests/main/providers/openai-compatible-adapter.test.ts tests/main/providers/mock-provider-adapter.test.ts`
  - Expected: fail because `completeChat` does not exist.

- [x] **Step 3: Implement provider completion**
  - Add `ProviderChatCompletionInput` and `ProviderChatCompletionResult`.
  - Add `completeChat(input): Promise<ProviderChatCompletionResult>` to `ProviderAdapter`.
  - In OpenAI-compatible adapter, POST `stream: false` and parse `choices[0].message.content` plus `finish_reason`.
  - In mock adapter, reuse the existing mock response builder and return it as one completion.

- [x] **Step 4: Verify green**
  - Run the same provider adapter tests.

### Task 2: Story Service Passes Use Complete Chat

**Files:**

- Modify: `src/main/story/story-agentic-runtime.ts`
- Modify: `src/main/story/story-character-agent-runner.ts`
- Modify: `src/main/story/story-state-delta-extractor.ts`
- Modify: `src/main/services/story-runtime-service.ts`
- Test: focused story runtime/unit tests in `tests/main/story` and `tests/main/services/story-runtime-service.test.ts`

- [x] **Step 1: Write failing service tests**
  - Add assertions that planner/composer, personal character agents, mechanics extraction, and story choices call `completeChat`.
  - Test adapters should throw from `streamChat` in those paths.

- [x] **Step 2: Verify red**
  - Run focused story tests.
  - Expected: fail because these paths still call `streamChat`.

- [x] **Step 3: Convert collection helpers**
  - Replace service-only `collectProviderText` streaming loops with `adapter.completeChat(...)`.
  - Preserve existing JSON parsing, safe errors, redaction, traces, and metadata shapes.
  - Do not change `runProviderConversation`; visible writer/chat responses may still stream.

- [x] **Step 4: Verify green**
  - Run focused story tests again.

### Task 3: Memory Extraction Uses Complete Chat

**Files:**

- Modify: `src/main/memory/llm-memory-candidate-extractor.ts`
- Test: memory extractor tests if present; otherwise add coverage near existing memory worker/service tests.

- [x] **Step 1: Write failing memory extraction test**
  - Adapter test double returns candidates from `completeChat` and throws from `streamChat`.

- [x] **Step 2: Verify red**
  - Run focused memory tests.

- [x] **Step 3: Convert memory extraction**
  - Replace `collectProviderText(adapter.streamChat(...))` with `adapter.completeChat(...)`.

- [x] **Step 4: Verify green**
  - Run focused memory tests again.

### Task 4: Full Verification

**Files:**

- No production changes unless verification reveals required fixes.

- [x] **Step 1: Run typecheck**
  - Run: `npm run typecheck`

- [x] **Step 2: Run lint**
  - Run: `npm run lint`

- [x] **Step 3: Run tests**
  - Run: `npm run test`

- [x] **Step 4: Run build**
  - Run: `npm run build`

- [x] **Step 5: Update/remove plan**
  - If implementation ships, delete this plan or update it with any remaining follow-up before removal.

**Status:** Complete. Hidden story runtime passes and memory extraction now use non-streaming provider completions. Visible narrator/chat response streaming remains in `runProviderConversation`.

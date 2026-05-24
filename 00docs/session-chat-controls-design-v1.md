# Session Chat Controls Design v1

## Goal

Add session-level chat controls inside the chat window:

- show and change the effective chat model near the send button;
- show a context fill indicator near the session system prompt action;
- edit, delete, roll back, and regenerate messages from the message action row;
- keep the first implementation useful with rough token estimates while documenting the path that later delivered tokenizer-aware accounting.

## Decisions

- The model selector in the chat session is session-scoped only.
- The selected session model is stored in `session.settings.model.chatModelId`.
- If the session has no selected model, the effective model falls back to the project chat model, then to the existing app default behavior if the runtime already supports it.
- Changing the model from the session screen does not update project settings or global defaults.
- Context usage started as an estimate based on the existing `estimateTextTokens` logic and model `contextWindow`.
- Exact tokenizer accounting was delivered later through a reusable main-process tokenizer runtime and context assembly reports.
- Message deletes and rewrites are local history operations. Future OpenAI-compatible requests are built from the current local `messages` array, so deleted messages are simply omitted from future provider requests.

## UI

### Session Model Selector

The composer trailing action row gains a compact model control next to the send button.

- It displays the current effective model display name.
- It opens a modal or compact popover listing selected chat models for the current provider.
- If the project has no provider/model, the control shows an unavailable state and links the user toward project settings.
- Selecting a model saves only `session.settings.model.chatModelId`.
- The send button remains the primary action and stays visually stable.

### Context Indicator

The top-left action cluster gains a circular fill indicator next to the session prompt icon.

- The circle fill represents estimated input context usage divided by the effective model input budget.
- Hover/label exposes a concise accessible name, for example `Контекст сессии: 42%`.
- Clicking opens a shared modal with a breakdown.

Initial modal sections:

- effective model and context window;
- input budget and output headroom;
- project system prompt estimate;
- session system prompt estimate;
- project settings estimate;
- recent message estimate;
- memory estimate or reserved memory budget;
- file context estimate or reserved file budget;
- summary estimate or reserved summary budget;
- labels explaining whether values are exact or estimated fallback counts.

### User Message Actions

User messages keep copy and add:

- edit;
- roll back to this message.

Edit opens the same style of shared modal as the session prompt editor. Saving updates the message content in place. Later messages remain unless the user chooses rollback.

Rollback behavior:

- clicking rollback copies the selected user message content into the composer;
- a warning header appears above the composer with rollback state, target time/message, and an icon-only cancel button;
- sending in rollback mode updates the selected user message with the composer content, deletes all following messages in the session, and generates a new assistant answer from that point;
- cancelling rollback restores normal composer mode without deleting history.

### Assistant Message Actions

Assistant messages add:

- delete;
- regenerate;
- edit.

Delete removes the assistant message locally. Later messages remain, but future provider requests no longer include the deleted assistant text.

Edit opens the shared message editor modal and updates the assistant content in place.

Regenerate opens a modal with an optional instructions field. Confirming regeneration deletes the selected assistant message and all following messages, then creates a new assistant response using the nearest previous complete user message as the request point. Optional instructions are passed as transient provider-request guidance and are not saved as a visible chat message.

Actions are disabled for streaming messages.

## Data And IPC

### Session Settings

Extend session settings with a model branch:

```json
{
  "prompts": {
    "systemPrompt": "..."
  },
  "model": {
    "chatModelId": "provider-model-row-id-or-null"
  }
}
```

The existing `sessions:update` contract should preserve partial settings updates by merging known branches instead of replacing unrelated session settings.

### Message Mutations

Add typed IPC/service operations:

- `messages:update` for editing content and optional metadata/token count;
- `messages:delete` for deleting one message;
- `messages:deleteAfter` or an equivalent repository method for truncating history after a message.

Deletion can leave `orderIndex` gaps. Display ordering already sorts by `orderIndex`, so compaction is not required.

### Runtime Operations

Keep normal send behavior as append-new-user-message.

Add branch operations:

- rollback send: update target user message, delete later rows, create a new assistant streaming row, and assemble context ending at the updated user message;
- regenerate assistant: find the nearest previous complete user message, delete the selected assistant and later rows, optionally add transient regeneration instructions to the provider request, and stream a replacement assistant message.

The runtime should emit the existing stream event shapes where possible so the renderer can reuse merge logic.

### Context State

Add a read-only context state IPC endpoint, likely under `chatRuntime`:

```ts
{
  projectId: string;
  sessionId: string;
}
```

It returns:

- effective model id, display name, provider model id, and source (`session`, `project`, or `app`);
- context window, input budget, output headroom, and budget source;
- total input tokens with source metadata;
- usage ratio;
- segment rows with label, token counts, budget/reservation, source, and inclusion metadata;
- optional last-run memory/file context data from journal entries when available.

The first version used existing `estimateTextTokens` and context budget reservations. Current tokenizer-aware accounting still avoids pretending fallback values are exact.

## Real Tokenizer Accounting Implementation Status

- Provider models can store a tokenizer profile.
- The main process owns token counting through `TokenizerRuntime`.
- Context assembly produces a redacted report for preview and last-run debugging.
- Renderer context modal labels exact and estimated values separately.
- Models without a configured tokenizer remain supported through explicit `estimatedFallback`.

## Real Tokenizer Accounting Follow-Up Plan

Exact accounting is important for debugging and optimizing the context assembler and prompt manager. The first feature left clear extension points for this follow-up.

### Current State

Before tokenizer-aware accounting, the implemented context indicator was intentionally rough:

- `chatRuntime:getContextState` builds a preview from current project/session state;
- segment sizes are estimated through `estimateTextTokens`;
- memory, file context, and summary rows can be reservation-based when the exact next runtime selection is not yet known;
- the modal labels these values as approximate and does not claim provider-token parity.

That was useful for early visibility, but it was not enough for debugging prompt assembly decisions. Real accounting measures the provider request shape that the runtime sends when an exact tokenizer profile is available, including message framing and model-specific tokenizer behavior. Models without an exact tokenizer profile continue to use labeled fallback accounting.

### Required Outcome

The real tokenizer stage is considered complete only when the app can show both:

- a next-send preview for the current session; and
- the latest actually assembled provider request from the last run.

Both views must include:

- total input tokens;
- per-segment token counts before trimming;
- per-segment token counts after trimming;
- output headroom and effective input budget;
- dropped or trimmed messages/items with reasons;
- the tokenizer source (`exact`, `estimatedFallback`, or `unavailable`);
- tokenizer package/profile/version metadata;
- model id, provider model id, and tokenizer family/profile used for the count.

The debug UI must make it obvious when a number is estimated. Approximate and exact values should never be mixed without a source label.

### Debugging Requirements

Real counts are required primarily to debug and tune the prompt manager. The report should answer these questions without reading logs manually:

- why a message, memory item, file chunk, summary, or prompt segment was included;
- why it was dropped or trimmed;
- how many tokens each segment cost before and after trimming;
- whether the protected newest user message was preserved;
- whether project/session prompts are consuming too much budget;
- whether memory/file/summary reservations are too large or too small;
- whether the actual provider request differs from the preview.

The report should be redacted before being journaled, but it must keep enough structure to diagnose allocator decisions.

### Tokenizer Integration Rules

- Token counting belongs in the main process, not the renderer.
- The runtime should count the same `ProviderChatMessage[]` structure that is sent to the adapter.
- Text-only sums are not enough for exact mode because chat templates, message wrappers, roles, tool payloads, and provider/model tokenizer families can change totals.
- Each provider model should resolve to a tokenizer profile. If no exact profile is available, the app falls back to rough estimates and marks the source explicitly.
- Message `token_count` persistence may be used for speed, but assembled-request accounting must still count final provider messages after prompt injection, retrieval, trimming, and transient instructions.
- Counts must be recalculated when message content changes, model/tokenizer profile changes, or context assembly rules change.

### Phase 1: Tokenizer Runtime Boundary

- Add a main-process `TokenizerRuntime` interface:

```ts
type TokenizerRuntime = {
  countText(input: { text: string; modelId?: string | null; providerModelId?: string | null }): Promise<number>;
  countMessages(input: { messages: readonly ProviderChatMessage[]; modelId?: string | null; providerModelId?: string | null }): Promise<number>;
};
```

- Provide a rough fallback implementation backed by `estimateTextTokens`.
- Add a real tokenizer implementation after selecting the package/runtime strategy.
- Keep tokenizer work out of the renderer.

### Phase 2: Context Assembly Reports

Refactor `assembleChatContextV0` so it can return both provider messages and a report:

- raw segment token counts before trimming;
- final segment token counts after trimming;
- dropped messages/items and reasons;
- reservations and actual usage;
- protected newest user message status;
- model context window and input budget.

The chat runtime should journal a redacted `chat.context_assembled` event with the report. This becomes the source for the debug modal and future tuning.

### Phase 3: Persistent Token Counts

- Store exact `token_count` for messages when they are created or edited.
- Backfill missing token counts lazily when a session is opened or when context state is requested.
- Recompute token counts when the model tokenizer family changes if needed.
- Keep `token_count = null` valid when the tokenizer is unavailable.

### Phase 4: Prompt Manager Debugging

Extend the context modal into a debugging surface:

- current preview for the next send;
- latest actual assembled request;
- side-by-side estimated vs exact tokens;
- warnings when a segment is repeatedly trimmed or dropped;
- export/copy redacted context report for debugging;
- filters for recent messages, memory, files, summary, project prompt, and session prompt.

### Phase 5: Optimization Inputs

Use exact reports to tune:

- context reservation ratios;
- memory retrieval budget levels;
- summary refresh thresholds;
- file chunk inclusion limits;
- prompt size warnings in project/session prompt editors.

## OpenAI-Compatible Compatibility Note

The Chat Completions request is created from a client-supplied `messages` array. Because the app owns local history assembly, deleting or omitting a prior assistant message is compatible with future requests: the provider only sees the messages the app sends for that request. This design does not require provider-side deletion.

Source checked through Context7 against the official OpenAI API reference for Chat Completions.

## Testing Strategy

- Contract tests for session model settings, message mutation IPC, branch runtime IPC, and context state IPC.
- Repository tests for message update, single delete, and delete-after behavior.
- Runtime service tests for normal send, rollback send, assistant regeneration with and without instructions, and session model precedence.
- Renderer tests for model selector, context modal, edit modals, rollback composer header, assistant delete, assistant edit, and regeneration modal.
- Context model tests for rough estimates and segment totals.
- Regression tests that streaming rows cannot be edited/deleted/regenerated.

## Non-Goals

- No exact tokenizer implementation in the first feature pass; it was delivered by the later real tokenizer accounting work.
- No provider-side message deletion.
- No branching conversation tree UI.
- No multi-model per-message historical replay.
- No changes to project or global model defaults from the session composer.

## Self-Review

- The document has no unresolved markers.
- The selected approach matches the requested `session-first + rough context now` scope.
- The real tokenizer path is explicitly separated from the first implementation.
- The OpenAI-compatible delete concern is handled by local history assembly, not by a provider API assumption.

# Stage 9 - Story Context In Runtime Implementation Plan

## Goal

Wire the manual Story Codex from Stage 8 into AI Interactive Story runtime context as a separately budgeted `storyCanon` segment, and make that segment visible through story context and trace/debug surfaces.

## Context

- Rough plan: `00plans/ai-interactive-story-rough-plan.md`.
- Development rules: `00docs/development-rules-v1.md`.
- Stage 8 shipped manual Codex CRUD, but narrator and choice generation do not read Codex yet.
- Current story runtime context lives in:
  - `src/main/services/story-runtime-service.ts`;
  - `src/main/story/story-runtime-context.ts`.
- Codex data is available through:
  - `src/main/db/repositories/story-codex.ts`;
  - `src/shared/story-codex.ts`.
- Chat context diagnostics already exist and should be reused where possible:
  - `src/main/chat/context-assembly-report.ts`;
  - `src/main/chat/chat-context-state.ts`;
  - `src/shared/ipc/contracts.ts`;
  - `src/features/chat/ContextUsageDialog.tsx`;
  - `src/features/chat/MessageTraceDialog.tsx`.

## Decisions

- Add `storyCanon` as a first-class context assembly segment id shared by main and IPC contracts.
- Keep story canon as a separate system message after the narrator system prompt. Do not append it into the narrator prompt, because separate segment reporting and trimming are required.
- Retrieve DB-first canon only from `story_entities`, `story_events`, and `story_relations`. No semantic/Qdrant retrieval in Stage 9.
- Include only active, non-private entities and relations.
- Include only canon events scoped to either the project (`session_id IS NULL`) or the current scene/session. Do not include canon from other sessions.
- Drop relation rows whose source or target entity is private, archived, deleted, or missing from the visible entity set.
- Format a compact provider-facing canon message with entities, events, and relations. Do not include raw attributes JSON in the provider message yet.
- Add a story context state builder so `storyRuntime:getContextState` previews story narrator context plus `storyCanon`, instead of using the generic chat preview for prepared scenes.
- Preserve safe behavior for draft/unprepared scenes by returning the existing generic context state fallback rather than blocking project/session screens.
- Add story trace persistence for narrator requests in development trace mode using existing message trace storage. Provider request trace payload may show message structure, but the `storyCanon` message content is redacted to `[redacted:story-canon]`.
- The Story screen must call `storyRuntime.getContextState`, not `chatRuntime.getContextState`.
- Reuse existing `ContextUsageDialog`, `MessageTraceDialog`, and `formatContextPercent`. Do not create a separate Codex browser inside the context dialog.
- Choice generation also receives `storyCanon`, because choices must stay grounded in the same story continuity as narration.
- Stage 9 does not add automatic canon extraction, scene completion promotion, semantic retrieval, or durable lore patching.

## Acceptance Criteria

- `storyCanon` is accepted by shared IPC context assembly schemas and main context report types.
- `storyRuntime:sendTurn` provider requests include visible active Codex entities, current/project canon events, and visible valid relations.
- Private, archived, deleted, cross-project, and other-session canon does not enter provider messages.
- `storyRuntime:generateChoices` includes the same story canon context before the choice prompt.
- Long story canon text is trimmed to a dedicated token reservation and reported as `storyCanon`.
- Story narrator context is fitted to the selected model input budget by trimming/dropping optional canon and old recent turns before provider request.
- Choice-generation prompts and regenerate transient instructions are included in the same story assembly budget rather than appended after fitting.
- `storyRuntime:getContextState` for prepared scenes includes `storyCanon` in preview segments and uses story narrator context.
- `storyRuntime:getContextState` previews initial mechanics state without creating a persisted story state snapshot.
- If a latest story context assembly journal entry exists, `storyRuntime:getContextState` exposes it as `lastRun`.
- In development trace mode, story narrator runs persist a trace graph with a context assembly node and a provider request node; provider request trace redacts the actual story canon content.
- `StorySessionScreen` shows a context indicator using `storyRuntime.getContextState`, opens the existing context usage dialog, and does not touch `chatRuntime` for story context.
- Assistant story turns expose the existing message trace dialog when trace UI is enabled.
- Existing story UI, mechanics, choices, character-agent, Codex, chat context, and IPC behavior continue to pass.

## Implementation Steps

### 1. Shared segment contract

- [x] Add `storyCanon` to `ChatContextSegmentId` in `src/main/chat/context-assembly-report.ts`.
- [x] Add `storyCanon` to `contextAssemblySegmentIdSchema` in `src/shared/ipc/contracts.ts`.
- [x] Update safe segment labels in `src/main/chat/chat-context-state.ts`.
- [x] Add/extend `tests/shared/ipc-contracts.test.ts` so context state output accepts `storyCanon`.

### 2. Story canon retrieval and formatting

- [x] Add `src/main/story/story-canon-context.ts`.
- [x] Retrieve visible active entities from `repositories.storyCodex.listEntities({ projectId })`.
- [x] Retrieve project canon events with `sessionId: null` and current-scene canon events with `sessionId`.
- [x] Retrieve visible active relations and filter them against the visible entity map.
- [x] Format a single system message headed `Story canon context`.
- [x] Add focused tests in `tests/main/services/story-runtime-service.test.ts` through runtime provider captures.

### 3. Story runtime assembly and context state

- [x] Add `src/main/story/story-runtime-assembly.ts` for story-specific assembly with:
  - narrator system prompt from `buildStoryRuntimeContext`;
  - optional trimmed `storyCanon` message;
  - recent provider messages;
  - `ChatContextAssemblyReport` with segment reports and decisions.
- [x] Add `src/main/story/story-context-state.ts` to return the existing `chatContextStateSchema` shape for story prepared scenes.
- [x] Keep generic `buildChatContextState` fallback for draft/unprepared story scenes.
- [x] Use the story assembly path from `sendTurn`, `generateChoices`, and prepared-scene `getContextState`.
- [x] Fit story provider messages to the selected model input budget by trimming optional context and old recent turns.
- [x] Include choice-generation prompts and regenerate transient instructions as `transientInstruction` story assembly segments before budget fitting.
- [x] Keep `storyRuntime:getContextState` read-only by previewing initial mechanics state without persisting a snapshot.

### 4. Journal and trace visibility

- [x] Use the existing `journal` dependency in `story-runtime-service.ts`.
- [x] Record `story.context_assembled` with the assembly report.
- [x] Read latest valid `story.context_assembled` report for `storyRuntime:getContextState.lastRun`.
- [x] Create/persist development message traces for narrator runs with user input, model selection, context assembly, provider request, provider response, and provider error nodes.
- [x] Redact the actual `storyCanon` message content in provider request trace payloads.

### 5. Story screen context and trace UI

- [x] Update `src/features/story/StorySessionScreen.tsx` to query `window.infinity.storyRuntime.getContextState({ projectId, sessionId })`.
- [x] Add a compact context indicator in the story header using `formatContextPercent`.
- [x] Open `ContextUsageDialog` from the indicator.
- [x] Invalidate/refetch story context state after send turn, choice generation, and stream completion/failure.
- [x] Add assistant turn trace action via `MessageTraceDialog` when trace UI is enabled.
- [x] Reuse existing story header layout without additional CSS changes.
- [x] Update `tests/app/story-session-screen.test.tsx`.

### 6. Wiki

- [x] Update `00wiki/ai-interactive-story.md` to document that manual Codex entries now enter narrator and choice context and are visible in context diagnostics.

### 7. Verification and commit

Run targeted checks:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/services/story-runtime-service.test.ts tests/app/story-session-screen.test.tsx
npm run typecheck
npm run lint
npm exec -- prettier --check 00plans/ai-interactive-story-stage-9-story-context-runtime.md 00wiki/ai-interactive-story.md src/shared/ipc/contracts.ts src/main/chat/context-assembly-report.ts src/main/chat/chat-context-state.ts src/main/story/story-canon-context.ts src/main/story/story-runtime-assembly.ts src/main/story/story-context-state.ts src/main/services/story-runtime-service.ts src/features/story/StorySessionScreen.tsx src/features/story/StorySessionScreen.module.css tests/shared/ipc-contracts.test.ts tests/main/services/story-runtime-service.test.ts tests/app/story-session-screen.test.tsx --ignore-unknown
git diff --check
```

Then run full required checks:

```powershell
npm run test
npm run build
```

Commit after verification:

```powershell
git add 00plans/ai-interactive-story-stage-9-story-context-runtime.md 00wiki src tests
git commit -m "Add story canon runtime context"
```

## Risks

- Canon leakage: private entities/relations must never enter provider context or trace payloads.
- Scope leakage: current scene should not inherit canon events from other sessions.
- Context drift: choice generation must receive the same canon retrieval as narrator turns.
- Debug payloads can accidentally expose raw canon text. The context dialog can show counts/segment labels; provider request trace should redact the `storyCanon` message content.
- Story `getContextState` must not break draft scene screens that call the endpoint before scene preparation is confirmed.

# Subjective Runtime Stage 5 Proposal Review Actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add typed approve/reject/apply actions for pending story subjective proposals, with atomic state persistence and safe debug UI controls.

**Architecture:** Keep subjective proposals as reviewer-controlled rows. Backend service actions validate project/session/proposal scope, update proposal status, optionally upsert `story_subjective_states`, and patch the source assistant message metadata so the existing debug dialog reflects the durable row status. Renderer controls stay inside the story debug dialog and only consume sanitized proposal summaries already parsed by `getStorySubjectiveProposalsDebug`.

**Tech Stack:** Electron typed IPC, Zod contracts in `src/shared/ipc/contracts.ts`, Kysely/Postgres repositories, React Query, React Testing Library, Vitest.

---

## Context

Stage 1 added `story_subjective_states` and `story_subjective_proposals`.
Stage 2 feeds subjective state into character-agent prompts.
Stage 3 extracts pending proposals after agentic turns.
Stage 4 shows sanitized proposals in story debug but intentionally does not expose review actions.

Stage 5 closes the manual loop:

- `approve`: mark a pending proposal as `approved` without writing state.
- `reject`: mark a pending proposal as `rejected` without writing state.
- `apply`: write the proposed value into `story_subjective_states` and mark the proposal as `applied`.

The first renderer surface should expose `apply` and `reject` from the debug modal. `approve` is backend/IPC-ready for a fuller future review screen, but the compact debug UI does not need a third visible button unless the implementation can add it without clutter.

## Files

- Modify: `src/shared/ipc/contracts.ts`
  - Add review action input/result schemas and three `storyRuntime:*SubjectiveProposal` contracts.
- Modify: `src/shared/lib/electron-api.ts`
  - Extend `StoryRuntimeBridge`.
- Modify: `src/preload/index.ts`
  - Expose new bridge methods.
- Modify: `src/main/ipc/register-ipc-handlers.ts`
  - Route new story runtime handlers without stream senders.
- Modify: `src/main/db/repositories/story-subjective.ts`
  - Add transaction helpers for resolving/applying proposals and updating assistant metadata.
- Modify: `src/main/services/story-runtime-service.ts`
  - Add service methods, shared metadata patching, and DTO mapping.
- Modify: `src/features/story/story-session-model.ts`
  - Reuse the existing sanitized debug schema; no private/raw fields may be added.
- Modify: `src/features/story/StorySessionScreen.tsx`
  - Add debug modal mutations and pending proposal controls.
- Modify: `src/features/story/StorySessionScreen.module.css`
  - Add compact action layout for proposal rows.
- Test: `tests/main/db/story-subjective-repository.test.ts`
- Test: `tests/main/services/story-runtime-service.test.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`
- Test: `tests/app/story-session-screen.test.tsx`
- Optional Test: `tests/app/story-session-model.test.ts`

## Task 1: Backend Repository Actions

- [x] **Step 1: Write RED repository tests**

Add tests that prove:

- applying a pending proposal upserts one `story_subjective_states` row from `proposed_value_json`;
- applying marks the proposal `applied` and sets `resolved_at`;
- applying patches the source assistant metadata item status to `applied`;
- rejecting/approving patches metadata item status without writing state;
- wrong `projectId`/`sessionId` and repeated resolution throw.

Run:

```powershell
npm test -- tests/main/db/story-subjective-repository.test.ts
```

Expected: new tests fail because repository methods do not exist.

- [x] **Step 2: Implement repository transaction methods**

Add repository methods with scoped terminal transitions:

- `resolveProposalAndUpdateAssistantMetadata(input)`
- `applyProposalAndUpdateAssistantMetadata(input)`

Both methods must be transactional. `applyProposalAndUpdateAssistantMetadata` must:

- select the pending proposal by `project_id`, `session_id`, `id`, and `status='pending'`;
- insert/update `story_subjective_states` using proposal fields;
- use `proposal.source_message_id ?? proposal.assistant_message_id` as state `source_message_id`;
- preserve proposal `source`;
- mark the proposal `applied`;
- update the assistant message metadata only when `assistant_message_id` is not null.

- [x] **Step 3: Run repository tests**

Run:

```powershell
npm test -- tests/main/db/story-subjective-repository.test.ts
```

Expected: all tests in this file pass.

## Task 2: IPC And Story Runtime Service

- [x] **Step 1: Write RED service and IPC tests**

Service tests should call:

- `storyRuntime.approveSubjectiveProposal({ projectId, sessionId, proposalId })`
- `storyRuntime.rejectSubjectiveProposal({ projectId, sessionId, proposalId })`
- `storyRuntime.applySubjectiveProposal({ projectId, sessionId, proposalId })`

Expected return shape:

```ts
{
  assistantMessage: MessageDto | null;
  proposal: StorySubjectiveProposalDto;
  state?: StorySubjectiveStateDto;
}
```

IPC tests should prove handlers route these calls without stream events and validate input.
Shared contract tests should parse each new channel and reject malformed/unknown proposal ids.
Preload tests should prove bridge methods invoke fixed channel names.

Run:

```powershell
npm test -- tests/main/services/story-runtime-service.test.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: new tests fail because contracts/service methods are missing.

- [x] **Step 2: Add shared contracts and bridge types**

In `src/shared/ipc/contracts.ts` add:

- `storySubjectiveStateDtoSchema`
- `storySubjectiveProposalDtoSchema`
- `reviewStorySubjectiveProposalInputSchema`
- `reviewStorySubjectiveProposalResultSchema`
- `applyStorySubjectiveProposalResultSchema`
- contracts:
  - `storyRuntime:approveSubjectiveProposal`
  - `storyRuntime:rejectSubjectiveProposal`
  - `storyRuntime:applySubjectiveProposal`

Use existing `entityIdSchema`, `messageDtoSchema`, and schemas from `@shared/story-subjective`.

- [x] **Step 3: Add service methods**

In `src/main/services/story-runtime-service.ts`:

- extend `StoryRuntimeService`;
- parse each input through `ipcContracts`;
- call the repository transaction method;
- map rows via `mapMessage`, new local `mapStorySubjectiveProposal`, and new local `mapStorySubjectiveState`;
- keep metadata patching inside the repository transaction so proposal status and assistant
  message debug metadata update atomically.

Errors from missing/non-pending proposals should stay backend errors and become normal user-facing IPC envelopes through existing handler error mapping.

- [x] **Step 4: Add IPC/preload routes**

Update:

- `src/main/ipc/register-ipc-handlers.ts`
- `src/preload/index.ts`
- `src/shared/lib/electron-api.ts`
- `tests/shared/ipc-contracts.test.ts`
- `tests/preload/domain-api.test.ts`

These actions are non-streaming and must not require `event.sender`.

- [x] **Step 5: Run service and IPC tests**

Run:

```powershell
npm test -- tests/main/services/story-runtime-service.test.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: targeted tests pass.

## Task 3: Renderer Review Controls

- [x] **Step 1: Write RED renderer tests**

Add component tests proving:

- pending proposal rows show `Применить` and `Отклонить`;
- clicking `Применить` calls `window.infinity.storyRuntime.applySubjectiveProposal({ projectId, sessionId, proposalId })`;
- returned `assistantMessage` updates the message page cache and debug modal status changes to `applied`;
- clicking `Отклонить` calls the reject IPC and removes pending controls for that row;
- skipped/error subjective envelopes do not show review controls.

Run:

```powershell
npm test -- tests/app/story-session-screen.test.tsx
```

Expected: new tests fail because controls are missing.

- [x] **Step 2: Implement StoryDebugDialog actions**

Pass `projectId`, `sessionId`, and action callbacks from `StorySessionScreen` into `StoryDebugDialog`.

Use `useMutation` in `StorySessionScreen` for:

- `applySubjectiveProposal`
- `rejectSubjectiveProposal`

On success:

- upsert `result.assistantMessage` into `storyQueryKeys.sessionMessagePages(sessionId)` when present;
- refresh the open `debugMessage` with the returned assistant message when it matches the modal message id;
- invalidate `storyRuntime:getContextState` after `apply`, because applied subjective state affects future character prompts.

- [x] **Step 3: Keep debug data sanitized**

Do not render `proposedValue`, `details`, `evidence`, raw model output, prompts, traces, or private notes. The UI should display only fields already accepted by `StorySubjectiveProposalDebugItem`.

- [x] **Step 4: Run renderer tests**

Run:

```powershell
npm test -- tests/app/story-session-screen.test.tsx tests/app/story-session-model.test.ts
```

Expected: targeted renderer/model tests pass.

## Task 4: Verification, Docs, KB, Commit

- [x] **Step 1: Run full stage verification**

Run:

```powershell
npm run typecheck
npm run lint
npm test -- tests/main/db/story-subjective-repository.test.ts tests/main/services/story-runtime-service.test.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/app/story-session-screen.test.tsx tests/app/story-session-model.test.ts
npm run build
git diff --check
```

- [x] **Step 2: Update KB**

Remember a concise entry with `project_id="infinity-chat"` covering:

- new IPC/service methods;
- repository transaction boundary;
- UI debug action surface;
- verification commands and residual risk.

- [x] **Step 3: Commit**

Commit the implementation separately from the plan commit:

```powershell
git add src tests 00plans
git commit -m "Add story subjective proposal review actions"
```

## Acceptance

- Pending subjective proposals can be approved, rejected, or applied through typed story runtime IPC.
- `apply` writes session-scoped subjective state and marks exactly one pending proposal as `applied`.
- `approve`/`reject` resolve exactly one pending proposal without writing state.
- Source assistant message debug metadata is patched to match persisted proposal status.
- Renderer exposes only sanitized proposal summaries and no private/raw provider data.
- Applying a proposal refreshes story context state so future NPC prompts can see the new subjective overlay.

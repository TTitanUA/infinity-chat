# Subjective Runtime Stage 6.4 Review Inbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Add a normal review inbox for all pending subjective proposals in the active story scene, so the
player can review NPC/player psyche changes without opening per-turn debug metadata.

**Architecture:** Keep the existing `story_subjective_proposals` table, proposal statuses, and
apply/reject semantics. Add a read-only story-runtime IPC endpoint that lists pending proposals for the
validated project/session. Renderer adds a scene-header inbox button and a shared-modal-based inbox that
uses the existing apply/reject actions, refreshes the pending list after every decision, and invalidates
story context after apply. Debug details remain diagnostic and keep their current controls.

**Tech Stack:** TypeScript, Zod IPC contracts in `src/shared/ipc/contracts.ts`, existing repositories,
Electron preload bridge, React Query, shared UI modal/buttons, Vitest/RTL.

---

## Context

Stages 5-6.3 already produce pending subjective proposals from:

- regular narrator extractor output with `source: 'extractor'`;
- NPC `psycheSignals` with `source: 'agent'`;
- player `(Я: ...)` self-report with `source: 'manual'`.

Those proposals are review-first and can be applied or rejected from the debug dialog of the assistant
message that created them. That is useful for inspection, but it hides pending psyche state in old turns.
Stage 6.4 makes the review queue scene-level.

## Files

- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/main/services/story-runtime-service.ts`
- Modify: `src/features/story/StorySessionScreen.tsx`
- Modify: `src/features/story/StorySessionScreen.module.css`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`
- Test: `tests/main/services/story-runtime-service.test.ts`
- Test: `tests/app/story-session-screen.test.tsx`
- Docs: `00docs/ai-interactive-story-psyche-v1.md`
- Wiki: `00wiki/ai-interactive-story.md`

## IPC Contract

Add:

```ts
'storyRuntime:listPendingSubjectiveProposals': {
  input: z.object({ projectId: entityIdSchema, sessionId: entityIdSchema }).strict(),
  output: z.array(storySubjectiveProposalDtoSchema),
}
```

Service method:

```ts
listPendingSubjectiveProposals(input): Promise<StorySubjectiveProposal[]>
```

Rules:

- validate project/session with the existing story scene context guard;
- return only `status: 'pending'` rows for the exact project/session;
- use the existing proposal DTO mapper, not debug metadata parsing;
- no migrations, no auto-apply, no streaming, no batch mutation in this stage.

## Task 1: Backend And IPC Read Endpoint

- [ ] **Step 1: Write RED contract/preload/IPC tests**

Update:

- `tests/shared/ipc-contracts.test.ts`: channel exists and parses an array of subjective proposal DTOs;
- `tests/preload/domain-api.test.ts`: `bridge.storyRuntime.listPendingSubjectiveProposals` invokes
  `storyRuntime:listPendingSubjectiveProposals`;
- `tests/main/ipc/register-ipc-handlers.test.ts`: handler is registered/removed and forwards parsed input
  to `services.storyRuntime.listPendingSubjectiveProposals`.

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: fail before wiring.

- [ ] **Step 2: Implement contract and bridges**

Modify:

- `src/shared/ipc/contracts.ts`: add the channel;
- `src/shared/lib/electron-api.ts`: add bridge method type;
- `src/preload/index.ts`: expose the method;
- `src/main/ipc/register-ipc-handlers.ts`: register the handler.

- [ ] **Step 3: Implement service list method**

Modify `src/main/services/story-runtime-service.ts`:

- add `listPendingSubjectiveProposals` to `StoryRuntimeService`;
- parse its contract input;
- call `loadStorySceneContext`;
- call `repositories.storySubjective.listPendingProposals({ projectId, sessionId })`;
- map rows through the existing `mapStorySubjectiveProposal`.

Add/extend service tests in `tests/main/services/story-runtime-service.test.ts`:

- pending proposals from the current scene are returned;
- resolved proposals are omitted by repository filtering;
- another session/project is not returned;
- invalid/non-story scene context is rejected the same way as review actions.

Run:

```powershell
npm test -- tests/main/services/story-runtime-service.test.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: pass.

## Task 2: Renderer Inbox

- [ ] **Step 1: Write RED renderer tests**

In `tests/app/story-session-screen.test.tsx`, add fixtures for pending proposal DTOs and assert:

- the story header calls `listPendingSubjectiveProposals({ projectId, sessionId })`;
- the inbox button shows the pending count;
- opening the inbox shows all pending rows, including `source`, `kind`, holder/target, summary,
  confidence, and rationale;
- applying a row calls `applySubjectiveProposal`, updates the inbox query, and refreshes story context;
- rejecting a row calls `rejectSubjectiveProposal`, updates the inbox query, and does not require context
  invalidation;
- the empty inbox state is usable and does not require the debug dialog.

Run:

```powershell
npm test -- tests/app/story-session-screen.test.tsx
```

Expected: fail before UI work.

- [ ] **Step 2: Add React Query list and header action**

Modify `src/features/story/StorySessionScreen.tsx`:

- add a query key for pending subjective proposals;
- call `window.infinity.storyRuntime.listPendingSubjectiveProposals({ projectId, sessionId })`;
- add a header button with a psyche/review icon and pending count;
- open a modal inbox from that button;
- keep the button available in read-only scenes so old pending proposals can still be resolved.

- [ ] **Step 3: Add inbox modal**

Add a local `SubjectiveProposalInboxDialog` component or a small extracted feature component if the file gets
too large. Use existing shared UI primitives:

- `ModalBackdrop`, `ModalDialog`, `ModalHeader`, `ModalBody`, `ModalFooter`;
- `Button`, `StatusChip`, `Badge`, `EmptyState`.

Display each proposal with:

- source/status/kind/state key;
- holder and optional target ids;
- summary, confidence, evidence count when present;
- rationale;
- `Применить` and `Отклонить` controls for pending rows.

Do not show raw provider prompts or private agent notes. Avoid nested card styling.

- [ ] **Step 4: Reuse review mutation safely**

Update the existing subjective proposal review mutation:

- invalidate the pending-proposals query after apply or reject;
- keep patching the source assistant message if the backend returns it;
- keep debug dialog state in sync when the same message is open;
- invalidate story context only after `apply`.

Run:

```powershell
npm test -- tests/app/story-session-screen.test.tsx
```

Expected: pass.

## Task 3: Docs, Verification, KB, Commit

- [ ] **Step 1: Update docs/wiki**

Update:

- `00docs/ai-interactive-story-psyche-v1.md`: mark Stage 6.4 review inbox semantics;
- `00wiki/ai-interactive-story.md`: document the user-visible scene-level psyche review inbox.

- [ ] **Step 2: Run targeted verification**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/story-runtime-service.test.ts tests/app/story-session-screen.test.tsx
npm run typecheck
npm run lint
npm run test
npm run build
git diff --check
```

- [ ] **Step 3: Update KB**

Remember with `project_id="infinity-chat"`:

- Stage 6.4 exposes pending subjective proposals through `storyRuntime:listPendingSubjectiveProposals`;
- the scene header has a review inbox for all pending scene proposals;
- apply/reject still use existing single-proposal actions;
- apply invalidates story context, reject only refreshes proposal/message state;
- no migration, batch mutation, auto-apply, or raw/private debug surface was added.

- [ ] **Step 4: Commit**

Commit implementation separately from the plan commit:

```powershell
git add src tests 00docs 00wiki 00plans
git commit -m "Add subjective proposal review inbox"
```

## Acceptance

- The active story scene has a scene-level subjective proposal review inbox.
- The inbox lists all pending proposals for the current project/session, not only the latest/debug-opened turn.
- Proposal rows preserve source provenance: `manual`, `agent`, or `extractor`.
- Applying/rejecting from the inbox uses existing backend review semantics and refreshes the list.
- Applying still updates durable subjective state and invalidates story context.
- Debug details still work and remain sanitized.
- No database migration, auto-apply, batch mutation, or streaming LLM request is added.

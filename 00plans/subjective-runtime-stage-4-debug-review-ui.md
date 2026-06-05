# Subjective Runtime Stage 4 Debug Review UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make subjective proposals visible and reviewable without leaking private agent data.

**Architecture:** Reuse the existing Story debug dialog and typed IPC/service boundaries. UI shows proposal summaries first; approve/reject persistence can ship in the same stage if Stage 1 repository resolve methods are available.

**Tech Stack:** React, CSS Modules, Zod, typed IPC, Vitest/React Testing Library.

---

## File Structure

- Modify `src/features/story/story-session-model.ts` to parse sanitized proposal debug.
- Modify `src/features/story/StoryDebugDialog.tsx` or the local debug component inside `StorySessionScreen.tsx`, following current file layout.
- Add shared UI only if repeated proposal rows/cards appear in more than one place.
- Add IPC/service files only if approve/reject controls are implemented in this stage.
- Add tests under `tests/app/story-session-model.test.ts` and relevant component tests.

## Task 1: Renderer Debug Parsing

**Files:**

- Modify `src/features/story/story-session-model.ts`
- Test `tests/app/story-session-model.test.ts`

- [ ] **Step 1: Write failing parser tests**

Test:

- sanitized proposal debug parses;
- proposal debug with `privateNotes`, `rawPrompt`, `messages` or `trace` is rejected;
- malformed confidence is rejected;
- missing proposal block remains compatible with older messages.

Run:

```bash
npm test -- tests/app/story-session-model.test.ts
```

Expected: FAIL until parser supports subjective proposals.

- [ ] **Step 2: Implement parser extension**

Add a strict schema for:

```ts
story.subjectiveProposals = {
  status: 'ok' | 'error' | 'skipped',
  items: [...],
  error?: string
}
```

Keep the forbidden-key scan covering nested objects.

## Task 2: Debug Dialog Display

**Files:**

- Modify `src/features/story/StoryDebugDialog.tsx` or `src/features/story/StorySessionScreen.tsx`
- Test the owning component test file

- [ ] **Step 1: Write failing component tests**

Render a message with proposal debug and assert visible text for:

- holder label/id;
- kind;
- summary;
- confidence;
- rationale if available;
- empty state when no proposals exist.

Run:

```bash
npm test -- tests/app/story-session-model.test.ts tests/app/story-session-screen.test.tsx
```

Expected: FAIL until UI renders the block.

- [ ] **Step 2: Implement display**

Use existing debug surface style. Do not create nested cards. Keep layout compact:

```text
Subjective proposals
holder -> target | kind | confidence
summary
rationale
```

Use icons from `lucide-react` only if the surrounding debug UI already uses icons.

## Task 3: Approve/Reject Controls

**Files:**

- Modify IPC contracts in `src/shared/ipc.ts` only if existing IPC registry requires it.
- Add/modify service handler under `src/main/services` following existing story service registration.
- Modify UI debug/review component.
- Add tests for service and component.

- [ ] **Step 1: Write failing IPC/service tests**

Test:

- approving a pending proposal resolves it to `approved` and upserts state if the stage chooses apply-on-approve;
- rejecting resolves it to `rejected`;
- wrong project/session ids are rejected;
- renderer input is Zod-validated.

Run:

```bash
npm test -- tests/main/services/story-subjective-service.test.ts
```

Expected: FAIL until service exists.

- [ ] **Step 2: Implement minimal review service**

If apply-on-approve is too broad, implement status-only review and leave state application to a later stage. The UI label must make that clear by using `Approve proposal`, not `Apply to canon`.

## Task 4: Stage Verification And Commit

- [ ] Run:

```bash
npm run typecheck
npm run lint
npm test -- tests/app/story-session-model.test.ts tests/app/story-session-screen.test.tsx
npm run build
```

- [ ] Commit:

```bash
git add src/features/story/story-session-model.ts src/features/story/StoryDebugDialog.tsx src/features/story/StorySessionScreen.tsx src/shared/ipc.ts src/main/services tests/app tests/main/services
git commit -m "Show subjective story proposals in debug"
```

- [ ] Add KB entry for debug/review surface and private-data guard.

## Acceptance

- Subjective proposals are inspectable from story debug.
- Existing messages without proposals still parse.
- Forbidden private/raw keys are rejected.
- Review actions are either implemented through typed IPC or explicitly deferred in the UI-free debug-only slice.

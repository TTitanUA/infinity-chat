# Infinity Chat v1.1 Stage 2 Summary Refresh Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Follow TDD: write or update the failing test first, run it red, implement, then run it green.

**Goal:** make `summaries` an active session memory layer by adding a durable `summary.refresh` job, a local summary refresh worker/runner, and a manual typed trigger that safely refreshes the active session summary without calling external providers.

**Architecture:** keep Postgres as the canonical source for messages, jobs, summaries, and audit events. The memory service enqueues session-scoped `summary.refresh` jobs, the summary worker claims those jobs from the existing Postgres job queue, reads completed older user/assistant messages outside the recent chat window, generates a deterministic local extractive summary through a pluggable summarizer boundary, replaces the single active session summary while staling prior active summaries, and records a memory event. Chat runtime keeps using the existing memory context retriever, which already reads the latest active session summary.

**Tech Stack:** Electron main process, TypeScript, Kysely/Postgres, durable Postgres jobs, typed IPC/Zod, Vitest.

---

## Product Decisions

- Stage 2 uses a manual trigger first: `memory:refreshSummary`.
- No automatic post-chat threshold trigger is added in this stage.
- No external provider is called implicitly in Basic flow.
- Summary generation is pluggable through a local `SummaryRefreshSummarizer` interface.
- The default production implementation is deterministic and local: it compresses older completed `user` and `assistant` messages into a bounded extractive summary.
- The worker reads older completed messages outside a recent window; default recent window is `50`, default older-message limit is `200`.
- If a session has no older completed messages outside the recent window, the job succeeds with `status: 'skipped'` and does not create an empty active summary.
- Re-running a refresh replaces the active session summary by marking previous active session summaries as `stale` and creating one new `active` summary.
- The audit record is a `memory_events` row with `event_type: 'summary.refreshed'` or `event_type: 'summary.refresh.skipped'`.
- Job result and event payload include ids/counts/ranges only; they do not include summary content or raw message text.

## Current Baseline

- `src/main/db/repositories/summaries.ts` can create summaries, get the latest active session summary, and list project summaries.
- It cannot replace the active session summary or stale prior active summaries atomically.
- `src/main/db/repositories/messages.ts` can list recent messages but cannot list older completed messages outside a recent window.
- `src/main/memory/memory-extraction-worker.ts` and `src/main/memory/memory-extraction-runner.ts` provide the existing worker/runner pattern to mirror.
- `src/main/services/memory-service.ts` already enqueues `memory.extract` through a typed memory IPC endpoint.
- `src/main/services/index.ts` constructs `memoryExtractionRunner`; `src/main/backend.ts` starts and stops it.
- `src/main/chat/memory-context-retriever.ts` already includes `getActiveSessionSummary(sessionId)` in chat context.
- `background_jobs` already allows `type: 'summary.refresh'` and session-scoped rows through the generic job queue/repository.

## File Structure

- Modify: `src/main/db/repositories/messages.ts`
  - Adds a focused query for older completed `user`/`assistant` messages outside the recent window.
- Modify: `src/main/db/repositories/summaries.ts`
  - Adds an atomic active-session replacement method.
- Modify: `src/main/db/repositories/index.ts`
  - Exports the new repository input types.
- Create: `src/main/memory/summary-refresh-worker.ts`
  - Owns job claiming, validation, older-message loading, local summary generation, summary replacement, event recording, and job completion/failure.
- Create: `src/main/memory/summary-refresh-runner.ts`
  - Owns the polling runner for `summary.refresh` jobs.
- Modify: `src/main/services/memory-service.ts`
  - Adds a typed manual summary refresh enqueue method.
- Modify: `src/shared/ipc/contracts.ts`
  - Adds `memory:refreshSummary` input/output contract.
- Modify: `src/shared/lib/electron-api.ts`
  - Adds the renderer bridge type for `memory.refreshSummary`.
- Modify: `src/preload/index.ts`
  - Exposes `window.infinity.memory.refreshSummary`.
- Modify: `src/main/ipc/register-ipc-handlers.ts`
  - Routes `memory:refreshSummary` through the memory service.
- Modify: `src/main/services/index.ts`
  - Constructs the summary refresh runner and exposes it on `BackendServices`.
- Modify: `src/main/backend.ts`
  - Starts and stops the summary refresh runner.
- Test: `tests/main/memory/summary-refresh-worker.test.ts`
- Test: `tests/main/memory/summary-refresh-runner.test.ts`
- Modify: `tests/main/db/repositories.test.ts`
- Modify: `tests/main/services/memory-service.test.ts`
- Modify: `tests/shared/ipc-contracts.test.ts`
- Modify: `tests/main/ipc/register-ipc-handlers.test.ts`
- Modify: `tests/main/services/backend-services.test.ts`
- Modify: `tests/main/chat/memory-context-retriever.test.ts`

## Task 1: Repository Foundations

**Files:**
- Modify: `tests/main/db/repositories.test.ts`
- Modify: `src/main/db/repositories/messages.ts`
- Modify: `src/main/db/repositories/summaries.ts`
- Modify: `src/main/db/repositories/index.ts`

- [x] **Step 1: Add failing repository test for older completed messages**

Add a test to `tests/main/db/repositories.test.ts` that creates a project/session, appends mixed messages, and proves the new query returns only completed `user`/`assistant` messages before the newest `recentWindow` completed messages:

```ts
const olderMessages = await repos.messages.listCompletedMessagesBeforeRecentWindow({
  sessionId: session.id,
  recentWindow: 2,
  limit: 10,
});

expect(olderMessages.map((message) => message.content)).toEqual([
  'Older user fact',
  'Older assistant answer',
]);
expect(olderMessages.every((message) => message.status === 'complete')).toBe(true);
expect(olderMessages.map((message) => message.role)).toEqual(['user', 'assistant']);
```

Include at least one `system`, one `tool`, one `error`, and one `streaming` message in the fixture so the desired filter is explicit.

- [x] **Step 2: Add failing repository test for active session summary replacement**

Add a test to `tests/main/db/repositories.test.ts`:

```ts
const first = await repos.summaries.replaceActiveSessionSummary({
  projectId: project.id,
  sessionId: session.id,
  content: 'First summary.',
  rangeStartMessageId: firstMessage.id,
  rangeEndMessageId: secondMessage.id,
  metadata: { messageCount: 2 },
});
const second = await repos.summaries.replaceActiveSessionSummary({
  projectId: project.id,
  sessionId: session.id,
  content: 'Second summary.',
  rangeStartMessageId: firstMessage.id,
  rangeEndMessageId: thirdMessage.id,
  metadata: { messageCount: 3 },
});

await expect(repos.summaries.getActiveSessionSummary(session.id)).resolves.toMatchObject({
  id: second.id,
  content: 'Second summary.',
  status: 'active',
});
expect((await repos.summaries.listProjectSummaries(project.id)).filter((row) => row.status === 'active')).toHaveLength(1);
expect((await repos.summaries.listProjectSummaries(project.id)).find((row) => row.id === first.id)?.status).toBe('stale');
```

- [x] **Step 3: Run red repository test**

Run:

```powershell
npm test -- tests/main/db/repositories.test.ts
```

Expected: FAIL because the repository methods do not exist.

- [x] **Step 4: Implement message repository query**

Add this type and method to `src/main/db/repositories/messages.ts`:

```ts
export type ListCompletedMessagesBeforeRecentWindowInput = {
  readonly sessionId: string;
  readonly recentWindow: number;
  readonly limit: number;
};
```

Implementation behavior:

- validate both `recentWindow` and `limit` as finite non-negative/positive integers;
- query `messages` where `session_id = input.sessionId`, `status = 'complete'`, and `role in ('user', 'assistant')`;
- order by `order_index desc`;
- `offset(input.recentWindow)`;
- `limit(normalizedLimit)`;
- reverse the rows before returning so workers summarize in chronological order.

Use the existing `MESSAGE_ROW_COLUMNS`, `normalizeLimit()`, and `toMessageRow()` helpers.

- [x] **Step 5: Implement atomic active summary replacement**

Add this input type to `src/main/db/repositories/summaries.ts`:

```ts
export type ReplaceActiveSessionSummaryInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly content: string;
  readonly rangeStartMessageId?: string | null;
  readonly rangeEndMessageId?: string | null;
  readonly metadata?: unknown;
};
```

Add `replaceActiveSessionSummary(input): Promise<SummaryRow>` to the repository. Implement it inside a transaction:

```ts
await trx
  .updateTable('summaries')
  .set({ status: 'stale', updated_at: timestamp })
  .where('project_id', '=', input.projectId)
  .where('session_id', '=', input.sessionId)
  .where('kind', '=', 'session')
  .where('status', '=', 'active')
  .execute();
```

Then insert a new `kind: 'session'`, `status: 'active'` summary with the provided range ids and metadata.

- [x] **Step 6: Export repository types**

Update `src/main/db/repositories/index.ts` to export:

```ts
export type { ListCompletedMessagesBeforeRecentWindowInput } from './messages';
export type { ReplaceActiveSessionSummaryInput } from './summaries';
```

- [x] **Step 7: Run green repository tests**

Run:

```powershell
npm test -- tests/main/db/repositories.test.ts
```

Expected: PASS.

## Task 2: Summary Refresh Worker

**Files:**
- Create: `tests/main/memory/summary-refresh-worker.test.ts`
- Create: `src/main/memory/summary-refresh-worker.ts`

- [x] **Step 1: Add failing worker tests**

Create `tests/main/memory/summary-refresh-worker.test.ts` following the fixture pattern from `tests/main/memory/memory-extraction-worker.test.ts`.

Test 1: a queued `summary.refresh` job with `details: { recentWindow: 2, limit: 20 }` creates an active session summary from older completed messages, completes the job, stales a previous active summary, and records `summary.refreshed`.

Expected assertions:

```ts
expect(result).toMatchObject({
  status: 'refreshed',
  messageCount: 2,
  summaryId: expect.any(String),
});
expect(activeSummary?.content).toContain('Older user fact');
expect(activeSummary?.content).toContain('Older assistant answer');
expect(activeSummary?.content).not.toContain('Recent user message');
expect(completed).toMatchObject({
  status: 'succeeded',
  progress: 1,
  result_json: expect.objectContaining({ status: 'refreshed', messageCount: 2 }),
});
expect(events).toEqual([
  expect.objectContaining({
    event_type: 'summary.refreshed',
    memory_item_id: null,
    project_id: project.id,
    session_id: session.id,
  }),
]);
expect(JSON.stringify(completed?.result_json)).not.toContain('Older user fact');
```

Test 2: no older completed messages outside the recent window completes with `{ status: 'skipped', messageCount: 0, summaryId: null }`, creates no summary, and records `summary.refresh.skipped`.

Test 3: malformed jobs with missing project or session fail through `jobQueue.fail()` with `Summary refresh job requires project and session scope.`

Test 4: injected summarizer is called with chronological older messages and its returned content is persisted.

- [x] **Step 2: Run red worker tests**

Run:

```powershell
npm test -- tests/main/memory/summary-refresh-worker.test.ts
```

Expected: FAIL because the worker module does not exist.

- [x] **Step 3: Implement worker public types**

Create `src/main/memory/summary-refresh-worker.ts` with:

```ts
export type SummaryRefreshSummarizerInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly messages: readonly MessageRow[];
};

export type SummaryRefreshSummarizerResult = {
  readonly content: string;
  readonly metadata?: unknown;
};

export type SummaryRefreshSummarizer = {
  readonly summarize: (
    input: SummaryRefreshSummarizerInput,
  ) => Promise<SummaryRefreshSummarizerResult>;
};

export type SummaryRefreshWorkerResult =
  | {
      readonly status: 'refreshed';
      readonly summaryId: string;
      readonly messageCount: number;
      readonly rangeStartMessageId: string;
      readonly rangeEndMessageId: string;
    }
  | {
      readonly status: 'skipped';
      readonly summaryId: null;
      readonly messageCount: 0;
      readonly rangeStartMessageId: null;
      readonly rangeEndMessageId: null;
    };
```

- [x] **Step 4: Implement safe job detail parsing**

Defaults:

```ts
const defaultRecentWindow = 50;
const defaultSummaryMessageLimit = 200;
const maxRecentWindow = 100;
const maxSummaryMessageLimit = 500;
```

Parse `job.details_json.recentWindow` and `job.details_json.limit` only when they are finite numbers, clamp them to the max constants, and floor them.

- [x] **Step 5: Implement local deterministic summarizer**

Add `createLocalSummaryRefreshSummarizer()` in the same file. It must not call provider adapters or network APIs. Suggested content:

```ts
[
  'Сжатый контекст старой части диалога.',
  '',
  ...messages.map((message) => `- ${message.role === 'user' ? 'Пользователь' : 'Ассистент'}: ${compactMessageContent(message.content)}`),
].join('\n')
```

Keep the final content bounded to roughly 6000 characters by truncating individual message content and then the full summary.

- [x] **Step 6: Implement `claimAndRunSummaryRefreshJob()`**

Behavior:

1. `claimNext(['summary.refresh'])`.
2. Return `null` if no job is queued.
3. Validate `job.project_id` and `job.session_id`.
4. Update progress to `0.2`, status `Читаем старые сообщения`.
5. Load older completed messages through `repositories.messages.listCompletedMessagesBeforeRecentWindow()`.
6. If no messages: write `summary.refresh.skipped`, complete with skipped result, return skipped result.
7. Update progress to `0.55`, status `Обновляем summary сессии`.
8. Summarize through injected summarizer or default local summarizer.
9. Replace active summary through `repositories.summaries.replaceActiveSessionSummary()`.
10. Add memory event `summary.refreshed` with safe ids/counts/range.
11. Complete the job with the safe result.
12. On error, call `jobQueue.fail(job.id, error)` and return `null`.

- [x] **Step 7: Run green worker tests**

Run:

```powershell
npm test -- tests/main/memory/summary-refresh-worker.test.ts
```

Expected: PASS.

## Task 3: Summary Refresh Runner

**Files:**
- Create: `tests/main/memory/summary-refresh-runner.test.ts`
- Create: `src/main/memory/summary-refresh-runner.ts`

- [x] **Step 1: Add failing runner tests**

Copy the behavioral shape from `tests/main/memory/memory-extraction-runner.test.ts`, but import `createSummaryRefreshRunner`. Tests must prove:

- concurrent `runOnce()` calls share one active claim;
- `start()` is idempotent and `stop()` clears the polling timer;
- `stop()` waits for an active run and no new interval ticks run after stop.

- [x] **Step 2: Run red runner tests**

Run:

```powershell
npm test -- tests/main/memory/summary-refresh-runner.test.ts
```

Expected: FAIL because the runner module does not exist.

- [x] **Step 3: Implement runner**

Create `src/main/memory/summary-refresh-runner.ts` using the same public shape as `MemoryExtractionRunner`:

```ts
export type SummaryRefreshRunner = {
  readonly start: () => void;
  readonly stop: () => Promise<void>;
  readonly runOnce: () => Promise<void>;
  readonly isRunning: () => boolean;
};
```

Use a default interval of `2500` ms, one active promise guard, and `onError` callback behavior identical to `createMemoryExtractionRunner()`.

- [x] **Step 4: Run green runner tests**

Run:

```powershell
npm test -- tests/main/memory/summary-refresh-runner.test.ts
```

Expected: PASS.

## Task 4: Manual Summary Refresh IPC Trigger

**Files:**
- Modify: `tests/main/services/memory-service.test.ts`
- Modify: `tests/shared/ipc-contracts.test.ts`
- Modify: `tests/main/ipc/register-ipc-handlers.test.ts`
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/services/memory-service.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`

- [x] **Step 1: Add failing memory service test**

In `tests/main/services/memory-service.test.ts`, add a test that `refreshSummary()` enqueues a session-scoped `summary.refresh` job:

```ts
await service.refreshSummary({
  projectId: 'project-1',
  sessionId: 'session-1',
  recentWindow: 12,
  limit: 80,
});

expect(enqueue).toHaveBeenCalledWith({
  type: 'summary.refresh',
  scopeType: 'session',
  projectId: 'project-1',
  sessionId: 'session-1',
  userStatus: 'Обновляем summary сессии',
  details: { trigger: 'manual', recentWindow: 12, limit: 80 },
});
```

Add a second assertion that the method throws `Summary refresh queue is unavailable.` when `jobQueue` is missing.

- [x] **Step 2: Add failing IPC contract tests**

In `tests/shared/ipc-contracts.test.ts`, update the memory channel test to expect `memory:refreshSummary`. Add defaults:

```ts
expect(
  ipcContracts['memory:refreshSummary'].input.parse({
    projectId: 'project-1',
    sessionId: 'session-1',
  }),
).toEqual({
  projectId: 'project-1',
  sessionId: 'session-1',
  recentWindow: 50,
  limit: 200,
});
```

Assert invalid `recentWindow: 0` and `limit: 501` are rejected.

- [x] **Step 3: Add failing IPC handler routing tests**

In `tests/main/ipc/register-ipc-handlers.test.ts`:

- extend `MemoryMock` with `refreshSummary`;
- update `createServicesMock()` with a queued `summary.refresh` DTO;
- expect handler registration and disposal for `memory:refreshSummary`;
- route a payload `{ projectId, sessionId, recentWindow: 12, limit: 80 }` and assert `services.memory.refreshSummary` receives parsed defaults/values.

- [x] **Step 4: Run red IPC/service tests**

Run:

```powershell
npm test -- tests/main/services/memory-service.test.ts tests/shared/ipc-contracts.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: FAIL because the method/channel/handler do not exist.

- [x] **Step 5: Add shared IPC contract**

In `src/shared/ipc/contracts.ts`, add:

```ts
export const refreshSummaryInputSchema = z
  .object({
    projectId: entityIdSchema,
    sessionId: entityIdSchema,
    recentWindow: z.number().int().min(1).max(100).default(50),
    limit: z.number().int().min(1).max(500).default(200),
  })
  .strict();
```

Add to `ipcContracts`:

```ts
'memory:refreshSummary': {
  input: refreshSummaryInputSchema,
  output: backgroundJobDtoSchema,
},
```

- [x] **Step 6: Add bridge and handler plumbing**

Update:

- `src/shared/lib/electron-api.ts`: add `refreshSummary` to `MemoryBridge`.
- `src/preload/index.ts`: expose `refreshSummary: (input) => invokeDomain('memory:refreshSummary', input)`.
- `src/main/services/memory-service.ts`: add `refreshSummary()` to `MemoryService` and enqueue the job.
- `src/main/ipc/register-ipc-handlers.ts`: add the handler branch.

- [x] **Step 7: Run green IPC/service tests**

Run:

```powershell
npm test -- tests/main/services/memory-service.test.ts tests/shared/ipc-contracts.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: PASS.

## Task 5: Service Wiring And Chat Runtime Proof

**Files:**
- Modify: `tests/main/services/backend-services.test.ts`
- Modify: `tests/main/chat/memory-context-retriever.test.ts`
- Modify: `src/main/services/index.ts`
- Modify: `src/main/backend.ts`

- [x] **Step 1: Add failing backend service construction test**

In `tests/main/services/backend-services.test.ts`, add or extend tests to prove:

```ts
expect(fixture.backend.services.summaryRefreshRunner).toBeDefined();
expect(fixture.backend.services.summaryRefreshRunner?.isRunning()).toBe(true);
```

Add a service-level enqueue assertion:

```ts
const job = await fixture.backend.services.memory.refreshSummary({
  projectId: project.id,
  sessionId: session.id,
  recentWindow: 10,
  limit: 120,
});

expect(job).toMatchObject({
  type: 'summary.refresh',
  status: 'queued',
  scopeType: 'session',
  projectId: project.id,
  sessionId: session.id,
  userStatus: 'Обновляем summary сессии',
  details: { trigger: 'manual', recentWindow: 10, limit: 120 },
});
```

Extend the dispose test to assert the summary runner stops.

- [x] **Step 2: Add failing chat runtime proof if missing**

In `tests/main/chat/memory-context-retriever.test.ts`, add a small assertion to the existing summary test or a focused test proving the latest active summary row becomes the summary context message:

```ts
expect(context.summary).toBe(summary);
expect(context.summaryMessage?.content).toContain('Пользователь обсуждает Stage 10 memory.');
```

This should already pass after Stage 0; keep it as the Stage 2 integration guard.

- [x] **Step 3: Run red backend wiring tests**

Run:

```powershell
npm test -- tests/main/services/backend-services.test.ts tests/main/chat/memory-context-retriever.test.ts
```

Expected: FAIL only on missing `summaryRefreshRunner` wiring and service method if Task 4 is not applied yet.

- [x] **Step 4: Wire summary refresh runner into backend services**

In `src/main/services/index.ts`:

- import `createSummaryRefreshRunner`, `SummaryRefreshRunner`, and `claimAndRunSummaryRefreshJob`;
- add `summaryRefreshRunner?: SummaryRefreshRunner` to `BackendServices`;
- construct the runner with `claimAndRunSummaryRefreshJob({ repositories, jobQueue })`;
- journal runner errors as:

```ts
{
  level: 'error',
  source: 'job',
  area: 'memory',
  event: 'summary.refresh.runner.failed',
  message: 'Summary refresh runner failed.',
  error,
}
```

Return `summaryRefreshRunner` from `createBackendServices()`.

In `src/main/backend.ts`:

- call `services.summaryRefreshRunner?.start()` after `memoryExtractionRunner?.start()`;
- await `services.summaryRefreshRunner?.stop()` during dispose.

- [x] **Step 5: Run green backend wiring tests**

Run:

```powershell
npm test -- tests/main/services/backend-services.test.ts tests/main/chat/memory-context-retriever.test.ts
```

Expected: PASS.

## Task 6: Targeted Verification And Plan Update

**Files:**
- Modify: `00plans/v1-1-stage-2-summary-refresh-pipeline-plan.md`

- [x] **Step 1: Run targeted Stage 2 verification**

Run:

```powershell
npm test -- tests/main/memory/summary-refresh-worker.test.ts tests/main/memory/summary-refresh-runner.test.ts tests/main/services/memory-service.test.ts tests/shared/ipc-contracts.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/backend-services.test.ts tests/main/chat/memory-context-retriever.test.ts tests/main/db/repositories.test.ts
```

Expected: all listed test files pass.

Verification notes:

- 2026-05-22: `npm test -- tests/main/memory/summary-refresh-worker.test.ts tests/main/memory/summary-refresh-runner.test.ts tests/main/services/memory-service.test.ts tests/shared/ipc-contracts.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/backend-services.test.ts tests/main/chat/memory-context-retriever.test.ts tests/main/db/repositories.test.ts` passed: 8 files, 141 tests.
- During integration review, `tests/main/db/repositories.test.ts` exposed that `listCompletedMessagesBeforeRecentWindow()` was capped at 100 through the generic public message limit. Added a red regression test for 105 messages, then split summary-query limit normalization to allow up to 500; the repository test passed afterward.
- Worker concern resolved by adding a Postgres-backed worker test in `tests/main/memory/summary-refresh-worker.test.ts`, in addition to the fake repository harness.
- Code review follow-up added a red concurrency regression for parallel active summary replacement. The red run produced multiple active summaries; the fix added a session-scoped advisory transaction lock in the summaries repository. Post-review targeted verification passed: 8 files, 142 tests.

- [x] **Step 2: Run project-required verification**

Run:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
git diff --check
```

Expected: all commands exit with code 0 and `git diff --check` prints nothing.

Verification notes:

- 2026-05-22: `npm run typecheck` passed.
- 2026-05-22: `npm run lint` passed.
- 2026-05-22: `npm run test` passed: 97 files, 681 tests after the concurrency regression was added.
- 2026-05-22: `npm run build` passed.
- 2026-05-22: `git diff --check` passed with no output.

- [x] **Step 3: Inspect final diff**

Run:

```powershell
git diff --cached -- 00plans/v1-1-stage-2-summary-refresh-pipeline-plan.md src/main/db/repositories/messages.ts src/main/db/repositories/summaries.ts src/main/db/repositories/index.ts src/main/memory/summary-refresh-worker.ts src/main/memory/summary-refresh-runner.ts src/main/services/memory-service.ts src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/ipc/register-ipc-handlers.ts src/main/services/index.ts src/main/backend.ts tests/main/memory/summary-refresh-worker.test.ts tests/main/memory/summary-refresh-runner.test.ts tests/main/db/repositories.test.ts tests/main/services/memory-service.test.ts tests/shared/ipc-contracts.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/backend-services.test.ts tests/main/chat/memory-context-retriever.test.ts
```

Expected: diff is limited to the Stage 2 summary refresh pipeline, typed manual trigger, worker/runner wiring, tests, and this plan checklist.

Verification notes:

- 2026-05-22: `git diff --stat` and targeted staged diff reviewed. Diff is limited to Stage 2 summary refresh pipeline files, tests, and this plan update.
- 2026-05-22 code review follow-up: updated the final-diff command to use `git diff --cached -- ...`, matching the staged review workflow.

## Acceptance Checklist

- [x] `memory:refreshSummary` enqueues a durable `summary.refresh` session job.
- [x] The job payload defaults to `recentWindow: 50` and `limit: 200`.
- [x] The summary worker claims only `summary.refresh` jobs.
- [x] The worker rejects malformed jobs without project/session scope through normal job failure.
- [x] The worker reads completed older user/assistant messages outside the recent window.
- [x] The worker does not summarize `system`, `tool`, `pending`, `streaming`, or `error` messages.
- [x] A queued job with older messages produces one active session summary.
- [x] Previous active session summaries for the same session become `stale`.
- [x] Re-running refresh does not leave multiple active session summaries.
- [x] A queued job with no older messages succeeds as skipped and does not create an empty summary.
- [x] Summary events are recorded as `summary.refreshed` or `summary.refresh.skipped`.
- [x] Job results and event payloads do not contain raw message text or summary content.
- [x] Chat runtime continues to include the latest active summary through the existing memory context retriever.
- [x] Runner starts with backend services and stops during backend dispose.
- [x] Failed summary jobs fail visibly in background jobs and do not affect chat send.

## Not In This Stage

- Automatic summary refresh after chat completion.
- User-facing button in the memory drawer or settings screen.
- External provider-backed summary generation.
- Local model packaging or selected local model execution.
- Summary editing UI.
- Summary semantic indexing.
- Token-aware summary budget beyond deterministic character bounds.

## Critical Analysis

- Manual-first trigger intentionally narrows scope. It gives Stage 2 a durable pipeline without surprising users with implicit model work.
- The deterministic local summarizer is not intelligent, but it proves the boundary, persistence semantics, job behavior, and runtime inclusion. A local model can replace it through the same `SummaryRefreshSummarizer` interface.
- The active summary replacement should be transactional; otherwise a worker crash could leave zero or multiple active summaries.
- The older-message query must be based on completed `user`/`assistant` messages, not all rows, because chat send creates transient streaming assistant rows.
- Job result/event redaction matters because Stage 1 debug UX reads journal/events surfaces; Stage 2 should not introduce a new raw-message leak.
- The runner mirrors `memoryExtractionRunner`. A future generic polling runner could remove duplication, but Stage 2 keeps the implementation obvious and low-risk.

## Self-Review Notes

- Spec coverage: this plan covers the rough Stage 2 items: durable `summary.refresh` job, worker, older-message reading outside the recent window, active summary replacement, visible job/event failures, manual trigger policy, pluggable local summarizer, and runtime inclusion proof.
- Placeholder scan: no task relies on unspecified files, commands, or acceptance rules.
- Type consistency: job scope uses existing `session`; summary status values match `SummaryRow['status']`; IPC output reuses `backgroundJobDtoSchema`; worker result uses safe ids/counts/ranges.
- Risk: `memory:refreshSummary` is not yet surfaced in UI. This is acceptable for Stage 2 because the goal is backend pipeline activation; UI controls belong to a later settings/review stage.

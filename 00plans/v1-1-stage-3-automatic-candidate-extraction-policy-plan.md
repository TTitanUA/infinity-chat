# Infinity Chat v1.1 Stage 3 Automatic Candidate Extraction Policy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Follow TDD: write or update the failing test first, run it red, implement, then run it green.

**Goal:** move memory candidate discovery from manual-only extraction to a predictable background policy that runs after successful assistant completions, coalesces duplicate work, and still writes only reviewable candidates.

**Architecture:** keep candidate extraction behind the existing durable `memory.extract` job and Postgres repository idempotency. Chat runtime calls a small backend-only extraction policy after a completed assistant response. The policy decides whether to enqueue a delayed session-scoped extraction job, skips disabled memory and already queued extraction work, and journals policy decisions without blocking chat. The extraction worker keeps the deterministic marker extractor as production v0, but now runs through a pluggable extractor interface so tests and later local-model extractors can be added without changing job orchestration.

**Tech Stack:** Electron main process, TypeScript, Kysely/Postgres, durable Postgres jobs, typed project configuration, Vitest.

---

## Product Decisions

- Automatic extraction is backend-only in Stage 3. No project settings UI is added yet.
- Automatic extraction follows the existing project memory enabled flag. If memory is disabled, chat still completes and extraction is skipped.
- Automatic extraction runs after a successful assistant message is persisted as `complete`; failed provider streams do not enqueue extraction.
- The automatic job uses the existing `memory.extract` worker and creates only `memory_candidates`.
- Manual `memory:extractCandidates` remains unchanged and keeps priority over automatic queued work.
- Coalescing is conservative: if a queued `memory.extract` job already exists for the same project/session, the policy skips enqueue. Repository idempotency still makes repeated/running jobs harmless.
- The automatic job is delayed briefly with `runAfter`, so a burst of chat turns can be handled by one recent-message extraction job.
- Job details contain ids and trigger metadata only: `trigger`, `source`, `runId`, `userMessageId`, `assistantMessageId`, and `limit`. They do not contain raw message content.
- The default production extractor remains `explicit-marker-v0`. A deterministic `local-mock-v0` extractor is added for tests and future local extractor wiring, but is not enabled by default.

## Current Baseline

- `src/main/services/memory-service.ts` manually enqueues `memory.extract`.
- `src/main/memory/memory-extraction-worker.ts` claims `memory.extract`, reads recent messages, calls `extractMemoryCandidatesFromMessages()`, and persists candidates through `createMemoryCandidatesFromExtraction()`.
- `src/main/memory/memory-candidate-extractor.ts` contains marker-only extraction logic.
- `src/main/db/repositories/memory.ts` already writes extracted candidates idempotently by extractor, scope, source, type, and normalized content.
- `src/main/services/chat-runtime-service.ts` persists user and assistant messages and already reads the project memory enabled flag for retrieval.
- `src/main/services/index.ts` constructs the existing memory extraction runner and job queue.

## File Structure

- Create: `src/main/memory/memory-extraction-policy.ts`
  - Owns automatic extraction policy decisions and enqueue/coalescing behavior.
- Modify: `src/main/services/chat-runtime-service.ts`
  - Calls the policy after assistant completion and journals non-fatal policy failures.
- Modify: `src/main/services/index.ts`
  - Wires the policy into chat runtime with the real Postgres job queue.
- Modify: `src/main/memory/memory-candidate-extractor.ts`
  - Adds the extractor interface, explicit marker extractor adapter, and deterministic local/mock extractor.
- Modify: `src/main/memory/memory-extraction-worker.ts`
  - Accepts injected extractors while keeping marker extractor as the default.
- Test: `tests/main/memory/memory-extraction-policy.test.ts`
- Modify: `tests/main/services/chat-runtime-service.test.ts`
- Modify: `tests/main/memory/memory-candidate-extractor.test.ts`
- Modify: `tests/main/memory/memory-extraction-worker.test.ts`
- Modify: `tests/main/services/backend-services.test.ts`
- Modify: `00plans/v1-1-stage-3-automatic-candidate-extraction-policy-plan.md`

## Task 1: Pluggable Candidate Extractors

**Files:**
- Modify: `tests/main/memory/memory-candidate-extractor.test.ts`
- Modify: `src/main/memory/memory-candidate-extractor.ts`

- [x] **Step 1: Add failing extractor interface tests**

Add tests proving:

```ts
expect(explicitMarkerMemoryCandidateExtractor.name).toBe('explicit-marker-v0');
```

and:

```ts
const candidates = extractMemoryCandidatesFromMessages(
  [message({ id: 'message-user', content: 'mock-memory[preference]: любит короткие ответы' })],
  { projectId: 'project-1', sessionId: 'session-1' },
  { extractors: [localMockMemoryCandidateExtractor] },
);

expect(candidates).toEqual([
  expect.objectContaining({
    type: 'preference',
    content: 'любит короткие ответы',
    metadata: expect.objectContaining({ extractor: 'local-mock-v0' }),
  }),
]);
```

Add a test that duplicate normalized content emitted by two extractors is kept once.

- [x] **Step 2: Run red extractor tests**

Run:

```powershell
npm test -- tests/main/memory/memory-candidate-extractor.test.ts
```

Expected: FAIL because the interface and local/mock extractor do not exist.

- [x] **Step 3: Implement extractor interface and adapters**

In `src/main/memory/memory-candidate-extractor.ts`, add:

```ts
export type MemoryCandidateExtractorInput = {
  readonly messages: readonly MessageRow[];
  readonly scope: ExtractMemoryCandidatesScope;
};

export type MemoryCandidateExtractor = {
  readonly name: string;
  readonly extract: (
    input: MemoryCandidateExtractorInput,
  ) => readonly CreateMemoryCandidateInput[];
};
```

Export:

- `explicitMarkerMemoryCandidateExtractor`;
- `localMockMemoryCandidateExtractor`;
- `extractMemoryCandidatesFromMessages(messages, scope, options?)`.

The default extractor list must remain `[explicitMarkerMemoryCandidateExtractor]`. The local mock extractor should parse only complete `user`/`assistant` lines shaped like:

```text
mock-memory[preference]: любит короткие ответы
mock-memory[fact]: проект называется Infinity Chat
```

It must create project-scoped message candidates with metadata:

```ts
{
  extractor: 'local-mock-v0',
  sourceRole: message.role,
  marker: 'mock-memory',
}
```

- [x] **Step 4: Run green extractor tests**

Run:

```powershell
npm test -- tests/main/memory/memory-candidate-extractor.test.ts
```

Expected: PASS.

Verification notes:

- 2026-05-22: worker red run failed as expected before implementation.
- 2026-05-22: worker green run `npm test -- tests/main/memory/memory-candidate-extractor.test.ts` passed: 8 tests.
- 2026-05-22: spec review passed after follow-up fixes.
- 2026-05-22: code-quality review passed after formatting fix with `npx prettier --write src/main/memory/memory-candidate-extractor.ts tests/main/memory/memory-candidate-extractor.test.ts`.

## Task 2: Worker Extractor Injection

**Files:**
- Modify: `tests/main/memory/memory-extraction-worker.test.ts`
- Modify: `src/main/memory/memory-extraction-worker.ts`

- [x] **Step 1: Add failing worker injection test**

Add a test that calls `claimAndRunMemoryExtractionJob()` with:

```ts
extractors: [localMockMemoryCandidateExtractor]
```

and a recent message:

```text
mock-memory[fact]: Stage 3 runs automatic extraction through jobs.
```

Assert one pending candidate is persisted with metadata extractor `local-mock-v0`.

- [x] **Step 2: Run red worker tests**

Run:

```powershell
npm test -- tests/main/memory/memory-extraction-worker.test.ts
```

Expected: FAIL because worker dependencies do not accept extractors.

- [x] **Step 3: Inject extractors into worker**

Extend `MemoryExtractionWorkerDependencies`:

```ts
readonly extractors?: readonly MemoryCandidateExtractor[];
```

Pass the optional extractors into `extractMemoryCandidatesFromMessages()`. Keep the default behavior unchanged when no extractor list is supplied.

- [x] **Step 4: Run green worker tests**

Run:

```powershell
npm test -- tests/main/memory/memory-extraction-worker.test.ts
```

Expected: PASS.

Verification notes:

- 2026-05-22: worker red run failed as expected with zero extracted candidates before injector wiring.
- 2026-05-22: worker green run `npm test -- tests/main/memory/memory-extraction-worker.test.ts` passed: 5 tests.
- 2026-05-22: spec review passed.
- 2026-05-22: code-quality review passed with no required fixes.

## Task 3: Automatic Extraction Policy

**Files:**
- Create: `tests/main/memory/memory-extraction-policy.test.ts`
- Create: `src/main/memory/memory-extraction-policy.ts`

- [x] **Step 1: Add failing policy tests**

Create tests proving:

1. Memory disabled skips enqueue:

```ts
const result = await policy.afterAssistantCompletion({
  projectId: 'project-1',
  sessionId: 'session-1',
  runId: 'run-1',
  userMessageId: 'user-1',
  assistantMessageId: 'assistant-1',
  memoryEnabled: false,
});

expect(result).toEqual({ status: 'skipped', reason: 'memory-disabled' });
expect(enqueue).not.toHaveBeenCalled();
```

2. Existing queued `memory.extract` for the same project/session skips enqueue.
3. No existing queued extraction enqueues a delayed session job with:

```ts
{
  type: 'memory.extract',
  scopeType: 'session',
  projectId: 'project-1',
  sessionId: 'session-1',
  userStatus: 'Ищем кандидаты памяти',
  details: {
    trigger: 'automatic',
    source: 'chat-completion',
    runId: 'run-1',
    userMessageId: 'user-1',
    assistantMessageId: 'assistant-1',
    limit: 30,
  },
  priority: -10,
  runAfter: expect.any(Date),
}
```

4. Policy records a safe debug journal event for enqueued and skipped decisions.

- [x] **Step 2: Run red policy tests**

Run:

```powershell
npm test -- tests/main/memory/memory-extraction-policy.test.ts
```

Expected: FAIL because the policy module does not exist.

- [x] **Step 3: Implement policy module**

Create `src/main/memory/memory-extraction-policy.ts` with:

```ts
export type MemoryExtractionPolicyResult =
  | { readonly status: 'enqueued'; readonly jobId: string }
  | { readonly status: 'skipped'; readonly reason: 'memory-disabled' | 'already-queued' };

export type MemoryExtractionPolicy = {
  readonly afterAssistantCompletion: (
    input: MemoryExtractionPolicyInput,
  ) => Promise<MemoryExtractionPolicyResult>;
};
```

Implementation rules:

- default `limit` is `30`;
- default `debounceMs` is `3000`;
- inspect `jobQueue.listActive()` for queued `memory.extract` jobs matching project/session;
- skip if a queued job exists;
- enqueue automatic jobs with priority `-10` and `runAfter = now + debounceMs`;
- journal event `memory.extraction_policy.evaluated` with ids/status/reason/jobId only;
- do not include raw message content.

- [x] **Step 4: Run green policy tests**

Run:

```powershell
npm test -- tests/main/memory/memory-extraction-policy.test.ts
```

Expected: PASS.

Verification notes:

- 2026-05-22: policy red run failed as expected before module creation.
- 2026-05-22: policy green run `npm test -- tests/main/memory/memory-extraction-policy.test.ts` passed after initial implementation: 5 tests.
- 2026-05-22: code review found in-process concurrent enqueue race, skipped journal `jobId` consistency gap, and missing config/journal-failure tests. Added in-flight coalescing keyed by project/session, top-level `jobId` for known skipped jobs, limit/debounce normalization, journal failure coverage, and custom config coverage.
- 2026-05-22: second review found concurrent already-queued journal `jobId` gap. Added private `knownJobId` in in-flight evaluations and a deferred `listActive()` concurrency test.
- 2026-05-22: final policy test run passed: `npm test -- tests/main/memory/memory-extraction-policy.test.ts`, 10 tests.
- 2026-05-22: `npm run typecheck` passed after fixing extractor metadata spreading to handle `unknown` safely.
- 2026-05-22: final Task 3 code-quality review passed.

## Task 4: Chat Runtime And Backend Wiring

**Files:**
- Modify: `tests/main/services/chat-runtime-service.test.ts`
- Modify: `tests/main/services/backend-services.test.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `src/main/services/index.ts`

- [x] **Step 1: Add failing chat runtime tests**

Add tests proving:

- after successful assistant completion, the runtime calls `memoryExtractionPolicy.afterAssistantCompletion()` with project/session/run/user/assistant ids and `memoryEnabled: true`;
- no extraction call is made when the provider stream fails;
- if the policy throws, chat still returns the completed assistant message and journals `chat.memory_extraction_policy.failed`.

- [x] **Step 2: Add failing backend wiring test**

Extend `tests/main/services/backend-services.test.ts` to create a chat project with mock provider/model, send:

```text
Запомни: авто-extraction должна поставить job.
```

then assert an active queued `memory.extract` job exists with:

```ts
details: expect.objectContaining({
  trigger: 'automatic',
  source: 'chat-completion',
  runId: expect.any(String),
})
```

The test should stop the runner before sending if it would otherwise claim jobs too quickly.

- [x] **Step 3: Run red chat/backend tests**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts
```

Expected: FAIL because chat runtime does not call the policy and services do not wire it.

- [x] **Step 4: Implement chat runtime integration**

Add optional dependency:

```ts
readonly memoryExtractionPolicy?: MemoryExtractionPolicy;
```

After assistant message is updated to `complete` and the completed stream event is emitted, call the policy with:

```ts
{
  projectId: project.id,
  sessionId: session.id,
  runId,
  userMessageId: userMessage.id,
  assistantMessageId: assistantMessage.id,
  memoryEnabled,
}
```

Wrap the call in a safe helper so enqueue failures never turn a successful chat completion into a failed chat request. Journal failures as warn-level chat events.

- [x] **Step 5: Wire policy into backend services**

In `src/main/services/index.ts`, create:

```ts
const memoryExtractionPolicy = createMemoryExtractionPolicy({ jobQueue, journal });
```

Pass it to `createChatRuntimeService()` inside the existing context dependencies object.

- [x] **Step 6: Run green chat/backend tests**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts
```

Expected: PASS.

Verification notes:

- 2026-05-22: chat/backend red run failed as expected with 3 new failing Task 4 tests before policy wiring.
- 2026-05-22: initial green run passed after chat runtime and backend service wiring: `npm test -- tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts`, 2 files, 38 tests.
- 2026-05-22: code-quality review found that awaiting policy work could delay completed chat responses and that provider response journaling should stay before policy side effects. Adjusted runtime to journal `provider.chat.response` first and schedule policy execution non-blockingly with a safe failure helper.
- 2026-05-22: added non-blocking policy coverage and async failure-journal coverage; final targeted run passed: `npm test -- tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts`, 2 files, 40 tests.
- 2026-05-22: `npx prettier --check src/main/services/chat-runtime-service.ts tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts` passed.
- 2026-05-22: `git diff --check -- src/main/services/chat-runtime-service.ts tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts` passed.

## Task 5: Targeted And Project Verification

**Files:**
- Modify: `00plans/v1-1-stage-3-automatic-candidate-extraction-policy-plan.md`

- [x] **Step 1: Run targeted Stage 3 verification**

Run:

```powershell
npm test -- tests/main/memory/memory-candidate-extractor.test.ts tests/main/memory/memory-extraction-worker.test.ts tests/main/memory/memory-extraction-policy.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts tests/main/services/memory-service.test.ts tests/main/db/memory-repository.test.ts
```

Expected: all listed tests pass.

Verification notes:

- 2026-05-22: `npm test -- tests/main/memory/memory-candidate-extractor.test.ts tests/main/memory/memory-extraction-worker.test.ts tests/main/memory/memory-extraction-policy.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts tests/main/services/memory-service.test.ts tests/main/db/memory-repository.test.ts` passed: 7 files, 97 tests.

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
- 2026-05-22: `npm run test` passed: 98 files, 702 tests.
- 2026-05-22: `npm run build` passed.
- 2026-05-22: `git diff --check` passed with no output.

- [x] **Step 3: Commit**

After verification passes, stage and commit the Stage 3 changes in the current branch:

```powershell
git status --short
git add 00plans/v1-1-stage-3-automatic-candidate-extraction-policy-plan.md src/main/memory/memory-candidate-extractor.ts src/main/memory/memory-extraction-worker.ts src/main/memory/memory-extraction-policy.ts src/main/services/chat-runtime-service.ts src/main/services/index.ts tests/main/memory/memory-candidate-extractor.test.ts tests/main/memory/memory-extraction-worker.test.ts tests/main/memory/memory-extraction-policy.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts
git commit -m "feat: add automatic memory extraction policy"
```

## Acceptance Checklist

- [x] Chat completion can enqueue a `memory.extract` job according to policy.
- [x] Automatic enqueue happens only after successful assistant completion.
- [x] Memory disabled skips automatic extraction.
- [x] Duplicate queued extraction jobs for the same project/session are avoided.
- [x] Manual `memory:extractCandidates` behavior remains unchanged.
- [x] Candidate creation remains idempotent through repository extraction persistence.
- [x] Extraction still writes candidates, not canonical memory items.
- [x] Marker extractor remains deterministic production v0.
- [x] Extractor interface supports injected extractor implementations.
- [x] Local/mock extractor exists for tests and is not enabled by default.
- [x] Policy/job details and journal entries do not contain raw message content.

## Not In This Stage

- Project settings UI for automatic extraction.
- App-wide Memory settings tab controls.
- External provider-backed memory analysis.
- Real local model extraction.
- Automatic canonical memory writes.
- Candidate review UI improvements.

## Critical Analysis

- Stage 3 deliberately avoids adding settings UI until backend behavior is stable. This follows the rough-plan wording and prevents exposing a switch whose operational semantics are still changing.
- Automatic extraction will still be low-intelligence because the default extractor is marker-only. That is acceptable: this stage proves policy, coalescing, job behavior, and the extractor boundary without hidden model calls.
- Coalescing queued jobs is enough for predictable behavior because the worker reads recent messages at claim time and repository idempotency makes repeated extraction harmless. Running jobs may still overlap with later completions; this is safer than risking missed extraction forever.
- Chat runtime must not fail after a successful provider response merely because background job enqueue failed. The correct failure surface is journal/background-job observability, not a broken chat send.
- The policy must only store ids/metadata in job details. Raw user/assistant content remains in `messages`, not duplicated into job rows or journal payloads.

## Self-Review Notes

- Spec coverage: this plan covers Stage 3 work items: post-completion trigger, debounce/coalescing, candidates-only writes, marker extractor preservation, pluggable extractor interface, local/mock extractor, manual extraction compatibility, and idempotency verification.
- Placeholder scan: no tasks rely on TBD files or unspecified commands.
- Type consistency: policy dependency is backend-only; job type remains `memory.extract`; job details use existing JSON-safe ids; candidate types match `MemoryCandidateRow['type']`.
- Scope risk: backend-only automatic extraction means users cannot disable automatic extraction separately from memory yet. That is intentional for this stage and should be revisited in Stage 8 settings.

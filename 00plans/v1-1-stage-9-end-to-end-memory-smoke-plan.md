# Infinity Chat v1.1 Stage 9 End-To-End Memory Smoke Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Follow TDD: write or update the failing test first, run it red, implement, then run it green.

**Goal:** add a stable Playwright Electron smoke that proves a user-visible memory loop works from manual pinned memory through chat runtime context, candidate extraction/review, and a second chat request.

**Architecture:** reuse the existing e2e Electron fixture, isolated Postgres schema, mock provider, memory drawer, background job runner, and journal/debug payloads. The smoke drives the real UI for setup, project creation, memory creation, chat send, extraction, candidate approval, and context inspection. Backend support additions stay test-only in `tests/e2e/support/*`; production behavior should not change unless a failing regression test proves the mock provider needs a deterministic memory-aware assertion path.

**Tech Stack:** Electron, React, TypeScript, Playwright Electron, Postgres e2e schema, Qdrant/file-vault local services, mock provider, typed IPC, durable Postgres jobs, Vitest.

---

## Product Decisions

- Work stays in the current branch `v1.1-chat-memory`.
- No new worktree or branch is created.
- Stage 9 is a smoke and docs stage, not a new memory feature stage.
- The e2e should prefer stable evidence from the journal memory-context payload over teaching the mock provider to echo hidden memory content.
- Mock provider behavior should remain deterministic and non-leaky. If a provider test is added, it should verify current deterministic streaming unless implementation discovers a concrete need for a memory-aware test hook.
- The smoke must not require external network providers or real user credentials.
- The smoke may require local dev services already required by existing e2e: Postgres, Qdrant, and file-vault through `npm run docker:dev:up`.
- Manual memory creation and candidate approval must happen through the UI to cover the user-facing loop.
- Extraction can use the existing explicit marker extractor (`Запомни: ...`, `Правило: ...`, etc.) so the smoke is deterministic.
- Context verification should assert safe identifiers/previews exposed through the memory drawer context/debug tab and/or journal rows, not raw provider payload memory content.
- Docs update happens only after the smoke and targeted checks pass.

## Current Baseline

- `tests/e2e/support/electron-test.ts` launches the built Electron main entry at `out/main/index.js`, creates a temp userData profile, wires `INFINITY_POSTGRES_SEARCH_PATH`, and waits for local services.
- `tests/e2e/support/postgres.ts` creates isolated e2e schemas and can seed an enabled mock provider plus a selected chat model.
- `tests/e2e/first-launch-chat-smoke.spec.ts` already covers setup, project creation, mock chat send, file upload, search, and settings.
- Memory drawer is reachable from a chat session with `Ctrl+K -> память` or the chat memory button.
- Memory drawer already supports manual create, pin, extraction trigger, candidates tab, quick approval, and context/debug tab.
- Runtime journals `chat.memory_context.retrieved` with safe memory ids, scopes, source types, selection/dropped decisions, and no raw memory content.
- Memory extraction worker is started in Electron main and claims `memory.extract` jobs every 2500 ms.
- Default extraction reads explicit markers from complete user/assistant messages and persists pending candidates.
- Stage 8 memory settings default automatic extraction to enabled, but manual extraction remains available and deterministic.
- `00docs/v1-ready-functionality.md` still describes Memory as v1 baseline and says Settings -> Memory is a placeholder, which is stale after Stage 8.

## File Structure

- Create: `tests/e2e/chat-memory-smoke.spec.ts`
  - End-to-end UI smoke for setup, project creation, manual pinned memory, first chat, context-debug verification, extraction, candidate approval, second chat, and context-debug verification.
- Modify: `tests/e2e/support/electron-test.ts`
  - Add small e2e helpers only if they reduce duplication and are broadly useful, such as setup/project creation helpers. Keep existing fixtures compatible.
- Modify: `tests/e2e/support/services.ts`
  - Add polling helpers only if needed to wait for memory jobs/candidates through the e2e schema. Keep service readiness behavior unchanged.
- Modify: `tests/e2e/support/postgres.ts`
  - Add narrow helper methods only if direct DB assertions are needed for journal/candidate/job stability. Do not leak test SQL into production code.
- Modify: `tests/main/providers/mock-provider-adapter.test.ts`
  - Modify only if the implementation changes mock-provider behavior or adds a test-only diagnostic option.
- Modify: `00docs/v1-ready-functionality.md`
  - Update Memory and Settings sections to distinguish the v1 baseline from completed v1.1 memory loop coverage and remove the stale Memory Settings placeholder claim.
- Modify: `00plans/v1-1-stage-9-end-to-end-memory-smoke-plan.md`
  - Keep checklist and verification notes current during execution.

## Task 1: E2E Support Helpers And Baseline Red Smoke

**Files:**
- Create: `tests/e2e/chat-memory-smoke.spec.ts`
- Modify: `tests/e2e/support/electron-test.ts`
- Modify: `tests/e2e/support/services.ts`
- Modify: `tests/e2e/support/postgres.ts`
- Modify: `00plans/v1-1-stage-9-end-to-end-memory-smoke-plan.md`

- [x] **Step 1: Add a failing e2e smoke skeleton**

Create `tests/e2e/chat-memory-smoke.spec.ts` with the existing e2e fixture:

```ts
import { expect, test } from './support/electron-test';

test('memory create extract review and runtime context loop works with mock provider', async ({
  e2eDb,
  page,
}) => {
  const provider = await e2eDb.seedMockProvider();

  await completeSetup(page);
  await createChatProject(page, {
    chatModelId: provider.chatModelId,
    name: 'E2E Memory Smoke',
  });

  await openMemoryDrawer(page);
  await createPinnedMemory(page, 'Pinned smoke memory: always mention the blue lantern.');
  await sendChatMessage(page, 'memory smoke ping');
  await expect(page.getByText('Mock ответ: memory smoke ping')).toBeVisible();
});
```

Expected red run:

```powershell
npm run build
npm run test:e2e -- tests/e2e/chat-memory-smoke.spec.ts
```

Expected: FAIL because helper functions and assertions are not implemented.

- [x] **Step 2: Factor or add local UI helper functions**

Prefer local helper functions in the spec unless more than one e2e spec needs them:

```ts
async function completeSetup(page: Page): Promise<void> { ... }
async function createChatProject(page: Page, input: { readonly chatModelId: string; readonly name: string }): Promise<void> { ... }
async function openMemoryDrawer(page: Page): Promise<Locator> { ... }
async function createPinnedMemory(page: Page, content: string): Promise<void> { ... }
async function sendChatMessage(page: Page, content: string): Promise<void> { ... }
```

Use the same accessible labels already used in `tests/e2e/first-launch-chat-smoke.spec.ts`:

- `Первичная настройка`
- `Начать настройку`
- `Настроить позже`
- `Проекты`
- `Новый проект`
- `Название проекта`
- `E2E Mock Provider`
- `Модель чата`
- `Создать проект`
- `Напишите сообщение...`

For memory:

- open with `Control+K`, command `память`, `Enter`;
- assert `complementary` named `Память проекта`;
- create with button `Добавить запись памяти`;
- fill textarea labelled `Новая запись памяти`;
- check `Закрепить`;
- submit `Добавить`.

- [x] **Step 3: Add support polling only if UI waiting is insufficient**

If extraction/job timing needs direct DB stability, add narrow helpers to `E2ePostgresSchema`, for example:

```ts
readonly waitForPendingMemoryCandidate: (input: {
  readonly projectName: string;
  readonly content: string;
}) => Promise<{ readonly id: string }>;
readonly listMemoryContextJournalEntries: (input: {
  readonly projectName: string;
}) => Promise<readonly unknown[]>;
```

Keep polling bounded with a 10 second timeout and 150-250 ms interval. If UI assertions are stable without DB helpers, leave support files unchanged.

- [x] **Step 4: Run green baseline smoke segment**

Run:

```powershell
npm run build
npm run test:e2e -- tests/e2e/chat-memory-smoke.spec.ts
```

Expected: PASS through manual pinned memory creation and first mock chat response, or fail only at later not-yet-implemented memory context assertions.

## Task 2: Runtime Context Assertions For Manual Pinned Memory

**Files:**
- Modify: `tests/e2e/chat-memory-smoke.spec.ts`
- Modify: `tests/e2e/support/postgres.ts` only if direct journal polling is needed.
- Modify: `00plans/v1-1-stage-9-end-to-end-memory-smoke-plan.md`

- [x] **Step 1: Add failing context-debug assertion for manual pinned memory**

After the first chat response, open the memory drawer context tab and assert the last run shows pinned memory:

```ts
await openMemoryDrawer(page);
await page.getByRole('tab', { name: 'Контекст' }).click();
await expect(page.getByText('Pinned smoke memory: always mention the blue lantern.')).toBeVisible();
await expect(page.getByText('Память включена')).toBeVisible();
```

If the UI text is too asynchronous, poll the journal through `e2eDb` and assert the latest `chat.memory_context.retrieved` payload contains a pinned ref for the created memory id. The assertion should not require raw memory content in provider request journal payloads.

Expected red run:

```powershell
npm run test:e2e -- tests/e2e/chat-memory-smoke.spec.ts
```

Expected: FAIL until the spec waits at the correct UI state or support polling exists.

- [x] **Step 2: Make the context assertion stable**

Use Playwright web-first assertions from the current docs:

```ts
await expect(page.getByRole('tab', { name: 'Контекст' })).toBeVisible();
await page.getByRole('tab', { name: 'Контекст' }).click();
await expect(page.getByText('Закрепленная')).toBeVisible();
await expect(page.getByText(/blue lantern/i)).toBeVisible();
```

If multiple context runs exist, rely on the latest run shown by the drawer. Avoid fixed sleeps.

- [x] **Step 3: Verify provider request does not leak memory content if DB journal is used**

If DB journal helpers are added, assert:

```ts
expect(JSON.stringify(providerRequestPayload)).not.toContain('blue lantern');
expect(JSON.stringify(providerRequestPayload)).toContain('[redacted:memory-context]');
```

This mirrors the main-service safety tests and keeps Stage 9 smoke privacy-aware.

- [x] **Step 4: Run green manual memory context smoke**

Run:

```powershell
npm run test:e2e -- tests/e2e/chat-memory-smoke.spec.ts
```

Expected: PASS through manual pinned memory and memory context visibility.

## Task 3: Extraction, Candidate Approval, And Second Runtime Context

**Files:**
- Modify: `tests/e2e/chat-memory-smoke.spec.ts`
- Modify: `tests/e2e/support/services.ts` or `tests/e2e/support/postgres.ts` only if bounded polling helpers are required.
- Modify: `00plans/v1-1-stage-9-end-to-end-memory-smoke-plan.md`

- [x] **Step 1: Add failing extraction and candidate approval flow**

Send a deterministic marker message:

```ts
const extractedContent = 'Approved smoke memory: prefer numbered summaries.';
await sendChatMessage(page, `Запомни: ${extractedContent}`);
await expect(page.getByText(`Mock ответ: Запомни: ${extractedContent}`)).toBeVisible();
```

Then drive the memory drawer:

```ts
await openMemoryDrawer(page);
await page.getByRole('button', { name: 'Найти кандидаты' }).click();
await page.getByRole('tab', { name: 'Кандидаты' }).click();
await expect(page.getByText(extractedContent)).toBeVisible();
await page.getByRole('button', { name: 'Подтвердить' }).click();
await page.getByRole('tab', { name: 'Записи' }).click();
await expect(page.getByText(extractedContent)).toBeVisible();
```

Expected red run:

```powershell
npm run test:e2e -- tests/e2e/chat-memory-smoke.spec.ts
```

Expected: FAIL until the test waits correctly for the background extraction runner and candidate list invalidation.

- [x] **Step 2: Add bounded extraction wait**

Prefer UI-visible waiting:

```ts
await expect(page.getByText('Ищем кандидаты памяти...')).toBeVisible();
await page.getByRole('tab', { name: 'Кандидаты' }).click();
await expect(page.getByText(extractedContent)).toBeVisible({ timeout: 15_000 });
```

If UI polling is flaky, add `e2eDb.waitForMemoryCandidate({ content: extractedContent })` and then invalidate/refocus the drawer by switching tabs or reopening it.

- [x] **Step 3: Add second chat context assertion**

After approving the candidate, send:

```ts
await sendChatMessage(page, 'second memory smoke ping');
await expect(page.getByText('Mock ответ: second memory smoke ping')).toBeVisible();
```

Then assert the memory context tab includes both memories in the latest run:

```ts
await openMemoryDrawer(page);
await page.getByRole('tab', { name: 'Контекст' }).click();
await expect(page.getByText(/blue lantern/i)).toBeVisible();
await expect(page.getByText(extractedContent)).toBeVisible();
```

If semantic retrieval does not select the approved non-pinned memory deterministically, approve it through the review dialog with `Закрепить после подтверждения` instead of quick approve, or edit/pin the canonical record before the second send. Record the chosen path in Critical Analysis.

- [x] **Step 4: Run green full e2e smoke**

Run:

```powershell
npm run test:e2e -- tests/e2e/chat-memory-smoke.spec.ts
```

Expected: PASS.

## Task 4: Mock Provider Regression And Docs Update

**Files:**
- Modify: `tests/main/providers/mock-provider-adapter.test.ts` only if needed.
- Modify: `00docs/v1-ready-functionality.md`
- Modify: `00plans/v1-1-stage-9-end-to-end-memory-smoke-plan.md`

- [x] **Step 1: Decide whether mock provider needs changes**

Inspect the e2e evidence. If journal/context-debug assertions prove runtime memory inclusion, do not change `src/main/providers/mock-provider-adapter.ts`.

If a deterministic mock behavior is required, write the failing provider test first. Example:

```ts
it('can include a deterministic memory diagnostic when explicitly configured for tests', async () => {
  const adapter = createMockProviderAdapter({ includeSystemDigest: true });
  ...
});
```

Expected red run:

```powershell
npm test -- tests/main/providers/mock-provider-adapter.test.ts
```

Expected: FAIL only if such an option is intentionally added.

- [x] **Step 2: Keep or update provider tests**

If no provider change is needed, run the existing provider test unchanged:

```powershell
npm test -- tests/main/providers/mock-provider-adapter.test.ts
```

Expected: PASS.

If provider behavior changes, implement the smallest deterministic option and keep default output `Mock ответ: <last user message>` unchanged.

- [x] **Step 3: Update v1 ready functionality docs**

Update `00docs/v1-ready-functionality.md` so it no longer says Settings -> Memory is a placeholder. Document:

- memory review overlay has context/debug, candidate editing/reject reasons, extraction trigger, and safe provenance;
- app Settings -> Memory has Basic/Advanced/Expert controls from Stage 8;
- e2e coverage now includes a memory create/extract/review/runtime context smoke;
- out-of-scope items remain graph memory, automatic canonical writes, multi-user namespaces, and full agentic memory manager.

- [x] **Step 4: Run requested docs and provider targeted checks**

Run:

```powershell
npm test -- tests/main/providers/mock-provider-adapter.test.ts
git diff --check -- 00docs/v1-ready-functionality.md 00plans/v1-1-stage-9-end-to-end-memory-smoke-plan.md tests/main/providers/mock-provider-adapter.test.ts src/main/providers/mock-provider-adapter.ts
```

Expected: PASS.

## Task 5: Integrated Verification, Review, And Commit

**Files:**
- Modify: `00plans/v1-1-stage-9-end-to-end-memory-smoke-plan.md`

- [x] **Step 1: Run targeted Stage 9 verification**

Run:

```powershell
npm test -- tests/main/providers/mock-provider-adapter.test.ts
npm run test:e2e -- tests/e2e/chat-memory-smoke.spec.ts
```

Expected: PASS.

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

- [x] **Step 3: Inspect final diff**

Run:

```powershell
git diff -- tests/e2e/chat-memory-smoke.spec.ts tests/e2e/support/electron-test.ts tests/e2e/support/services.ts tests/e2e/support/postgres.ts tests/main/providers/mock-provider-adapter.test.ts src/main/providers/mock-provider-adapter.ts 00docs/v1-ready-functionality.md 00plans/v1-1-stage-9-end-to-end-memory-smoke-plan.md
```

Expected: diff is limited to Stage 9 e2e smoke/support, optional mock provider regression coverage, docs, and this plan.

- [x] **Step 4: Request final code review**

Dispatch a reviewer subagent with:

- Stage 9 goal and acceptance criteria;
- final diff paths;
- targeted and project verification output;
- explicit privacy concern: no raw memory content should be written to provider request journal payloads or exposed through unsafe internals.

Fix Critical and Important findings before commit. Note any rejected reviewer comments in Verification Notes with evidence.

- [x] **Step 5: Commit Stage 9 implementation**

After verification and review pass:

```powershell
git status --short
git add tests/e2e/chat-memory-smoke.spec.ts tests/e2e/support/electron-test.ts tests/e2e/support/services.ts tests/e2e/support/postgres.ts tests/main/providers/mock-provider-adapter.test.ts src/main/providers/mock-provider-adapter.ts 00docs/v1-ready-functionality.md 00plans/v1-1-stage-9-end-to-end-memory-smoke-plan.md
git commit -m "test: add memory e2e smoke"
```

Only stage files that actually changed.

## Acceptance Checklist

- [x] A Playwright Electron smoke creates or opens a chat project with the mock provider.
- [x] The smoke creates manual pinned memory through the UI.
- [x] A chat request through the mock provider includes the manual pinned memory in runtime context, verified through safe journal/context-debug evidence.
- [x] The smoke triggers memory extraction without external providers.
- [x] The smoke approves a pending candidate through the UI.
- [x] A later chat request includes the approved memory in runtime context.
- [x] The smoke does not depend on real external provider credentials or external network providers.
- [x] Mock provider default behavior remains deterministic.
- [x] Docs distinguish the v1 baseline from completed v1.1 memory capabilities and no longer claim Memory settings are a placeholder.
- [x] Stage 9 targeted verification passes.
- [x] Project-required `typecheck`, `lint`, `test`, `build`, and `git diff --check` pass.

## Not In This Stage

- New memory extraction intelligence.
- New automatic canonical memory writes.
- New provider adapter production behavior.
- New UI surfaces beyond the smoke using existing flows.
- Full visual regression coverage for the memory drawer.
- Packaged-app memory smoke.
- Reworking old v1 docs outside stale memory/settings statements.

## Critical Analysis

- The rough plan says "verifies provider/mock response path sees memory context via journal or deterministic mock behavior." Journal/context-debug evidence is safer than making the mock provider echo memory, because memory-derived content is intentionally redacted from provider request journals and should not leak into test assertions.
- Approved non-pinned memory may be selected through semantic retrieval, which can be less deterministic than pinned memory. If the approved candidate is not selected consistently, the smoke should approve it with `Закрепить после подтверждения` through the review dialog or pin the resulting canonical item through the UI before the second send. That still proves extraction/review/runtime context while avoiding a flaky semantic-score dependency.
- The e2e depends on local Postgres, Qdrant, and file-vault, as existing e2e already does. A service-unavailable failure should be reported as an environment blocker, not worked around by weakening the smoke.
- The memory extraction runner polls every 2500 ms. The smoke must use web-first assertions or bounded polling instead of sleeps so it remains stable on slower CI machines.
- The existing `first-launch-chat-smoke` duplicates setup/project creation steps. Stage 9 may keep local helpers in its spec for clarity; a shared helper refactor is only worth doing if it keeps both specs simpler without broad churn.
- 2026-05-23 Tasks 1-3: command palette query `память` matched Settings before the memory command, so the smoke uses the actual command title `Открыть память` while still opening via `Control+K` and `Enter`.
- 2026-05-23 Tasks 1-3: candidate extraction persisted the pending candidate, but the open drawer kept a cached empty candidates query. Added bounded Postgres polling in `tests/e2e/support/postgres.ts`, then triggered the existing extraction action again to invalidate/refetch the candidate list before UI approval. Repository idempotency keeps the duplicate extraction request harmless.
- 2026-05-23 Tasks 1-3: approved the extracted candidate through the review dialog with `Закрепить после подтверждения` so the second runtime context assertion does not depend on semantic retrieval rank.

## Verification Notes

- Context7 docs check: `/microsoft/playwright.dev` documents `_electron.launch`, `electronApplication.firstWindow()`, and web-first assertions like `toBeVisible()`.
- 2026-05-23 Task 1 red: `npm run build` passed, then `npm run test:e2e -- tests/e2e/chat-memory-smoke.spec.ts` failed as expected on `completeSetup helper is not implemented yet.`
- 2026-05-23 Task 1-3 development runs:
  - `npm run test:e2e -- tests/e2e/chat-memory-smoke.spec.ts` first failed opening memory because `память` selected Settings; fixed by using `Открыть память`.
  - Next run failed on an unscoped candidate text locator matching chat messages; fixed by scoping memory assertions to the drawer.
  - Next run failed because UI waiting alone did not refetch candidates after the background worker; added bounded DB candidate polling and UI invalidation.
  - Latest targeted run passed: `npm run test:e2e -- tests/e2e/chat-memory-smoke.spec.ts` -> 1 passed.
- 2026-05-23 final Task 1-3 verification:
  - `npm run build` passed, including `tsc --noEmit -p tsconfig.node.json`, `tsconfig.web.json`, and `tsconfig.e2e.json`.
  - `npm run test:e2e -- tests/e2e/chat-memory-smoke.spec.ts` passed: 1 test passed.
  - `git diff --check` passed with no output.
- 2026-05-23 Task 4 mock provider decision: no provider behavior change was needed. Existing context/debug and journal evidence covers runtime memory inclusion without making the mock provider echo hidden memory content.
- 2026-05-23 Task 4 provider regression: `npm test -- tests/main/providers/mock-provider-adapter.test.ts` passed with 1 file and 2 tests.
- 2026-05-23 Task 4 docs update: `00docs/v1-ready-functionality.md` now distinguishes the v1 memory baseline from completed v1.1 memory context/debug, candidate review, file-scoped memory, retrieval budget/reranking, Settings -> Memory controls, and Playwright Electron memory smoke coverage.
- 2026-05-23 Task 4 requested diff check: `git diff --check -- 00docs/v1-ready-functionality.md 00plans/v1-1-stage-9-end-to-end-memory-smoke-plan.md tests/main/providers/mock-provider-adapter.test.ts src/main/providers/mock-provider-adapter.ts` passed with no output.
- 2026-05-23 Task 5 targeted verification:
  - `npm test -- tests/main/providers/mock-provider-adapter.test.ts` passed with 1 file and 2 tests.
  - `npm run test:e2e -- tests/e2e/chat-memory-smoke.spec.ts` passed with 1 test.
  - `git diff --check` passed with no output.
- 2026-05-23 Task 5 project-required verification:
  - `npm run typecheck` passed.
  - `npm run lint` passed with `--max-warnings=0`.
  - `npm run test` passed with 100 files and 771 tests. Node emitted the existing experimental SQLite warning.
  - `npm run build` passed, including internal typecheck and Electron/Vite main, preload, and renderer builds.
  - `git diff --check` passed with no output.
- 2026-05-23 Task 5 diff inspection: final changed paths are limited to `tests/e2e/chat-memory-smoke.spec.ts`, `tests/e2e/support/postgres.ts`, `00docs/v1-ready-functionality.md`, and this stage plan. No production runtime or mock provider behavior changed.
- 2026-05-23 final code review: reviewer found no Critical, Important, or Minor issues. Recommendation only: consider adding an explicit journal-level privacy assertion in a future hardening pass if a safe provider-request journal helper exists.

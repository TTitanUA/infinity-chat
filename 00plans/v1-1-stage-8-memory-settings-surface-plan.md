# Infinity Chat v1.1 Stage 8 Memory Settings Surface Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Follow TDD: write or update the failing test first, run it red, implement, then run it green.

**Goal:** replace the Settings -> Memory placeholder with useful app-wide memory controls, keep project-specific memory controls in project settings, and expose an expert reindex action without bypassing candidate review.

**Architecture:** store app-wide memory defaults in the existing `app_settings` table behind typed IPC validation. Renderer settings use TanStack Query plus shared UI primitives. Backend runtime reads the saved defaults for automatic extraction and memory retrieval budget, while candidate review strictness only narrows pending candidate creation and never auto-approves memory. The expert reindex action enqueues the existing durable `memory.reindex` job.

**Tech Stack:** Electron, React, TypeScript, Zod IPC contracts, TanStack Query, CSS Modules, Kysely/Postgres app settings, durable Postgres jobs, Vitest, React Testing Library.

---

## Product Decisions

- Work stays in the current branch `v1.1-chat-memory`.
- App-wide memory defaults live under `app_settings.key = "memorySettings"` and are validated before persistence.
- Default memory settings preserve current behavior: automatic extraction enabled, summary refresh automation disabled, balanced retrieval budget, balanced candidate review strictness.
- Project-specific memory scope/type/selected ids stay in project settings; Stage 8 must not duplicate those controls in global Settings.
- Retrieval budget level affects runtime memory retrieval only:
  - `compact`: smaller pinned/relevant/summary token budgets and fewer relevant items;
  - `balanced`: existing Stage 6 behavior;
  - `expanded`: larger memory budgets, still capped by context assembler trimming.
- Automatic extraction setting gates the existing post-chat `memory.extract` policy. If disabled globally, chat still works and manual extraction remains available.
- Summary refresh enabled is persisted as an app-wide default for the existing summary pipeline, but Stage 8 does not add a hidden automatic summary-refresh policy. Keeping it off by default avoids surprise background summarization.
- Candidate review strictness is review-safe. `strict` can filter low-confidence candidates before persistence; no setting creates canonical memory without user approval.
- Reindex is an expert action that enqueues `memory.reindex` with app scope. It does not delete memory, does not recreate Qdrant collections, and does not expose vector ids or paths.
- Basic mode remains calm: no reindex button, no vector/runtime internals, no project memory scope matrix.

## Current Baseline

- `src/features/settings/settings-panels.tsx` renders Settings -> Memory as `QuietPanel` with `routes.settings.memoryPlaceholder`.
- `src/shared/ipc/contracts.ts` restricts app settings keys to `configured`, `locale`, and `theme`.
- `src/main/services/app-settings-service.ts` stores generic JSON settings without key-specific value validation.
- Stage 3 automatic extraction policy is always wired when project memory is enabled.
- Stage 6 runtime memory retrieval budget is derived only from selected model context window.
- Stage 5 memory reindex worker/runner exists, but there is no renderer-safe IPC action to enqueue `memory.reindex`.
- Existing tests already cover settings shell, app settings bridge shape, IPC contracts, memory service job enqueue behavior, and chat runtime extraction policy.

## File Structure

- Create: `src/shared/memory-settings.ts`
  - Shared memory settings schema, defaults, parsing helpers, budget multipliers, strictness thresholds.
- Modify: `src/shared/ipc/contracts.ts`
  - Add `memorySettings` app-setting key and `memory:reindex` contract.
- Modify: `src/main/services/app-settings-service.ts`
  - Normalize `memorySettings` reads/writes with the shared schema.
- Modify: `src/main/services/memory-service.ts`
  - Add `reindex()` method that enqueues an app-scoped `memory.reindex` job.
- Modify: `src/shared/lib/electron-api.ts`
  - Add `memory.reindex()` to the typed bridge.
- Modify: `src/preload/index.ts`
  - Expose `memory:reindex`.
- Modify: `src/main/ipc/register-ipc-handlers.ts`
  - Route `memory:reindex` through memory service.
- Modify: `src/main/services/chat-runtime-service.ts`
  - Read `memorySettings`, apply retrieval budget level, and gate automatic extraction.
- Modify: `src/main/memory/memory-extraction-worker.ts`
  - Apply strict candidate review threshold before persisting extracted candidates.
- Modify: `src/features/settings/settings-panels.tsx`
  - Replace placeholder with memory settings panel using shared controls.
- Modify: `src/features/settings/SettingsScreen.module.css`
  - Add bounded layout styles for the memory settings rows/actions.
- Modify: `src/shared/i18n/resources.ts`
  - Add Russian labels for memory settings.
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/main/services/memory-service.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`
- Test: `tests/main/memory/memory-extraction-worker.test.ts`
- Test: `tests/app/settings-surface.test.tsx`
- Test: `tests/app/settings-state.test.tsx`

## Task 1: Typed Memory Settings And Reindex IPC

**Files:**
- Create: `src/shared/memory-settings.ts`
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/main/services/app-settings-service.ts`
- Modify: `src/main/services/memory-service.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `tests/shared/ipc-contracts.test.ts`
- Modify: `tests/main/services/memory-service.test.ts`
- Modify: `tests/main/ipc/register-ipc-handlers.test.ts`
- Modify: `00plans/v1-1-stage-8-memory-settings-surface-plan.md`

- [x] **Step 1: Add failing shared contract tests**

Add IPC assertions for the new setting key and reindex channel:

```ts
expect(
  ipcContracts['settings:get'].input.parse({ key: 'memorySettings' }),
).toEqual({ key: 'memorySettings' });

expect(
  ipcContracts['settings:set'].input.parse({
    key: 'memorySettings',
    value: {
      automaticExtractionEnabled: false,
      summaryRefreshEnabled: true,
      retrievalBudgetLevel: 'compact',
      candidateReviewStrictness: 'strict',
    },
  }),
).toMatchObject({ key: 'memorySettings' });

expect(isIpcChannel('memory:reindex')).toBe(true);
expect(ipcContracts['memory:reindex'].input.parse(undefined)).toBeUndefined();
```

Expected red run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts
```

Expected: FAIL because `memorySettings` and `memory:reindex` are not defined.

- [x] **Step 2: Add failing memory service reindex test**

Add to `tests/main/services/memory-service.test.ts`:

```ts
const job = await service.reindex();

expect(enqueue).toHaveBeenCalledWith({
  type: 'memory.reindex',
  scopeType: 'app',
  userStatus: 'Переиндексируем память',
  details: { trigger: 'settings' },
});
expect(job).toMatchObject({
  type: 'memory.reindex',
  scopeType: 'app',
  status: 'queued',
});
```

Also add an unavailable-queue assertion:

```ts
await expect(service.reindex()).rejects.toThrow(/Memory reindex queue is unavailable/i);
```

Expected red run:

```powershell
npm test -- tests/main/services/memory-service.test.ts
```

Expected: FAIL because `MemoryService.reindex()` is missing.

- [x] **Step 3: Add failing IPC handler routing test**

Update `tests/main/ipc/register-ipc-handlers.test.ts` memory mock and routing coverage so `memory:reindex` is registered, disposed, and calls `services.memory.reindex()`.

Expected red run:

```powershell
npm test -- tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: FAIL because the handler branch is missing.

- [x] **Step 4: Implement shared memory settings schema**

Create `src/shared/memory-settings.ts`:

```ts
import { z } from 'zod';

export const memoryRetrievalBudgetLevelSchema = z.enum(['compact', 'balanced', 'expanded']);
export const memoryCandidateReviewStrictnessSchema = z.enum(['relaxed', 'balanced', 'strict']);

export const memorySettingsSchema = z
  .object({
    automaticExtractionEnabled: z.boolean().default(true),
    summaryRefreshEnabled: z.boolean().default(false),
    retrievalBudgetLevel: memoryRetrievalBudgetLevelSchema.default('balanced'),
    candidateReviewStrictness: memoryCandidateReviewStrictnessSchema.default('balanced'),
  })
  .strict();

export type MemorySettings = z.output<typeof memorySettingsSchema>;
export type MemoryRetrievalBudgetLevel = z.output<typeof memoryRetrievalBudgetLevelSchema>;
export type MemoryCandidateReviewStrictness = z.output<
  typeof memoryCandidateReviewStrictnessSchema
>;

export const DEFAULT_MEMORY_SETTINGS = memorySettingsSchema.parse({});

export function parseMemorySettings(value: unknown): MemorySettings {
  return memorySettingsSchema.parse(value ?? {});
}

export function memoryBudgetLevelMultiplier(level: MemoryRetrievalBudgetLevel): number {
  return level === 'compact' ? 0.65 : level === 'expanded' ? 1.35 : 1;
}

export function memoryRelevantItemLimit(level: MemoryRetrievalBudgetLevel): number {
  return level === 'compact' ? 4 : level === 'expanded' ? 8 : 6;
}

export function candidateReviewConfidenceThreshold(
  strictness: MemoryCandidateReviewStrictness,
): number {
  return strictness === 'strict' ? 0.8 : 0;
}
```

- [x] **Step 5: Wire contracts and app-settings normalization**

In `src/shared/ipc/contracts.ts`:

```ts
import { memorySettingsSchema } from '../memory-settings';
export const appSettingKeySchema = z.enum(['configured', 'locale', 'theme', 'memorySettings']);
```

Add:

```ts
'memory:reindex': {
  input: emptyPayloadSchema,
  output: backgroundJobDtoSchema,
},
```

In `src/main/services/app-settings-service.ts`, parse `memorySettings` on get and set:

```ts
if (parsed.key === 'memorySettings') {
  const value = parseMemorySettings(await repositories.appSettings.get(parsed.key));
  return { key: parsed.key, value };
}
```

and for set:

```ts
const value = parsed.key === 'memorySettings' ? parseMemorySettings(parsed.value) : parsed.value;
await repositories.appSettings.set(parsed.key, value);
return { key: parsed.key, value };
```

- [x] **Step 6: Add reindex bridge and handler**

Update:

```ts
// src/main/services/memory-service.ts
reindex(): Promise<IpcResponse<'memory:reindex'>>;
```

Implementation:

```ts
if (jobQueue === undefined) {
  throw new Error('Memory reindex queue is unavailable.');
}

return mapBackgroundJob(
  await jobQueue.enqueue({
    type: 'memory.reindex',
    scopeType: 'app',
    userStatus: 'Переиндексируем память',
    details: { trigger: 'settings' },
  }),
);
```

Expose the method in `src/shared/lib/electron-api.ts`, `src/preload/index.ts`, and `src/main/ipc/register-ipc-handlers.ts`.

- [x] **Step 7: Run green Task 1 tests**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/services/memory-service.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: PASS.

## Task 2: Runtime Consumption Of Memory Settings

**Files:**
- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `src/main/memory/memory-extraction-worker.ts`
- Modify: `tests/main/services/chat-runtime-service.test.ts`
- Modify: `tests/main/memory/memory-extraction-worker.test.ts`
- Modify: `00plans/v1-1-stage-8-memory-settings-surface-plan.md`

- [x] **Step 1: Add failing automatic extraction setting test**

In `tests/main/services/chat-runtime-service.test.ts`, add a test where `repositories.appSettings.get('memorySettings')` returns:

```ts
{
  automaticExtractionEnabled: false,
  summaryRefreshEnabled: false,
  retrievalBudgetLevel: 'balanced',
  candidateReviewStrictness: 'balanced',
}
```

After a successful chat send, expect:

```ts
expect(memoryExtractionPolicy.afterAssistantCompletion).toHaveBeenCalledWith(
  expect.objectContaining({ memoryEnabled: false }),
);
```

Expected red run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts
```

Expected: FAIL because runtime ignores app-wide memory settings.

- [x] **Step 2: Add failing retrieval budget level test**

In the same file, add a test with `retrievalBudgetLevel: 'compact'` and assert the memory retriever receives a lower relevant budget and lower relevant item cap:

```ts
expect(memoryContextRetriever.retrieve).toHaveBeenCalledWith(
  expect.objectContaining({
    budget: expect.objectContaining({
      maxRelevantItems: 4,
      relevantMemoryTokens: expect.any(Number),
    }),
  }),
);
```

Also add an `expanded` assertion if the fixture is easy to parameterize.

- [x] **Step 3: Add failing strict candidate review test**

In `tests/main/memory/memory-extraction-worker.test.ts`, create a queued extraction job with a recent marker candidate below `0.8` confidence and set app memory settings to `candidateReviewStrictness: 'strict'`. Expect the repository persistence call to receive no low-confidence candidates and the job result to report zero candidates.

Expected red run:

```powershell
npm test -- tests/main/memory/memory-extraction-worker.test.ts
```

Expected: FAIL because worker persists all extracted candidates.

- [x] **Step 4: Apply runtime settings in chat runtime**

In `src/main/services/chat-runtime-service.ts`:

1. Read settings after model selection:

```ts
const memorySettings = parseMemorySettings(
  await repositories.appSettings.get('memorySettings'),
);
```

2. Change budget creation:

```ts
const memoryRetrievalBudget = createRuntimeMemoryRetrievalBudget(
  contextBudget,
  memorySettings.retrievalBudgetLevel,
);
```

3. Gate automatic extraction:

```ts
memoryEnabled: memoryEnabled && memorySettings.automaticExtractionEnabled,
```

4. Keep retrieval itself governed by project memory enabled, so disabling automatic extraction does not disable manual memory context.

- [x] **Step 5: Apply strictness in extraction worker**

In `src/main/memory/memory-extraction-worker.ts`, parse settings before persistence:

```ts
const memorySettings = parseMemorySettings(
  await dependencies.repositories.appSettings.get('memorySettings'),
);
const threshold = candidateReviewConfidenceThreshold(memorySettings.candidateReviewStrictness);
const candidatesForReview = candidates.filter(
  (candidate) => (candidate.confidence ?? 1) >= threshold,
);
```

Use `candidatesForReview` for progress and `createMemoryCandidatesFromExtraction()`.

- [x] **Step 6: Run green Task 2 tests**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts tests/main/memory/memory-extraction-worker.test.ts
```

Expected: PASS.

## Task 3: Renderer Memory Settings Panel

**Files:**
- Modify: `src/features/settings/settings-panels.tsx`
- Modify: `src/features/settings/SettingsScreen.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Modify: `tests/app/settings-surface.test.tsx`
- Modify: `tests/app/settings-state.test.tsx`
- Modify: `00plans/v1-1-stage-8-memory-settings-surface-plan.md`

- [x] **Step 1: Add failing renderer tests for non-placeholder UI**

Update the existing placeholder test in `tests/app/settings-surface.test.tsx` to expect controls:

```ts
fireEvent.click(screen.getByRole('tab', { name: 'Память' }));

expect(await screen.findByText('Автоматически искать кандидаты')).toBeInTheDocument();
expect(screen.getByLabelText('Автоматически искать кандидаты')).toBeChecked();
expect(screen.queryByText('Настройки памяти пока не добавлены')).not.toBeInTheDocument();
```

Expected red run:

```powershell
npm test -- tests/app/settings-surface.test.tsx
```

Expected: FAIL because the placeholder is still rendered.

- [x] **Step 2: Add failing mutation and mode gating tests**

Add tests proving:

```ts
fireEvent.click(screen.getByLabelText('Автоматически искать кандидаты'));

await waitFor(() => {
  expect(window.infinity.appSettings.set).toHaveBeenCalledWith({
    key: 'memorySettings',
    value: expect.objectContaining({ automaticExtractionEnabled: false }),
  });
});
```

Then switch to Advanced and Expert:

```ts
fireEvent.click(screen.getByRole('tab', { name: 'Advanced' }));
fireEvent.click(screen.getByRole('tab', { name: 'Память' }));
expect(screen.getByRole('tablist', { name: 'Бюджет памяти' })).toBeInTheDocument();
expect(screen.queryByRole('button', { name: 'Переиндексировать память' })).not.toBeInTheDocument();

fireEvent.click(screen.getByRole('tab', { name: 'Expert' }));
expect(screen.getByRole('button', { name: 'Переиндексировать память' })).toBeInTheDocument();
```

Add a reindex assertion:

```ts
fireEvent.click(screen.getByRole('button', { name: 'Переиндексировать память' }));
await waitFor(() => expect(window.infinity.memory.reindex).toHaveBeenCalled());
```

- [x] **Step 3: Implement `MemoryPanel` query/mutations**

In `src/features/settings/settings-panels.tsx`:

1. Import `Settings`, `RotateCcw`, and `ShieldCheck` icons as needed.
2. Import `parseMemorySettings`, `type MemorySettings`.
3. Pass current mode into `MemoryPanel`:

```tsx
return <MemoryPanel currentMode={currentMode} />;
```

4. Query:

```ts
const settingsQuery = useQuery({
  queryKey: ['settings', 'memory'],
  queryFn: () => window.infinity.appSettings.get({ key: 'memorySettings' }),
});
const memorySettings = parseMemorySettings(settingsQuery.data?.value);
```

5. Save mutation uses TanStack Query `onSuccess` to update the query cache or invalidate:

```ts
const saveMutation = useMutation({
  mutationFn: (value: MemorySettings) =>
    window.infinity.appSettings.set({ key: 'memorySettings', value }),
  onSuccess: async (setting) => {
    queryClient.setQueryData(['settings', 'memory'], setting);
    await queryClient.invalidateQueries({ queryKey: ['settings', 'memory'] });
  },
});
```

6. Reindex mutation:

```ts
const reindexMutation = useMutation({
  mutationFn: () => window.infinity.memory.reindex(),
});
```

- [x] **Step 4: Render Basic/Advanced/Expert rows**

Use existing shared primitives:

- `SettingsRow` for each setting.
- Checkbox input for automatic extraction and summary refresh.
- `SegmentedControl` for retrieval budget and candidate review strictness.
- `Button` with `RefreshCw` for expert reindex.
- `StatusChip` for save/reindex feedback and errors.

Visibility:

- Basic: automatic extraction and summary refresh controls only.
- Advanced: retrieval budget and candidate review strictness.
- Expert: reindex action.

- [x] **Step 5: Add CSS and i18n keys**

Add small, bounded CSS classes:

```css
.memorySettingsList { display: grid; gap: 0; }
.checkboxControl { display: inline-grid; grid-template-columns: auto minmax(0, 1fr); ... }
.memoryRowValue { ... }
.memoryStatus { display: flex; justify-content: flex-end; padding-top: 12px; }
```

Add Russian keys under `routes.settings.memory`:

```ts
automaticExtraction: 'Автоматически искать кандидаты',
summaryRefresh: 'Автоматически обновлять summary',
retrievalBudget: 'Бюджет памяти',
budgetCompact: 'Compact',
budgetBalanced: 'Balanced',
budgetExpanded: 'Expanded',
reviewStrictness: 'Строгость кандидатов',
strictnessRelaxed: 'Relaxed',
strictnessBalanced: 'Balanced',
strictnessStrict: 'Strict',
reindex: 'Переиндексировать память',
saved: 'Настройки памяти сохранены',
saveError: 'Не удалось сохранить настройки памяти.',
reindexQueued: 'Переиндексация памяти поставлена в очередь',
reindexError: 'Не удалось запустить переиндексацию памяти.',
```

- [x] **Step 6: Run green renderer tests**

Run:

```powershell
npm test -- tests/app/settings-surface.test.tsx tests/app/settings-state.test.tsx
```

Expected: PASS.

## Task 4: Targeted And Project Verification

**Files:**
- Modify: `00plans/v1-1-stage-8-memory-settings-surface-plan.md`

- [x] **Step 1: Run targeted Stage 8 verification**

Run:

```powershell
npm test -- tests/app/settings-surface.test.tsx tests/app/settings-state.test.tsx tests/shared/ipc-contracts.test.ts tests/main/services/memory-service.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/memory/memory-extraction-worker.test.ts
```

Expected: all listed tests pass.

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
git diff -- src/shared/memory-settings.ts src/shared/ipc/contracts.ts src/main/services/app-settings-service.ts src/main/services/memory-service.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/ipc/register-ipc-handlers.ts src/main/services/chat-runtime-service.ts src/main/memory/memory-extraction-worker.ts src/features/settings/settings-panels.tsx src/features/settings/SettingsScreen.module.css src/shared/i18n/resources.ts tests/shared/ipc-contracts.test.ts tests/main/services/memory-service.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/memory/memory-extraction-worker.test.ts tests/app/settings-surface.test.tsx tests/app/settings-state.test.tsx 00plans/v1-1-stage-8-memory-settings-surface-plan.md
```

Expected: diff is limited to Stage 8 memory settings, typed setting/reindex plumbing, focused tests, and this plan.

- [x] **Step 4: Commit**

After verification passes:

```powershell
git status --short
git add src/shared/memory-settings.ts src/shared/ipc/contracts.ts src/main/services/app-settings-service.ts src/main/services/memory-service.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/ipc/register-ipc-handlers.ts src/main/services/chat-runtime-service.ts src/main/memory/memory-extraction-worker.ts src/features/settings/settings-panels.tsx src/features/settings/SettingsScreen.module.css src/shared/i18n/resources.ts tests/shared/ipc-contracts.test.ts tests/main/services/memory-service.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/memory/memory-extraction-worker.test.ts tests/app/settings-surface.test.tsx tests/app/settings-state.test.tsx 00plans/v1-1-stage-8-memory-settings-surface-plan.md
git commit -m "feat: add memory settings surface"
```

## Acceptance Checklist

- [x] Settings -> Memory is no longer a placeholder.
- [x] App-wide memory settings are stored through typed settings IPC and normalized before persistence.
- [x] Basic mode exposes calm memory automation toggles only.
- [x] Advanced mode exposes retrieval budget and candidate review strictness.
- [x] Expert mode exposes memory reindex as a queued durable job.
- [x] Reindex action does not delete canonical memory and does not bypass review safeguards.
- [x] Project-specific memory scopes/types/selected ids remain in project settings.
- [x] Automatic extraction can be disabled globally without disabling manual memory review or chat memory retrieval.
- [x] Retrieval budget level affects runtime memory retrieval budgets.
- [x] Strict candidate review prevents low-confidence candidates from entering review, but never auto-approves candidates.
- [x] UI uses shared primitives and CSS Modules.
- [x] Targeted Stage 8 tests pass.
- [x] Project-required `typecheck`, `lint`, `test`, `build`, and `git diff --check` pass.

## Not In This Stage

- New project-specific memory scope/type UI in global Settings.
- Automatic canonical memory writes.
- Automatic summary refresh policy after each chat turn.
- Recreating or deleting Qdrant collections.
- File chunk reindex worker.
- Real local summarizer/extractor/reranker model selection UI.
- External provider-backed memory analysis.

## Critical Analysis

- Stage 8 comes after backend memory behavior, but not every persisted setting should immediately create hidden automation. Summary refresh remains a saved default until a dedicated automatic summary policy exists.
- Reindex is useful but operationally sharp. Keeping it expert-only and job-queued prevents blocking the renderer and preserves the Stage 5 collection-compatibility warning.
- Candidate review strictness can reduce review noise, but default behavior must not drop existing deterministic candidates. The `strict` threshold is opt-in.
- Retrieval budget expansion can still exceed a small provider context window. The existing Stage 6 assembler remains the final safety net and may trim optional memory.
- Settings values are app-wide defaults. Project-specific memory enablement and allowed memory types remain project configuration so one global tab does not become a project policy matrix.

## Verification Notes

- Context7 docs check: `/tanstack/query` documents `useQuery`, `useMutation`, disabling controls through `isPending`, and invalidating/updating query data in `onSuccess`.
- Task 1 red checks were confirmed by subagent before implementation: `tests/shared/ipc-contracts.test.ts` failed on missing `memorySettings`/`memory:reindex`, `tests/main/services/memory-service.test.ts` failed on missing `service.reindex`, and `tests/main/ipc/register-ipc-handlers.test.ts` failed on missing routing.
- Task 1 green check: `npm test -- tests/shared/ipc-contracts.test.ts tests/main/services/memory-service.test.ts tests/main/ipc/register-ipc-handlers.test.ts` passed with 3 files and 81 tests after adding typed settings normalization and reindex IPC/service plumbing.
- Task 2 red checks were confirmed by subagent before implementation: `tests/main/services/chat-runtime-service.test.ts` failed for compact/expanded budget and automatic extraction gating; `tests/main/memory/memory-extraction-worker.test.ts` failed for strict low-confidence candidate filtering.
- Task 2 green check: `npm test -- tests/main/services/chat-runtime-service.test.ts tests/main/memory/memory-extraction-worker.test.ts` passed with 2 files and 31 tests after runtime settings consumption and strict review filtering.
- Task 3 red check: `npm test -- tests/app/settings-surface.test.tsx` failed as expected with the memory placeholder still present and missing mode-gated controls.
- Task 3 green check: `npm test -- tests/app/settings-surface.test.tsx tests/app/settings-state.test.tsx` passed with 41 tests after replacing the placeholder with Basic/Advanced/Expert memory settings controls.
- Integrated targeted Stage 8 verification: `npm test -- tests/app/settings-surface.test.tsx tests/app/settings-state.test.tsx tests/shared/ipc-contracts.test.ts tests/main/services/memory-service.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/memory/memory-extraction-worker.test.ts` passed with 7 files and 153 tests.
- Integrated typecheck: `npm run typecheck` passed.
- Integrated lint: `npm run lint` passed with `--max-warnings=0`.
- Integrated full test suite: `npm run test` passed with 100 files and 771 tests. Node emitted the existing experimental SQLite warning.
- Integrated build: `npm run build` passed, including its internal typecheck and Electron/Vite main, preload, and renderer builds.
- Integrated diff check: `git diff --check` passed with no output.
- Final code review subagent found no Critical, Important, or Minor issues and assessed the implementation ready to merge, with the reminder to include the untracked plan and `src/shared/memory-settings.ts`.
- Final diff was inspected before commit; changes are limited to Stage 8 memory settings, typed setting/reindex plumbing, focused tests, and this plan.
- Committed on current branch with message `feat: add memory settings surface`.

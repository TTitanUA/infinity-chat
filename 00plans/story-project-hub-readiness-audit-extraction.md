# Story Project Hub Readiness Audit Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move pure Story Hub readiness audit prompt and formatting helpers out of `StoryProjectHub.tsx`.

**Architecture:** Keep the readiness audit UI state, assistant session orchestration, IPC calls and modal rendering inside `StoryProjectHub.tsx`. Add a focused `story-project-hub-readiness-audit-prompts.ts` module that owns only deterministic prompt construction and audit snapshot formatting, reusing map-model JSON/text helpers.

**Tech Stack:** React, TypeScript, Vitest, existing Story Hub map model types.

---

### Task 1: Readiness Audit Prompt Module

**Files:**

- Create: `tests/app/story-project-hub-readiness-audit-prompts.test.ts`
- Create: `src/features/story/story-project-hub-readiness-audit-prompts.ts`
- Modify: `src/features/story/StoryProjectHub.tsx`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing test**

Add focused Vitest coverage that imports from `@features/story/story-project-hub-readiness-audit-prompts` and asserts:

- `createStoryReadinessAuditSystemPrompt({ project })` includes the readiness-auditor role, genre-dynamics guardrails and project title;
- `createStoryReadinessAuditUserPrompt({ project, storySetup, entities, relations })` includes draft text, formatted story parameters, active entities grouped by layer, active known-endpoint relations, and omits archived/missing-endpoint records;
- empty parameters and empty entity/relation lists use the same Russian fallback text as the current Hub implementation.

- [x] **Step 2: Run test to verify RED**

Run:

```powershell
npm test -- tests/app/story-project-hub-readiness-audit-prompts.test.ts
```

Expected: FAIL because `@features/story/story-project-hub-readiness-audit-prompts` does not exist yet.

- [x] **Step 3: Extract implementation**

Create `src/features/story/story-project-hub-readiness-audit-prompts.ts` with:

- `createStoryReadinessAuditSystemPrompt`;
- `createStoryReadinessAuditUserPrompt`;
- private `formatStoryParametersForAudit`;
- private `formatStoryEntitiesForAudit`;
- private `formatStoryRelationsForAudit`.

Use `StorySetup`, `StoryCodexEntity`, `StoryCodexRelation`, `getRecordString`, `normalizeInlineText` and `toRecord` from `story-project-hub-map-model.ts`. Define the local project input as `Pick<NonNullable<IpcResponse<'projects:get'>>, 'title'>`.

- [x] **Step 4: Wire StoryProjectHub**

Modify `StoryProjectHub.tsx` to import `createStoryReadinessAuditSystemPrompt` and `createStoryReadinessAuditUserPrompt` from the new module. Remove the local readiness audit prompt/format helpers only. Keep `handleRunStoryReadinessAudit`, `ensureStoryReadinessAuditSession`, readiness modal state, runtime settings and IPC orchestration in the Hub.

- [x] **Step 5: Update architecture backlog**

Update `00docs/domain-architecture-and-test-scope.md` and
`00plans/domain-architecture-test-scope-foundation.md` so the Story Hub hotspot row/backlog and completed
frontend split notes mention:

- current `StoryProjectHub.tsx` size after extraction stages;
- completed layer prompt/parser and relation profile parser splits;
- completed readiness audit prompt/format split;
- next recommended Hub work: UI slice, then generic extraction orchestration.

- [x] **Step 6: Run focused verification**

Run:

```powershell
npm test -- tests/app/story-project-hub-readiness-audit-prompts.test.ts
npm test -- tests/app/project-screen.test.tsx
npm run test:story:ui
npm run typecheck
```

Expected: focused readiness prompt tests, project screen tests, Story UI lane and typecheck pass.

- [x] **Step 7: Run full Story verification**

Run:

```powershell
npm run test:story
npm run lint
npm run build
npm run audit:story-files
npm exec prettier -- --check src/features/story/story-project-hub-readiness-audit-prompts.ts tests/app/story-project-hub-readiness-audit-prompts.test.ts src/features/story/StoryProjectHub.tsx 00docs/domain-architecture-and-test-scope.md 00plans/story-project-hub-readiness-audit-extraction.md
git diff --check
```

Expected: all commands exit 0. `audit:story-files` may still list existing large Story files, but the command must exit 0.

- [x] **Step 8: Persist ownership**

Save a KB entry describing readiness audit prompt ownership.

Final commit command:

```powershell
git add 00plans/story-project-hub-readiness-audit-extraction.md 00docs/domain-architecture-and-test-scope.md src/features/story/story-project-hub-readiness-audit-prompts.ts tests/app/story-project-hub-readiness-audit-prompts.test.ts src/features/story/StoryProjectHub.tsx
git commit -m "Extract Story hub readiness audit prompts"
```

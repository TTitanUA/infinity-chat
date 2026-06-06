# Story Project Hub Relation Candidate Runner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Extract relation candidate discovery orchestration from `StoryProjectHub.tsx`.

**Architecture:** Add a pure TypeScript runner that owns relation scout passes, validation pass, prompt
updates, low-precision sends and candidate parsing. Keep React state, relation tool preconditions, pipeline
state transitions, profile expansion and persistence in `StoryProjectHub.tsx`.

**Tech Stack:** React, TypeScript, Vitest, Electron IPC bridge types.

---

### Task 1: Relation Candidate Runner Contract

**Files:**

- Create: `src/features/story/story-project-hub-relation-candidate-runner.ts`
- Test: `tests/app/story-project-hub-relation-candidate-runner.test.ts`

- [x] **Step 1: Write the failing test**

Add tests that import `runStoryHubRelationCandidateExtraction`, pass the `characters` relation tool, active
entities, existing relations and injected side effects, then assert:

- the runner runs every configured scout pass before validation;
- scout and validation messages are sent with low-precision runtime settings;
- progress callback receives scout pass messages and validation message;
- validation parser resolves refSlug pairs into relation candidates and filters out-of-scope relations;
- invalid validation JSON returns `{ status: 'empty', message: 'AI не вернул JSON relations.validate_candidates.' }`.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/app/story-project-hub-relation-candidate-runner.test.ts`

Expected: FAIL because `@features/story/story-project-hub-relation-candidate-runner` does not exist.

- [x] **Step 3: Implement minimal runner**

Create `runStoryHubRelationCandidateExtraction` with generic session typing. The runner must not import React,
CSS or `window`.

- [x] **Step 4: Run runner test**

Run: `npm test -- tests/app/story-project-hub-relation-candidate-runner.test.ts`

Expected: PASS.

### Task 2: Wire Hub Relation Discovery

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`
- Modify: `src/features/story/story-project-hub-relation-tools.ts`
- Test: `tests/app/project-screen.test.tsx`

- [x] **Step 1: Replace duplicated relation candidate discovery body**

Use `runStoryHubRelationCandidateExtraction` in `handleCreateRelationsFromDraft`.

- [x] **Step 2: Preserve UI state ownership**

Keep busy guard, draft guard, active-entity guard, missing-entities guard, initial `finding` state,
`relationActionStatus`, final selecting/error state and busy flag handling in `StoryProjectHub.tsx`.

- [x] **Step 3: Preserve stateless send behavior**

Pass the existing `sendStoryHubToolMessage` wrapper into the runner so all relation extraction requests remain
`contextMode: 'stateless'`.

- [x] **Step 4: Run focused UI test**

Run: `npm test -- tests/app/project-screen.test.tsx`

Expected: all tests pass.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Document ownership**

Document that the relation candidate runner owns scout/validation orchestration, while Hub still owns guards,
state, profile expansion and persistence.

- [x] **Step 2: Run verification**

Run:

```bash
npm test -- tests/app/story-project-hub-relation-candidate-runner.test.ts
npm test -- tests/app/project-screen.test.tsx
npm run test:story:ui
npm run test:story
npm run typecheck
npm run lint
npm run build
npm run audit:story-files
npx prettier --check 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-relation-candidate-runner.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-relation-candidate-runner.ts src/features/story/story-project-hub-relation-tools.ts tests/app/story-project-hub-relation-candidate-runner.test.ts
git diff --check
```

- [x] **Step 3: Remember reusable architecture note**

Use `kb_remember(project_id="infinity-chat")` if the new boundary remains correct after implementation.

- [x] **Step 4: Commit**

```bash
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-relation-candidate-runner.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-relation-candidate-runner.ts src/features/story/story-project-hub-relation-tools.ts tests/app/story-project-hub-relation-candidate-runner.test.ts
git commit -m "Extract Story hub relation candidate runner"
```

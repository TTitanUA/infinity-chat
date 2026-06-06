# Story Runtime Narrator Subjective Extraction Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move narrator-side subjective proposal extraction and metadata assembly out of `story-runtime-narrator-response.ts`.

**Architecture:** Keep `story-runtime-narrator-response.ts` focused on narrator turn orchestration, provider streaming, traces, journal writes, agentic writer metadata, and memory dispatch. Add `src/main/story/story-runtime-narrator-subjective.ts` to own subjective proposal extraction after a completed narrator message, including skipped/error/ok metadata, deterministic drafts, extractor dedupe, quality policy, and scene-ref filtering. Keep review/apply operations in `story-runtime-subjective-proposals.ts`.

**Tech Stack:** TypeScript, Vitest, existing Story repositories/test harness, Story subjective proposal modules.

---

### Task 1: Narrator Subjective Metadata Domain Test

**Files:**

- Create: `tests/main/story/story-runtime-narrator-subjective.test.ts`

- [x] **Step 1: Write the failing test**

Create a node-environment test that imports `updateStoryNarratorSubjectiveProposalMetadata` from `@main/story/story-runtime-narrator-subjective`. Create a ready Story scene, append a complete user and assistant narrator message, call the use case with `agenticFrame: null`, and assert the assistant metadata receives `story.subjectiveProposals.status = "skipped"` with an empty item list and a quality summary.

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/main/story/story-runtime-narrator-subjective.test.ts`

Expected: FAIL because `@main/story/story-runtime-narrator-subjective` does not exist yet.

### Task 2: Subjective Extraction Module

**Files:**

- Create: `src/main/story/story-runtime-narrator-subjective.ts`
- Modify: `src/main/story/story-runtime-narrator-response.ts`

- [x] **Step 1: Move subjective metadata update**

Move `updateAssistantSubjectiveProposalMetadata` and its subjective-only helpers into the new module. Export it as `updateStoryNarratorSubjectiveProposalMetadata`.

- [x] **Step 2: Move scene ref filtering**

Move `selectSceneStoryEntityRefs` into the new module and call it inside `updateStoryNarratorSubjectiveProposalMetadata`, so narrator response passes the full `storyEntityRefs`, `sceneSetup`, and `agenticFrame`.

- [x] **Step 3: Keep visible agentic input helper in narrator response**

Keep `getVisibleAgenticUserMessageContent` in `story-runtime-narrator-response.ts` because it belongs to provider context assembly, not subjective proposal extraction.

- [x] **Step 4: Reconnect narrator response**

Import `updateStoryNarratorSubjectiveProposalMetadata` in `story-runtime-narrator-response.ts` and remove imports that are now only used by the subjective module.

### Task 3: Docs And KB

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- Update: kb-mcp project `infinity-chat`

- [x] **Step 1: Update architecture docs**

Record that narrator-side subjective extraction lives in `src/main/story/story-runtime-narrator-subjective.ts`.

- [x] **Step 2: Remember the boundary**

Create/update KB entries so future work knows `story-runtime-narrator-response.ts` owns orchestration and `story-runtime-narrator-subjective.ts` owns subjective extraction metadata.

### Task 4: Verification And Commit

**Files:**

- All changed files

- [x] **Step 1: Run focused verification**

Run:
`npm test -- tests/main/story/story-runtime-narrator-subjective.test.ts`
`npm test -- tests/main/story/story-runtime-narrator-response.test.ts`
`npm test -- tests/main/services/story-runtime-service.subjective-extraction.test.ts`
`npm test -- tests/main/services/story-runtime-service.agentic.test.ts`

- [x] **Step 2: Run Story/domain verification**

Run:
`npm run test:story:runtime`
`npm run test:story`
`npm run audit:story-files`

- [x] **Step 3: Run repo gates**

Run:
`npm run typecheck`
`npm run lint`
`npm run build`
`npm exec prettier -- --check <changed files>`
`git diff --check`

- [x] **Step 4: Commit**

Commit message: `Split Story narrator subjective extraction`

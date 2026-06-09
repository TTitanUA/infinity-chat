# Story Relation Prompt Formatters Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story relation prompt formatting helpers out of `story-relation-ai-tools.ts` while preserving
existing imports and behavior.

**Architecture:** Add a small window-free formatter module for relation prompt directories and matrix
participants. Keep `story-relation-ai-tools.ts` as the AI candidate parser/resolver entrypoint and compatibility
re-export for existing consumers.

**Tech Stack:** TypeScript, Vitest, Story frontend domain modules.

---

## Task 1: Extract Relation Prompt Formatting

**Files:**

- Create: `src/features/story/story-relation-prompt-formatters.ts`
- Create: `tests/app/story-relation-prompt-formatters.test.ts`
- Modify: `src/features/story/story-relation-ai-tools.ts`
- Modify: `src/features/story/story-project-hub-relation-prompts.ts`

- [x] **Step 1: Write the failing test**

Add focused coverage that imports `formatStoryEntitiesForRelationPrompt` and
`formatRelationMatrixParticipantCompact` from the new formatter module.

- [x] **Step 2: Run RED**

Run:

```text
npm test -- tests/app/story-relation-prompt-formatters.test.ts
```

Expected: FAIL because `story-relation-prompt-formatters.ts` does not exist yet.

- [x] **Step 3: Extract the formatter module**

Move prompt directory and participant formatting helpers into
`src/features/story/story-relation-prompt-formatters.ts`. The module must stay window-free and keep output text
unchanged.

- [x] **Step 4: Keep compatibility exports**

Re-export the two formatter functions from `src/features/story/story-relation-ai-tools.ts`, so existing imports
continue to work.

- [x] **Step 5: Point relation prompts at the new owner**

Update `src/features/story/story-project-hub-relation-prompts.ts` to import formatting helpers from the new
formatter module while keeping relation candidate types/tool constants imported from `story-relation-ai-tools`.

- [x] **Step 6: Verify the slice**

Run:

```text
npm test -- tests/app/story-relation-prompt-formatters.test.ts tests/app/story-relation-ai-tools.test.ts tests/app/story-project-hub-relation-prompts.test.ts
npm run audit:story-files
```

Expected: tests PASS and `story-relation-ai-tools.ts` drops below the warning threshold.

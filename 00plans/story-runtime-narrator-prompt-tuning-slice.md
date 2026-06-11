# Story Runtime Narrator Prompt Tuning Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tune the Story narrator system prompt using the new advisory narrative-quality diagnostics so the model is less likely to answer as a chat assistant while valid prose remains advisory-scored instead of hard-failed.

**Architecture:** Keep the change inside the Story backend domain prompt module. `story-runtime-narrator-prompt.ts` owns the visible narrator policy text, while `story-runtime-narrative-quality.ts` and narrator response metadata keep the diagnostic/guardrail separation from the previous slices.

**Tech Stack:** Electron main Story domain, TypeScript, Vitest, npm Story lanes.

---

## Files

- Modify: `src/main/story/story-runtime-narrator-prompt.ts`
- Modify: `tests/main/story/story-runtime-narrator-prompt.test.ts`
- Modify: `00plans/ai-interactive-story-rework-plan.md`
- Modify: `00plans/ai-interactive-story-rework-completed-slices.md`
- Modify: `00wiki/ai-interactive-story.md`

## Task 1: Lock Prompt Policy Against Diagnostic Failure Modes

- [x] Add a failing test in `tests/main/story/story-runtime-narrator-prompt.test.ts` proving the prompt explicitly names the same soft failure families as diagnostics: assistant/chat framing, model-identity apologies and private instruction echo, plus player-action-as-request drift as prompt policy.
- [x] Run `npm exec -- vitest run tests/main/story/story-runtime-narrator-prompt.test.ts` and verify the new test fails because the prompt lacks the new policy wording.
- [x] Update `buildStoryNarratorSystemPrompt` with a compact `Narrative quality policy` section near the top, before project setup, using imperative prompt text rather than implementation/debug language.
- [x] Re-run the focused prompt test and verify it passes.

## Task 2: Preserve Existing Story Runtime Contracts

- [x] Keep existing prompt tests for scene-first ordering, player role precedence, choices separation and mechanics/debug privacy passing.
- [x] Verify the prompt still does not contain `assistant should`, inline choices permissions or new IPC/service behavior.
- [x] Run focused runtime prompt/quality tests:
      `npm exec -- vitest run tests/main/story/story-runtime-narrator-prompt.test.ts tests/main/story/story-runtime-narrative-quality.test.ts tests/main/story/story-runtime-narrator-response.test.ts`.

## Task 3: Documentation And Completion Log

- [x] Update `00wiki/ai-interactive-story.md` to document that the narrator prompt now includes explicit anti-chat/meta/echo policy while quality diagnostics remain soft.
- [x] Update `00plans/ai-interactive-story-rework-plan.md` Next Action with the completed prompt tuning slice and a next recommendation.
- [x] Append a completed slice entry to `00plans/ai-interactive-story-rework-completed-slices.md` with scope and verification.

## Task 4: Verification And Commit

- [x] Run Prettier check on touched files.
- [x] Run `git diff --check`.
- [x] Run `npm run audit:story-files`.
- [x] Run `npm run typecheck`.
- [x] Run `npm run lint`.
- [x] Run `npm run test:story`.
- [x] Run `npm run build`.
- [x] Request/review subagent feedback and fix any findings before the final commit.

# Subjective Runtime Stage 3 Write Proposals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a hidden non-streaming extractor that proposes subjective state changes after each agentic story turn.

**Architecture:** The extractor consumes sanitized turn frames and writes pending proposals through the Stage 1 repository. It never mutates durable canon or applies proposals automatically.

**Tech Stack:** TypeScript, Zod, provider `completeChat`, Vitest.

---

## File Structure

- Create `src/main/story/story-subjective-proposal-extractor.ts`.
- Modify `src/main/services/story-runtime-service.ts` to invoke the extractor after writer output.
- Modify/extend shared debug schemas if needed in `src/shared/story-character-agents.ts` or create `src/shared/story-agentic-debug.ts` if a narrower shared type is cleaner.
- Add tests under `tests/main/story/story-subjective-proposal-extractor.test.ts` and extend `tests/main/services/story-runtime-service.test.ts`.

## Task 1: Extractor Schema And Parser

**Files:**

- Create `src/main/story/story-subjective-proposal-extractor.ts`
- Test `tests/main/story/story-subjective-proposal-extractor.test.ts`

- [ ] **Step 1: Write failing parser tests**

Test:

- fenced JSON parses;
- unknown kind is rejected and skipped;
- proposals with unknown holder entity are skipped;
- confidence outside `0..1` is rejected;
- no valid proposals returns an empty array.

Run:

```bash
npm test -- tests/main/story/story-subjective-proposal-extractor.test.ts
```

Expected: FAIL because extractor does not exist.

- [ ] **Step 2: Implement parser and schema**

Export:

```ts
parseStorySubjectiveProposalExtraction(rawText, input): StorySubjectiveProposalDraft[]
runStorySubjectiveProposalExtractor(input): Promise<StorySubjectiveProposalDraft[]>
```

Use existing JSON extraction pattern from agentic planner/composer. Validate ids against the scene actor/entity ref set before returning drafts.

- [ ] **Step 3: Verify parser tests**

Run:

```bash
npm test -- tests/main/story/story-subjective-proposal-extractor.test.ts
```

Expected: PASS.

## Task 2: Non-Streaming Provider Call

**Files:**

- Modify `src/main/story/story-subjective-proposal-extractor.ts`
- Extend `tests/main/story/story-subjective-proposal-extractor.test.ts`

- [ ] **Step 1: Write failing provider tests**

Fake adapter exposes both `completeChat` and `streamChat`; assert:

- `completeChat` is called once;
- `streamChat` is not called;
- prompt contains `imageIntent`, `feeling`, `noticed`, composer frame and final text;
- prompt does not contain raw private notes.

Run:

```bash
npm test -- tests/main/story/story-subjective-proposal-extractor.test.ts
```

Expected: FAIL until provider call exists.

- [ ] **Step 2: Implement provider messages**

System rules:

```text
You extract subjective state proposals only.
Return strict JSON without markdown.
Do not create durable canon.
Do not infer private facts unless the holder directly expressed or noticed them.
NPCs understand image management and can try to shape phantoms.
```

User content should include only sanitized runtime artifacts.

## Task 3: Runtime Service Persistence

**Files:**

- Modify `src/main/services/story-runtime-service.ts`
- Extend `tests/main/services/story-runtime-service.test.ts`

- [ ] **Step 1: Write failing service tests**

Test:

- after an agentic turn, pending proposals are persisted with `projectId`, `sessionId`, `turnRunId`, `userMessageId`, `assistantMessageId`;
- extractor failures do not fail the visible story turn, but debug records a safe error;
- no proposals are created for legacy non-agentic scenes.

Run:

```bash
npm test -- tests/main/services/story-runtime-service.test.ts
```

Expected: FAIL until integration exists.

- [ ] **Step 2: Integrate after writer result**

Invoke after assistant text exists and after agentic pipeline frame is built. Persist drafts through:

```ts
repositories.storySubjective.createProposal(...)
```

Use `completeChat` model/settings already selected for hidden story passes.

- [ ] **Step 3: Add sanitized debug metadata**

Debug envelope should expose only:

```json
{
  "subjectiveProposals": {
    "status": "ok",
    "items": [
      {
        "holderEntityId": "...",
        "targetEntityId": "...",
        "kind": "sentiment",
        "summary": "...",
        "confidence": 0.7
      }
    ]
  }
}
```

No raw prompt, no private notes.

## Task 4: Stage Verification And Commit

- [ ] Run:

```bash
npm run typecheck
npm run lint
npm test -- tests/main/story/story-subjective-proposal-extractor.test.ts tests/main/services/story-runtime-service.test.ts
npm run build
```

- [ ] Commit:

```bash
git add src/main/story/story-subjective-proposal-extractor.ts src/main/services/story-runtime-service.ts src/shared/story-character-agents.ts tests/main/story/story-subjective-proposal-extractor.test.ts tests/main/services/story-runtime-service.test.ts
git commit -m "Propose subjective story state after turns"
```

- [ ] Add KB entry for extractor contract and non-streaming requirement.

## Acceptance

- Hidden subjective extraction exists and uses `completeChat`.
- Proposals are pending by default and linked to the turn.
- Extractor errors are safe and do not break visible narrative generation.
- Debug metadata is sanitized.

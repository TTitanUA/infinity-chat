# Story Selected Choice Backend Guard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Validate `selectedChoiceId` in the Story send-turn domain path before appending the player turn.

**Architecture:** Keep `story-runtime-service.ts` as the thin IPC facade. Add the selected-choice guard inside
`src/main/story/story-runtime-send-turn.ts`, because that module already owns Story send-turn setup and player
message metadata creation. Reuse the existing shared `storyChoiceDtoSchema` for metadata parsing; do not
change preload, IPC contracts, renderer, canon, memory or mechanics behavior.

**Tech Stack:** TypeScript, Vitest, Postgres test fixture, existing Story runtime repositories and IPC schemas.

---

## Context

Read before editing:

- `00docs/development-rules-v1.md`
- `00docs/domain-architecture-and-test-scope.md`
- `00plans/domain-architecture-test-scope-foundation.md`
- `src/main/story/story-runtime-send-turn.ts`
- `src/main/story/story-runtime-choices.ts`
- `src/main/services/story-runtime-service.ts`
- `tests/main/story/story-runtime-send-turn.test.ts`
- `tests/main/services/story-runtime-service.choices.test.ts`
- `tests/main/services/story-runtime-service.test-harness.ts`

Current behavior:

- Renderer now disables stale choices, but `storyRuntime:sendTurn` still accepts any `selectedChoiceId` and
  stores it as metadata.
- Choice generation stores generated choices in the assistant message metadata under `story.choices.choices`.
- `story-runtime-choices.ts` already rejects generating choices for non-latest narrator turns.
- `prepareStorySendTurn` is the right backend boundary for validating selected choice metadata before
  appending the player-action message.

Accepted scope:

- If `selectedChoiceId` is absent, freeform player action behavior is unchanged.
- If `selectedChoiceId` is present, the latest session message before append must be a completed assistant
  message with valid `story.choices.choices`.
- The selected id must exist in that latest assistant choice list.
- The parsed player action (`splitStoryAgenticInput(content).playerAction.trim()`) must match the
  selected choice `actionText.trim()`, so self-report and OOC blocks remain compatible with selected
  choices.
- Invalid, stale or spoofed selected choices throw before appending a user message.
- This slice is not a repository transaction/concurrency refactor.

## Files

- Modify: `src/main/story/story-runtime-send-turn.ts`
- Modify: `tests/main/story/story-runtime-send-turn.test.ts`
- Modify: `tests/main/services/story-runtime-service.choices.test.ts`
- Modify: `00plans/story-selected-choice-backend-guard.md`

## Task 1: Add Domain-Level Selected Choice Guard

**Owner:** Worker A, backend Story domain only.

- [x] Add RED tests to `tests/main/story/story-runtime-send-turn.test.ts`:
  - `accepts selected choices only from the latest narrator beat`;
  - `rejects selected choice ids from stale narrator beats before appending a player turn`;
  - `rejects selected choice ids whose action text does not match the parsed player action`.
- [x] Use helper metadata shaped like:

```ts
metadata: {
  story: {
    choices: {
      sourceAssistantMessageId: assistant.id,
      stateSnapshotId: 'snapshot-choice',
      generatedAt: '2026-05-25T10:00:00.000Z',
      rawText: '{"choices":[]}',
      choices: [
        {
          id: 'choice-knock',
          label: 'Постучать',
          actionText: 'Я тихо стучу в дверь.',
          tags: ['careful'],
          risk: null,
          tone: 'quiet',
          mechanicHooks: {},
          rationale: null,
          createdAt: '2026-05-25T10:00:00.000Z',
        },
      ],
    },
  },
}
```

- [x] Verify RED:

```powershell
npm test -- tests/main/story/story-runtime-send-turn.test.ts
```

Expected: the new rejection tests fail because `prepareStorySendTurn` currently stores any
`selectedChoiceId`.

- [x] Implement a small helper inside `src/main/story/story-runtime-send-turn.ts`:
  - import `decodeJson` from `@main/db/json`;
  - import `storyChoiceDtoSchema` from `@shared/ipc`;
  - load recent messages with `repositories.messages.listRecentMessages(session.id, 100)` only when
    `selectedChoiceId` is present;
  - require `messages.at(-1)` to be a completed assistant message;
  - require `story.choices.sourceAssistantMessageId === latestAssistant.id`;
  - parse `story.choices.choices` with `storyChoiceDtoSchema.array().safeParse`;
  - require selected id match;
  - require trimmed selected action text to match trimmed parsed `playerAction`;
  - throw `RangeError('Выбранный вариант действия больше недоступен.')` for stale/unknown/malformed choice
    metadata;
  - throw `RangeError('Выбранный вариант не совпадает с действием игрока.')` for content mismatch.
- [x] Call the helper in `prepareStorySendTurn` after scene/entity validation and before token counting and
      `appendMessage`.
- [x] Verify GREEN:

```powershell
npm test -- tests/main/story/story-runtime-send-turn.test.ts
```

Expected: PASS.

## Task 2: Update Service-Level Choice Selection Coverage

**Owner:** Worker B, Story runtime service tests only unless Task 1 exposes a real service gap.

- [x] Update `tests/main/services/story-runtime-service.choices.test.ts` so the existing
      `persists the selected generated choice id on the player turn metadata` test seeds a latest completed
      assistant message with valid `story.choices.choices` before calling `storyRuntime.sendTurn`.
- [x] Add a service-level test proving an unknown selected choice id rejects and does not append a player turn.
- [x] Verify:

```powershell
npm test -- tests/main/services/story-runtime-service.choices.test.ts
```

Expected: PASS.

## Task 3: Final Verification And Commit

**Owner:** Lead integrator.

- [x] Inspect the combined diff:
  - no renderer, preload, IPC contract, canon, memory or mechanics state edits;
  - `story-runtime-service.ts` remains a facade;
  - freeform `sendTurn` without `selectedChoiceId` stays unchanged;
  - selected choices must come from the latest completed assistant message;
  - rejected selected choices do not append a player message.
- [x] Run focused backend tests:

```powershell
npm test -- tests/main/story/story-runtime-send-turn.test.ts tests/main/services/story-runtime-service.choices.test.ts
```

- [x] Run required Story gates:

```powershell
npm run typecheck
npm run lint
npm run test:story
npm run build
```

- [x] Run format, whitespace and file audit checks:

```powershell
npm exec -- prettier --check src/main/story/story-runtime-send-turn.ts tests/main/story/story-runtime-send-turn.test.ts tests/main/services/story-runtime-service.choices.test.ts 00plans/story-selected-choice-backend-guard.md --ignore-unknown
git diff --check
npm run audit:story-files
```

Expected: all PASS, and `npm run audit:story-files` reports only `ok` rows.

- [x] Commit implementation:

```powershell
git add src/main/story/story-runtime-send-turn.ts tests/main/story/story-runtime-send-turn.test.ts tests/main/services/story-runtime-service.choices.test.ts 00plans/story-selected-choice-backend-guard.md
git commit -m "Guard Story selected choices"
```

## Self-Review

- Spec coverage: The plan covers the residual Stage E backend risk without expanding renderer or IPC scope.
- Placeholder scan: no `TBD`, `TODO` or open-ended implementation steps remain.
- Type consistency: the guard uses existing message rows, `storyChoiceDtoSchema`, and current `sendTurn`
  `selectedChoiceId` contract.

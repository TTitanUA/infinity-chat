# Subjective Runtime Stage 6.3 Player Self-Channel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Add `(Я: ...)` as a player-character self-report channel that is separate from player action and
OOC, and route it into the existing pending subjective proposal review loop.

**Architecture:** Extend the shared agentic input split with `playerSelfReport`. Planner/composer/writer
receive it as player-character private self-channel, not visible action. A focused hidden non-streaming
extractor converts the self-report into pending subjective proposal drafts with `source: 'manual'` for the
single player-controlled actor; the regular subjective extractor remains a fallback and is exact-key deduped
against manual and NPC self-report drafts. No migration, IPC channel, auto-apply, or new UI input control.

**Tech Stack:** TypeScript, Zod, existing provider `completeChat` hidden passes, existing Postgres
repositories, React debug modal, Vitest.

---

## Context

Stage 6.1 added NPC `psycheSignals`. Stage 6.2 made those signals first-class pending proposals with
`source: 'agent'` and exact-key dedup. Stage 6.3 gives the player a symmetric but simpler channel:

```text
Я открываю дверь.
(Я: Я не показываю Максу, что начинаю ему доверять.)
(OOC: Держи сцену тихой.)
```

`playerAction` remains only visible action. `(OOC: ...)` remains director/system instruction. `(Я: ...)`
is player-character self-report: it may affect private psyche proposals and the event frame, but it must not
be rendered literally as speech/action or written directly into durable state.

Conservative Stage 6.3 holder rule: create manual self-report proposals only when the agentic scene has
exactly one `controller: 'player'` actor. Multi-player or observer/director-only scenes keep the text in
planner/composer/writer context but skip manual proposal extraction until targeting syntax exists.

## Files

- Modify: `src/shared/story-agentic-input.ts`
- Modify: `src/main/story/story-agentic-runtime.ts`
- Modify: `src/main/story/story-subjective-proposal-extractor.ts`
- Add: `src/main/story/story-player-self-report-proposals.ts`
- Modify: `src/main/story/story-psyche-signal-proposals.ts`
- Modify: `src/main/services/story-runtime-service.ts`
- Test: `tests/shared/story-agentic-input.test.ts`
- Test: `tests/main/story/story-agentic-runtime.test.ts`
- Test: `tests/main/story/story-player-self-report-proposals.test.ts`
- Test: `tests/main/story/story-subjective-proposal-extractor.test.ts`
- Test: `tests/main/services/story-runtime-service.test.ts`
- Test: `tests/app/story-session-screen.test.tsx`
- Docs: `00docs/ai-interactive-story-psyche-v1.md`

## Channel Contract

`StoryAgenticInputSplit` becomes:

```ts
export type StoryAgenticInputSplit = {
  readonly rawInput: string;
  readonly playerAction: string;
  readonly playerSelfReport: string;
  readonly oocDirective: string;
};
```

Parsing rules:

- `(OOC: ...)` extracts into `oocDirective`;
- `(Я: ...)` extracts into `playerSelfReport`;
- both are removed from `playerAction`;
- multiple blocks of the same channel are joined by `\n` in input order within that channel;
- matching is case-insensitive and uses the same simple parenthesized block style as existing OOC parsing.

## Task 1: Shared Split And Agentic Prompt Handoff

- [ ] **Step 1: Write RED shared splitter tests**

In `tests/shared/story-agentic-input.test.ts`, add tests that:

- mixed action/OOC/self splits into all three fields;
- pure `(Я: ...)` produces empty `playerAction`, non-empty `playerSelfReport`, empty `oocDirective`;
- multiple `(Я: ...)` blocks merge in order;
- `(Я: ...)` text is not left in `playerAction`.

Run:

```powershell
npm test -- tests/shared/story-agentic-input.test.ts
```

Expected: fail because `playerSelfReport` does not exist.

- [ ] **Step 2: Implement shared split**

Modify `src/shared/story-agentic-input.ts`:

- add `playerSelfReport` to `StoryAgenticInputSplit`;
- extract `SELF_BLOCK_PATTERN = /\(Я:\s*([\s\S]*?)\)/giu`;
- remove both OOC and self blocks from the action text;
- return empty string defaults for missing channels.

- [ ] **Step 3: Update agentic runtime prompts and writer instruction**

Modify `src/main/story/story-agentic-runtime.ts`:

- import/re-export the shared `StoryAgenticInputSplit` type instead of maintaining a divergent local shape;
- include `playerSelfReport` in planner user message, composer user message, and writer instruction;
- add prompt rules: player self-report is private player-character state, not visible action, speech, or OOC;
- update planner/composer parse fallbacks to use `playerAction || playerSelfReport || oocDirective`;
- keep hidden planner/composer calls on `completeChat`.

Update `tests/main/story/story-agentic-runtime.test.ts` to assert planner/composer/writer prompts contain
`playerSelfReport` and do not treat it as `playerAction`.

Run:

```powershell
npm test -- tests/shared/story-agentic-input.test.ts tests/main/story/story-agentic-runtime.test.ts
```

Expected: pass.

## Task 2: Player Self-Report Proposal Extractor

- [ ] **Step 1: Write RED helper tests**

Create `tests/main/story/story-player-self-report-proposals.test.ts` covering:

- uses `adapter.completeChat`, not `streamChat`;
- prompt contains `story player self-report proposal extraction request`, the single player actor id, and
  `playerSelfReport`;
- parses valid proposals into drafts with `source: 'manual'`;
- forces holder to the single player actor by dropping proposals with another holder;
- drops proposals with unknown targets;
- returns `[]` without a provider call for empty self-report or ambiguous player actors.

Run:

```powershell
npm test -- tests/main/story/story-player-self-report-proposals.test.ts
```

Expected: fail because the helper does not exist.

- [ ] **Step 2: Implement helper**

Add `src/main/story/story-player-self-report-proposals.ts`:

- export `runStoryPlayerSelfReportProposalExtractor(input)`;
- export `resolvePlayerSelfReportHolderEntityId(frame)`;
- parse the provider JSON shape:

```json
{"proposals":[{"holderEntityId":"...","targetEntityId":null,"kind":"currentThought","stateKey":"...","proposedValue":{"summary":"...","evidence":["..."],"confidence":0.5,"polarity":0,"band":null,"details":{}},"rationale":"..."}]}
```

- validate proposals with existing `storySubjectiveKindSchema` and `storySubjectiveValueSchema`;
- known ids are `storyEntityRefs[].id + frame.actors[].entityId`;
- accepted holder must equal the single player actor id;
- return `RuntimeSubjectiveProposalDraft`-compatible drafts with `source: 'manual'`;
- merge `proposedValue.details` with `{ source: 'playerSelfReport' }`;
- use `completeChat` and `AbortController().signal`;
- do not persist anything directly.

- [ ] **Step 3: Run helper tests**

Run:

```powershell
npm test -- tests/main/story/story-player-self-report-proposals.test.ts
```

Expected: pass.

## Task 3: Runtime Proposal Integration

- [ ] **Step 1: Write RED service regressions**

In `tests/main/services/story-runtime-service.test.ts`:

- extend the existing OOC split test with `(Я: ...)` and assert user/assistant metadata includes
  `playerSelfReport`;
- assert writer instruction contains `playerSelfReport` but `playerAction` does not contain raw `(Я:`;
- add/extend an agentic subjective proposal test where:
  - input contains `(Я: I do not show Max that I trust him more.)`;
  - `story player self-report proposal extraction request` returns one manual proposal for the player actor;
  - regular extractor returns a duplicate for the same key and one unrelated extractor proposal;
  - pending proposals include `source: 'manual'`, `source: 'agent'`, and `source: 'extractor'`;
  - duplicate extractor proposal for the player self-report key is not persisted.

Run:

```powershell
npm test -- tests/main/services/story-runtime-service.test.ts
```

Expected: fail before runtime wiring.

- [ ] **Step 2: Wire manual drafts into runtime**

Modify `src/main/services/story-runtime-service.ts`:

- import `runStoryPlayerSelfReportProposalExtractor`;
- load `currentSubjectiveRows` once before manual/NPC/extractor draft generation;
- create `playerSelfReportDrafts` first;
- create NPC `signalDrafts` second;
- run the existing subjective extractor third;
- dedupe extractor drafts against both `playerSelfReportDrafts` and `signalDrafts`;
- persist drafts in order: manual, agent, extractor;
- keep `source: draft.source ?? 'extractor'`;
- update recent-message replacement for actionless `(Я:)` input to avoid leaking raw self-report into context
  as visible transcript.

Modify `src/main/story/story-psyche-signal-proposals.ts` if needed so the dedupe helper accepts any
proposal draft-like list, while preserving the existing exported function used by Stage 6.2 tests.

- [ ] **Step 3: Update subjective extractor handoff**

Modify `src/main/story/story-subjective-proposal-extractor.ts`:

- include `playerSelfReport` in `Agentic input split JSON`;
- add system prompt rule: player self-report is holder self-report, but manual drafts may already cover it;
- tell extractor not to duplicate the same key when manual or NPC self-report already covers it.

Update `tests/main/story/story-subjective-proposal-extractor.test.ts` accordingly.

- [ ] **Step 4: Run runtime/extractor tests**

Run:

```powershell
npm test -- tests/main/story/story-player-self-report-proposals.test.ts tests/main/story/story-subjective-proposal-extractor.test.ts tests/main/services/story-runtime-service.test.ts
```

Expected: pass.

## Task 4: Debug Surface And Docs

- [ ] **Step 1: Write RED renderer/debug test**

In `tests/app/story-session-screen.test.tsx`, add `playerSelfReport` to an existing agentic debug metadata
fixture and add a manual subjective proposal item.

Assert the debug modal shows:

- `playerSelfReport`;
- the self-report text;
- `source: manual`.

Run:

```powershell
npm test -- tests/app/story-session-screen.test.tsx
```

Expected: fail until runtime/model/debug fixtures and source display align, or pass immediately if existing
debug rendering already covers it. If it passes immediately, keep the test as a regression.

- [ ] **Step 2: Update docs**

Modify `00docs/ai-interactive-story-psyche-v1.md`:

- add Stage 6.3 semantics;
- state `(Я: ...)` is separate from `(OOC: ...)`;
- state it creates pending proposals with `source: 'manual'` only for a single player actor in this stage;
- state no auto-apply/migration/new IPC/UI control.

- [ ] **Step 3: Run renderer test**

Run:

```powershell
npm test -- tests/app/story-session-screen.test.tsx
```

Expected: pass.

## Task 5: Verification, KB, Commit

- [ ] **Step 1: Run targeted verification**

Run:

```powershell
npm test -- tests/shared/story-agentic-input.test.ts tests/main/story/story-agentic-runtime.test.ts tests/main/story/story-player-self-report-proposals.test.ts tests/main/story/story-subjective-proposal-extractor.test.ts tests/main/services/story-runtime-service.test.ts tests/app/story-session-screen.test.tsx
npm run typecheck
npm run lint
npm run test
npm run build
git diff --check
```

- [ ] **Step 2: Update KB**

Remember with `project_id="infinity-chat"`:

- `StoryAgenticInputSplit.playerSelfReport` is populated from `(Я: ...)`;
- self-channel text is not visible `playerAction` and not OOC;
- manual player self-report proposals are created only for exactly one player actor;
- manual/NPC self-report drafts dedupe regular extractor drafts by exact subjective key;
- no migration/IPC/auto-apply/UI input control was added.

- [ ] **Step 3: Commit**

Commit:

```powershell
git add src tests 00docs 00plans
git commit -m "Add player self-report channel"
```

## Acceptance

- `(Я: ...)` is parsed out of visible `playerAction`.
- `(OOC: ...)` behavior remains unchanged.
- Planner/composer/writer can see player self-report as private player-character state.
- Player self-report proposal extraction uses `completeChat`, not streaming.
- Manual self-report proposals use `source: 'manual'` and remain pending for review.
- Regular extractor duplicates for the same subjective key are not persisted.
- Existing NPC `psycheSignals` proposal behavior remains unchanged.
- Debug modal can show the channel and manual source without exposing private/raw provider fields.

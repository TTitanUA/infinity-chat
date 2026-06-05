# Subjective Runtime Stage 6.2 Psyche Proposal Source, Dedup, And Debug Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Make `psycheSignals` a first-class input to the existing subjective proposal review loop:
convert valid NPC self-reports into pending proposals with `source: 'agent'`, suppress duplicate extractor
proposals for the same subjective slot, and surface the signal/source information in debug UI.

**Architecture:** Keep the current pending proposal table and manual apply/reject flow. Add a deterministic
main-process helper that maps sanitized `StoryCharacterAgentIntent.psycheSignals` to proposal drafts before
LLM extractor drafts are persisted. Extractor output still fills gaps, but duplicates against self-report
proposal keys are dropped. No migration, IPC channel, or auto-apply path is introduced.

**Tech Stack:** TypeScript, Zod shared schemas, existing Postgres repositories, React debug modal, Vitest.

---

## Context

Stage 6.1 added bounded NPC `psycheSignals` and handed them to the subjective extractor as high-authority
self-reports. That reduced prompt ambiguity, but the persisted proposal rows still all look like extractor
output and duplicate control depends on LLM obedience.

Stage 6.2 hardens that loop:

- self-reported psyche changes become pending proposals deterministically;
- proposal metadata/debug shows whether an item came from an NPC self-report or extractor inference;
- extractor proposals that target the same `holderEntityId`/`targetEntityId`/`kind`/`stateKey` slot as a
  signal proposal are ignored;
- character-agent debug shows compact psyche signal rows instead of requiring inspection of raw JSON only.

## Files

- Add: `src/main/story/story-psyche-signal-proposals.ts`
- Modify: `src/main/services/story-runtime-service.ts`
- Modify: `src/features/story/story-session-model.ts`
- Modify: `src/features/story/StorySessionScreen.tsx`
- Modify: `src/features/story/StorySessionScreen.module.css`
- Test: `tests/main/story/story-psyche-signal-proposals.test.ts`
- Test: `tests/main/services/story-runtime-service.test.ts`
- Test: `tests/app/story-session-model.test.ts`
- Test: `tests/app/story-session-screen.test.tsx`
- Docs: `00docs/ai-interactive-story-psyche-v1.md`

## Proposal Key Contract

Use this key to suppress duplicates:

```ts
type SubjectiveProposalKey = `${holderEntityId}\u0000${targetEntityId ?? ''}\u0000${kind}\u0000${stateKey}`;
```

The comparison is exact and deterministic. Do not fuzzy-match summaries or evidence in this stage.

## Task 1: Deterministic Psyche Signal Proposal Helper

- [ ] **Step 1: Write RED helper tests**

Create `tests/main/story/story-psyche-signal-proposals.test.ts` covering:

- a valid `status: 'ok'` character intent signal becomes a proposal draft with holder equal to
  `intent.entityId`, `source: 'agent'`, and value fields copied from the signal;
- signals with unknown holder/target ids are ignored;
- errored/non-ok character intents are ignored;
- `dedupeExtractorDraftsAgainstPsycheSignals` removes only exact key duplicates and keeps unrelated drafts.

Run:

```powershell
npm test -- tests/main/story/story-psyche-signal-proposals.test.ts
```

Expected: fail because the helper does not exist.

- [ ] **Step 2: Implement helper**

Add `src/main/story/story-psyche-signal-proposals.ts`:

- export `createPsycheSignalProposalDrafts(input)`;
- export `dedupeExtractorDraftsAgainstPsycheSignalDrafts(extractorDrafts, signalDrafts)`;
- export `buildStorySubjectiveProposalDraftKey(draftLike)`;
- produce `StorySubjectiveProposalDraft & { source: 'agent' }` drafts;
- set `proposedValue.details.source` to `'psycheSignal'`;
- use `signal.rationale || 'NPC psyche self-report.'` for rationale;
- keep all text sanitized by relying on Stage 6.1 runner redaction; do not add private/raw fields.

- [ ] **Step 3: Run helper tests**

Run:

```powershell
npm test -- tests/main/story/story-psyche-signal-proposals.test.ts
```

Expected: pass.

## Task 2: Runtime Persistence And Metadata Source

- [ ] **Step 1: Write RED service regression**

In `tests/main/services/story-runtime-service.test.ts`, extend the subjective proposal path so character
agent output includes a `psycheSignals` item and extractor output includes a duplicate proposal for the same
slot plus one unrelated inferred proposal.

Assert:

- created proposal inputs include one `source: 'agent'` item for the signal;
- duplicate extractor item for the same key is not persisted;
- unrelated extractor item is still persisted with `source: 'extractor'`;
- assistant metadata `story.subjectiveProposals.items[]` includes `source`.

Run:

```powershell
npm test -- tests/main/services/story-runtime-service.test.ts
```

Expected: fail before runtime wiring.

- [ ] **Step 2: Wire helper into runtime**

Modify `updateAssistantSubjectiveProposalMetadata`:

- build signal drafts from `input.characterAgentIntents`, `input.storyEntityRefs`, and agentic actor ids;
- run the existing extractor as before;
- drop extractor drafts whose keys are already covered by signal drafts;
- persist `source: draft.source ?? 'extractor'`;
- include `source: proposal.source` in `toSubjectiveProposalMetadataItem`.

- [ ] **Step 3: Run service tests**

Run:

```powershell
npm test -- tests/main/services/story-runtime-service.test.ts
```

Expected: pass.

## Task 3: Renderer Debug Source And Psyche Signal Block

- [ ] **Step 1: Write RED renderer tests**

In `tests/app/story-session-model.test.ts`, assert `getStorySubjectiveProposalsDebug` accepts safe proposal
metadata with `source: 'agent'` and rejects/ignores nothing private.

In `tests/app/story-session-screen.test.tsx`, render an assistant message with:

- `story.subjectiveProposals.items[]` containing both `source: 'agent'` and `source: 'extractor'`;
- `story.characterAgents.runs[].sanitizedIntent.psycheSignals[]`.

Assert the debug modal shows compact labels for proposal source and psyche signals.

Run:

```powershell
npm test -- tests/app/story-session-model.test.ts tests/app/story-session-screen.test.tsx
```

Expected: fail before UI/schema changes.

- [ ] **Step 2: Update debug model and UI**

Modify `src/features/story/story-session-model.ts`:

- add safe enum parsing for subjective proposal `source`;
- keep strict private-field filtering.

Modify `src/features/story/StorySessionScreen.tsx`:

- show proposal source in `SubjectiveProposalsDebugBlock`;
- add a compact `CharacterAgentPsycheSignalsDebugBlock` near character-agent debug output;
- keep raw `DebugRow` available for full JSON inspection.

Modify CSS module with small, non-card nested rows that match existing debug surfaces.

- [ ] **Step 3: Run renderer tests**

Run:

```powershell
npm test -- tests/app/story-session-model.test.ts tests/app/story-session-screen.test.tsx
```

Expected: pass.

## Task 4: Verification, KB, Commit

- [ ] **Step 1: Run targeted verification**

Run:

```powershell
npm test -- tests/main/story/story-psyche-signal-proposals.test.ts tests/main/services/story-runtime-service.test.ts tests/app/story-session-model.test.ts tests/app/story-session-screen.test.tsx
npm run typecheck
npm run lint
npm run build
git diff --check
```

- [ ] **Step 2: Update KB**

Remember with `project_id="infinity-chat"`:

- Stage 6.2 converts sanitized NPC `psycheSignals` to pending proposals with `source: 'agent'`;
- extractor proposals are exact-key deduped against signal proposals;
- proposal metadata/debug exposes `source`;
- no migration/IPC/auto-apply is added.

- [ ] **Step 3: Commit**

Commit:

```powershell
git add src tests 00docs 00plans
git commit -m "Add psyche signal proposal provenance"
```

## Acceptance

- NPC self-reported psyche changes can create pending subjective proposals without relying on extractor JSON.
- Duplicate extractor drafts for the same subjective slot are not persisted.
- Proposal debug metadata distinguishes `agent` from `extractor` sources.
- Character-agent debug UI shows compact `psycheSignals` rows.
- Existing apply/reject behavior remains unchanged.
- No database migration, new IPC channel, or auto-apply path is introduced.

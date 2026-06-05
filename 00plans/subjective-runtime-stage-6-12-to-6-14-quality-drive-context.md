# Subjective Runtime Stage 6.12-6.14 Quality Gate, Drive MVP, And Psyche Context Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the subjective proposal loop playable as volume grows: suppress obvious generated noise, add the first persisted motivation slot (`drive`), and make the personal-agent read path look like a psyche model instead of a generic overlay dump.

**Architecture:** Stay review-first. Stage 6.12 is a runtime policy between draft assembly and proposal persistence. Stage 6.13 adds one persisted subjective kind with a migration but no new IPC or auto-apply. Stage 6.14 is a formatter/read-path refactor over already safe holder-scoped rows.

**Tech Stack:** TypeScript, Zod shared schemas, Electron main service layer, Kysely/Postgres migrations, renderer debug schema, Vitest.

---

## Decisions

- Manual player self-report drafts and NPC `psycheSignals` are protected from the Stage 6.12 quality gate. They can still fail shared schema validation, but the policy must not suppress them for low confidence, empty evidence, or caps.
- Generated drafts are quality-gated by source/subsource:
  - extractor drafts require confidence `>= 0.6`;
  - extractor `currentThought` clear markers may pass at `>= 0.5`;
  - deterministic `imageIntent` drafts require confidence `>= 0.6`;
  - deterministic `imagePoise` drafts require confidence `>= 0.52`;
  - non-protected generated drafts with empty evidence or a weak/generic summary are suppressed.
- Generated proposal volume is capped in stable order. Protected drafts do not count toward the generated cap.
- Stage 6.12 stores compact quality counts in assistant `story.subjectiveProposals.quality`; no raw values, prompt text, private notes, provider messages, or rejected draft payloads are stored.
- `drive` is a real persisted `StorySubjectiveKind` in Stage 6.13.
- `drive` MVP is self-only and normalized to `targetEntityId: null`, `stateKey: 'default'`, like `currentThought`. It represents a persistent private motivation/drive, not public narration.
- `drive` proposals stay pending and use the existing review inbox/apply flow.
- Stage 6.14 may show a `Drive / motivation:` section only after Stage 6.13 exists. Empty sections are omitted.
- The read path keeps existing privacy: holder-only rows, directed rows only for present targets, no raw/private details, and no non-actor private rows in hidden extractor context.

## Files

- Create `src/main/story/story-subjective-proposal-quality-policy.ts`
  - Own quality thresholds, protected-source detection, caps, and compact counts.
- Modify `src/main/services/story-runtime-service.ts`
  - Apply the policy after normalization/dedupe and before `createProposalsForAssistantMessage`.
  - Include quality counts in assistant debug metadata for `ok`, `skipped`, and `error` paths when available.
- Modify `src/features/story/story-session-model.ts`
  - Accept sanitized `quality` counts in strict subjective proposal debug parsing.
- Modify shared/schema files for `drive`:
  - `src/shared/story-subjective.ts`
  - `src/shared/story-character-agents.ts`
  - `src/shared/ipc.ts` only if schema unions are duplicated there.
- Create `migrations/postgres/0022_story_subjective_drive.sql`
- Modify `src/main/db/postgres-migrations.ts`
- Modify `src/main/story/story-subjective-draft-normalization.ts`
  - Normalize `drive` to self/default.
- Modify prompt/read/write helpers:
  - `src/main/story/story-subjective-context.ts`
  - `src/main/story/story-character-agent-runner.ts`
  - `src/main/story/story-subjective-proposal-extractor.ts`
  - `src/main/story/story-player-self-report-proposals.ts`
  - `src/main/story/story-psyche-signal-proposals.ts` if source tagging or details need tests.
- Modify docs:
  - `00docs/ai-interactive-story-psyche-v1.md`
  - `00wiki/ai-interactive-story.md`

## Task 1: Stage 6.12 Proposal Quality Gate

**Files:**
- Create: `src/main/story/story-subjective-proposal-quality-policy.ts`
- Modify: `src/main/services/story-runtime-service.ts`
- Modify: `src/features/story/story-session-model.ts`
- Test: `tests/main/story/story-subjective-proposal-quality-policy.test.ts`
- Test: `tests/main/services/story-runtime-service.test.ts`
- Test: `tests/app/story-session-model.test.ts`

- [ ] **Step 1: Add failing helper tests**

  Cover:
  - low-confidence `manual` draft is kept;
  - low-confidence `agent` draft with `details.source === 'psycheSignal'` is kept;
  - low-confidence extractor draft is suppressed as `confidence`;
  - non-protected generated draft with empty evidence is suppressed as `weak`;
  - extractor `currentThought` clear marker passes at confidence `0.5`;
  - stable caps suppress generated overflow as `cap`;
  - returned `quality` counts include `input`, `kept`, `suppressed`, `bySource`, and `byKind`.

- [ ] **Step 2: Implement pure policy helper**

  Export:

  ```ts
  export type StorySubjectiveProposalQualitySummary = {
    readonly input: number;
    readonly kept: number;
    readonly suppressed: {
      readonly confidence: number;
      readonly weak: number;
      readonly cap: number;
    };
    readonly bySource: Readonly<Record<StorySubjectiveSource, number>>;
    readonly byKind: Partial<Record<StorySubjectiveKind, number>>;
  };

  export function applyStorySubjectiveProposalQualityPolicy(
    drafts: readonly StorySubjectiveProposalDraft[],
  ): {
    readonly drafts: StorySubjectiveProposalDraft[];
    readonly quality: StorySubjectiveProposalQualitySummary;
  };
  ```

  Keep the helper deterministic and payload-free: it returns counts, not suppressed proposal content.

- [ ] **Step 3: Wire policy into runtime metadata**

  In `story-runtime-service.ts`, call the policy after existing normalization/dedupe. Persist only returned drafts.

  Extend metadata:

  ```ts
  story: {
    subjectiveProposals: {
      status,
      items,
      error?,
      quality,
    }
  }
  ```

  For skipped/no-candidate turns, record `input: 0`, `kept: 0`, and zero counts. For extractor errors, preserve current error behavior and include counts for deterministic drafts that reached the policy, if available.

- [ ] **Step 4: Update renderer debug schema**

  Add a strict safe schema for `quality` counts. It must reject private/raw fields through the existing `containsForbiddenPrivateFields` guard and accept only numeric counts.

- [ ] **Step 5: Verify Stage 6.12**

  Run:

  ```text
  npm test -- tests/main/story/story-subjective-proposal-quality-policy.test.ts tests/main/services/story-runtime-service.test.ts tests/app/story-session-model.test.ts
  ```

## Task 2: Stage 6.13 Drive MVP

**Files:**
- Modify: `src/shared/story-subjective.ts`
- Modify: `src/shared/story-character-agents.ts`
- Create: `migrations/postgres/0022_story_subjective_drive.sql`
- Modify: `src/main/db/postgres-migrations.ts`
- Modify: `src/main/story/story-subjective-draft-normalization.ts`
- Modify: `src/main/story/story-character-agent-runner.ts`
- Modify: `src/main/story/story-subjective-proposal-extractor.ts`
- Modify: `src/main/story/story-player-self-report-proposals.ts`
- Test: shared, DB, story helper, and runtime suites listed below.

- [ ] **Step 1: Add failing drive tests**

  Add/update tests:
  - `tests/shared/story-subjective.test.ts` accepts `kind: 'drive'`;
  - `tests/shared/story-character-agents.test.ts` accepts `drive` in `psycheSignals`;
  - `tests/shared/ipc-contracts.test.ts` accepts drive DTOs if covered there;
  - `tests/main/story/story-subjective-draft-normalization.test.ts` proves `drive` normalizes to self/default;
  - `tests/main/db/story-subjective-repository.test.ts` can create/apply a drive proposal;
  - `tests/main/db/postgres-migration-runner.test.ts` imports/runs migration `0022_story_subjective_drive`;
  - prompt/extractor/self-report/signal tests prove drive is allowed but self-only/default.

- [ ] **Step 2: Extend shared schemas and migration**

  Add `'drive'` to shared subjective kind values and character-agent psyche signal enum.

  Add migration `0022_story_subjective_drive.sql` that updates both `story_subjective_states.kind` and `story_subjective_proposals.kind` `CHECK` constraints to include `drive`. Use explicit constraint names after migration so future migrations are predictable.

- [ ] **Step 3: Normalize and constrain drive**

  Add:

  ```ts
  export const STORY_DRIVE_STATE_KEY = 'default';
  ```

  Normalize `drive` drafts to:

  ```ts
  targetEntityId: null,
  stateKey: STORY_DRIVE_STATE_KEY,
  ```

  This applies to manual player self-report, NPC `psycheSignals`, deterministic helpers, and extractor drafts through the common normalization helper.

- [ ] **Step 4: Teach prompts drive semantics**

  Update character-agent and extractor prompt text:
  - `drive` is a private persistent motivation/drive;
  - it is self-only/default;
  - the agent may use it to shape intent, restraint, speech/action choice, and future self-report;
  - it must not be leaked literally as public prose unless the character visibly reveals it.

  Update player self-report prompt so `(Я: ...)` can propose drive when the player states a motivation.

- [ ] **Step 5: Verify Stage 6.13**

  Run:

  ```text
  npm test -- tests/shared/story-subjective.test.ts tests/shared/story-character-agents.test.ts tests/shared/ipc-contracts.test.ts
  npm test -- tests/main/story/story-subjective-draft-normalization.test.ts tests/main/story/story-subjective-proposal-extractor.test.ts tests/main/story/story-player-self-report-proposals.test.ts tests/main/story/story-psyche-signal-proposals.test.ts
  npm test -- tests/main/db/story-subjective-repository.test.ts tests/main/db/postgres-migration-runner.test.ts
  ```

## Task 3: Stage 6.14 Psyche Context Read Model

**Files:**
- Modify: `src/main/story/story-subjective-context.ts`
- Modify: `src/main/story/story-character-agent-runner.ts`
- Test: `tests/main/story/story-subjective-context.test.ts`
- Test: `tests/main/story/story-character-agent-runner.test.ts`

- [ ] **Step 1: Add failing read-model tests**

  Expect separate sections:
  - `Current private thought:`
  - `Drive / motivation:`
  - `Desired image / image management:`
  - `Phantoms / perceived images:`
  - `Beliefs:`
  - `Sentiments:`

  Cover privacy:
  - only holder rows appear;
  - self/null `drive` appears only for the holder;
  - directed or other-holder drive rows do not leak;
  - absent directed targets are omitted;
  - raw/private details are omitted;
  - `currentThought` clear marker still suppresses active thought.

- [ ] **Step 2: Split formatter buckets by subjective kind**

  Replace the generic `other` bucket with explicit buckets for `drive`, `phantom`, `belief`, and `sentiment`.

  `isSubjectiveRowPresent` should allow self-only null-target rows for `currentThought` and `drive`, and directed rows for present targets for the directed kinds.

- [ ] **Step 3: Update line formatting**

  Keep compact lines, but make `drive` self-oriented:

  ```text
  - [default, confidence 0.72, polarity +0.4]: Wants to keep control of the negotiation.
  ```

  Keep `desiredImage`, `phantom`, `belief`, and `sentiment` target-aware.

- [ ] **Step 4: Update personal-agent prompt rules**

  Replace generic “subjective overlays” wording with clear psyche read-path rules:
  - current thought and drive are private self-context;
  - desired image and phantoms are image-management/perception state;
  - beliefs/sentiments are subjective, possibly wrong, and should influence behavior without becoming objective truth.

- [ ] **Step 5: Verify Stage 6.14**

  Run:

  ```text
  npm test -- tests/main/story/story-subjective-context.test.ts tests/main/story/story-character-agent-runner.test.ts
  ```

## Task 4: Docs, KB, Review, And Full Verification

**Files:**
- Modify: `00docs/ai-interactive-story-psyche-v1.md`
- Modify: `00wiki/ai-interactive-story.md`
- Update KB with `project_id="infinity-chat"`

- [ ] **Step 1: Update docs and wiki**

  `00docs/ai-interactive-story-psyche-v1.md` must describe:
  - Stage 6.12 quality/noise gate and metadata counts;
  - Stage 6.13 persisted `drive` kind and self-only/default semantics;
  - Stage 6.14 explicit psyche context sections.

  `00wiki/ai-interactive-story.md` must describe completed user-visible behavior:
  - generated subjective proposal noise is reduced before it reaches review;
  - review metadata can show compact quality counts;
  - drive/motivation can be reviewed/applied like other subjective state;
  - NPC private context now separates thought, drive, desired image, phantoms, beliefs, and sentiments.

- [ ] **Step 2: Write KB entries**

  Add/update entries:
  - `stage-612-subjective-proposal-quality-policy`
  - `stage-613-drive-kind-mvp`
  - `stage-614-psyche-context-sections`

  Always pass `project_id="infinity-chat"`.

- [ ] **Step 3: Run targeted verification**

  Run the targeted commands from Tasks 1-3.

- [ ] **Step 4: Run full verification**

  Run:

  ```text
  npm run typecheck
  npm run lint
  npm run test
  npm run build
  git diff --check
  ```

  Expected: all commands exit 0.

- [ ] **Step 5: Final review and commit**

  Dispatch a final review subagent with:
  - this plan path;
  - implementation diff;
  - privacy constraints;
  - verification output.

  Fix Critical and Important findings before the implementation commit.

## Acceptance

- Protected manual/player self-report and NPC `psycheSignals` are not suppressed by Stage 6.12 quality caps.
- Low-confidence or weak generated drafts are suppressed before persistence and counted without storing suppressed payloads.
- Assistant subjective proposal debug metadata accepts sanitized `quality` counts.
- `drive` is accepted by shared schemas, Postgres constraints, repository create/apply, NPC `psycheSignals`, player self-report, and extractor drafts.
- Every `drive` draft is normalized to `targetEntityId: null`, `stateKey: 'default'`.
- `drive` remains review-first and is not auto-applied.
- Personal-agent context renders explicit psyche sections and omits empty sections.
- Current privacy rules remain intact: holder-only rows, present directed targets only, no raw/private details, no non-actor private rows in hidden extractor context.
- Existing Stage 6.10 clear-marker behavior still hides cleared current thoughts.
- No new IPC, auto-apply, batch review, full social contest, dice/rank mechanics, or dedicated psyche editor is added.

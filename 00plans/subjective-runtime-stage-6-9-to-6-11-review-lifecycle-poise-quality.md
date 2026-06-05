# Subjective Runtime Stage 6.9-6.11 Review Quality, Thought Clear, And Poise Scoring Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reduce subjective proposal noise after image-intent/poise, add no-migration `currentThought` clear semantics, and make image-poise proposals evidence-based instead of flat fixed-confidence drafts.

**Architecture:** Keep the runtime story-first and review-first. Stage 6.9 is renderer-only triage over the existing pending proposal API. Stage 6.10 uses a valid subjective value clear marker in `details`, so no schema migration or nullable apply response is needed. Stage 6.11 keeps poise deterministic: it uses public/sanitized character-agent surface plus existing applied subjective rows, without new provider calls, social dice, auto-apply, or private prompt leakage.

**Tech Stack:** TypeScript, React, React Query, shared UI components, Zod shared schemas, Electron main service layer, Kysely/Postgres repositories, Vitest and React Testing Library.

---

## Decisions

- Stage 6.9 does not change the backend DTO. The inbox loads story codex entities in the renderer and maps `holderEntityId` / `targetEntityId` to `formatStoryEntityRef(entity)`.
- Stage 6.9 filters are render-only: source filter first, kind grouping/list rendering second. Applying/rejecting still sends the original proposal id.
- Stage 6.9 must keep using shared modal, button, badge, chip, and empty-state components from `src/shared/ui`.
- Stage 6.10 clear uses `details: { currentThoughtLifecycle: 'cleared' }` on an applied `currentThought` state value.
- Stage 6.10 clear markers are valid stored state, but they are not rendered as active private thought in NPC context and are not passed to the hidden extractor as current subjective rows.
- Stage 6.10 does not add expiry timestamps yet. Time-based expiry needs a clock policy and would be easier to get wrong than a deterministic clear marker.
- Stage 6.11 requires a visible poise attempt: non-empty `imageIntent.method` and at least one public/sanitized surface field (`action`, `speech`/`line`, `visibleEmotion`, `publicIntent`).
- Stage 6.11 confidence is deterministic and bounded. Existing applied `desiredImage` can support a poise draft; matching/strong existing audience `phantom` rows can suppress or weaken redundant drafts.
- Stage 6.11 details can contain factor metadata, but not current row summaries, private notes, raw prompts, provider messages, `feeling`, or `noticed`.

## Files

- Create `src/features/story/story-subjective-inbox-model.ts`
  - Own inbox source filters, grouping, readable labels, and compact metadata helpers.
- Modify `src/features/story/StorySessionScreen.tsx`
  - Load all story entities for inbox labels.
  - Pass groups/filter state into `SubjectiveProposalInboxDialog`.
  - Render labels, source filters, grouped rows, and filtered empty states.
- Modify `src/features/story/StorySessionScreen.module.css`
  - Add compact inbox filter/group styles without nested cards or new modal primitives.
- Modify `tests/app/story-session-screen.test.tsx`
  - Cover labels, fallback ids, filters, grouped rendering, and action preservation.
- Create `src/main/story/story-current-thought-lifecycle.ts`
  - Own `isCurrentThoughtClearValue` and `CURRENT_THOUGHT_CLEAR_DETAILS_VALUE`.
- Modify `src/main/story/story-subjective-context.ts`
  - Suppress active current thought when the selected canonical row is a clear marker.
- Modify `src/main/story/story-subjective-proposal-extractor.ts`
  - Hide currentThought clear markers from the current subjective rows JSON.
  - Tell extractor how to propose a clear marker when the holder has no active current thought to persist.
- Modify `tests/main/story/story-subjective-context.test.ts`
  - Cover clear marker suppression over legacy non-canonical thoughts.
- Modify `tests/main/story/story-subjective-proposal-extractor.test.ts`
  - Cover sanitizer/prompt behavior for clear markers.
- Modify `src/main/story/story-image-poise-proposals.ts`
  - Add deterministic poise factor scoring, gates, safe factor details, and current-row awareness.
- Modify `src/main/services/story-runtime-service.ts`
  - Pass `currentSubjectiveRows` into image-poise draft creation.
- Modify `tests/main/story/story-image-poise-proposals.test.ts`
  - Cover method/public-surface gates, confidence modifiers, duplicate suppression, and safe details.
- Modify `tests/main/services/story-runtime-service.test.ts`
  - Cover runtime current-row pass-through and no-op suppression for image poise.
- Modify docs:
  - `00docs/ai-interactive-story-psyche-v1.md`
  - `00wiki/ai-interactive-story.md`

## Task 1: Stage 6.9 Review Inbox Triage

**Files:**
- Create: `src/features/story/story-subjective-inbox-model.ts`
- Modify: `src/features/story/StorySessionScreen.tsx`
- Modify: `src/features/story/StorySessionScreen.module.css`
- Test: `tests/app/story-session-screen.test.tsx`

- [ ] **Step 1: Add failing inbox model/component tests**

  Update the existing inbox test to expect readable entity labels:

  ```ts
  expect(within(dialog).getByText('Анна (CH_ANNA_1) -> Макс (CH_MAX_1)')).toBeInTheDocument();
  ```

  Add a fallback assertion for missing entity ids:

  ```ts
  expect(within(dialog).getByText('unknown-holder -> self')).toBeInTheDocument();
  ```

  Add a source filter assertion:

  ```ts
  fireEvent.click(within(dialog).getByRole('button', { name: 'Agent 1' }));
  expect(within(dialog).getByText('Анна доверяет Максу чуть больше.')).toBeInTheDocument();
  expect(within(dialog).queryByText('Макс думает о недосказанном письме.')).not.toBeInTheDocument();
  ```

  Add a grouping/action assertion:

  ```ts
  expect(within(dialog).getByText('Анна (CH_ANNA_1)')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Применить' }));
  expect(window.infinity.storyRuntime.applySubjectiveProposal).toHaveBeenCalledWith({
    projectId: 'project-1',
    sessionId: 'scene-1',
    proposalId: 'pending-proposal-1',
  });
  ```

  Run:
  `npm test -- tests/app/story-session-screen.test.tsx`

  Expected: fail because labels/filter/grouping do not exist yet.

- [ ] **Step 2: Create the render-only inbox model**

  Add `src/features/story/story-subjective-inbox-model.ts` with:

  ```ts
  export type SubjectiveProposalSourceFilter = 'all' | 'manual' | 'agent' | 'system' | 'extractor';

  export function getSubjectiveProposalSourceFilterOptions(
    proposals: readonly PendingSubjectiveProposal[],
  ): readonly { readonly id: SubjectiveProposalSourceFilter; readonly label: string; readonly count: number }[];

  export function filterSubjectiveInboxProposals(
    proposals: readonly PendingSubjectiveProposal[],
    filter: SubjectiveProposalSourceFilter,
  ): PendingSubjectiveProposal[];

  export function groupSubjectiveInboxProposals(
    proposals: readonly PendingSubjectiveProposal[],
    formatEntity: (id: string | null, options?: { readonly selfLabel?: string }) => string,
  ): SubjectiveProposalInboxGroup[];
  ```

  Behavior:
  - keep original proposal objects;
  - count all source options deterministically in order `all`, `manual`, `agent`, `system`, `extractor`;
  - group by holder label, then render rows in API order;
  - use raw id fallback if entity label is missing.

- [ ] **Step 3: Wire entity labels and filters into the dialog**

  In `StorySessionScreen`:
  - add `const [subjectiveProposalSourceFilter, setSubjectiveProposalSourceFilter] = useState<SubjectiveProposalSourceFilter>('all');`
  - add an all-entities query:

    ```ts
    const storyEntitiesQuery = useQuery({
      queryKey: ['storyCodex', 'entities', projectId, 'all'],
      queryFn: () => window.infinity.storyCodex.listEntities({ projectId }),
    });
    ```

  - build:

    ```ts
    const storyEntityLabelById = useMemo(
      () => new Map((storyEntitiesQuery.data ?? []).map((entity) => [entity.id, formatStoryEntityRef(entity)] as const)),
      [storyEntitiesQuery.data],
    );
    ```

  - reset filter to `all` when the inbox closes.
  - pass filter, setter, labels, and proposals to `SubjectiveProposalInboxDialog`.

- [ ] **Step 4: Render compact triage UI**

  In `SubjectiveProposalInboxDialog`:
  - render source filter buttons with labels like `All 5`, `Manual 1`, `Agent 2`, `System 1`, `Extractor 1`;
  - render filtered empty state when source filter has no items;
  - render a group heading per holder;
  - replace raw route with readable labels:

    ```tsx
    <span>{formatEntity(proposal.holderEntityId)} -&gt; {formatEntity(proposal.targetEntityId, { selfLabel: 'self' })}</span>
    ```

  - keep source/status/kind/stateKey/confidence/evidence/rationale/actions visible.

- [ ] **Step 5: Verify Stage 6.9**

  Run:
  `npm test -- tests/app/story-session-screen.test.tsx`

  Expected: all targeted inbox tests pass.

## Task 2: Stage 6.10 CurrentThought Clear Marker

**Files:**
- Create: `src/main/story/story-current-thought-lifecycle.ts`
- Modify: `src/main/story/story-subjective-context.ts`
- Modify: `src/main/story/story-subjective-proposal-extractor.ts`
- Test: `tests/main/story/story-subjective-context.test.ts`
- Test: `tests/main/story/story-subjective-proposal-extractor.test.ts`

- [ ] **Step 1: Add failing clear-marker tests**

  Add context test:

  ```ts
  stateRow({
    holderEntityId: 'actor-a',
    targetEntityId: null,
    kind: 'currentThought',
    stateKey: 'default',
    summary: 'No active private thought.',
    details: { currentThoughtLifecycle: 'cleared' },
  })
  ```

  Expected block:

  ```text
  Subjective context for this character:
  none
  ```

  Add extractor test that a current subjective row with the same clear details does not appear in the provider prompt's `Current subjective rows JSON`.

  Run:
  `npm test -- tests/main/story/story-subjective-context.test.ts tests/main/story/story-subjective-proposal-extractor.test.ts`

  Expected: fail because clear markers are currently rendered/sent.

- [ ] **Step 2: Add lifecycle helper**

  Create `src/main/story/story-current-thought-lifecycle.ts`:

  ```ts
  import { storySubjectiveValueSchema, type StorySubjectiveValue } from '@shared/story-subjective';

  export const CURRENT_THOUGHT_CLEAR_DETAILS_VALUE = 'cleared';

  export function isCurrentThoughtClearValue(value: unknown): value is StorySubjectiveValue {
    const parsed = storySubjectiveValueSchema.safeParse(value);

    return (
      parsed.success &&
      parsed.data.details.currentThoughtLifecycle === CURRENT_THOUGHT_CLEAR_DETAILS_VALUE
    );
  }
  ```

- [ ] **Step 3: Suppress clear markers from NPC context**

  In `story-subjective-context.ts`, after selecting `activeCurrentThoughtRow`, parse/check the row value:

  ```ts
  if (
    activeCurrentThoughtRow !== null &&
    !isCurrentThoughtClearValue(activeCurrentThoughtRow.value_json)
  ) {
    const line = formatSubjectiveRow(activeCurrentThoughtRow, entityRefIndex);
    ...
  }
  ```

  This makes a canonical clear marker suppress older legacy current thoughts because `default` already wins selection.

- [ ] **Step 4: Suppress clear markers from extractor current rows**

  In `story-subjective-proposal-extractor.ts`, update current row sanitization:
  - keep existing holder/target/presence filtering;
  - return `null` for `row.kind === 'currentThought' && isCurrentThoughtClearValue(row.value_json)`;
  - add prompt instruction:

    ```text
    For currentThought clear, create a currentThought proposal with stateKey "default", targetEntityId null, summary "No active private thought.", and details.currentThoughtLifecycle "cleared".
    ```

  This gives the LLM a legal review-first way to clear a thought without creating delete APIs.

- [ ] **Step 5: Verify Stage 6.10**

  Run:
  `npm test -- tests/main/story/story-subjective-context.test.ts tests/main/story/story-subjective-proposal-extractor.test.ts`

  Expected: all targeted lifecycle tests pass.

## Task 3: Stage 6.11 Evidence-Based Image Poise

**Files:**
- Modify: `src/main/story/story-image-poise-proposals.ts`
- Modify: `src/main/services/story-runtime-service.ts`
- Test: `tests/main/story/story-image-poise-proposals.test.ts`
- Test: `tests/main/services/story-runtime-service.test.ts`

- [ ] **Step 1: Add failing poise scoring tests**

  Update `tests/main/story/story-image-poise-proposals.test.ts`:
  - existing happy path confidence should become `0.58` when method plus multiple public surfaces exist;
  - empty `method` should now skip;
  - empty public surface should skip;
  - matching applied `desiredImage` row raises confidence by `0.06`;
  - matching existing audience `phantom` suppresses duplicate drafts;
  - strong different audience `phantom` lowers or suppresses a weak draft;
  - third-party `aboutEntityId` lowers confidence by `0.05`;
  - details include only `source`, `attemptHolderEntityId`, `method`, `desiredShift`, and `evidenceSignals`.

  Add/update runtime service test so `createImagePoiseProposalDrafts` receives `currentSubjectiveRows` and system phantom details show factor metadata.

  Run:
  `npm test -- tests/main/story/story-image-poise-proposals.test.ts tests/main/services/story-runtime-service.test.ts`

  Expected: fail because helper still has flat confidence and no current-row input.

- [ ] **Step 2: Add deterministic factor scoring**

  Extend helper input:

  ```ts
  readonly currentSubjectiveRows?: readonly StorySubjectiveStateRow[];
  ```

  Add functions:

  ```ts
  function countPublicSurfaceSignals(intent: StoryCharacterAgentIntent): number;
  function hasMatchingDesiredImageRow(...): boolean;
  function classifyExistingAudiencePhantom(...): 'none' | 'matching' | 'strongDifferent';
  function calculateImagePoiseConfidence(...): number;
  ```

  Formula:

  ```text
  0.47
  + 0.05 if method exists
  + min(0.06, 0.02 * publicSurfaceCount)
  + 0.06 if matching actor desiredImage row exists
  - 0.05 if about target is not the acting holder
  - 0.08 if strong different audience phantom exists
  ```

  Clamp to `[0, 1]`, round to two decimals, and create drafts only when confidence is `>= 0.52`.

- [ ] **Step 3: Add gates and duplicate suppression**

  Keep existing addressability gates, then add:

  ```ts
  if (method.length === 0 || publicSurfaceCount === 0) {
    continue;
  }
  ```

  Suppress:
  - matching existing audience phantom when its confidence is at least `candidateConfidence - 0.05`;
  - weak overwrite against strong different audience phantom when candidate confidence drops below threshold.

  Matching is intentionally simple for v1: case-insensitive summary contains normalized `desiredShift`, or details `desiredShift` equals normalized `desiredShift`.

- [ ] **Step 4: Keep details safe**

  Draft details:

  ```ts
  details: {
    source: 'imagePoise',
    attemptHolderEntityId: intent.entityId,
    method,
    desiredShift,
    evidenceSignals: {
      method: true,
      publicSurfaceCount,
      priorDesiredImageMatch,
      existingAudiencePhantom,
    },
  }
  ```

  Evidence should contain only public method text. Do not include row summaries from applied state.

- [ ] **Step 5: Wire runtime rows and verify**

  In `story-runtime-service.ts`, pass `currentSubjectiveRows`:

  ```ts
  const subjectiveRowHolderEntityIds = collectAgenticSubjectiveRowHolderEntityIds({
    holderEntityIds,
    presentEntityIds,
  });

  createImagePoiseProposalDrafts({
    characterAgentIntents: input.characterAgentIntents,
    storyEntityRefs: input.storyEntityRefs,
    holderEntityIds,
    presentEntityIds,
    currentSubjectiveRows,
  })
  ```

  `currentSubjectiveRows` must be loaded for actor holders plus present scene participants, not actors
  alone. Image-poise suppression reads existing `phantom` rows from the audience holder, and the audience
  can be a present participant that did not act in the frame. The widened row set is for deterministic
  poise only; the LLM extractor must still receive actor-holder rows only so non-actor audience private
  phantoms are not serialized into `Current subjective rows JSON`.

  Run:
  `npm test -- tests/main/story/story-image-poise-proposals.test.ts tests/main/services/story-runtime-service.test.ts`

  Expected: all targeted poise tests pass.

## Task 4: Docs, KB, Review, And Full Verification

**Files:**
- Modify: `00docs/ai-interactive-story-psyche-v1.md`
- Modify: `00wiki/ai-interactive-story.md`
- Update KB with `project_id="infinity-chat"`

- [ ] **Step 1: Update docs and wiki**

  `00docs/ai-interactive-story-psyche-v1.md` must describe:
  - Stage 6.9 inbox triage as render-only review ergonomics;
  - Stage 6.10 clear marker semantics;
  - Stage 6.11 evidence-based poise scoring.

  `00wiki/ai-interactive-story.md` must describe completed user-visible behavior:
  - readable/grouped review inbox with source filters;
  - applying a clear currentThought marker removes the active private thought from future NPC context;
  - poise proposals now need public evidence and show confidence based on factors.

- [ ] **Step 2: Write KB entries**

  Add entries:
  - `stage-69-review-inbox-triage`
  - `stage-610-currentthought-clear-marker`
  - `stage-611-image-poise-scoring`

  Always pass `project_id="infinity-chat"`.

- [ ] **Step 3: Run targeted verification**

  Run:

  ```text
  npm test -- tests/app/story-session-screen.test.tsx
  npm test -- tests/main/story/story-subjective-context.test.ts tests/main/story/story-subjective-proposal-extractor.test.ts
  npm test -- tests/main/story/story-image-poise-proposals.test.ts tests/main/services/story-runtime-service.test.ts
  ```

  Expected: targeted suites pass.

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

- The review inbox shows readable entity labels when available and raw ids only as fallback.
- The review inbox can filter by source and groups visible proposals by holder without changing backend proposal ids or action semantics.
- `currentThought` clear markers use `details.currentThoughtLifecycle === 'cleared'` and keep the existing apply response/state DTO valid.
- Active currentThought read path hides a canonical clear marker and does not resurrect older legacy current thoughts.
- Hidden extractor input does not include currentThought clear marker rows as active subjective context.
- Image-poise proposals require visible public evidence and no longer appear for empty method / no public surface attempts.
- Image-poise confidence is deterministic, factor-based, and safe to inspect.
- Existing applied `desiredImage`/`phantom` rows can support, weaken, or suppress poise proposals without exposing private row summaries.
- Runtime loads current subjective rows for actor holders and present participants so non-actor audience
  phantoms can suppress duplicate poise proposals.
- The subjective extractor receives only actor-holder current rows, not the widened poise row set.
- No migration, new IPC, auto-apply, batch action, new `drive` kind, full social contest, or extra provider call is added.

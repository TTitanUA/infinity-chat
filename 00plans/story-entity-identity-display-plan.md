# Story Entity Identity Display Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make story entity references prefer narrative character names over UI role labels in model-facing, memory-facing, and review-facing text.

**Architecture:** Add the identity rule to the shared story entity formatter so most callers inherit it. Preserve stable ids and `refSlug` for persistence, while mapping `attributes.name` into runtime refs before prompts and background review helpers format them. Keep tail checkpoint completion and canon record editing as separate follow-up plans.

**Tech Stack:** TypeScript, Vitest, Electron/Vite story runtime, shared IPC DTOs.

---

## File Structure

- Modify `src/shared/story-entity-refs.ts`: central display formatter and directory formatter.
- Modify `src/main/story/story-runtime-context.ts`: allow runtime entity refs to carry optional `name`.
- Modify `src/main/story/story-runtime-setup.ts`: map `attributes.name` from story entity rows into runtime refs.
- Modify `src/main/story/story-image-poise-proposals.ts`: use shared formatter for review summaries and remove English fallbacks.
- Modify `src/main/story/story-image-intent-proposals.ts`: localize visible rationale.
- Modify prompt/context call sites only if they bypass the shared formatter.
- Modify tests under `tests/shared` and `tests/main/story`.

## Task 1: Shared Entity Identity Formatter

**Files:**
- Modify: `tests/shared/story-entity-refs.test.ts`
- Modify: `src/shared/story-entity-refs.ts`

- [x] **Step 1: Write the failing formatter test**

Add a character with role label and narrative name:

```ts
const sister = {
  id: 'entity-sister',
  kindId: 'character',
  label: 'Сестра',
  name: 'Алина',
  refSlug: 'CH_SESTRA_1',
} as const;

expect(formatStoryEntityRef(sister)).toBe('Алина (роль: Сестра, ref: CH_SESTRA_1)');
expect(formatStoryEntityReferenceDirectory([sister])).toContain(
  'Алина (роль: Сестра, ref: CH_SESTRA_1) - character',
);
```

- [x] **Step 2: Run the focused test and verify RED**

Run: `npx vitest run tests/shared/story-entity-refs.test.ts --fileParallelism=false`

Expected: FAIL because the formatter still returns `Сестра (CH_SESTRA_1)`.

- [x] **Step 3: Implement the shared formatter**

In `formatStoryEntityRef`, trim `name`, `label`, and `refSlug`.
For character refs with a non-empty `name` different from `label`, return:

```ts
`${name} (роль: ${label}, ref: ${refSlug})`
```

For character refs with no name, return:

```ts
`${label} (${refSlug})`
```

For non-character refs, keep:

```ts
`${label} (${refSlug})`
```

- [x] **Step 4: Run the focused test and verify GREEN**

Run: `npx vitest run tests/shared/story-entity-refs.test.ts --fileParallelism=false`

Expected: PASS.

## Task 2: Runtime Refs Preserve Character Names

**Files:**
- Modify: `src/main/story/story-runtime-context.ts`
- Modify: `src/main/story/story-runtime-setup.ts`
- Test: use existing runtime/service tests plus typecheck.

- [x] **Step 1: Write or extend a failing runtime-facing test**

Extend an existing story runtime/canon test or add a focused unit test so a character row with:

```ts
attributes_json: { name: 'Алина' }
label: 'Сестра'
ref_slug: 'CH_SESTRA_1'
```

is formatted in prompt-visible text as:

```text
Алина (роль: Сестра, ref: CH_SESTRA_1)
```

- [x] **Step 2: Verify RED**

Run the focused test chosen in Step 1.

Expected: FAIL because `mapStoryEntityRef` does not carry `name`.

- [x] **Step 3: Add optional `name` to `StoryRuntimeEntityRef`**

In `story-runtime-context.ts`, add:

```ts
readonly name?: string;
```

- [x] **Step 4: Map `attributes.name` into runtime refs**

In `story-runtime-setup.ts`, decode `row.attributes_json`, read a trimmed string `name`, and include it only when non-empty.

- [x] **Step 5: Verify GREEN**

Run the focused runtime test and `npm run typecheck`.

Expected: PASS.

## Task 3: Subjective/Image Review Text Uses Narrative Names

**Files:**
- Modify: `tests/main/story/story-image-poise-proposals.test.ts`
- Modify: `tests/main/story/story-subjective-context.test.ts`
- Modify: `src/main/story/story-image-poise-proposals.ts`
- Modify: `src/main/story/story-image-intent-proposals.ts`
- Modify: `src/main/story/story-subjective-context.ts` only if the shared formatter is not enough.

- [x] **Step 1: Write failing review/context tests**

Use story refs like:

```ts
{ id: 'actor-player', kindId: 'character', label: 'Протагонист', name: 'Артем', refSlug: 'CH_PROTAGONIST_1' }
{ id: 'actor-sister', kindId: 'character', label: 'Сестра', name: 'Алина', refSlug: 'CH_SESTRA_1' }
```

Expect image poise summary:

```text
Артем (роль: Протагонист, ref: CH_PROTAGONIST_1) может воспринимать Алина (роль: Сестра, ref: CH_SESTRA_1) как спокойную наставницу, а не конкурента
```

Expect subjective context target line to include:

```text
toward Алина (роль: Сестра, ref: CH_SESTRA_1)
```

- [x] **Step 2: Verify RED**

Run:

```bash
npx vitest run tests/main/story/story-image-poise-proposals.test.ts tests/main/story/story-subjective-context.test.ts --fileParallelism=false
```

Expected: FAIL because summaries still use `.label`.

- [x] **Step 3: Replace local label formatting**

In `story-image-poise-proposals.ts`, replace `entityRefsById.get(...).label` formatting with `formatStoryEntityRef(ref)`.
Use Russian fallback text for unknown entities instead of `Audience`.

In `story-image-intent-proposals.ts`, change visible rationale from English to Russian.

- [x] **Step 4: Verify GREEN**

Run the same focused tests.

Expected: PASS.

## Task 4: Broader Prompt/UI Formatter Sweep

**Files:**
- Search and update direct `${entity.label} (${entity.refSlug})` helpers in `src/main/story` and `src/features/story`.
- Prioritize files found by `rg "label.*refSlug|formatStoryEntityRef" src/main/story src/features/story`.

- [x] **Step 1: Find direct bypasses**

Run:

```bash
rg -n "label.*refSlug|\\$\\{[^}]*label[^}]*\\} \\(\\$\\{[^}]*refSlug|formatStoryEntityRef" src/main/story src/features/story
```

- [x] **Step 2: Update bypasses that affect prompts, RAG, memory, review, or scene assistant directories**

Replace local role-only helpers with the shared formatter where the entity shape has `name`.
Leave internal debug-only or relation id storage untouched.

- [x] **Step 3: Run focused prompt/relation tests**

Run:

```bash
npx vitest run tests/app/story-relation-prompt-formatters.test.ts tests/app/story-scene-assistant-drawer-model.test.ts tests/main/services/story-runtime-service.canon-context.test.ts --fileParallelism=false
```

Expected: PASS after updating expectations where they describe user/model-visible entity refs.

## Task 5: Verification And Commit

**Files:**
- Update: `00plans/story-entity-identity-display-plan.md` checkboxes as work completes.

- [x] **Step 1: Run story-focused tests**

Run:

```bash
npm run test:story
```

Expected: PASS.

- [x] **Step 2: Run full static checks**

Run:

```bash
npm run typecheck
npm run lint
git diff --check
```

Expected: PASS.

- [x] **Step 3: Commit**

Commit identity display changes separately:

```bash
git add 00plans/story-entity-identity-display-plan.md src tests
git commit -m "fix: prefer story character names in entity references"
```

## Follow-Up Plans

- Final tail checkpoint summary for scene completion remains open from `00plans/story-scene-checkpoint-summaries-plan.md`.
- Canon record editing needs its own UI/data-flow plan so “Новая запись” can be opened and edited after creation.

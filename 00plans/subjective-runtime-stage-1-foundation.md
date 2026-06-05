# Subjective Runtime Stage 1 Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the shared schemas, Postgres tables and repository boundary for story subjective state and proposals.

**Architecture:** This stage is storage-only. It introduces session-scoped subjective rows and pending proposals without changing runtime prompts or UI.

**Tech Stack:** TypeScript, Zod, Kysely, Postgres SQL migrations, Vitest.

---

## File Structure

- Create `src/shared/story-subjective.ts` for cross-process schemas and DTO-like types.
- Create `migrations/postgres/0021_story_subjective_state.sql` for two new tables.
- Modify `src/main/db/postgres-migrations.ts` to register migration `0021`.
- Modify `src/main/db/schema.ts` to add table interfaces and row types.
- Create `src/main/db/repositories/story-subjective.ts` for persistence.
- Modify `src/main/db/repositories/index.ts` to expose `storySubjective`.
- Add tests under `tests/shared/story-subjective.test.ts` and `tests/main/db/story-subjective-repository.test.ts`.

## Data Contract

Kinds:

```ts
export const storySubjectiveKindValues = [
  'sentiment',
  'belief',
  'phantom',
  'desiredImage',
  'currentThought',
] as const;
```

Proposal statuses:

```ts
export const storySubjectiveProposalStatusValues = [
  'pending',
  'approved',
  'rejected',
  'applied',
] as const;
```

Minimum payload:

```ts
{
  summary: string;
  evidence: string[];
  confidence: number;
  polarity: number;
  band: number | null;
  details: Record<string, unknown>;
}
```

## Task 1: Shared Schemas

**Files:**

- Create `src/shared/story-subjective.ts`
- Test `tests/shared/story-subjective.test.ts`

- [ ] **Step 1: Write failing schema tests**

Create tests that assert:

- empty summaries are rejected;
- unknown kinds are rejected;
- `confidence` is clamped by validation to `0..1` through schema min/max, not transform;
- `sentiment` accepts `band=-3..3`;
- proposals default to `pending`.

Run:

```bash
npm test -- tests/shared/story-subjective.test.ts
```

Expected: FAIL because `@shared/story-subjective` does not exist.

- [ ] **Step 2: Implement shared schemas**

Add:

- `storySubjectiveKindSchema`;
- `storySubjectiveValueSchema`;
- `storySubjectiveStateSchema`;
- `storySubjectiveProposalSchema`;
- exported type aliases.

Use `.strict()` on object schemas. Do not use `any`; use `z.record(z.string(), z.unknown())`.

- [ ] **Step 3: Verify shared tests pass**

Run:

```bash
npm test -- tests/shared/story-subjective.test.ts
```

Expected: PASS.

## Task 2: Database Migration And Schema

**Files:**

- Create `migrations/postgres/0021_story_subjective_state.sql`
- Modify `src/main/db/postgres-migrations.ts`
- Modify `src/main/db/schema.ts`

- [ ] **Step 1: Write failing repository type/import test**

Create the repository test file with a skipped persistence body only if no DB helper is available, but keep a live import assertion so TypeScript fails until schema/repository exists.

Run:

```bash
npm run typecheck
```

Expected: FAIL on missing `storySubjective` repository/table types.

- [ ] **Step 2: Add migration**

Create tables:

- `story_subjective_states`
- `story_subjective_proposals`

Add indexes:

- by `project_id, session_id, holder_entity_id`;
- by `project_id, session_id, holder_entity_id, target_entity_id`;
- by proposal `status`;
- unique state identity on `project_id, session_id, holder_entity_id, kind, state_key, target_entity_id` with a normalized target expression or sentinel column.

Use foreign keys to `projects`, `sessions`, `story_entities`, `messages` where existing table names allow it.

- [ ] **Step 3: Register migration and Kysely schema**

Import `0021_story_subjective_state.sql?raw`, append migration id `0021_story_subjective_state`, and add table interfaces plus `StorySubjectiveStateRow`, `NewStorySubjectiveStateRow`, `StorySubjectiveProposalRow`, `NewStorySubjectiveProposalRow`.

- [ ] **Step 4: Verify typecheck reaches repository gaps**

Run:

```bash
npm run typecheck
```

Expected: either PASS if repository types are complete or FAIL only on missing repository implementation.

## Task 3: Repository

**Files:**

- Create `src/main/db/repositories/story-subjective.ts`
- Modify `src/main/db/repositories/index.ts`
- Test `tests/main/db/story-subjective-repository.test.ts`

- [ ] **Step 1: Write failing repository behavior tests**

Test:

- `upsertState` inserts then updates the same state identity;
- `listStatesForHolders` returns only requested holders in session scope;
- `createProposal` stores status `pending`;
- `resolveProposal` changes status and `resolved_at`;
- `listPendingProposals` filters by project/session/status.

Run:

```bash
npm test -- tests/main/db/story-subjective-repository.test.ts
```

Expected: FAIL because repository is not implemented.

- [ ] **Step 2: Implement repository**

Expose methods:

```ts
upsertState(input): Promise<StorySubjectiveStateRow>
listStatesForHolders(input): Promise<StorySubjectiveStateRow[]>
createProposal(input): Promise<StorySubjectiveProposalRow>
listPendingProposals(input): Promise<StorySubjectiveProposalRow[]>
resolveProposal(input): Promise<StorySubjectiveProposalRow>
```

Keep JSON parsing/serialization local to the repository. Preserve raw rows as Kysely rows and validate public payloads at the service/runtime boundary in later stages.

- [ ] **Step 3: Verify focused tests**

Run:

```bash
npm test -- tests/shared/story-subjective.test.ts tests/main/db/story-subjective-repository.test.ts
```

Expected: PASS.

## Task 4: Stage Verification And Commit

- [ ] Run:

```bash
npm run typecheck
npm run lint
npm test -- tests/shared/story-subjective.test.ts tests/main/db/story-subjective-repository.test.ts
npm run build
```

- [ ] Commit:

```bash
git add src/shared/story-subjective.ts migrations/postgres/0021_story_subjective_state.sql src/main/db/postgres-migrations.ts src/main/db/schema.ts src/main/db/repositories/story-subjective.ts src/main/db/repositories/index.ts tests/shared/story-subjective.test.ts tests/main/db/story-subjective-repository.test.ts
git commit -m "Add story subjective state foundation"
```

- [ ] Add a KB entry with anchors for the shared schema and repository.

## Acceptance

- Shared schemas exist and reject invalid payloads.
- Migration `0021` is registered.
- Repository supports state upsert and proposal lifecycle.
- No runtime prompt, service or UI behavior changes in this stage.

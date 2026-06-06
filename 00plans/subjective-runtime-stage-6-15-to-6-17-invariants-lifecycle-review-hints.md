# Subjective Runtime Stage 6.15-6.17 Invariants, Thought Lifecycle, And Review Hints Plan

## Goal

Tighten the subjective runtime after Stage 6.14 without changing the review-first contract. These
stages make subjective rows safer to persist, give `currentThought` a small explicit lifecycle
vocabulary, and make the scene review inbox show whether applying a pending proposal will create or
overwrite a subjective slot.

## Current Context

- Stage 6.13 added persisted `drive` as a self-only/default subjective kind.
- Stage 6.14 made the NPC read path sectioned and already hides self-only rows from directed
  overlays.
- Draft normalization canonicalizes `currentThought` and `drive`, but repository APIs can still be
  called directly with malformed kind/target/state identities.
- `currentThought` currently has only the `details.currentThoughtLifecycle === 'cleared'` marker.
- The review inbox lists pending proposals, but it does not warn when apply will overwrite an
  existing state row.

## Architecture Decisions

- Keep review-first semantics. No auto-apply, no background expiry job, no time-based world tick.
- Add a pure shared subjective identity helper and enforce it at the repository write boundary.
- Treat `currentThought` lifecycle as explicit proposal metadata stored in `value.details`, not a
  scheduler:
  - `cleared`, `expired`, `suppressed` mean no active private thought should be rendered in prompts;
  - `refocused` remains an active thought marker and documents a deliberate focus change.
- Add an optional DTO-only `applyHint` to pending proposal list output. It is advisory and can be
  stale between list and apply.
- Do not expose current subjective values, evidence, details, private prompts, or raw provider data
  in review hints.

## Stage 6.15: Kind Identity Invariants

### Implementation

- Add a shared helper for subjective identity normalization and assertion.
- Normalize `currentThought` and `drive` to `targetEntityId: null`, `stateKey: "default"`.
- Require directed targets for `sentiment`, `phantom`, `desiredImage`, and `belief`.
- Reject self-target for `sentiment`, `phantom`, and `desiredImage`.
- Allow self-target for `belief`, because the existing model still treats belief as directed or self.
- Use the helper in draft normalization and repository writes:
  - direct `upsertState`;
  - `createProposal`;
  - batched `createProposalsForAssistantMessage`;
  - apply path before state upsert.

### Tests

- Shared helper tests for self-only normalization and directed-kind rejection.
- Draft-normalization tests keep current behavior while proving the helper is the source of truth.
- Repository tests prove invalid directed rows fail, and direct `currentThought` or `drive` writes
  are canonicalized before persistence.

## Stage 6.16: Current Thought Lifecycle Markers

### Implementation

- Extend current thought lifecycle helpers with `cleared`, `expired`, `suppressed`, and `refocused`.
- Replace clear-only read-path checks with inactive lifecycle checks.
- Keep inactive `currentThought` rows out of NPC context and extractor current-row JSON.
- Let extractor prompts propose lifecycle markers explicitly:
  - clear when no active private thought remains;
  - expire when a prior thought is stale;
  - suppress when a thought should not be used as prompt context;
  - refocus when a new active thought replaces an older focus.
- Let inactive lifecycle markers pass the quality gate at the existing currentThought marker
  threshold.
- Store only the whitelisted lifecycle string in assistant subjective-proposal metadata.

### Tests

- Context tests for `expired`, `suppressed`, and `refocused`.
- Extractor tests for prompt wording and hidden-row sanitization.
- Quality-policy tests for inactive markers at confidence `0.5`.
- Story-session metadata parser tests for safe lifecycle metadata.

## Stage 6.17: Review Inbox Apply Hints

### Implementation

- Add optional `applyHint: { effect: "create" | "overwrite" }` to the pending subjective proposal
  DTO.
- Enrich `storyRuntime:listPendingSubjectiveProposals` by loading current states for pending
  proposal holders and matching by normalized subjective identity.
- Keep apply hints advisory only. No version preconditions in this stage.
- Add feature-model formatting for review hint labels.
- Render the hint near each inbox proposal route/meta line, using existing shared UI primitives.

### Tests

- IPC contract tests accept optional `applyHint`, reject invalid effects, and keep old DTOs valid.
- Runtime-service tests cover one create hint and one overwrite hint in the same scene.
- Inbox model and screen tests cover rendered hint text.

## Subagent Split

- Worker 1 owns Stage 6.15 shared helper, repository enforcement, and related tests.
- Worker 2 owns Stage 6.16 lifecycle helper/read path/extractor/quality/metadata tests.
- Worker 3 owns Stage 6.17 DTO/service/UI/inbox tests.
- Main agent integrates, resolves cross-stage typing conflicts, updates docs/wiki/KB, runs full
  verification, requests review, and commits.

## Acceptance

- All new subjective `currentThought` and `drive` persisted identities are canonical self/default.
- Invalid directed-kind identities fail before state/proposal persistence.
- Inactive `currentThought` lifecycle markers do not appear as active thought context.
- Pending proposal list shows create/overwrite hints without exposing existing subjective values.
- `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build`, and `git diff --check` pass.


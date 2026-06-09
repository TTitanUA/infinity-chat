# Story Relation Prompt Rules Slice

## Goal

Move Story Hub relation prompt category rules and audit-matrix formatting out of
`src/features/story/story-project-hub-relation-prompts.ts` without changing generated prompt text.

## Boundary

- New module: `src/features/story/story-project-hub-relation-prompt-rules.ts`
- Existing prompt module keeps: exported prompt builders, relation profile prompts, examples, relation scout
  result formatting and existing-relation formatting.
- New module owns: scout category summaries/rules, validation category rules and relation audit matrices for
  character pairs, group membership, group-to-group, entity-location, location topology and canon relations.

## Checklist

- [x] Add RED coverage for the future prompt-rules module.
- [x] Extract category rules and audit matrix helpers.
- [x] Keep `story-project-hub-relation-prompts.ts` as the public prompt builder entrypoint.
- [x] Run focused prompt tests and file audit.
- [x] Run Story gates, update docs/KB and commit.

## Acceptance

- `story-project-hub-relation-prompts.ts` is below the 600-line warning threshold.
- Existing prompt builder behavior remains unchanged.
- Focused tests cover standalone category rules/matrices and existing prompt integration.

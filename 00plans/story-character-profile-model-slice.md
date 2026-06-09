# Story Character Profile Model Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split Story Character profile and AI proposal helpers out of `story-character-screen-model.ts` while preserving current screen behavior and compatibility exports.

**Architecture:** Keep `StoryCharacterScreen.tsx` and `story-character-screen-ui.tsx` importing from the existing screen-model barrel. Move React-free profile/form/save helpers into `story-character-profile-model.ts`, shared profile primitives into `story-character-profile-primitives.ts`, and AI patch proposal helpers into `story-character-profile-proposal-model.ts`. Leave relation rows, entity lookup/upsert, chat key and error fallback helpers in `story-character-screen-model.ts`.

**Tech Stack:** React renderer TypeScript, Vitest Story UI lane, existing Story screen model patterns.

---

## Task 1: Profile And Proposal Model Extraction

**Files:**

- Create: `src/features/story/story-character-profile-model.ts`
- Create: `src/features/story/story-character-profile-primitives.ts`
- Create: `src/features/story/story-character-profile-proposal-model.ts`
- Create: `tests/app/story-character-profile-model.test.ts`
- Modify: `src/features/story/story-character-screen-model.ts`
- Modify: `tests/app/story-character-screen-model.test.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing focused test**

```ts
import { describe, expect, it } from 'vitest';
import {
  createActiveProfileFieldDefinitions,
  createCharacterForm,
  createCharacterAttributes,
  profileFieldDefinitions,
  type CharacterEntity,
  type ProfileFieldSchema,
} from '@features/story/story-character-profile-model';
import {
  applyCharacterProposalChange,
  createCharacterProfileProposal,
} from '@features/story/story-character-profile-proposal-model';
```

- [x] **Step 2: Run RED**

Run: `npm test -- tests/app/story-character-profile-model.test.ts`
Expected: FAIL because the new character profile/proposal modules do not exist yet.

- [x] **Step 3: Extract pure profile helpers**

Move profile status options, profile field definitions, form normalization, active field selection, assistant profile creation, save attribute construction, agent config construction, labels, sorting and source-node lookup into `story-character-profile-model.ts`; move shared field-key, importance and age-token primitives into `story-character-profile-primitives.ts`.

- [x] **Step 4: Extract proposal helpers**

Move `CharacterProfileProposal`, proposal change types, assistant patch proposal creation and proposal application into `story-character-profile-proposal-model.ts`.

- [x] **Step 5: Preserve compatibility barrel**

Keep `story-character-screen-model.ts` re-exporting moved types/functions so existing screen and UI imports stay stable; leave relation rows, entity lookup/upsert, chat key and error fallback helpers in that file.

- [x] **Step 6: Run focused GREEN**

Run:

```text
npm test -- tests/app/story-character-profile-model.test.ts tests/app/story-character-screen-model.test.ts
```

Expected: PASS.

- [x] **Step 7: Run slice verification**

Run:

```text
npm run test:story:ui
npm run audit:story-files
```

Expected: PASS, with `story-character-screen-model.ts` below the warning threshold and no new warning for the extracted modules.

- [x] **Step 8: Update docs, KB, and commit**

Update the Story hotspot ownership notes, remember the new module boundary in KB with `project_id="infinity-chat"`, run final Story gates, then commit the slice.

# Story Project Hub Layer Prompts Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move pure Story Hub layer prompt builders out of `StoryProjectHub.tsx` into a small frontend domain module.

**Architecture:** Keep `StoryProjectHub.tsx` responsible for UI, session orchestration, IPC calls, review inboxes, parsers, and persistence. Add `src/features/story/story-project-hub-layer-prompts.ts` for prompt construction and prompt-only formatting used by the character, location, group, canon, and storyline extraction flows.

**Tech Stack:** React, TypeScript, Vitest, existing Story Hub IPC/domain types.

---

### Task 1: Focused Prompt Module Contract

**Files:**

- Create: `tests/app/story-project-hub-layer-prompts.test.ts`
- Create: `src/features/story/story-project-hub-layer-prompts.ts`
- Create: `src/features/story/story-project-hub-layer-prompt-utils.ts`
- Create: `src/features/story/story-project-hub-character-prompts.ts`
- Create: `src/features/story/story-project-hub-location-prompts.ts`
- Create: `src/features/story/story-project-hub-group-prompts.ts`
- Create: `src/features/story/story-project-hub-canon-prompts.ts`
- Create: `src/features/story/story-project-hub-storyline-prompts.ts`
- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Write the failing test**

Add focused Vitest coverage for:

- character candidate prompt existing-name formatting;
- location validation prompt tool name and location splitting rules;
- group normalization prompt pinned `name`, `label`, and `sourceNodeId`;
- profile-field prompt fallback and active-field sorting;
- storyline search prompt separating existing storyline names from non-storyline entities.

- [x] **Step 2: Run test to verify RED**

Run:

```powershell
npm test -- tests/app/story-project-hub-layer-prompts.test.ts
```

Expected: FAIL because `@features/story/story-project-hub-layer-prompts` is not implemented yet.

- [x] **Step 3: Extract prompt builders**

Create `src/features/story/story-project-hub-layer-prompts.ts` as a small barrel over:

- `story-project-hub-layer-prompt-utils.ts` for tool-name constants, prompt field formatting, existing-name formatting, and structural types;
- one prompt module each for characters, locations, groups, canon, and storylines.

- [x] **Step 4: Wire StoryProjectHub to the module**

Modify `StoryProjectHub.tsx` to import the new builders/constants and remove the local prompt-builder block. Keep local candidate parsing, profile normalization parsing, runtime settings, readiness audit prompts, and UI orchestration unchanged.

- [x] **Step 5: Run focused verification**

Run:

```powershell
npm test -- tests/app/story-project-hub-layer-prompts.test.ts
npm test -- tests/app/project-screen.test.tsx -t "StoryProjectHub"
npm run typecheck
```

Expected: focused tests and typecheck pass.

- [x] **Step 6: Run full Story verification**

Run:

```powershell
npm run test:story:ui
npm run test:story
npm run lint
npm run build
npm run audit:story-files
npm exec prettier -- --check src/features/story/story-project-hub-layer-prompts.ts src/features/story/story-project-hub-layer-prompt-utils.ts src/features/story/story-project-hub-character-prompts.ts src/features/story/story-project-hub-location-prompts.ts src/features/story/story-project-hub-group-prompts.ts src/features/story/story-project-hub-canon-prompts.ts src/features/story/story-project-hub-storyline-prompts.ts tests/app/story-project-hub-layer-prompts.test.ts src/features/story/StoryProjectHub.tsx 00plans/story-project-hub-layer-prompts-extraction.md
git diff --check
```

Expected: all commands exit 0.

- [x] **Step 7: Persist ownership and commit**

Save a KB entry describing ownership of `story-project-hub-layer-prompts.ts`, mark this plan complete, then commit:

```powershell
git add 00plans/story-project-hub-layer-prompts-extraction.md src/features/story/story-project-hub-layer-prompts.ts src/features/story/story-project-hub-layer-prompt-utils.ts src/features/story/story-project-hub-character-prompts.ts src/features/story/story-project-hub-location-prompts.ts src/features/story/story-project-hub-group-prompts.ts src/features/story/story-project-hub-canon-prompts.ts src/features/story/story-project-hub-storyline-prompts.ts tests/app/story-project-hub-layer-prompts.test.ts src/features/story/StoryProjectHub.tsx
git commit -m "Extract Story hub layer prompt builders"
```

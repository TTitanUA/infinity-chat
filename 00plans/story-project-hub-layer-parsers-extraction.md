# Story Project Hub Layer Parsers Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move pure non-relation layer AI response parsing out of `StoryProjectHub.tsx`.

**Architecture:** Keep `StoryProjectHub.tsx` responsible for UI state, assistant sessions, IPC calls, review inbox handling, and persistence orchestration. Add a small parser barrel plus focused parser modules for candidate parsing/deduplication and per-layer profile normalization; relation parsing stays local for a later relation-specific pass.

**Tech Stack:** React, TypeScript, Vitest, existing Story Hub IPC/domain types.

---

### Task 1: Focused Layer Parser Module

**Files:**

- Create: `tests/app/story-project-hub-layer-parsers.test.ts`
- Create: `src/features/story/story-project-hub-layer-parsers.ts`
- Create: `src/features/story/story-project-hub-layer-parser-utils.ts`
- Create: `src/features/story/story-project-hub-candidate-parsers.ts`
- Create: `src/features/story/story-project-hub-character-profile-parser.ts`
- Create: `src/features/story/story-project-hub-location-profile-parser.ts`
- Create: `src/features/story/story-project-hub-group-profile-parser.ts`
- Create: `src/features/story/story-project-hub-canon-profile-parser.ts`
- Create: `src/features/story/story-project-hub-storyline-profile-parser.ts`
- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Write the failing test**

Add focused Vitest coverage for:

- parsing wrapped tool calls with `function.arguments` JSON strings;
- trimming and deduplicating layer candidates against existing codex entities;
- blocking canon candidates that are really existing non-canon entities;
- normalizing character profiles with enabled profile fields and SD-visible age stripping;
- pinning group/storyline normalized profiles to the selected fallback candidate identity.

- [x] **Step 2: Run test to verify RED**

Run:

```powershell
npm test -- tests/app/story-project-hub-layer-parsers.test.ts
```

Expected: FAIL because `@features/story/story-project-hub-layer-parsers` is not implemented yet.

- [x] **Step 3: Extract parser modules**

Create:

- `story-project-hub-layer-parser-utils.ts` for private JSON/tool-call helpers, scalar readers, candidate id generation, comparable text, profile field helpers, and exported structural parser types;
- `story-project-hub-candidate-parsers.ts` for character/location/group/canon/storyline candidate parsing and deduplication;
- one `*-profile-parser.ts` module per layer for normalization parsing and attribute construction.

- [x] **Step 4: Wire StoryProjectHub to parser barrel**

Modify `StoryProjectHub.tsx` to import parser functions and `CharacterExtractionCandidate` from `story-project-hub-layer-parsers`. Remove only the non-relation layer parser/profile-normalization block; keep relation parser helpers, readiness audit formatting, runtime settings, and local UI state unchanged.

- [x] **Step 5: Run focused verification**

Run:

```powershell
npm test -- tests/app/story-project-hub-layer-parsers.test.ts
npm test -- tests/app/project-screen.test.tsx
npm run typecheck
```

Expected: focused parser tests, project screen tests, and typecheck pass.

- [x] **Step 6: Run full Story verification**

Run:

```powershell
npm run test:story:ui
npm run test:story
npm run lint
npm run build
npm run audit:story-files
npm exec prettier -- --check src/features/story/story-project-hub-layer-parsers.ts src/features/story/story-project-hub-layer-parser-utils.ts src/features/story/story-project-hub-candidate-parsers.ts src/features/story/story-project-hub-character-profile-parser.ts src/features/story/story-project-hub-location-profile-parser.ts src/features/story/story-project-hub-group-profile-parser.ts src/features/story/story-project-hub-canon-profile-parser.ts src/features/story/story-project-hub-storyline-profile-parser.ts tests/app/story-project-hub-layer-parsers.test.ts src/features/story/StoryProjectHub.tsx 00plans/story-project-hub-layer-parsers-extraction.md
git diff --check
```

Expected: all commands exit 0.

- [x] **Step 7: Persist ownership and commit**

Save a KB entry describing ownership of the layer parser barrel/modules, mark this plan complete, then commit:

```powershell
git add 00plans/story-project-hub-layer-parsers-extraction.md src/features/story/story-project-hub-layer-parsers.ts src/features/story/story-project-hub-layer-parser-utils.ts src/features/story/story-project-hub-candidate-parsers.ts src/features/story/story-project-hub-character-profile-parser.ts src/features/story/story-project-hub-location-profile-parser.ts src/features/story/story-project-hub-group-profile-parser.ts src/features/story/story-project-hub-canon-profile-parser.ts src/features/story/story-project-hub-storyline-profile-parser.ts tests/app/story-project-hub-layer-parsers.test.ts src/features/story/StoryProjectHub.tsx
git commit -m "Extract Story hub layer response parsers"
```

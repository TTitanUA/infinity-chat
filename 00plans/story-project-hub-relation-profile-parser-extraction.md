# Story Project Hub Relation Profile Parser Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move pure relation profile normalization parsing out of `StoryProjectHub.tsx`.

**Architecture:** Keep relation candidate parsing/resolution in `story-relation-ai-tools.ts` and relation extraction orchestration in `StoryProjectHub.tsx`. Add `story-project-hub-relation-profile-parser.ts` for relation profile normalization responses, using the shared Story Hub parser utilities instead of duplicating JSON/tool-call readers in the hub.

**Tech Stack:** React, TypeScript, Vitest, existing Story Hub relation AI types.

---

### Task 1: Relation Profile Parser Module

**Files:**

- Create: `tests/app/story-project-hub-relation-profile-parser.test.ts`
- Create: `src/features/story/story-project-hub-relation-profile-parser.ts`
- Modify: `src/features/story/StoryProjectHub.tsx`

- [x] **Step 1: Write the failing test**

Add focused Vitest coverage for:

- parsing wrapped `function.arguments` JSON strings for `relations.normalize_profile`;
- pinning source/target entity ids, labels, and direction to the selected fallback candidate;
- clamping relation strength to `-100..100`;
- building relation attributes with profile metadata and non-empty scalar fields;
- falling back to candidate evidence when summary prose is empty.

- [x] **Step 2: Run test to verify RED**

Run:

```powershell
npm test -- tests/app/story-project-hub-relation-profile-parser.test.ts
```

Expected: FAIL because `@features/story/story-project-hub-relation-profile-parser` is not implemented yet.

- [x] **Step 3: Extract implementation**

Create `src/features/story/story-project-hub-relation-profile-parser.ts` with:

- `NormalizedRelationProfile`;
- `parseRelationProfileNormalizationToolCall`;
- private relation profile reader, strength clamp, and attribute builder.

Use shared helpers from `story-project-hub-layer-parser-utils.ts`.

- [x] **Step 4: Wire StoryProjectHub**

Modify `StoryProjectHub.tsx` to import `parseRelationProfileNormalizationToolCall` and remove local relation profile parser helpers. Keep `RelationExtractionProfile`, relation candidate parsing, UI state, IPC orchestration, and persistence logic in the hub.

- [x] **Step 5: Run focused verification**

Run:

```powershell
npm test -- tests/app/story-project-hub-relation-profile-parser.test.ts
npm test -- tests/app/story-project-hub-relation-prompts.test.ts
npm test -- tests/app/project-screen.test.tsx
npm run typecheck
```

Expected: focused relation parser/prompts tests, project screen tests, and typecheck pass.

- [x] **Step 6: Run full Story verification**

Run:

```powershell
npm run test:story:ui
npm run test:story
npm run lint
npm run build
npm run audit:story-files
npm exec prettier -- --check src/features/story/story-project-hub-relation-profile-parser.ts tests/app/story-project-hub-relation-profile-parser.test.ts src/features/story/StoryProjectHub.tsx 00plans/story-project-hub-relation-profile-parser-extraction.md
git diff --check
```

Expected: all commands exit 0.

- [x] **Step 7: Persist ownership and commit**

Save a KB entry describing relation profile parser ownership, mark this plan complete, then commit:

```powershell
git add 00plans/story-project-hub-relation-profile-parser-extraction.md src/features/story/story-project-hub-relation-profile-parser.ts tests/app/story-project-hub-relation-profile-parser.test.ts src/features/story/StoryProjectHub.tsx
git commit -m "Extract Story hub relation profile parser"
```

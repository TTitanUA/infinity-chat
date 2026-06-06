# Story Project Hub Layer Extraction Config Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract non-relation Story Hub layer extraction metadata from `StoryProjectHub.tsx` into a small domain module that can later support a shared runner.

**Architecture:** Keep React state, IPC calls, assistant session lifecycle, and entity persistence in `StoryProjectHub.tsx`. Move layer-specific chat/session ids, codex kind ids, prompt builders, candidate parsers, profile parsers, and UI copy into a pure TypeScript config module beside the existing Story Hub layer prompt/parser modules.

**Tech Stack:** React, TypeScript, Vitest, Electron IPC bridge types.

---

### Task 1: Add Layer Extraction Config Contract

**Files:**

- Create: `src/features/story/story-project-hub-layer-extraction-config.ts`
- Test: `tests/app/story-project-hub-layer-extraction-config.test.ts`

- [x] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import {
  STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME,
  createCharacterCandidateSearchSystemPrompt,
} from '@features/story/story-project-hub-layer-prompts';
import {
  createCharacterCandidatesFromToolCall,
  parseCharacterCandidateToolCall,
} from '@features/story/story-project-hub-layer-parsers';
import {
  getStoryHubLayerExtractionConfig,
  storyHubLayerExtractionConfigs,
} from '@features/story/story-project-hub-layer-extraction-config';

describe('story-project-hub-layer-extraction-config', () => {
  it('exposes stable config for all non-relation extraction layers', () => {
    expect(storyHubLayerExtractionConfigs.map((config) => config.layerId)).toEqual([
      'characters',
      'locations',
      'groups',
      'canon',
      'storylines',
    ]);
  });

  it('pins character extraction wiring to prompts, parsers, session ids, and messages', () => {
    const config = getStoryHubLayerExtractionConfig('characters');

    expect(config.profileKindId).toBe('character');
    expect(config.chatKey).toBe('story-layer-characters');
    expect(config.sessionKind).toBe('story-layer-characters');
    expect(config.sessionTitle).toBe('AI слой: персонажи');
    expect(config.validateCandidatesToolName).toBe(STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME);
    expect(config.createCandidateSearchSystemPrompt).toBe(
      createCharacterCandidateSearchSystemPrompt,
    );
    expect(config.parseCandidateToolCall).toBe(parseCharacterCandidateToolCall);
    expect(config.createCandidatesFromToolCall).toBe(createCharacterCandidatesFromToolCall);
    expect(config.emptyToolCallMessage).toBe('AI не вернул JSON characters.validate_candidates.');
    expect(config.emptyCandidatesMessage).toBe('AI не подтвердил новых персонажей.');
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/app/story-project-hub-layer-extraction-config.test.ts`

Expected: FAIL because `@features/story/story-project-hub-layer-extraction-config` does not exist.

- [x] **Step 3: Write minimal implementation**

Create a pure module exporting `StoryHubExtractableLayerId`, `StoryHubLayerExtractionConfig`, `storyHubLayerExtractionConfigs`, and `getStoryHubLayerExtractionConfig(layerId)`. Do not import React, CSS, or Electron runtime globals.

- [x] **Step 4: Run test to verify it passes**

Run: `npm test -- tests/app/story-project-hub-layer-extraction-config.test.ts`

Expected: PASS.

### Task 2: Wire Hub Candidate Extraction To Config

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`
- Test: `tests/app/story-project-hub-layer-extraction-config.test.ts`
- Test: `tests/app/project-screen.test.tsx`

- [x] **Step 1: Replace duplicated local layer constants**

Import `getStoryHubLayerExtractionConfig` and use config fields for chat key, session kind, session title, prompt builders, validation parser, candidate creator, and profile kind ids in non-relation layer extraction handlers.

- [x] **Step 2: Keep orchestration local**

Do not move `window.infinity`, `useState`, `set*Pipeline`, or `sendStoryHubToolMessage` out of `StoryProjectHub.tsx` in this stage. Canon/storylines continue to refresh entities before extraction.

- [x] **Step 3: Run focused UI/domain tests**

Run:

```bash
npm test -- tests/app/story-project-hub-layer-extraction-config.test.ts
npm test -- tests/app/project-screen.test.tsx
npm run test:story:ui
```

Expected: all pass.

### Task 3: Document, Verify, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Document ownership**

Document that the new config module owns non-relation layer extraction wiring, while the Hub still owns orchestration and persistence.

- [x] **Step 2: Run full verification**

Run:

```bash
npm run typecheck
npm run test:story
npm run lint
npm run build
npm run audit:story-files
npx prettier --check 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-layer-extraction-config.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-layer-extraction-config.ts tests/app/story-project-hub-layer-extraction-config.test.ts
git diff --check
```

Expected: all pass.

Execution note: repo-wide `npm run format:check` was also run and currently reports unrelated pre-existing
formatting warnings across the repository. Touched files were formatted and verified with the targeted
`npx prettier --check` command above.

- [x] **Step 3: Remember reusable architecture note**

Use `kb_remember(project_id="infinity-chat")` to record the module ownership if this stays true after implementation.

- [x] **Step 4: Commit**

```bash
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-layer-extraction-config.md src/features/story/story-project-hub-layer-extraction-config.ts src/features/story/StoryProjectHub.tsx tests/app/story-project-hub-layer-extraction-config.test.ts
git commit -m "Extract Story hub layer extraction config"
```

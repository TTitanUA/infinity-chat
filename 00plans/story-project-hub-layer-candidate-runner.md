# Story Project Hub Layer Candidate Runner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract the repeated non-relation Story Hub candidate discovery flow from `StoryProjectHub.tsx`.

**Architecture:** Add a pure TypeScript runner that consumes `StoryHubLayerExtractionConfig` and injected side effects for assistant sessions, prompt updates and tool-message sending. Keep React state, draft guards, `entities` source selection, error pipeline state and persistence in `StoryProjectHub.tsx`.

**Tech Stack:** React, TypeScript, Vitest, Electron IPC bridge types.

---

### Task 1: Candidate Runner Contract

**Files:**

- Create: `src/features/story/story-project-hub-layer-candidate-runner.ts`
- Test: `tests/app/story-project-hub-layer-candidate-runner.test.ts`

- [x] **Step 1: Write the failing test**

```ts
import { describe, expect, it, vi } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { getStoryHubLayerExtractionConfig } from '@features/story/story-project-hub-layer-extraction-config';
import { runStoryHubLayerCandidateExtraction } from '@features/story/story-project-hub-layer-candidate-runner';

describe('story-project-hub-layer-candidate-runner', () => {
  it('runs scout and validation passes through injected side effects', async () => {
    const config = getStoryHubLayerExtractionConfig('characters');
    const sendToolMessage = vi
      .fn()
      .mockResolvedValueOnce({ assistantMessage: { content: 'scout text' } })
      .mockResolvedValueOnce({
        assistantMessage: {
          content: JSON.stringify({
            tool: 'characters.validate_candidates',
            candidates: [{ name: 'Алиса', label: 'Алиса', evidence: 'Черновик' }],
          }),
        },
      });

    const result = await runStoryHubLayerCandidateExtraction({
      assistantSettings: {
        chatKey: 'story-layer-characters',
        chatModelId: 'model-chat',
        createdAt: '2026-06-07T00:00:00.000Z',
        id: 'settings-1',
        projectId: 'project-1',
        providerId: 'provider-local',
        settings: {},
        temperature: 0.7,
        topP: 1,
        updatedAt: '2026-06-07T00:00:00.000Z',
      } satisfies IpcResponse<'projectAiChats:getSettings'>,
      config,
      createLowPrecisionRuntimeSettings: (settings) =>
        settings === undefined ? undefined : { ...settings, temperature: 0.2 },
      draftMarkdown: 'Алиса спорит с Марком.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      entities: [],
      onValidationFindingMessage: vi.fn(),
      project: { title: 'Тихий город' },
      projectId: 'project-1',
      sendToolMessage,
      sessions: [],
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(result.status).toBe('candidates');
  });
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/app/story-project-hub-layer-candidate-runner.test.ts`

Expected: FAIL because `@features/story/story-project-hub-layer-candidate-runner` does not exist.

- [x] **Step 3: Implement minimal runner**

Create `runStoryHubLayerCandidateExtraction` with generic session typing. The runner must return either
`{ status: 'candidates', candidates }` or `{ status: 'empty', message }`, and it must not import React, CSS or
`window`.

- [x] **Step 4: Run runner test**

Run: `npm test -- tests/app/story-project-hub-layer-candidate-runner.test.ts`

Expected: PASS.

### Task 2: Wire Hub Create-From-Draft Handlers

**Files:**

- Modify: `src/features/story/StoryProjectHub.tsx`
- Test: `tests/app/project-screen.test.tsx`

- [x] **Step 1: Add local prompt update adapter**

Add a small `updateStoryLayerAssistantSessionPrompt` helper in `StoryProjectHub.tsx` that wraps
`window.infinity.sessions.update({ id, settings: { prompts: { systemPrompt } } })`.

- [x] **Step 2: Replace duplicated candidate discovery body**

Use `runStoryHubLayerCandidateExtraction` in `handleCreateCharactersFromDraft`,
`handleCreateLocationsFromDraft`, `handleCreateGroupsFromDraft`, `handleCreateCanonFromDraft`, and
`handleCreateStorylinesFromDraft`.

- [x] **Step 3: Preserve source-of-truth differences**

Characters, locations and groups pass `mapLoadState.entities`. Canon and storylines still call
`window.infinity.storyCodex.listEntities({ projectId })` and pass the refreshed `currentEntities`.

- [x] **Step 4: Run focused UI test**

Run: `npm test -- tests/app/project-screen.test.tsx`

Expected: all tests pass.

### Task 3: Docs, KB, Verification, Commit

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Document ownership**

Document that the candidate runner owns non-relation scout/validation orchestration, while Hub still owns
state and profile expansion.

- [x] **Step 2: Run verification**

Run:

```bash
npm test -- tests/app/story-project-hub-layer-candidate-runner.test.ts
npm test -- tests/app/project-screen.test.tsx
npm run test:story:ui
npm run test:story
npm run lint
npm run build
npm run audit:story-files
npx prettier --check 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-layer-candidate-runner.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-layer-candidate-runner.ts tests/app/story-project-hub-layer-candidate-runner.test.ts
git diff --check
```

- [x] **Step 3: Remember reusable architecture note**

Use `kb_remember(project_id="infinity-chat")` if the new boundary remains correct after implementation.

- [x] **Step 4: Commit**

```bash
git add 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-layer-candidate-runner.md src/features/story/StoryProjectHub.tsx src/features/story/story-project-hub-layer-candidate-runner.ts tests/app/story-project-hub-layer-candidate-runner.test.ts
git commit -m "Extract Story hub layer candidate runner"
```

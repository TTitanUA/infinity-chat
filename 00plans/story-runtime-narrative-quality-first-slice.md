# Story Runtime Narrative Quality First Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Start Stage J by locking the narrator prompt/context contract so Story runtime favors scene-first
narration, anti-chat prose, and separate choice generation without changing IPC or UI behavior.

**Architecture:** Keep `story-runtime-service.ts` as a facade and keep runtime orchestration in
`src/main/story`. Extract the narrator system prompt builder from `story-runtime-context.ts` into a focused
pure module, add direct prompt contract coverage, then add one integration test that proves provider message
ordering still gives the system prompt and Story canon/context segments the intended priority. Keep this slice
small: no new settings, no renderer changes, no provider-specific branching, and no automatic output scoring.

**Tech Stack:** TypeScript, Vitest, Story runtime service tests, Story domain modules, Markdown docs.

---

## Task 1: Extract Narrator Prompt Contract

**Files:**

- Create: `src/main/story/story-runtime-narrator-prompt.ts`
- Create: `tests/main/story/story-runtime-narrator-prompt.test.ts`
- Modify: `src/main/story/story-runtime-context.ts`

- [ ] **Step 1: Write RED prompt contract tests**

Create `tests/main/story/story-runtime-narrator-prompt.test.ts` and test the pure prompt builder directly.
The tests should prove three things before production extraction exists:

1. The prompt starts with a Story narration contract, not generic assistant/chat wording.
2. Scene setup and current scene role are explicit and override legacy project player role.
3. Choices/debug/mechanics are treated as separate internal constraints, not prose to print.

Expected test shape:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { buildStoryNarratorSystemPrompt } from '@main/story/story-runtime-narrator-prompt';

describe('story runtime narrator prompt', () => {
  it('puts story-mode and scene-first rules before project and scene data', () => {
    const prompt = buildStoryNarratorSystemPrompt(promptFixture());

    expect(prompt).toMatch(/^Ты русский нарратор интерактивной slice-of-life истории\./);
    expect(prompt.indexOf('Narrative contract:')).toBeLessThan(
      prompt.indexOf('Story project setup:'),
    );
    expect(prompt.indexOf('Story project setup:')).toBeLessThan(prompt.indexOf('Scene setup:'));
    expect(prompt).toContain(
      'scenePriorityPolicy: текущая Scene setup важнее общей памяти проекта',
    );
    expect(prompt).toContain(
      'playerRolePolicy: текущая роль игрока берется из sceneSetup.playerRole',
    );
    expect(prompt).toContain('legacyProjectPlayerRole: LEGACY_PLAYER_ROLE');
    expect(prompt).toContain('playerRole.label: SCENE_ROLE_LABEL');
  });

  it('keeps choices mechanics and debug data out of visible prose', () => {
    const prompt = buildStoryNarratorSystemPrompt(promptFixture());

    expect(prompt).toContain('Choices генерируются отдельным служебным запросом');
    expect(prompt).toContain('не печатай choices/scene-state/debug metadata');
    expect(prompt).toContain('sceneStatePolicy: advisory continuity notes');
    expect(prompt).not.toContain('choices/mechanics/debug metadata');
    expect(prompt).not.toContain('assistant should');
  });
});
```

The fixture can use minimal `ProjectRow`/`SessionRow` object casts inside the test, plus real
`StoryProjectSettings`, `StoryScenePreparation`, `StorySceneSessionSettings`, `StoryMechanicsState`, and
`StoryRuntimeEntityRef` shapes. Use marker values such as `LEGACY_PLAYER_ROLE`, `SCENE_ROLE_LABEL`,
`SCENE_OPENING_MARKER`, and `CH_HERO_1` so failures are readable.

Run:

```text
npm exec -- vitest run tests/main/story/story-runtime-narrator-prompt.test.ts
```

Expected: FAIL because `@main/story/story-runtime-narrator-prompt` does not exist yet.

- [ ] **Step 2: Extract the existing builder and helpers**

Move the current private `buildStoryNarratorSystemPrompt` implementation and its prompt-formatting helpers out
of `src/main/story/story-runtime-context.ts` into `src/main/story/story-runtime-narrator-prompt.ts`.

The new module should export:

```ts
export function buildStoryNarratorSystemPrompt(input: {
  readonly project: ProjectRow;
  readonly projectSettings: StoryProjectSettings;
  readonly session: SessionRow;
  readonly sceneSettings: StorySceneSessionSettings;
  readonly sceneSetup: StoryScenePreparation;
  readonly state?: StoryMechanicsState;
  readonly characterAgentIntents?: readonly StoryCharacterAgentIntent[];
  readonly storyEntityRefs?: readonly StoryRuntimeEntityRef[];
}): string;
```

Keep these helpers private in the new module unless tests need them:

```ts
formatMechanicsStats;
formatStorySceneActors;
formatNpcAgents;
formatList;
formatSoftLengthTarget;
formatReferences;
formatCharacterAgentIntents;
formatCurrentMechanicsState;
createStoryEntityRefIdIndex;
resolveStoryEntityRef;
formatStoryEntityId;
formatStoryEntityIdList;
formatStoryEntitySlugList;
formatCharacterAgentIntentEntity;
```

Update `story-runtime-context.ts` to import the exported builder and delete the moved private helpers. Do not
change `buildStoryRuntimeContext` input/output or validation behavior.

- [ ] **Step 3: Add the minimal Stage J prompt policy lines**

Inside `buildStoryNarratorSystemPrompt`, keep existing marker lines and add a compact `Narrative contract:`
block before `Story project setup:`:

```ts
'Narrative contract:',
'- stay inside the active scene and write story prose, not chat assistance;',
'- use the player action as the next beat, not as a request to answer out of character;',
'- prioritize Scene setup, current playerRole and visible Story canon over generic project memory;',
'- use mechanics/debug/choices only as private constraints unless the player explicitly asks in-story.',
```

Also add one explicit scene-priority line in the scene section:

```ts
'scenePriorityPolicy: текущая Scene setup важнее общей памяти проекта, если они конфликтуют.',
```

Do not add new DTOs, settings, provider options or UI copy.

- [ ] **Step 4: Run GREEN prompt tests**

Run:

```text
npm exec -- vitest run tests/main/story/story-runtime-narrator-prompt.test.ts
```

Expected: PASS.

## Task 2: Lock Provider Context Ordering

**Files:**

- Create: `tests/main/story/story-runtime-assembly.test.ts`
- Modify: `src/main/story/story-runtime-assembly.ts` only if the new test reveals a real ordering bug

- [ ] **Step 1: Write RED/characterization assembly test**

Create `tests/main/story/story-runtime-assembly.test.ts` around `assembleStoryRuntimeContextWithReport`.
Use direct in-memory fixtures instead of the DB-heavy service harness. The test should prove narrator provider
messages are ordered as:

```text
system narrator prompt -> Story canon message -> recent story turns -> transient instruction
```

Expected test shape:

```ts
// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { TokenizerRuntime } from '@main/chat/tokenizer-runtime';
import type { ProviderChatMessage } from '@main/providers/types';
import { assembleStoryRuntimeContextWithReport } from '@main/story/story-runtime-assembly';

describe('story runtime context assembly', () => {
  it('keeps narrator prompt canon recent turns and transient instruction in priority order', async () => {
    const tokenizerRuntime = createTokenizerRuntime();
    const result = await assembleStoryRuntimeContextWithReport({
      project: projectRow(),
      session: sessionRow(),
      recentMessages: [
        messageRow({ role: 'assistant', content: 'OLD_ASSISTANT_BEAT' }),
        messageRow({ role: 'user', content: 'CURRENT_PLAYER_ACTION' }),
      ],
      selectedModelContextWindow: 4096,
      tokenizerRuntime,
      state: mechanicsState(),
      storyEntityRefs: [entityRef()],
      storyCanonContextMessage: { role: 'system', content: 'Story canon context:\nCANON_MARKER' },
      transientInstructionMessage: { role: 'user', content: 'REGEN_INSTRUCTION_MARKER' },
    });

    expect(result.messages.map(messageMarker)).toEqual([
      'system',
      'canon',
      'old-assistant',
      'current-player',
      'transient',
    ]);
    expect(result.report.segments.map((segment) => segment.id)).toEqual([
      'systemPrompt',
      'storyCanon',
      'recentMessages',
      'transientInstruction',
    ]);
  });
});

function messageMarker(message: ProviderChatMessage): string {
  if (message.role === 'system' && message.content.includes('Ты русский нарратор')) return 'system';
  if (message.content.includes('CANON_MARKER')) return 'canon';
  if (message.content.includes('OLD_ASSISTANT_BEAT')) return 'old-assistant';
  if (message.content.includes('CURRENT_PLAYER_ACTION')) return 'current-player';
  if (message.content.includes('REGEN_INSTRUCTION_MARKER')) return 'transient';
  return 'unknown';
}
```

The fixture helpers should construct only the required row fields used by `buildStoryRuntimeContext`. Keep
the test local to `tests/main/story/story-runtime-assembly.test.ts`; do not reuse DB fixtures.

Run:

```text
npm exec -- vitest run tests/main/story/story-runtime-assembly.test.ts
```

Expected: PASS if the existing implementation already has the intended order. If it fails, fix the ordering
in `story-runtime-assembly.ts` without changing segment ids or report shape.

- [ ] **Step 2: Run focused runtime context tests**

Run:

```text
npm exec -- vitest run tests/main/story/story-runtime-narrator-prompt.test.ts tests/main/story/story-runtime-assembly.test.ts tests/main/services/story-runtime-service.context-canon.test.ts
```

Expected: PASS.

## Task 3: Documentation, Plan History And KB

**Files:**

- Modify: `00wiki/ai-interactive-story.md`
- Modify: `00plans/ai-interactive-story-rework-plan.md`
- Modify: `00plans/ai-interactive-story-rework-completed-slices.md`
- Modify: `00plans/story-runtime-narrative-quality-first-slice.md`

- [ ] **Step 1: Update wiki runtime wording**

Add a concise `Runtime narration` paragraph near the scene/canon sections:

```text
Story runtime собирает narrator prompt как scene-first контракт: текущая подготовка сцены, роль игрока и видимый Story canon имеют приоритет над общей памятью проекта, choices генерируются отдельным запросом, а mechanics/debug данные остаются внутренними ограничениями для прозы.
```

- [ ] **Step 2: Record implementation history**

Append a completed Stage J entry to `00plans/ai-interactive-story-rework-completed-slices.md` after the Stage I
same-model clarity entry. Mention:

- extracted prompt builder ownership;
- direct prompt contract coverage;
- provider context order coverage;
- no IPC/UI/provider-routing changes.

Update `00plans/ai-interactive-story-rework-plan.md` so this first Stage J slice is complete and the next
recommended Stage J slice can focus on response-quality failure handling or provider-output guardrails.

- [ ] **Step 3: Save KB note**

Use `kb_remember` with `project_id="infinity-chat"` after implementation. Record that:

```text
story-runtime-narrator-prompt.ts owns the narrator system prompt contract and scene-first policy;
story-runtime-assembly.ts owns provider message ordering and budget/report segments;
story-runtime-narrator-response.ts should keep orchestration/provider streaming and avoid embedding prompt policy text.
```

## Task 4: Final Verification And Commit

**Files:**

- All files changed by Tasks 1-3.

- [ ] **Step 1: Run focused tests**

Run:

```text
npm exec -- vitest run tests/main/story/story-runtime-narrator-prompt.test.ts tests/main/story/story-runtime-assembly.test.ts tests/main/services/story-runtime-service.context-canon.test.ts
```

Expected: PASS.

- [ ] **Step 2: Run final gates**

Run:

```text
npm run test:story:runtime
npm exec -- prettier --check 00plans/story-runtime-narrative-quality-first-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/main/story/story-runtime-context.ts src/main/story/story-runtime-narrator-prompt.ts src/main/story/story-runtime-assembly.ts tests/main/story/story-runtime-narrator-prompt.test.ts tests/main/story/story-runtime-assembly.test.ts tests/main/services/story-runtime-service.context-canon.test.ts --ignore-unknown
git diff --check
npm run audit:story-files
npm run typecheck
npm run lint
npm run test:story
npm run build
```

Expected: all commands PASS and `npm run audit:story-files` reports only `ok`.

- [ ] **Step 3: Commit implementation**

Commit after verification:

```text
git add 00plans/story-runtime-narrative-quality-first-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/main/story/story-runtime-context.ts src/main/story/story-runtime-narrator-prompt.ts src/main/story/story-runtime-assembly.ts tests/main/story/story-runtime-narrator-prompt.test.ts tests/main/story/story-runtime-assembly.test.ts tests/main/services/story-runtime-service.context-canon.test.ts
git commit -m "Improve Story narrator prompt contract"
```

## Subagent Split

- Worker A: Task 1 prompt extraction and direct prompt contract tests.
- Worker B: Task 2 assembly ordering coverage; only touch `story-runtime-assembly.ts` if the test exposes a
  real ordering bug.
- Main agent: Task 3 docs/plan/KB, final focused tests, final gates and implementation commit.

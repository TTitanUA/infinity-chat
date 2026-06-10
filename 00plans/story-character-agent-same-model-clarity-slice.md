# Story Character Agent Same-Model Clarity Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Make the current character-agent same-provider/model limitation explicit in tests, code comments and
low-noise user-facing copy without adding per-agent model selection.

**Architecture:** Keep this as a narrow clarity slice. Runtime behavior already routes narrator, agentic
planner/composer, hidden character-agent intent passes and writer through the resolved Story response plan; add
regression coverage that locks this shared model path. Keep UI changes to explanatory copy near scene agent
selection and update docs so future work does not accidentally introduce or imply per-agent model routing.

**Tech Stack:** TypeScript, React, Vitest, Testing Library, Story runtime service tests, Markdown docs.

---

## Task 1: Runtime Same-Model Contract Coverage

**Files:**

- Modify: `tests/main/services/story-runtime-service.agentic.test.ts`
- Optionally modify: `src/main/story/story-runtime-narrator-response.ts`

- [ ] **Step 1: Write RED runtime test**

Extend the first agentic runtime test to capture provider input metadata from `streamChat`. The future
assertion should prove all character-agent intent calls and the narrator writer call use the same provider
model id resolved for the Story response plan.

Expected test shape:

```ts
const capturedProviderInputs: Array<{
  readonly model: string;
  readonly providerId: string;
  readonly kind: 'agent' | 'narrator' | 'other';
}> = [];

async *streamChat(input) {
  const text = JSON.stringify(input.messages);
  capturedProviderInputs.push({
    model: input.model,
    providerId: input.providerId,
    kind: text.includes('story character agent intent request')
      ? 'agent'
      : text.includes('Sanitized character agent intents')
        ? 'narrator'
        : 'other',
  });
  // keep existing response branches
}

const agentInputs = capturedProviderInputs.filter((input) => input.kind === 'agent');
const narratorInput = capturedProviderInputs.find((input) => input.kind === 'narrator');

expect(agentInputs).toHaveLength(2);
expect(narratorInput).toBeDefined();
expect(new Set(agentInputs.map((input) => input.providerId))).toEqual(
  new Set([narratorInput!.providerId]),
);
expect(new Set(agentInputs.map((input) => input.model))).toEqual(new Set([narratorInput!.model]));
```

Run:

```text
npm exec -- vitest run tests/main/services/story-runtime-service.agentic.test.ts -t "runs selected character agents"
```

Expected: FAIL if the test is inserted before the fake adapter records provider input, or PASS immediately if
the existing implementation already shares the model. If it passes immediately, do not change runtime behavior.

- [ ] **Step 2: Add a code ownership comment only if helpful**

If the test passes without production changes, add at most one short comment near the `runStoryCharacterAgents`
call in `story-runtime-narrator-response.ts` explaining that character-agent hidden passes intentionally use
the same `responsePlan.modelSelection` as narrator in v1. Do not add new types, settings, DTOs, IPC fields or
provider-routing branches.

- [ ] **Step 3: Run GREEN runtime test**

Run:

```text
npm exec -- vitest run tests/main/services/story-runtime-service.agentic.test.ts
```

Expected: PASS.

## Task 2: Scene Preparation Copy Clarity

**Files:**

- Modify: `src/features/story/story-scene-screen-content.tsx`
- Modify: `tests/app/story-scene-screen-content.test.tsx`

- [ ] **Step 1: Write RED UI copy test**

Extend the existing `renders editable form and emits field, proposal and submit callbacks` test so the
`Дополнительные AI-персонажи` helper copy also states that these AI characters use the scene/narrator model,
not separate per-character model settings.

Expected assertion:

```ts
expect(
  screen.getByText(
    'Участники с контроллером AI уже действуют как AI-персонажи сцены. Этот список добавляет персонажей в AI-состав сцены; отдельные модели для персонажей здесь не выбираются.',
  ),
).toBeInTheDocument();
```

Run:

```text
npm exec -- vitest run tests/app/story-scene-screen-content.test.tsx -t "renders editable form"
```

Expected: FAIL because the copy does not mention the model limitation yet.

- [ ] **Step 2: Update the helper copy**

Change only the paragraph under `Дополнительные AI-персонажи`. Keep the section title, checklist aria-label,
proposal rendering and event handlers unchanged. Do not add controls, pills, model pickers or settings dialogs.

- [ ] **Step 3: Run GREEN UI test**

Run:

```text
npm exec -- vitest run tests/app/story-scene-screen-content.test.tsx
```

Expected: PASS.

## Task 3: Documentation And Plan History

**Files:**

- Modify: `00wiki/ai-interactive-story.md`
- Modify: `00plans/ai-interactive-story-rework-plan.md`
- Modify: `00plans/ai-interactive-story-rework-completed-slices.md`
- Modify: `00plans/story-character-agent-same-model-clarity-slice.md`

- [ ] **Step 1: Update wiki**

In the Character Agents section, add one concise sentence:

```text
В текущей версии character agents используют ту же provider/model selection, что и нарратор сцены; отдельной модели на персонажа пока нет.
```

- [ ] **Step 2: Record implementation history**

Append a completed Stage I note to `00plans/ai-interactive-story-rework-completed-slices.md` after the debug
readability entry. Then update `00plans/ai-interactive-story-rework-plan.md` so Stage I same-model clarity is
complete and the next recommended stage is Stage J runtime prompt/narrative quality.

- [ ] **Step 3: Save KB note**

Use `kb_remember` with `project_id="infinity-chat"` after implementation. Record that
`story-runtime-narrator-response.ts` owns the shared response-plan routing for character-agent hidden passes,
while scene preparation copy and wiki own the user-facing same-model limitation wording.

## Task 4: Final Verification And Commit

**Files:**

- All files changed by Tasks 1-3.

- [ ] **Step 1: Run focused tests**

Run:

```text
npm exec -- vitest run tests/main/services/story-runtime-service.agentic.test.ts tests/app/story-scene-screen-content.test.tsx
```

Expected: PASS.

- [ ] **Step 2: Run final gates**

Run:

```text
npm run test:story:ui
npm exec -- prettier --check 00plans/story-character-agent-same-model-clarity-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/features/story/story-scene-screen-content.tsx src/main/story/story-runtime-narrator-response.ts tests/app/story-scene-screen-content.test.tsx tests/main/services/story-runtime-service.agentic.test.ts --ignore-unknown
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
git add 00plans/story-character-agent-same-model-clarity-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/features/story/story-scene-screen-content.tsx src/main/story/story-runtime-narrator-response.ts tests/app/story-scene-screen-content.test.tsx tests/main/services/story-runtime-service.agentic.test.ts
git commit -m "Clarify Story character agent model routing"
```

## Subagent Split

- Worker A: Task 1 runtime same-model coverage and optional ownership comment.
- Main agent: Task 2 UI copy, Task 3 docs/KB, final gates and commit.

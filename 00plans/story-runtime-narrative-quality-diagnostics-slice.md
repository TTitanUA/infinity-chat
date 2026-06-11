# Story Runtime Narrative Quality Diagnostics Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Add soft, visible diagnostics for low-quality but valid Story narrator prose without rejecting the
turn or changing memory/subjective post-turn behavior.

**Architecture:** Keep hard protocol-shaped output guardrails in
`story-runtime-narrator-output-guardrails.ts`. Add a separate pure quality diagnostics classifier in
`src/main/story`, persist only compact sanitized findings under assistant metadata
`story.narrativeQuality`, and surface those findings in Story turn debug. `StorySessionScreen.tsx` remains
the renderer state/IPC container; debug parsing and presentation stay window-free.

**Tech Stack:** Electron, TypeScript, React, Vitest, Story runtime domain modules, React Testing Library.

---

## Task 1: Pure Narrative Quality Classifier

**Files:**

- Create: `src/main/story/story-runtime-narrative-quality.ts`
- Create: `tests/main/story/story-runtime-narrative-quality.test.ts`
- Modify: `00plans/story-runtime-narrative-quality-diagnostics-slice.md`

- [x] **Step 1: Write RED classifier tests**

Add tests for a pure classifier with this public API:

```ts
export type StoryNarrativeQualitySignalId =
  | 'too-short'
  | 'chatty-assistant'
  | 'meta-commentary'
  | 'instruction-echo';

export type StoryNarrativeQualitySignal = {
  readonly id: StoryNarrativeQualitySignalId;
  readonly severity: 'info' | 'warning';
  readonly message: string;
};

export type StoryNarrativeQualityDiagnostics = {
  readonly status: 'ok' | 'warning';
  readonly signals: readonly StoryNarrativeQualitySignal[];
};

export function evaluateStoryNarrativeQuality(content: string): StoryNarrativeQualityDiagnostics;
```

Test cases:

- rich scene prose returns `{ status: 'ok', signals: [] }`;
- one or two very short words returns `too-short`;
- `Конечно, я могу продолжить сцену...` returns `chatty-assistant`;
- `Как языковая модель...` or `я не могу...` returns `meta-commentary`;
- prose that echoes `не печатай choices/scene-state/debug metadata` returns `instruction-echo`;
- multiple signals are deduplicated and ordered by first detection.

Run:

```powershell
npm exec -- vitest run tests/main/story/story-runtime-narrative-quality.test.ts
```

Expected: FAIL because the module does not exist.

- [x] **Step 2: Implement classifier**

Create `story-runtime-narrative-quality.ts`. Keep it deterministic, dependency-free and non-throwing. Use
simple Russian/English phrase checks and small thresholds; this is diagnostic-only, not moderation or safety.

Rules:

- `too-short`: trimmed text has fewer than 4 words or fewer than 24 characters;
- `chatty-assistant`: starts with assistant/chat framing such as `конечно`, `как помощник`,
  `я могу продолжить`;
- `meta-commentary`: mentions model inability or language-model identity;
- `instruction-echo`: repeats private prompt terms such as `choices/scene-state/debug metadata`,
  `scene-state/debug`, or `keep choices out`.

Return `status: 'warning'` when at least one signal exists, otherwise `ok`.

- [x] **Step 3: Run GREEN classifier tests**

Run:

```powershell
npm exec -- vitest run tests/main/story/story-runtime-narrative-quality.test.ts
```

Expected: PASS.

## Task 2: Persist Soft Diagnostics On Completed Narrator Turns

**Files:**

- Modify: `src/main/story/story-runtime-narrator-response.ts`
- Modify: `tests/main/story/story-runtime-narrator-response.test.ts`
- Modify: `00plans/story-runtime-narrative-quality-diagnostics-slice.md`

- [x] **Step 1: Write RED runtime test**

Add a test proving a completed but low-quality narrator response still succeeds and stores diagnostics:

```ts
it('stores soft narrative quality diagnostics without failing the narrator turn', async () => {
  const fakeAdapter = createStreamingAdapter(['Конечно, я могу продолжить сцену.']);
  // prepare Story turn as existing tests do
  // expect createStoryNarratorResponse to resolve
  // expect assistant status complete
  // expect metadata.story.narrativeQuality.status === 'warning'
  // expect signal ids include 'chatty-assistant'
  // expect metadata.story.subjectiveProposals still exists
});
```

Also extend the happy-path test to assert high-quality prose either omits `narrativeQuality` or stores
`{ status: 'ok', signals: [] }`. Prefer omitting the metadata for `ok` to keep messages compact.

Run:

```powershell
npm exec -- vitest run tests/main/story/story-runtime-narrator-response.test.ts
```

Expected: FAIL because diagnostics are not persisted.

- [x] **Step 2: Wire diagnostics after provider completion**

In `story-runtime-narrator-response.ts`, import `evaluateStoryNarrativeQuality` and add a small local merge
helper:

```ts
function mergeStoryNarrativeQualityMetadata(
  metadata: Record<string, unknown>,
  diagnostics: StoryNarrativeQualityDiagnostics,
): Record<string, unknown> {
  if (diagnostics.status === 'ok') {
    return metadata;
  }

  const story = isRecord(metadata.story) ? metadata.story : {};

  return {
    ...metadata,
    story: {
      ...story,
      narrativeQuality: diagnostics,
    },
  };
}
```

After `runProviderConversation` and before subjective proposal extraction, fetch the completed assistant
message, evaluate its content, and update metadata only when diagnostics are warning. Then pass the updated
assistant message into `updateStoryNarratorSubjectiveProposalMetadata`, so later metadata merges preserve
`story.narrativeQuality`.

Do not call the classifier inside `validateCompletedStoryNarratorContent`; soft diagnostics must not fail the
turn, skip memory, or suppress subjective extraction.

- [x] **Step 3: Run GREEN runtime tests**

Run:

```powershell
npm exec -- vitest run tests/main/story/story-runtime-narrator-response.test.ts tests/main/story/story-runtime-narrative-quality.test.ts
```

Expected: PASS.

## Task 3: Show Narrative Quality In Turn Debug

**Files:**

- Modify: `src/features/story/story-session-model.ts`
- Modify: `src/features/story/session/story-debug-sections-model.ts`
- Modify: `src/features/story/session/StoryDebugDialog.tsx` only if needed for existing section rendering
- Modify: `tests/app/story-session-model.test.ts`
- Modify: `tests/app/story-debug-sections-model.test.ts`
- Modify: `tests/app/story-session-screen-turn-debug.test.tsx`
- Modify: `00plans/story-runtime-narrative-quality-diagnostics-slice.md`

- [x] **Step 1: Write RED renderer/model tests**

Add a sanitized parser to `story-session-model.ts`:

```ts
export type StoryNarrativeQualityDebug = z.output<typeof storyNarrativeQualityDebugSchema>;
export function getStoryNarrativeQualityDebug(
  message: StoryMessage,
): StoryNarrativeQualityDebug | null;
```

Schema should accept:

- `status: 'warning'`;
- `signals`: array of `{ id, severity, message }`;
- no private/raw fields, using the existing `containsForbiddenPrivateFields` guard.

Tests:

- valid `metadata.story.narrativeQuality` parses;
- malformed shape returns null;
- private/raw fields return null.

In `story-debug-sections-model.ts`, add section id `narrative-quality`, title `Качество прозы`, rows:

- `Статус: warning`;
- `Сигналы: too-short, chatty-assistant`;
- each signal message as `warning: <message>` or `info: <message>`.

In `story-session-screen-turn-debug.test.tsx`, add metadata to a debug message and expect the dialog to show
`Качество прозы`, `Статус: warning` and one signal message.

Run:

```powershell
npm exec -- vitest run tests/app/story-session-model.test.ts tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx
```

Expected: FAIL until parser and section wiring exist.

- [x] **Step 2: Implement parser and debug section**

Add `getStoryNarrativeQualityDebug` beside the existing Story debug metadata readers. Update
`StoryDebugDialog.tsx` to pass the parsed value into `buildStoryDebugSections`. Keep all parsing/presentation
helpers window-free.

`buildStoryDebugSections` should append the narrative-quality section only when diagnostics exist. It should
not show anything on clean/absent metadata.

- [x] **Step 3: Run GREEN renderer tests**

Run:

```powershell
npm exec -- vitest run tests/app/story-session-model.test.ts tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx
```

Expected: PASS.

## Task 4: Docs, KB, Verification And Commit

**Files:**

- Modify: `00wiki/ai-interactive-story.md`
- Modify: `00plans/ai-interactive-story-rework-plan.md`
- Modify: `00plans/ai-interactive-story-rework-completed-slices.md`
- Modify: `00plans/story-runtime-narrative-quality-diagnostics-slice.md`

- [x] **Step 1: Update docs**

Document that Stage J now records soft narrative quality diagnostics for valid prose without failing turns.
Update the rework plan so the next Stage J recommendation is prompt tuning or user-facing quality controls
based on diagnostics, not another hard guardrail.

- [x] **Step 2: Save KB note**

Save a KB location note with `project_id="infinity-chat"`:

```text
Title: Story narrative quality diagnostics
Type: location
Tags: story, runtime, diagnostics, narrator
Content: Story soft narrative quality diagnostics live in `src/main/story/story-runtime-narrative-quality.ts`.
They are persisted as sanitized `metadata.story.narrativeQuality` by `createStoryNarratorResponse` only for
completed warning turns, and displayed in Story turn debug through `getStoryNarrativeQualityDebug` plus
`buildStoryDebugSections`.
```

- [x] **Step 3: Run focused tests**

Run:

```powershell
npm exec -- vitest run tests/main/story/story-runtime-narrative-quality.test.ts tests/main/story/story-runtime-narrator-response.test.ts tests/app/story-session-model.test.ts tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx
```

Expected: PASS.

- [x] **Step 4: Run final gates**

Run:

```powershell
npm run test:story:ui
npm run test:story:runtime
npm exec -- prettier --check 00plans/story-runtime-narrative-quality-diagnostics-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/main/story/story-runtime-narrative-quality.ts src/main/story/story-runtime-narrator-quality-metadata.ts src/main/story/story-runtime-narrator-response.ts src/features/story/story-session-model.ts src/features/story/session/story-debug-sections-model.ts src/features/story/session/StoryDebugDialog.tsx tests/main/story/story-runtime-narrative-quality.test.ts tests/main/story/story-runtime-narrator-response.test.ts tests/app/story-session-model.test.ts tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx --ignore-unknown
git diff --check
npm run audit:story-files
npm run typecheck
npm run lint
npm run test:story
npm run build
```

Expected: all PASS and `audit:story-files` shows only `ok`.

- [x] **Step 5: Commit**

Run:

```powershell
git add 00plans/story-runtime-narrative-quality-diagnostics-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/main/story/story-runtime-narrative-quality.ts src/main/story/story-runtime-narrator-quality-metadata.ts src/main/story/story-runtime-narrator-response.ts src/features/story/story-session-model.ts src/features/story/session/story-debug-sections-model.ts src/features/story/session/StoryDebugDialog.tsx tests/main/story/story-runtime-narrative-quality.test.ts tests/main/story/story-runtime-narrator-response.test.ts tests/app/story-session-model.test.ts tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx
git commit -m "Add Story narrative quality diagnostics"
```

## Coordination Notes

- Worker A: Task 1 pure classifier.
- Worker B: Task 2 runtime metadata persistence.
- Worker C: Task 3 renderer parser/debug section.
- Main agent: Task 4 docs/KB/final verification/review/commit.
- Do not add IPC/preload contracts.
- Do not reject completed prose based on soft diagnostics.
- Do not store raw prompts, provider messages, private agent notes or full classifier traces in renderer
  metadata.

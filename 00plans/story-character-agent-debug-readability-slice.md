# Story Character Agent Debug Readability Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Make sanitized character-agent intent debug readable enough to understand a Story turn while keeping
private agent context out of renderer metadata and UI.

**Architecture:** Keep this as a frontend/debug readability slice over already-sanitized metadata. Add a
window-free formatter for character-agent debug runs, render those rows in the existing Story debug dialog, and
add parser/privacy regression coverage around `story.characterAgents`. Do not change preload, IPC contracts,
runtime prompts, provider calls, character-agent persistence or backend redaction logic in this slice.

**Tech Stack:** React, CSS Modules, shared Badge/StatusChip primitives, TypeScript, Vitest, React Testing
Library.

---

## Task 1: Character Agent Debug Intent Model

**Files:**

- Create: `src/features/story/session/story-character-agent-debug-model.ts`
- Create: `tests/app/story-character-agent-debug-model.test.ts`

- [ ] **Step 1: Write RED model tests**

Add focused tests for a future `buildStoryCharacterAgentDebugRows` helper. Cover:

- `sanitizedIntent` is preferred over legacy top-level run fields;
- a successful run exposes identity, status, intent, speech/line, action, feeling, noticed text, image-intent
  summary and psyche-signal count;
- an error run exposes status and sanitized error text;
- a skipped run with no intent still produces a compact status row;
- exported rows do not contain `privateNotes`, raw prompts, provider messages, trace data or arbitrary raw
  metadata fields.

Run:

```text
npm test -- tests/app/story-character-agent-debug-model.test.ts
```

Expected: FAIL because the helper does not exist yet.

- [ ] **Step 2: Implement the pure formatter**

Create `buildStoryCharacterAgentDebugRows(characterAgents)` in the new model file. The module must be
React-free, window-free, electron-free and node-free. Suggested exported row shape:

```ts
export type StoryCharacterAgentDebugRow = {
  readonly id: string;
  readonly identity: string;
  readonly status: 'ok' | 'error' | 'skipped';
  readonly intent: string | null;
  readonly speech: string | null;
  readonly action: string | null;
  readonly feeling: string | null;
  readonly noticed: string | null;
  readonly imageIntent: string | null;
  readonly psycheSignalCount: number;
  readonly error: string | null;
};
```

Image-intent summaries should use safe public fields such as audience, desired shift and method. Do not expose
raw target/internal ids in the readable row. Keep raw JSON available only through the existing secondary raw
debug block.

- [ ] **Step 3: Run GREEN model tests**

Run:

```text
npm test -- tests/app/story-character-agent-debug-model.test.ts
```

Expected: PASS.

## Task 2: Debug Dialog Readable Agent Rows

**Files:**

- Modify: `src/features/story/session/StoryDebugDialog.tsx`
- Modify: `src/features/story/StorySessionScreen.module.css`
- Modify: `tests/app/story-session-screen-turn-debug.test.tsx`

- [ ] **Step 1: Write RED dialog tests**

Extend the existing turn-debug test so the character-agent section shows readable rows for sanitized agent
intent without requiring the raw JSON block. Assert visible text for:

- actor identity, for example `Анна (CH_ANNA_1)`;
- status `ok`;
- intent;
- speech/line;
- action;
- feeling;
- noticed;
- image-intent summary;
- psyche signal count.

Also assert the dialog still does not show `SECRET_AGENT_NOTE`.

Run:

```text
npm test -- tests/app/story-session-screen-turn-debug.test.tsx
```

Expected: FAIL because the readable character-agent intent block is not rendered yet.

- [ ] **Step 2: Render the readable rows**

In `StoryDebugDialog.tsx`, import the model helper and add a `CharacterAgentIntentDebugBlock` near the existing
character-agent debug section. Keep `characterAgentPsycheSignals` rendering intact because it is a focused
psyche proposal aid.

Use restrained styling in `StorySessionScreen.module.css`: compact list rows, no nested cards, no large visual
surface. Prefer existing debug row/list classes where possible.

- [ ] **Step 3: Run GREEN dialog tests**

Run:

```text
npm test -- tests/app/story-session-screen-turn-debug.test.tsx tests/app/story-character-agent-debug-model.test.ts
```

Expected: PASS.

## Task 3: Renderer Metadata Privacy Guard

**Files:**

- Modify: `tests/app/story-session-model.test.ts`

- [ ] **Step 1: Write RED parser privacy tests if coverage is missing**

Extend `getStoryCharacterAgentsDebug` coverage for forbidden nested fields under `story.characterAgents`,
including:

- `privatePrompt`;
- `privateReasoning`;
- `rawProviderPrompt`;
- `messages`;
- `trace`.

Run:

```text
npm test -- tests/app/story-session-model.test.ts
```

Expected: PASS if existing parser already rejects these fields, or FAIL if a missing forbidden key is found.
If it passes immediately, do not change production code for this task.

- [ ] **Step 2: Fix only if the RED test reveals a gap**

If any forbidden field is accepted, update `containsForbiddenPrivateFields` in
`src/features/story/story-session-model.ts` with the smallest matching rule and re-run the test.

- [ ] **Step 3: Run GREEN parser tests**

Run:

```text
npm test -- tests/app/story-session-model.test.ts
```

Expected: PASS.

## Task 4: Verification, Docs, And KB

**Files:**

- Modify: `00plans/ai-interactive-story-rework-plan.md`
- Modify: `00plans/ai-interactive-story-rework-completed-slices.md`
- Modify: `00wiki/ai-interactive-story.md`

- [ ] **Step 1: Verify the Story UI lane**

Run:

```text
npm run test:story:ui
```

Expected: PASS.

- [ ] **Step 2: Update user-facing documentation**

Update `00wiki/ai-interactive-story.md` so Character Agents mention that debug details show sanitized intent
summaries, while private notes/prompts remain hidden and raw debug stays secondary.

- [ ] **Step 3: Record implementation history**

Append a concise Stage I completed-slice note to `00plans/ai-interactive-story-rework-completed-slices.md`,
then update `00plans/ai-interactive-story-rework-plan.md` Next Action so this slice is no longer active.

- [ ] **Step 4: Run final gates**

Run:

```text
npm exec -- prettier --check 00plans/story-character-agent-debug-readability-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/features/story/session/story-character-agent-debug-model.ts src/features/story/session/StoryDebugDialog.tsx src/features/story/story-session-model.ts src/features/story/StorySessionScreen.module.css tests/app/story-character-agent-debug-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx tests/app/story-session-model.test.ts --ignore-unknown
git diff --check
npm run audit:story-files
npm run typecheck
npm run lint
npm run test:story
npm run build
```

Expected: all commands PASS and `npm run audit:story-files` reports only `ok`.

- [ ] **Step 5: Save KB ownership note**

Use `kb_remember` with `project_id="infinity-chat"` to record that
`story-character-agent-debug-model.ts` owns readable sanitized character-agent debug rows, while
`StoryDebugDialog.tsx` owns placement and `story-session-model.ts` owns metadata parser privacy rejection.

## Subagent Split

- Worker A: implement Task 1 pure formatter and model tests.
- Main agent: implement Task 2 dialog rendering and Task 3 parser privacy tests, update docs/KB, run final
  gates and perform the final review pass.

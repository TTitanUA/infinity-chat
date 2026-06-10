# Story Debug State Surface Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Make the Story turn debug dialog read as grouped story diagnostics instead of raw debug rows.

**Architecture:** Keep `StorySessionScreen.tsx`, runtime services, preload, IPC, canon, memory and state write
paths unchanged. Add a window-free debug sections model under `src/features/story/session` that derives
section labels, summaries, empty states and raw values from existing message metadata parsers. Keep raw JSON
available as secondary inspection, but present legacy `story.mechanics` as reviewed/advisory scene state.

**Tech Stack:** React, TypeScript, CSS Modules, Vitest, React Testing Library, existing shared UI primitives.

---

## Context

Read before editing:

- `00docs/development-rules-v1.md`
- `00docs/domain-architecture-and-test-scope.md`
- `00docs/ai-interactive-story-story-first-guardrails.md`
- `src/features/story/session/StoryDebugDialog.tsx`
- `src/features/story/session/story-debug-display.ts`
- `src/features/story/story-session-model.ts`
- `tests/app/story-debug-display.test.ts`
- `tests/app/story-session-screen-turn-debug.test.tsx`

Current behavior:

- `StoryDebugDialog` renders `sceneState`, `choiceGeneration`, `agentic`, `characterAgents` and
  `subjectiveProposals` mostly as raw JSON rows.
- Legacy `story.mechanics` is already labeled `sceneState`, and absence is shown as
  `Состояние сцены не записано`.
- Subjective proposal review actions already work inside the dialog and must remain unchanged.
- Entity-id redaction lives in `story-debug-display.ts` and must keep preserving non-story ids.

Accepted scope:

- Add readable debug sections for:
  - scene state;
  - generated choices;
  - agentic pipeline;
  - character agents;
  - subjective proposals.
- Keep raw JSON visible under each section as details/technical payload.
- Treat mechanics/debug wording as scene-state diagnostics, not game mechanics.
- Keep the existing subjective proposal apply/reject controls and error handling.
- Do not change runtime metadata shape, IPC contracts, services, preload, canon, memory, or state writes.

## Files

- Create: `src/features/story/session/story-debug-sections-model.ts`
- Create: `tests/app/story-debug-sections-model.test.ts`
- Modify: `src/features/story/session/StoryDebugDialog.tsx`
- Modify: `src/features/story/StorySessionScreen.module.css`
- Modify: `tests/app/story-session-screen-turn-debug.test.tsx`
- Modify: `scripts/story-test-suite.mjs`
- Modify: `00plans/story-debug-state-surface-rework.md`

## Task 1: Debug Sections Model

**Owner:** Worker A, window-free model only.

- [ ] Add RED tests in `tests/app/story-debug-sections-model.test.ts` for a new
      `buildStoryDebugSections(input)` helper.
- [ ] Test that scene state metadata becomes a section with:
  - `id: 'scene-state'`;
  - title `Состояние сцены`;
  - summary containing `Снимки: snapshot-before -> snapshot-after`;
  - summary containing `Отклоненные изменения: 1`;
  - `rawLabel: 'sceneState'`;
  - the original mechanics object as `rawValue`.
- [ ] Test that missing scene state produces a section with:
  - title `Состояние сцены`;
  - empty text `Состояние сцены не записано`;
  - no raw value.
- [ ] Test that choices metadata becomes a section with:
  - title `Варианты действия`;
  - summary containing the number of parsed choices;
  - summary containing `Снимок: snapshot-choice`;
  - `rawLabel: 'choiceGeneration'`.
- [ ] Test that agentic metadata becomes a section with:
  - title `Agentic pipeline`;
  - summary rows for player action, planner beat and writer final text when present;
  - `rawLabel: 'agentic'`.
- [ ] Test that character agent metadata becomes a section with:
  - title `Персонажные агенты`;
  - summary containing run count and at least one display name/refSlug;
  - `rawLabel: 'characterAgents'`.
- [ ] Test that subjective proposal metadata becomes a section with:
  - title `Предложения психики`;
  - summary containing status and item count;
  - `rawLabel: 'subjectiveProposals'`.
- [ ] Implement `story-debug-sections-model.ts` with exported types:

```ts
export type StoryDebugSectionId =
  | 'scene-state'
  | 'choices'
  | 'agentic'
  | 'character-agents'
  | 'subjective-proposals';

export type StoryDebugSection = {
  readonly id: StoryDebugSectionId;
  readonly title: string;
  readonly summaryRows: readonly string[];
  readonly emptyText?: string;
  readonly rawLabel?: string;
  readonly rawValue?: unknown;
};
```

- [ ] The helper should accept already-parsed debug payloads, not a `ChatMessage`, so `StoryDebugDialog`
      remains responsible for calling existing metadata parsers:

```ts
export function buildStoryDebugSections(input: {
  readonly agentic: StoryAgenticDebug | null;
  readonly characterAgents: StoryCharacterAgentsDebug | null;
  readonly choiceGeneration: StoryChoiceGenerationDebug | null;
  readonly sceneState: StoryMechanicsDebug | null;
  readonly subjectiveProposals: StorySubjectiveProposalsDebug | null;
}): readonly StoryDebugSection[];
```

- [ ] Keep the model React-free and window-free.
- [ ] Run RED before implementation and GREEN after implementation:

```powershell
npm test -- tests/app/story-debug-sections-model.test.ts
```

Expected GREEN: the new model tests pass.

## Task 2: Dialog Rendering

**Owner:** Worker B, presentational dialog only.

- [ ] Update `StoryDebugDialog.tsx` to call `buildStoryDebugSections`.
- [ ] Render each section as a titled block with summary rows before raw JSON.
- [ ] Preserve the existing `SubjectiveProposalsDebugBlock` controls and raw details for the subjective
      proposal section.
- [ ] Preserve `CharacterAgentPsycheSignalsDebugBlock` after the character-agents section.
- [ ] Add CSS classes in `StorySessionScreen.module.css` for compact section title/summary styling.
- [ ] Update `tests/app/story-session-screen-turn-debug.test.tsx` assertions so the dialog verifies:
  - `Состояние сцены`;
  - `Снимки: snapshot-before -> snapshot-after`;
  - `Варианты действия`;
  - `Agentic pipeline`;
  - `Персонажные агенты`;
  - `Предложения психики`;
  - raw labels such as `sceneState` and `choiceGeneration` still appear;
  - existing subjective proposal buttons and errors still work.
- [ ] Run focused dialog tests:

```powershell
npm test -- tests/app/story-session-screen-turn-debug.test.tsx
```

Expected: PASS.

## Task 3: Story Suite Wiring And Verification

**Owner:** Lead integrator.

- [ ] Add `tests/app/story-debug-sections-model.test.ts` to the Story app test suite in
      `scripts/story-test-suite.mjs` if the suite uses explicit packaging expectations.
- [ ] Inspect the diff:
  - no `StorySessionScreen.tsx` changes unless strictly necessary;
  - no runtime/preload/IPC/service changes;
  - no mechanics write-path changes;
  - subjective proposal review controls still use existing callbacks.
- [ ] Run focused tests:

```powershell
npm test -- tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx
```

- [ ] Run Story UI lane:

```powershell
npm run test:story:ui
```

- [ ] Run required Story gates:

```powershell
npm run typecheck
npm run lint
npm run test:story
npm run build
```

- [ ] Run format, whitespace and audit checks:

```powershell
npm exec -- prettier --check src/features/story/session/story-debug-sections-model.ts tests/app/story-debug-sections-model.test.ts src/features/story/session/StoryDebugDialog.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-screen-turn-debug.test.tsx scripts/story-test-suite.mjs 00plans/story-debug-state-surface-rework.md --ignore-unknown
git diff --check
npm run audit:story-files
```

Expected: all PASS, and `npm run audit:story-files` reports only `ok` rows.

- [ ] Commit implementation:

```powershell
git add src/features/story/session/story-debug-sections-model.ts tests/app/story-debug-sections-model.test.ts src/features/story/session/StoryDebugDialog.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-screen-turn-debug.test.tsx scripts/story-test-suite.mjs 00plans/story-debug-state-surface-rework.md
git commit -m "Group Story debug sections"
```

## Self-Review

- Spec coverage: this plan implements the first Stage F slice without changing backend runtime behavior.
- Placeholder scan: no `TBD`, `TODO`, or open-ended implementation steps remain.
- Type consistency: the new model consumes existing parsed debug payload types from `story-session-model.ts`
  and keeps UI rendering in `StoryDebugDialog.tsx`.

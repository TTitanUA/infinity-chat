# Story Session Play Screen Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for
> tracking.

**Goal:** Make the active Story scene read more like interactive fiction and less like a debug/chat surface in
one small, testable UI slice.

**Architecture:** Keep `StorySessionScreen.tsx` as the state/IPC container. Add a window-free session play
presentation model, then consume it from `StorySessionHeader` and `StorySessionTranscript`. Do not touch Story
runtime, persistence, preload, IPC, or backend services in this slice.

**Tech Stack:** React, TypeScript, CSS Modules, Vitest, React Testing Library.

---

## Context

Read before editing:

- `00docs/development-rules-v1.md`
- `00docs/domain-architecture-and-test-scope.md`
- `00docs/ai-interactive-story-story-first-guardrails.md`
- `00docs/ai-interactive-story-legacy-summary.md`
- `src/features/story/StorySessionScreen.tsx`
- `src/features/story/session/StorySessionHeader.tsx`
- `src/features/story/session/StorySessionTranscript.tsx`
- `src/features/story/session/StorySessionComposer.tsx`
- `src/features/story/StorySessionScreen.module.css`
- `tests/app/story-session-header.test.tsx`
- `tests/app/story-session-transcript.test.tsx`
- `tests/app/story-session-screen-view.test.tsx`

Boundaries:

- Renderer code must stay Node/Electron-free and use only typed `window.infinity` from containers.
- `StorySessionScreen.tsx` owns React Query, mutations, stream/cache updates and dialogs.
- Session slice components own presentation; new helpers must be window-free and React-free.
- This is not a runtime rewrite, choice-generation semantic rewrite, debug rewrite or mechanics revival.

## Files

- Create: `src/features/story/session/story-session-play-model.ts`
- Create: `tests/app/story-session-play-model.test.ts`
- Modify: `src/features/story/session/StorySessionTranscript.tsx`
- Modify: `src/features/story/session/StorySessionHeader.tsx`
- Modify: `src/features/story/StorySessionScreen.module.css`
- Modify: `tests/app/story-session-transcript.test.tsx`
- Modify: `tests/app/story-session-header.test.tsx`
- Modify: `tests/app/story-session-screen-view.test.tsx`
- Modify: `00plans/story-session-play-screen-rework.md`

## Task 1: Add Window-Free Play Presentation Model

**Files:**

- Create: `src/features/story/session/story-session-play-model.ts`
- Create: `tests/app/story-session-play-model.test.ts`
- Modify: `00plans/story-session-play-screen-rework.md`

- [x] **Step 1: Write failing model tests**

Add `tests/app/story-session-play-model.test.ts` covering these exact helpers:

```ts
getStoryTranscriptEmptyState({ isLoading: true, isReadOnly: false });
// => { title: 'Загрузка сцены', description: 'Подтягиваем последние ходы и состояние сцены.' }

getStoryTranscriptEmptyState({ isLoading: false, isReadOnly: false });
// => { title: 'Сцена готова к первому ходу', description: 'Начните действие от роли игрока, когда будете готовы.' }

getStoryTranscriptEmptyState({ isLoading: false, isReadOnly: true });
// => { title: 'Сцена завершена', description: 'Ходы сохранены для чтения, а новые действия закрыты.' }

getStoryMessagePresentation(message({ role: 'user' }));
// => { roleLabel: 'Ход игрока', statusLabel: null }

getStoryMessagePresentation(message({ role: 'assistant' }));
// => { roleLabel: 'Нарратор', statusLabel: null }

getStoryMessagePresentation(message({ role: 'assistant', status: 'error' }));
// => { roleLabel: 'Нарратор', statusLabel: 'Ошибка хода' }

getSceneLengthPresentation(lengthSignals({ status: 'neutral' }));
// => { label: 'Сцена в ритме', tone: 'success', metrics: ['Ходов: 2', 'Слов: 7'] }

getSceneLengthPresentation(lengthSignals({ status: 'watch' }));
// => { label: 'Близко к цели', tone: 'info', metrics: ['Ходов: 2', 'Слов: 7'] }

getSceneLengthPresentation(lengthSignals({ status: 'wrap' }));
// => { label: 'Можно завершать', tone: 'warning', metrics: ['Ходов: 2', 'Слов: 7'] }

getStoryChoicePresentation(choice({ label: 'Постучать', actionText: 'Я тихо стучу в дверь.' }));
// => { label: 'Постучать', actionPreview: 'Я тихо стучу в дверь.', ariaLabel: 'Выбрать вариант: Постучать' }
```

Use local fixture helpers `message`, `choice`, and `lengthSignals` patterned after
`tests/app/story-session-transcript.test.tsx`.

- [x] **Step 2: Run the new test and verify RED**

Run:

```powershell
npm test -- tests/app/story-session-play-model.test.ts
```

Expected: FAIL because `story-session-play-model.ts` does not exist.

- [x] **Step 3: Implement the model helper**

Create `src/features/story/session/story-session-play-model.ts` with:

```ts
import type { ChatMessage } from '@features/chat/chat-message-model';
import type { SceneLengthSignals, StoryChoice } from '../story-session-model';

export type StoryTranscriptEmptyState = { readonly title: string; readonly description: string };
export type StoryMessagePresentation = {
  readonly roleLabel: string;
  readonly statusLabel: string | null;
};
export type SceneLengthPresentation = {
  readonly label: string;
  readonly tone: 'info' | 'success' | 'warning';
  readonly metrics: readonly string[];
};
export type StoryChoicePresentation = {
  readonly label: string;
  readonly actionPreview: string;
  readonly ariaLabel: string;
};
```

Implement:

- `getStoryTranscriptEmptyState(input)` with the exact strings from Step 1.
- `getStoryMessagePresentation(message)` with `Нарратор`, `Ход игрока`, and `Ошибка хода`.
- `getSceneLengthPresentation(signals)` with labels `Сцена в ритме`, `Близко к цели`,
  `Можно завершать`; render only turn and word metrics.
- `getStoryChoicePresentation(choice)` trimming `label` and `actionText`; blank labels become
  `Вариант действия`.

- [x] **Step 4: Run model tests and verify GREEN**

Run:

```powershell
npm test -- tests/app/story-session-play-model.test.ts
```

Expected: PASS.

- [x] **Step 5: Update this plan checklist**

Mark Task 1 checkboxes `[x]` after the commands above pass.

## Task 2: Rework Transcript Empty States, Turn Labels, And Choice Preview

**Files:**

- Modify: `src/features/story/session/StorySessionTranscript.tsx`
- Modify: `src/features/story/StorySessionScreen.module.css`
- Modify: `tests/app/story-session-transcript.test.tsx`
- Modify: `00plans/story-session-play-screen-rework.md`

- [x] **Step 1: Write failing transcript tests**

Update `tests/app/story-session-transcript.test.tsx`:

- Assert `Ход игрока`, `Нарратор`, `Варианты действия`, and the choice action preview
  `Я тихо стучу в дверь.` render in the transcript test.
- Click the choice by accessible name `Выбрать вариант: Постучать`.
- Assert loading empty state includes `Подтягиваем последние ходы и состояние сцены.`.
- Replace the old empty title assertion `Сцена готова` with `Сцена готова к первому ходу` and
  `Начните действие от роли игрока, когда будете готовы.`.
- Add a read-only empty-state rerender with `messages={[]}` and assert
  `Ходы сохранены для чтения, а новые действия закрыты.`.

- [x] **Step 2: Run transcript test and verify RED**

Run:

```powershell
npm test -- tests/app/story-session-transcript.test.tsx
```

Expected: FAIL because the transcript does not yet render the new descriptions, choice heading, action preview,
or aria label.

- [x] **Step 3: Update transcript rendering**

Modify `StorySessionTranscript.tsx`:

- Import `getSceneLengthPresentation`, `getStoryChoicePresentation`, `getStoryMessagePresentation`, and
  `getStoryTranscriptEmptyState` from `./story-session-play-model`.
- Replace loading/empty branches with one `EmptyState` that receives `title` and `description` from
  `getStoryTranscriptEmptyState({ isLoading, isReadOnly })`.
- In `StoryMessageItem`, render labels from `getStoryMessagePresentation(message)` and show
  `messageStatus` when `statusLabel` is non-null.
- Wrap choices in `<section className={styles.choicePanel} aria-label="Варианты действия">`.
- Add `<h2 className={styles.choicePanelTitle}>Варианты действия</h2>`.
- For each choice, call `getStoryChoicePresentation(choice)` and render:
  - `aria-label={choicePresentation.ariaLabel}`;
  - `styles.choiceLabel` for the label;
  - `styles.choiceActionPreview` for the action text.
- Keep `onSelectChoice(choice)` unchanged.
- Update `StorySessionLengthIndicator` to use `getSceneLengthPresentation(signals)` and map returned metrics.

- [x] **Step 4: Update CSS for transcript hierarchy**

Modify `StorySessionScreen.module.css`:

- Add `.messageStatus` with warning/error color and bold text.
- Add `.choicePanelTitle`.
- Expand the existing `.choiceButton` selector to `display: grid`, `gap: 3px`, left alignment and normal
  wrapping.
- Add `.choiceLabel` and `.choiceActionPreview`.
- Do not add nested card styling or move layout responsibility into the container.

- [x] **Step 5: Run transcript and model tests and verify GREEN**

Run:

```powershell
npm test -- tests/app/story-session-play-model.test.ts tests/app/story-session-transcript.test.tsx
```

Expected: PASS.

- [x] **Step 6: Update this plan checklist**

Mark Task 2 checkboxes `[x]` after the commands above pass.

## Task 3: Move Pacing Out Of The Header Action Row

**Files:**

- Modify: `src/features/story/session/StorySessionHeader.tsx`
- Modify: `src/features/story/StorySessionScreen.module.css`
- Modify: `tests/app/story-session-header.test.tsx`
- Modify: `tests/app/story-session-screen-view.test.tsx`
- Modify: `00plans/story-session-play-screen-rework.md`

- [x] **Step 1: Write failing header tests**

Update `tests/app/story-session-header.test.tsx`:

- Import `within` from React Testing Library.
- In the active-scene test, query `screen.getByTestId('story-session-title-block')` and assert the title block
  contains `Близко к цели` and `Ходов: 3`.
- In the completed-scene test, replace the old `Пора подвязывать` assertion with `Можно завершать`.
- Keep callback and disabled-control assertions unchanged.

- [x] **Step 2: Run header test and verify RED**

Run:

```powershell
npm test -- tests/app/story-session-header.test.tsx
```

Expected: FAIL because the title block has no test id and the wrap label is still old.

- [x] **Step 3: Move length indicator into title block**

Modify `StorySessionHeader.tsx`:

- Add `data-testid="story-session-title-block"` to `styles.titleBlock`.
- Move `<StorySessionLengthIndicator signals={lengthSignals} />` from `styles.headerActions` into
  `styles.titleBlock` after the subtitle.
- Do not change action callbacks, disabled states, or labels for context, role, Codex, psyche review or
  completion.

- [x] **Step 4: Adjust header CSS**

Modify `StorySessionScreen.module.css`:

- Change `.titleBlock` gap to `6px` and min width to `min(100%, 260px)`.
- Change `.lengthBar` to `justify-content: flex-start` and `min-width: 0`.
- Keep `.headerActions` grouped on the right and responsive.

- [x] **Step 5: Run header/view/transcript tests and verify GREEN**

Run:

```powershell
npm test -- tests/app/story-session-header.test.tsx tests/app/story-session-screen-view.test.tsx tests/app/story-session-transcript.test.tsx
```

Expected: PASS. If `story-session-screen-view.test.tsx` fails because the choice button accessible name changed,
update it to click `Выбрать вариант: ...` or assert visible choice text without loosening unrelated assertions.

- [x] **Step 6: Update this plan checklist**

Mark Task 3 checkboxes `[x]` after the commands above pass.

## Task 4: Final Verification And Commit

**Files:**

- Modify: `00plans/story-session-play-screen-rework.md`
- Optionally modify: `00wiki/ai-interactive-story.md` only if this small copy/layout change needs user-facing
  docs. Prefer no wiki change if behavior is unchanged.

- [x] **Step 1: Run focused app tests**

Run:

```powershell
npm run test:story:ui
```

Expected: PASS.

- [x] **Step 2: Run required Story gates**

Run:

```powershell
npm run typecheck
npm run lint
npm run test:story
npm run build
```

Expected: all PASS.

- [x] **Step 3: Run format, whitespace and file audit checks**

Run:

```powershell
npm exec -- prettier --check src/features/story/session/story-session-play-model.ts tests/app/story-session-play-model.test.ts src/features/story/session/StorySessionTranscript.tsx src/features/story/session/StorySessionHeader.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-transcript.test.tsx tests/app/story-session-header.test.tsx tests/app/story-session-screen-view.test.tsx 00plans/story-session-play-screen-rework.md --ignore-unknown
git diff --check
npm run audit:story-files
```

Expected: all PASS, and `npm run audit:story-files` reports only `ok` rows.

- [x] **Step 4: Inspect the final diff**

Check:

- no `window.infinity` usage in new model or presentation helpers;
- no Electron/Node imports in renderer files;
- no runtime/backend behavior changed;
- choices still call `onSelectChoice(choice)` with the original `StoryChoice`;
- header action callbacks and disabled states are unchanged;
- length label no longer says `Пора подвязывать`;
- files stay under warning thresholds.

- [x] **Step 5: Commit**

If all checks pass, commit:

```powershell
git add src/features/story/session/story-session-play-model.ts tests/app/story-session-play-model.test.ts src/features/story/session/StorySessionTranscript.tsx src/features/story/session/StorySessionHeader.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-transcript.test.tsx tests/app/story-session-header.test.tsx tests/app/story-session-screen-view.test.tsx 00plans/story-session-play-screen-rework.md
git commit -m "Refine Story session play surface"
```

## Self-Review

- Spec coverage: This plan covers Stage D's transcript hierarchy, choice clarity and header decluttering. It
  intentionally does not change runtime prompts, debug dialog internals, completion review, Codex or scene
  preparation.
- Placeholder scan: no open-ended `TBD` or `TODO` steps remain.
- Type consistency: `StoryChoice`, `SceneLengthSignals`, `ChatMessage` and existing session component props
  are reused. New helper names are used consistently.

# Story Session Tools Surface Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for
> tracking.

**Goal:** Make the Story session header tools compact and secondary so the active scene read/act path stays
clear.

**Architecture:** Keep `StorySessionScreen.tsx` as the state/IPC container. Extract a small presentational
`StorySessionToolsSurface` under `src/features/story/session`, wire it from `StorySessionHeader`, and keep all
behavior as callback props. Do not add a new shared dropdown/menu primitive in this slice.

**Tech Stack:** React, TypeScript, CSS Modules, lucide-react, shared `Toolbar`/`IconButton`/`Button`/`Badge`,
Vitest, React Testing Library.

---

## Context

Read before editing:

- `00docs/development-rules-v1.md`
- `00docs/domain-architecture-and-test-scope.md`
- `00docs/ai-interactive-story-story-first-guardrails.md`
- `00docs/ai-interactive-story-legacy-summary.md`
- `src/features/story/session/StorySessionHeader.tsx`
- `src/features/story/session/StorySessionScreenView.tsx`
- `src/features/story/StorySessionScreen.module.css`
- `src/shared/ui/primitives-core.ts`
- `tests/app/story-session-header.test.tsx`
- `tests/app/story-session-screen-view.test.tsx`

Boundaries:

- Renderer code must stay Node/Electron-free and must not import `electron`, `node:*`, `fs`, `path`, or
  `ipcRenderer`.
- Do not edit `StorySessionScreen.tsx`; it owns React Query, stream/cache updates, dialogs, mutations and
  `window.infinity`.
- The new tools surface is presentational only and receives callbacks/disabled states from the header props.
- Do not change runtime, persistence, preload, IPC, Story services, choice behavior, completion semantics or
  subjective proposal behavior.
- Use icon-only controls for secondary scene tools. Keep the completion/review action as a text button because
  it is a clear state-changing command.

## Files

- Create: `src/features/story/session/StorySessionToolsSurface.tsx`
- Create: `tests/app/story-session-tools-surface.test.tsx`
- Modify: `src/features/story/session/StorySessionHeader.tsx`
- Modify: `src/features/story/StorySessionScreen.module.css`
- Modify: `tests/app/story-session-header.test.tsx`
- Modify: `tests/app/story-session-screen-view.test.tsx`
- Modify: `00plans/story-session-tools-surface-rework.md`

## Task 1: Add Story Session Tools Surface

**Files:**

- Create: `src/features/story/session/StorySessionToolsSurface.tsx`
- Create: `tests/app/story-session-tools-surface.test.tsx`
- Modify: `00plans/story-session-tools-surface-rework.md`

- [x] **Step 1: Write failing tools-surface tests**

Add `tests/app/story-session-tools-surface.test.tsx` with two tests:

```tsx
render(<StorySessionToolsSurface {...activeProps()} />);

const toolbar = screen.getByRole('toolbar', { name: 'Инструменты сцены' });
expect(within(toolbar).getByRole('button', { name: 'Контекст сцены: 12%' })).toBeInTheDocument();
expect(within(toolbar).getByRole('button', { name: 'Роль: Анна' })).toBeInTheDocument();
expect(within(toolbar).getByRole('button', { name: 'Открыть кодекс' })).toBeInTheDocument();
expect(within(toolbar).getByRole('button', { name: 'Ревью психики: 2' })).toBeInTheDocument();
expect(within(toolbar).getByText('2')).toBeInTheDocument();
fireEvent.click(within(toolbar).getByRole('button', { name: 'Контекст сцены: 12%' }));
fireEvent.click(within(toolbar).getByRole('button', { name: 'Роль: Анна' }));
fireEvent.click(within(toolbar).getByRole('button', { name: 'Открыть кодекс' }));
fireEvent.click(within(toolbar).getByRole('button', { name: 'Ревью психики: 2' }));
fireEvent.click(screen.getByRole('button', { name: 'Завершить сцену' }));
```

Then assert each matching callback was called once and `onOpenCompletionReview` was not called.

Second test:

```tsx
render(
  <StorySessionToolsSurface
    {...activeProps({
      canCompleteScene: false,
      completionActionDisabled: true,
      contextActionDisabled: true,
      isRoleActionDisabled: true,
      pendingCompletionReviewAvailable: true,
      pendingSubjectiveProposalActionLabel: 'Ревью психики: 0',
      pendingSubjectiveProposalCount: 0,
    })}
  />,
);

expect(screen.getByRole('button', { name: 'Контекст сцены: 12%' })).toBeDisabled();
expect(screen.getByRole('button', { name: 'Роль: Анна' })).toBeDisabled();
expect(screen.getByRole('button', { name: 'Открыть завершение' })).toBeDisabled();
```

- [x] **Step 2: Run the new test and verify RED**

Run:

```powershell
npm test -- tests/app/story-session-tools-surface.test.tsx
```

Expected: FAIL because `StorySessionToolsSurface` does not exist.

- [x] **Step 3: Implement `StorySessionToolsSurface`**

Create `src/features/story/session/StorySessionToolsSurface.tsx`:

```tsx
import { BookOpen, Brain, CheckCircle2, ScrollText, UserRound } from 'lucide-react';
import type { JSX } from 'react';
import { Badge, Button, IconButton, Toolbar } from '@shared/ui';
import styles from '../StorySessionScreen.module.css';

export type StorySessionToolsSurfaceProps = {
  readonly canCompleteScene: boolean;
  readonly completionActionDisabled: boolean;
  readonly contextActionDisabled: boolean;
  readonly contextActionLabel: string;
  readonly isRoleActionDisabled: boolean;
  readonly onCompleteScene: () => void;
  readonly onContextOpen: () => void;
  readonly onOpenCodex: () => void;
  readonly onOpenCompletionReview: () => void;
  readonly onRoleOpen: () => void;
  readonly onSubjectiveProposalInboxOpen: () => void;
  readonly pendingCompletionReviewAvailable: boolean;
  readonly pendingSubjectiveProposalActionLabel: string;
  readonly pendingSubjectiveProposalCount: number;
  readonly playerRoleLabel: string;
};
```

Render:

- `<Toolbar aria-label="Инструменты сцены" className={styles.headerTools}>`.
- Icon buttons for context, role, codex and psyche review.
- Context label: `contextActionLabel`.
- Role label: `Роль: ${playerRoleLabel}`.
- Psyche button label: `pendingSubjectiveProposalActionLabel`, with a `Badge` showing
  `pendingSubjectiveProposalCount`.
- Completion button outside the icon-only group but inside the toolbar:
  - `Завершить сцену` when `canCompleteScene`;
  - `Открыть завершение` when `pendingCompletionReviewAvailable`;
  - hidden otherwise.
- Preserve all disabled states and callback props exactly.

- [x] **Step 4: Run tools-surface tests and verify GREEN**

Run:

```powershell
npm test -- tests/app/story-session-tools-surface.test.tsx
```

Expected: PASS.

- [x] **Step 5: Update this plan checklist**

Mark Task 1 checkboxes `[x]` after the commands above pass.

## Task 2: Wire Tools Surface Into Header

**Files:**

- Modify: `src/features/story/session/StorySessionHeader.tsx`
- Modify: `src/features/story/StorySessionScreen.module.css`
- Modify: `tests/app/story-session-header.test.tsx`
- Modify: `tests/app/story-session-screen-view.test.tsx`
- Modify: `00plans/story-session-tools-surface-rework.md`

- [x] **Step 1: Write failing header/view tests**

Update `tests/app/story-session-header.test.tsx`:

- Keep the title-block pacing assertions.
- Assert `screen.getByRole('toolbar', { name: 'Инструменты сцены' })`.
- Use `within(toolbar)` to click context, role, codex and psyche buttons.
- Keep completion callback assertions unchanged.
- Assert the toolbar does not render visible text `Контекст сцены: 12%` outside accessible names by checking:

```tsx
expect(within(toolbar).queryByText('Контекст сцены: 12%')).not.toBeInTheDocument();
```

Update `tests/app/story-session-screen-view.test.tsx` to assert the composed view renders the scene tools
toolbar and still wires `Завершить сцену`.

- [x] **Step 2: Run header/view tests and verify RED**

Run:

```powershell
npm test -- tests/app/story-session-header.test.tsx tests/app/story-session-screen-view.test.tsx
```

Expected: FAIL until the header uses `StorySessionToolsSurface`.

- [x] **Step 3: Update `StorySessionHeader`**

Modify `StorySessionHeader.tsx`:

- Import `StorySessionToolsSurface`.
- Remove direct `Badge`, `Button`, `BookOpen`, `Brain`, `CheckCircle2` and `UserRound` usage from the header.
- Replace the old `styles.headerActions` block with:

```tsx
<StorySessionToolsSurface
  canCompleteScene={canCompleteScene}
  completionActionDisabled={completionActionDisabled}
  contextActionDisabled={contextActionDisabled}
  contextActionLabel={contextActionLabel}
  isRoleActionDisabled={isRoleActionDisabled}
  onCompleteScene={onCompleteScene}
  onContextOpen={onContextOpen}
  onOpenCodex={onOpenCodex}
  onOpenCompletionReview={onOpenCompletionReview}
  onRoleOpen={onRoleOpen}
  onSubjectiveProposalInboxOpen={onSubjectiveProposalInboxOpen}
  pendingCompletionReviewAvailable={pendingCompletionReviewAvailable}
  pendingSubjectiveProposalActionLabel={pendingSubjectiveProposalActionLabel}
  pendingSubjectiveProposalCount={pendingSubjectiveProposalCount}
  playerRoleLabel={playerRoleLabel}
/>
```

- Do not change header props, callbacks, disabled states, title, subtitle or length indicator placement.

- [x] **Step 4: Update CSS for compact tools**

Modify `StorySessionScreen.module.css`:

- Replace `.headerActions` with `.headerTools` or keep `.headerActions` only if it is still used.
- `.headerTools`: flex-wrap, justify-content flex-end, gap `8px`, min-width `min(100%, 220px)`.
- `.headerToolButton`: stable `34px` icon button size through `IconButton`; do not add text labels inside.
- `.headerToolButton`: `position: relative` so compact status badges can anchor to the icon button.
- `.headerCompletionAction`: visible text button, max-width `100%`, wrapping-safe.
- `.subjectiveInboxCount`: absolutely positioned and compact for the `34px` icon button badge overlay.
- In the existing mobile media query, change the header tools justification to `flex-start`.

- [x] **Step 5: Run header/view/tools tests and verify GREEN**

Run:

```powershell
npm test -- tests/app/story-session-tools-surface.test.tsx tests/app/story-session-header.test.tsx tests/app/story-session-screen-view.test.tsx
```

Expected: PASS.

- [x] **Step 6: Update this plan checklist**

Mark Task 2 checkboxes `[x]` after the commands above pass.

## Task 3: Final Verification And Commit

**Files:**

- Modify: `00plans/story-session-tools-surface-rework.md`

- [x] **Step 1: Run focused Story UI tests**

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
npm exec -- prettier --check src/features/story/session/StorySessionToolsSurface.tsx tests/app/story-session-tools-surface.test.tsx src/features/story/session/StorySessionHeader.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-header.test.tsx tests/app/story-session-screen-view.test.tsx 00plans/story-session-tools-surface-rework.md --ignore-unknown
git diff --check
npm run audit:story-files
```

Expected: all PASS, and `npm run audit:story-files` reports only `ok` rows.

- [x] **Step 4: Inspect final diff**

Check:

- no `window.infinity` usage in `src/features/story/session`;
- no Electron/Node imports in renderer files;
- no `StorySessionScreen.tsx`, runtime, persistence, preload, IPC or backend service edits;
- context, role, codex, psyche, completion and completion-review callbacks still fire;
- secondary header tools are icon-only with accessible names;
- completion/review action remains visible text;
- files stay below audit warning thresholds.

- [x] **Step 5: Commit**

If all checks pass, commit:

```powershell
git add src/features/story/session/StorySessionToolsSurface.tsx tests/app/story-session-tools-surface.test.tsx src/features/story/session/StorySessionHeader.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-header.test.tsx tests/app/story-session-screen-view.test.tsx 00plans/story-session-tools-surface-rework.md
git commit -m "Group Story session tools"
```

## Self-Review

- Spec coverage: This plan covers the Stage D follow-up for secondary scene tools and avoids runtime,
  backend, choice, debug and completion semantics.
- Placeholder scan: no `TBD`, `TODO` or open-ended implementation steps remain.
- Type consistency: header props are reused as `StorySessionToolsSurfaceProps`; callbacks and labels keep the
  existing names.

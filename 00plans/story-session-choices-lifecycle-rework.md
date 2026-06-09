# Story Session Choices Lifecycle Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Make generated Story choices feel attached to the narrator beat that produced them, while keeping
freeform player action as the default path.

**Architecture:** Keep `StorySessionScreen.tsx` as the React Query, mutation, stream and `window.infinity`
container. Add a small window-free choice lifecycle presentation model under `src/features/story/session`,
wire it into `StorySessionTranscript`, and leave choice generation/send-turn ownership in
`src/main/story/story-runtime-choices.ts` and `src/main/story/story-runtime-send-turn.ts`.

**Tech Stack:** React, TypeScript, CSS Modules, Vitest, React Testing Library, existing Story runtime IPC.

---

## Context

Read before editing:

- `00docs/development-rules-v1.md`
- `00docs/domain-architecture-and-test-scope.md`
- `00plans/domain-architecture-test-scope-foundation.md`
- `src/features/story/session/StorySessionTranscript.tsx`
- `src/features/story/session/story-session-play-model.ts`
- `src/features/story/story-session-model.ts`
- `src/features/story/StorySessionScreen.tsx`
- `src/main/story/story-runtime-choices.ts`
- `tests/app/story-session-transcript.test.tsx`
- `tests/app/story-session-screen.test.tsx`
- `tests/main/services/story-runtime-service.choices.test.ts`

Current behavior:

- Backend choice generation already rejects non-latest narrator turns and preserves metadata on invalid JSON.
- The transcript only exposes "generate choices" on the latest assistant message.
- Stored choices on older assistant messages still render as active `Выбрать вариант` buttons if the scene is
  not read-only.
- Invalid choice generation errors flow through the existing `runtimeError` surface.

Boundaries:

- Do not edit `StorySessionScreen.tsx` unless a screen-level error test proves a missing container behavior.
- Do not change preload, IPC contracts, persistence, canon, memory, mechanics state, subjective proposals or
  runtime prompt assembly in this slice.
- Renderer modules must stay Node/Electron-free and must not import `electron`, `node:*`, `fs`, `path` or
  `ipcRenderer`.
- Story services remain thin facades; backend domain logic stays in `src/main/story`.
- Choices are optional. Freeform player input remains visible and usable even when choices exist.

## Files

- Create: `src/features/story/session/story-session-choice-lifecycle-model.ts`
- Create: `tests/app/story-session-choice-lifecycle-model.test.ts`
- Modify: `src/features/story/session/StorySessionTranscript.tsx`
- Modify: `src/features/story/StorySessionScreen.module.css`
- Modify: `tests/app/story-session-transcript.test.tsx`
- Modify: `tests/app/story-session-screen.test.tsx`
- Modify: `00plans/story-session-choices-lifecycle-rework.md`

## Task 1: Add Choice Lifecycle Presentation Model

**Owner:** Worker A, pure renderer model only.

- [x] Add `tests/app/story-session-choice-lifecycle-model.test.ts` with RED coverage for:
  - latest completed assistant choices are `current`, selectable, titled `Варианты действия`, and use
    `Выбрать вариант: <label>`;
  - older assistant choices are `stale`, not selectable, titled `Варианты прошлого хода`, and use
    `Вариант прошлого хода: <label>`;
  - read-only choices are not selectable and use `Сохраненный вариант: <label>`.
- [x] Create `src/features/story/session/story-session-choice-lifecycle-model.ts`.
- [x] Export a small function such as `getStoryChoiceGroupPresentation(input)` that receives
      `hasLaterMessages`, `isReadOnly`, `latestAssistantId`, `messageId`, and `messageStatus`.
- [x] Keep the helper pure, window-free and React-free.
- [x] Reuse `getStoryChoicePresentation` for label/action preview normalization instead of duplicating label
      fallback logic.
- [x] Run:

```powershell
npm test -- tests/app/story-session-choice-lifecycle-model.test.ts
```

Expected: PASS.

## Task 2: Wire Lifecycle State Into Transcript

**Owner:** Worker B, transcript presentation only.

- [x] Update `StorySessionTranscript.tsx` to derive a choice group presentation for each assistant message
      with stored choices.
- [x] Render the choice section title/`aria-label` from the lifecycle presentation.
- [x] Disable stale and read-only choice buttons.
- [x] Ensure stale choice buttons do not call `onSelectChoice`.
- [x] Keep choice generation available only on the latest completed narrator turn.
- [x] Add a muted CSS treatment for stale/read-only choice groups without changing layout dimensions or making
      nested card UI.
- [x] Update `tests/app/story-session-transcript.test.tsx`:
  - current latest choices remain selectable and emit `onSelectChoice`;
  - older choices render as `Варианты прошлого хода`, are disabled, and do not emit `onSelectChoice`;
  - read-only choices remain disabled.
- [x] Run:

```powershell
npm test -- tests/app/story-session-choice-lifecycle-model.test.ts tests/app/story-session-transcript.test.tsx
```

Expected: PASS.

## Task 3: Cover Screen-Level Graceful Choice Failure

**Owner:** Worker C, screen test only unless the test exposes a real container gap.

- [x] Add a focused test to `tests/app/story-session-screen.test.tsx` where
      `window.infinity.storyRuntime.generateChoices` rejects with an IPC-style
      `{ userFacing: { code: 'invalid-json', message: 'Модель не вернула корректный JSON с вариантами действий.' } }`
      error.
- [x] Assert the existing runtime error surface shows that message.
- [x] Assert `storyRuntime.sendTurn` is not called and the freeform composer remains enabled.
- [x] Do not change backend runtime behavior unless existing tests prove the invalid JSON case no longer
      preserves assistant metadata.
- [x] Run:

```powershell
npm test -- tests/app/story-session-screen.test.tsx tests/main/services/story-runtime-service.choices.test.ts
```

Expected: PASS.

## Task 4: Final Verification And Commit

**Owner:** Lead integrator.

- [x] Inspect the combined diff:
  - no `window.infinity` in new helper modules;
  - no Electron/Node imports in renderer files;
  - no preload/IPC/backend service edits unless Task 3 found a real gap;
  - choices remain optional and freeform composer remains the default escape hatch;
  - stale choices cannot submit after later turns;
  - files remain below Story audit warning thresholds.
- [x] Run focused Story UI tests:

```powershell
npm run test:story:ui
```

- [x] Run required Story gates:

```powershell
npm run typecheck
npm run lint
npm run test:story
npm run build
```

- [x] Run format, whitespace and file audit checks:

```powershell
npm exec -- prettier --check src/features/story/session/story-session-choice-lifecycle-model.ts tests/app/story-session-choice-lifecycle-model.test.ts src/features/story/session/StorySessionTranscript.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-transcript.test.tsx tests/app/story-session-screen.test.tsx 00plans/story-session-choices-lifecycle-rework.md --ignore-unknown
git diff --check
npm run audit:story-files
```

Expected: all PASS, and `npm run audit:story-files` reports only `ok` rows.

- [x] Commit implementation:

```powershell
git add src/features/story/session/story-session-choice-lifecycle-model.ts tests/app/story-session-choice-lifecycle-model.test.ts src/features/story/session/StorySessionTranscript.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-transcript.test.tsx tests/app/story-session-screen.test.tsx 00plans/story-session-choices-lifecycle-rework.md
git commit -m "Clarify Story choice lifecycle"
```

## Self-Review

- Spec coverage: This plan covers Stage E choice lifecycle, stale choices and invalid choice-generation error
  display without changing canon, memory or mechanics.
- Placeholder scan: no `TBD`, `TODO` or open-ended implementation steps remain.
- Risk: `StorySessionScreen.tsx` is at the file-size ok threshold; avoid editing it unless the error-surface
  test fails for a behavior reason rather than a test fixture issue.

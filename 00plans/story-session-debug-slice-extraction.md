# Story Session Debug Slice Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Reduce `StorySessionScreen.tsx` by extracting Story debug rendering and display sanitization into
the Story session frontend slice.

**Architecture:** Keep `StorySessionScreen.tsx` as the session orchestrator that opens/closes debug
surfaces and calls subjective proposal mutations. Move pure debug formatting/redaction helpers into
`src/features/story/session/story-debug-display.ts`, and move the debug modal JSX into
`src/features/story/session/StoryDebugDialog.tsx`. Do not change backend metadata schemas or the
private/raw rejection rules in `story-session-model.ts`.

**Tech Stack:** React, TypeScript, Vitest, React Testing Library, Electron typed bridge.

---

## Task 1: Debug Display Model

**Files:**

- Create: `src/features/story/session/story-debug-display.ts`
- Create: `tests/app/story-debug-display.test.ts`
- Modify: `src/features/story/StorySessionScreen.tsx`

- [x] Add a red test importing `formatDebugValue`, `formatDebugNumber`, and
      `readCharacterAgentDebugPsycheSignals` from the new session-slice module.
- [x] Move `formatDebugValue`, `formatDebugNumber`, `readCharacterAgentDebugPsycheSignals`, and
      debug entity-id redaction helpers from `StorySessionScreen.tsx` into the new module.
- [x] Preserve the current behavior: story entity ids with ref slugs are displayed as ref slugs,
      non-story debug ids remain visible, and sanitized psyche signals win over raw run signals.

## Task 2: Debug Dialog Component

**Files:**

- Create: `src/features/story/session/StoryDebugDialog.tsx`
- Modify: `src/features/story/StorySessionScreen.tsx`

- [x] Move `StoryDebugDialog`, `CharacterAgentPsycheSignalsDebugBlock`,
      `SubjectiveProposalsDebugBlock`, and `DebugRow` into the session-slice component file.
- [x] Keep existing labels, buttons, pending action states, and subjective proposal review callbacks.
- [x] Import the existing `StorySessionScreen.module.css` classes until the larger session CSS split.

## Verification

- [x] `npm test -- tests/app/story-debug-display.test.ts`
- [x] `npm test -- tests/app/story-session-screen.test.tsx`
- [x] `npm test -- tests/main/packaging/story-dev-workflow-scripts.test.ts`
- [x] `npm run test:story:ui`
- [x] `npm run test:story`
- [x] `npm run audit:story-files`
- [x] `npm run typecheck`
- [x] `npm run lint`
- [x] `npm run build`
- [x] `git diff --check`

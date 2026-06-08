# Story Scene Settings Contract Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Move Story scene session/preparation contracts out of the large shared `story-settings` module while
keeping existing imports compatible.

**Architecture:** Create `src/shared/story-scene-settings.ts` for scene phase, player role, preparation,
actor, references, session settings schemas and helper functions. Keep `src/shared/story-settings.ts` as the
project-parameter/settings barrel for existing callers by re-exporting the new scene settings module.

**Tech Stack:** TypeScript, Zod, Vitest, shared `@shared/*` path aliases.

---

### Task 1: Scene Settings Contract Module

**Files:**

- Create: `tests/shared/story-scene-settings.test.ts`
- Create: `src/shared/story-scene-settings.ts`
- Modify: `src/shared/story-settings.ts`
- Verify: `npm test -- tests/shared/story-scene-settings.test.ts`

- [x] Add a RED shared test importing `@shared/story-scene-settings` and asserting draft normalization,
      confirmed-scene validation and default session settings.
- [x] Run the focused test and confirm it fails because `@shared/story-scene-settings` does not exist.
- [x] Move only the scene session/preparation block from `src/shared/story-settings.ts` into
      `src/shared/story-scene-settings.ts`.
- [x] Re-export `./story-scene-settings` from `src/shared/story-settings.ts` so existing imports keep working.
- [x] Run the focused test and confirm it passes.
- [x] Add the new shared test to `scripts/story-test-suite.mjs` and packaging expectations.

### Task 2: Verification And Ownership Notes

**Files:**

- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`
- KB: remember shared scene settings ownership.

- [x] Run `npx prettier --check` for touched files.
- [x] Run `npm run test:story:shared`, `npm run typecheck`, `npm run lint`, `npm run audit:story-files`,
      `npm run test:story`, and `npm run build`.
- [x] Update optimization docs with the new `story-settings.ts` line count and ownership boundary.
- [x] Save a KB entry for the new shared scene settings module.
- [x] Commit the completed slice.

# Stage 13 - Polish, Docs, E2E Implementation Plan

## Goal

Close the first AI Interactive Story MVP loop with deterministic story-capable test doubles, focused UI polish, updated user-facing docs, and an Electron E2E smoke that exercises the full scene lifecycle.

## Context

- Rough plan: `00plans/ai-interactive-story-rough-plan.md`, Stage 13.
- Stage 7 added character agent persistence/orchestration.
- Stage 10 added manual scene completion review and durable canon promotion.
- Stage 11 added session-scoped story memory extraction.
- Stage 12 added narrative semantic retrieval and cleanup.
- Existing E2E infrastructure launches the built Electron app with isolated Postgres schema, local services, and a mock provider.

## Decisions

- Keep this as polish and smoke coverage. Do not add new product workflows such as full entity/relation proposal review.
- Use the existing `mock` provider for E2E, but make it story-aware for internal JSON-only prompts:
  - choice generation;
  - character agent intent;
  - mechanics extraction.
- Keep ordinary chat/narrator mock prose unchanged as `Mock ответ: <last user message>`.
- Seed a character entity and agent through the preload bridge in E2E after project creation, then select that agent during scene preparation. This avoids adding a pre-play codex/create-character UI flow in Stage 13.
- Do not test technical traces in production E2E; trace UI is dev-gated.
- E2E should assert lifecycle-visible behavior, not Qdrant internals or exact prompt contents.
- UI polish is limited to low-risk readiness/error clarity and labels needed for reliable smoke coverage.

## Acceptance Criteria

- Story-aware mock provider returns valid JSON for story choices, character agent intents, and mechanics extraction prompts.
- A new E2E smoke creates a story project, prepares a scene, sends a turn, generates choices separately, selects a choice, opens turn debug, completes the scene, applies completion review, and opens the codex.
- The smoke uses stable accessible selectors and avoids relying on dev-only trace controls.
- Story context button cannot silently do nothing while context state is still loading.
- Story codex exposes visible query/mutation errors instead of failing silently.
- Preparation label for NPC agents is localized in Russian.
- Wiki documents the final Stage 13 MVP boundaries: what the completed story loop supports and what remains intentionally out of scope.

## Implementation Steps

### 1. Story-Aware Mock Provider

- [x] Add failing tests in `tests/main/providers/mock-provider-adapter.test.ts` for:
  - mechanics extraction JSON response when the prompt contains `mechanics extraction pass`;
  - character agent JSON response when the prompt contains `story character agent intent request`;
  - choice generation JSON response when the prompt contains `Сгенерируй варианты следующего действия игрока`.
- [x] Update `src/main/providers/mock-provider-adapter.ts` so `buildMockResponse` detects those prompt types and returns valid deterministic JSON.
- [x] Preserve existing normal mock response behavior and existing tests.

### 2. Focused Story UI Polish

- [x] Update `src/shared/i18n/resources.ts` label `storySession.fields.npcAgents` from `NPC agents` to Russian text.
- [x] Add tests in `tests/app/story-scene-preparation-screen.test.tsx` for the localized NPC agents label.
- [x] Disable or label the story context button loading state in `src/features/story/StorySessionScreen.tsx` so it does not open a no-op dialog while context data is unavailable.
- [x] Add component coverage in `tests/app/story-session-screen.test.tsx` for the context loading/ready state.
- [x] Add a compact error banner in `src/features/story/StoryCodexDrawer.tsx` for query/mutation failures.
- [x] Add component coverage in `tests/app/story-codex-drawer.test.tsx` for a failed codex mutation or query.

### 3. Story E2E Smoke

- [x] Create `tests/e2e/ai-interactive-story-smoke.spec.ts`.
- [x] Add local helpers:
  - `completeSetup(page)`;
  - `createStoryProject(page, { chatModelId, name })`;
  - `readStoryRoute(page)`;
  - `seedCharacterAgent(page, projectId)`;
  - `seedSceneCanonEvent(page, route)`;
  - `failWithRecentJournalErrorsOnVisibleAlert(page, alertText)`.
- [x] E2E flow:
  - complete first-launch setup;
  - seed mock provider;
  - create `interactive-story` project through the wizard;
  - seed one character entity and enabled agent through `window.infinity.storyCodex` / `storyCharacterAgents`;
  - prepare the scene with location, participants, NPC agent, opening situation, possible developments, and soft length target;
  - send first player action and assert narrator prose;
  - click `Сгенерировать варианты`, assert deterministic choice label, select it, and assert second user turn;
  - open `Детали хода` and assert mechanics/choice/agent debug is visible without private leakage;
  - complete the scene, open completion review, edit/confirm the summary, and assert read-only completed state;
  - open `Кодекс истории` and assert the approved canon event is visible.
- [x] Run the new E2E smoke after `npm run build`.

### 4. Wiki And Stage Notes

- [x] Update `00wiki/ai-interactive-story.md` with:
  - Stage 13 smoke-tested lifecycle;
  - current completion review scope: scene summary, memory promotions, canon events, patch notes;
  - semantic canon note that relations are DB-first and not semantically indexed in Stage 12/13;
  - explicit note that file references are supported in preparation, while story entity/event reference picker remains future work.
- [x] Mark this plan checklist as completed as verification passes.

### 5. Verification And Commit

- [x] Run targeted tests:
  - `npm test -- tests/main/providers/mock-provider-adapter.test.ts tests/app/story-session-screen.test.tsx tests/app/story-scene-preparation-screen.test.tsx tests/app/story-codex-drawer.test.tsx -- --runInBand`
  - `npm run build`
  - `npm run test:e2e -- tests/e2e/ai-interactive-story-smoke.spec.ts`
- [x] Run required full verification:
  - `npm run typecheck`
  - `npm run lint`
  - touched-files prettier check
  - `git diff --check`
  - `npm run test`
  - `npm run build`
- [x] Request final subagent code review.
- [x] Commit as `Add story mode E2E polish`.

## Touched Files Forecast

- Create `00plans/ai-interactive-story-stage-13-polish-docs-e2e.md`.
- Create `tests/e2e/ai-interactive-story-smoke.spec.ts`.
- Modify `src/main/providers/mock-provider-adapter.ts`.
- Modify `tests/main/providers/mock-provider-adapter.test.ts`.
- Modify `src/shared/i18n/resources.ts`.
- Modify `src/features/story/StorySessionScreen.tsx`.
- Modify `src/features/story/StoryCodexDrawer.tsx`.
- Modify relevant app tests under `tests/app/`.
- Modify `00wiki/ai-interactive-story.md`.

## Risks

- E2E can be slow because the app build plus Electron launch uses real local services. Keep the smoke linear and assertions high-signal.
- Mock provider prompt detection must be narrow enough not to change normal chat/narrator tests.
- Character agent smoke should use one agent only to avoid unnecessary latency.
- Completion review should not assert future proposal types that are not implemented yet.
- Avoid adding test IDs unless accessible selectors are genuinely insufficient.

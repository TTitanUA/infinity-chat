# Domain Architecture Test Scope Foundation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Establish fast Story-domain verification and a file-size audit before the next Story feature work.

**Architecture:** Keep full-app tests as the release/cross-app gate, but add Story-specific test lanes for
daily Story development. Document the backend/frontend domain boundaries so future refactors move logic out
of service/screen megafiles in small, testable stages.

**Tech Stack:** npm scripts, Vitest, Playwright, Node ESM scripts, Electron/React/TypeScript.

---

## Task 1: Story Test Lane

**Files:**

- Create: `scripts/story-test-suite.mjs`
- Modify: `package.json`
- Test: `tests/main/packaging/story-dev-workflow-scripts.test.ts`

- [x] Add a red test proving package scripts and curated Story test suites are absent.
- [x] Add `test:story`, `test:story:serial`, `test:story:parallel`, `test:story:runtime`,
      `test:story:ui`, `test:story:shared`, and `test:story:e2e`.
- [x] Make default Story and runtime Story tests serial because split DB-heavy runtime files expose fixture
      contention under Vitest file parallelism; keep `test:story:parallel` as an explicit experiment.
- [x] Give Story domain lanes an explicit 10s per-test timeout because DB-heavy rollback/regenerate runtime
      tests can exceed Vitest's default 5s timeout in the full suite.
- [x] Verify with `npm run test:story`.

## Task 2: File Audit Lane

**Files:**

- Create: `scripts/file-audit.mjs`
- Modify: `package.json`
- Test: `tests/main/packaging/story-dev-workflow-scripts.test.ts`

- [x] Add line-count thresholds: warning 600, split-plan 1200, critical 2000.
- [x] Add `audit:files` and `audit:story-files`.
- [x] Support Story-only filtering.
- [x] Verify with `npm run audit:story-files`.

## Task 3: Domain Rules

**Files:**

- Create: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00docs/development-rules-v1.md`

- [x] Document the three-app framing: Chat, Story, future Roleplay.
- [x] Define backend rule: `src/main/services` is facade/API, domain logic belongs in domain modules.
- [x] Define frontend Story slices and shared-component ownership.
- [x] Document Story test lane usage and full-test criteria.
- [x] Document file-size thresholds and current hotspots.

## Task 4: Near-Term Refactor Backlog

Future small stages should happen in this order:

1. Split `tests/main/services/story-runtime-service.test.ts` by runtime workflow. Completed in follow-up
   stage: choices, turn-memory, context-canon, agentic, subjective extraction, subjective review,
   scene-state compatibility, and guards/errors/context-state now live in separate files.
2. Extract `StorySessionScreen` debug/review/role/composer/transcript pieces into Story session slice
   modules. The player-role, debug, review inbox, transcript, and composer slices now live in
   `src/features/story/session`; keep future session work narrow instead of rebuilding a screen monolith.
3. Move Story runtime use cases out of `src/main/services/story-runtime-service.ts` into
   `src/main/story`. Send-turn setup now lives in `story-runtime-send-turn.ts`, shared runtime setup lives in
   `story-runtime-setup.ts`, and rollback/regenerate setup now lives in `story-runtime-branching.ts`;
   choices now live in `story-runtime-choices.ts`, and shared state snapshot helpers now live in
   `story-runtime-state.ts`; subjective proposal review/apply operations now live in
   `story-runtime-subjective-proposals.ts`; narrator response now lives in
   `story-runtime-narrator-response.ts`; narrator-side subjective extraction now lives in
   `story-runtime-narrator-subjective.ts`; context-state read path now lives in
   `story-runtime-context-state.ts`; narrator diagnostics now live in
   `story-runtime-narrator-trace.ts` and `story-runtime-narrator-journal.ts`. Story scene completion review
   apply-input merging now lives in `src/main/story/story-scene-completion-review-merge.ts`; the
   `story-scenes-service.ts` facade is now 532 lines and keeps IPC parsing, validation, persistence,
   approved item construction, semantic indexing and DTO mapping. Story Codex row-to-IPC DTO mapping now lives
   in `src/main/story/story-codex-dtos.ts`; `story-codex-service.ts` is now 545 lines and keeps IPC parsing,
   project/session/message/entity validation, repository orchestration and optional semantic indexing.
4. Split `StoryProjectHub.tsx` into hub map/layout/data/action modules before adding new hub behavior. First
   frontend slice completed: pure map/canvas types, node/edge builders, layout restore/serialize/min-size
   helpers, focus viewport and default labels now live in
   `src/features/story/story-project-hub-map-model.ts`. Continue with assistant/extraction flows, relation
   tooling, or hub data/action modules before adding new hub behavior. Second frontend slice completed:
   relation tool ids, scout pass config, preconditions, allowed-scope text, runner prompt and tool-run
   truncation now live in `src/features/story/story-project-hub-relation-tools.ts`; large relation prompt
   builders and extraction orchestration remain a future split. Third frontend slice completed: relation
   scout/validation/profile prompt builders, existing-relation prompt formatting and the relation normalization
   tool name now live in `src/features/story/story-project-hub-relation-prompts.ts`; relation prompt category
   rules and audit matrices now live in `src/features/story/story-project-hub-relation-prompt-rules.ts`;
   relation extraction orchestration remains a future split. Fourth frontend slice completed: non-relation layer
   prompt builders and response parsers now live behind `story-project-hub-layer-prompts.ts` and
   `story-project-hub-layer-parsers.ts`. Fifth frontend slice completed: relation profile normalization parsing
   now lives in `story-project-hub-relation-profile-parser.ts`. Sixth frontend slice completed: readiness audit
   prompt construction and audit snapshot formatting now live in `story-project-hub-readiness-audit-prompts.ts`.
   Seventh frontend slice completed: extraction dialogs, node inspector, relation/layer sidebars, delete relation
   dialog, readiness audit dialog and relation display helpers now live behind `story-project-hub-ui.ts`.
   Eighth frontend slice completed: non-relation layer extraction
   config now lives in `story-project-hub-layer-extraction-config.ts` and owns chat/session ids, codex kind
   ids, prompt/parser wiring and layer-specific status messages. Ninth frontend slice completed:
   non-relation candidate discovery orchestration now lives in `story-project-hub-layer-candidate-runner.ts`;
   Tenth frontend slice completed: non-relation profile expansion orchestration now lives in
   `story-project-hub-layer-profile-runner.ts`. Eleventh frontend slice completed: relation candidate discovery
   orchestration now lives in `story-project-hub-relation-candidate-runner.ts`; `StoryProjectHub.tsx` is now
   3230 lines. Twelfth frontend slice completed: relation profile expansion orchestration now lives in
   `story-project-hub-relation-profile-runner.ts`; `StoryProjectHub.tsx` is now 3163 lines. Thirteenth frontend
   slice completed: non-relation selected profile persistence now lives in
   `story-project-hub-layer-profile-persistence.ts`; `StoryProjectHub.tsx` is now 3134 lines. Fourteenth
   frontend slice completed: relation selected profile persistence now lives in
   `story-project-hub-relation-profile-persistence.ts`; `StoryProjectHub.tsx` is now 3127 lines. Fifteenth
   frontend slice completed: extraction selection updates now live in `story-project-hub-selection-model.ts`;
   `StoryProjectHub.tsx` is now 3032 lines. Sixteenth frontend slice completed: selected candidate/profile
   derivation now also lives in `story-project-hub-selection-model.ts`; `StoryProjectHub.tsx` is now 3012
   lines. Seventeenth frontend slice completed: selection gate results and pure extraction pipeline state
   factories now also live in `story-project-hub-selection-model.ts`; `StoryProjectHub.tsx` is now 2921
   lines. Eighteenth frontend slice completed: extraction dialog suite rendering now lives in
   `story-project-hub-extraction-dialogs.tsx` and dialog copy lives in
   `story-project-hub-extraction-dialog-model.ts`; `StoryProjectHub.tsx` is now 2890 lines. Continue by
   extracting more hub action/data helpers. Nineteenth frontend slice completed: reusable extraction selection
   updater construction now lives in `story-project-hub-selection-model.ts`; `StoryProjectHub.tsx` remains 2890
   lines, with repeated selection callback bodies removed. Twentieth frontend slice completed: extraction close
   handler construction now lives in `story-project-hub-extraction-actions.ts`; `StoryProjectHub.tsx` is now
   2879 lines. Twenty-first frontend slice completed: create-selected profile gate resolution now also lives in
   `story-project-hub-extraction-actions.ts`; `StoryProjectHub.tsx` is now 2870 lines. Twenty-second frontend
   slice completed: continue-flow candidate gate resolution now also lives in
   `story-project-hub-extraction-actions.ts`; `StoryProjectHub.tsx` is now 2857 lines. Twenty-third frontend
   slice completed: expansion-start busy/pipeline wiring now also lives in
   `story-project-hub-extraction-actions.ts`; `StoryProjectHub.tsx` is now 2846 lines. Twenty-fourth frontend
   slice completed: expansion progress pipeline wiring now also lives in
   `story-project-hub-extraction-actions.ts`; `StoryProjectHub.tsx` is now 2816 lines. Twenty-fifth frontend
   slice completed: expansion result/failure pipeline wiring now also lives in
   `story-project-hub-extraction-actions.ts`; `StoryProjectHub.tsx` is now 2805 lines. Twenty-sixth frontend
   slice completed: extraction finding callback wiring now also lives in
   `story-project-hub-extraction-actions.ts`; `StoryProjectHub.tsx` remains 2805 lines. Twenty-seventh
   frontend slice completed: candidate result/failure action-status and pipeline wiring now also lives in
   `story-project-hub-extraction-actions.ts`; `StoryProjectHub.tsx` is now 2777 lines. Twenty-eighth frontend
   slice completed: selected-profile persistence start gating and busy-start wiring now also lives in
   `story-project-hub-extraction-actions.ts`; `StoryProjectHub.tsx` is now 2765 lines. Twenty-ninth frontend
   slice completed: selected-profile persistence success/failure status and pipeline wiring now also lives in
   `story-project-hub-extraction-actions.ts`; `StoryProjectHub.tsx` is now 2772 lines. Thirtieth frontend
   slice completed: persistence-created entity/relation map-load-state prepends now live in
   `story-project-hub-map-state.ts`; `StoryProjectHub.tsx` is now 2746 lines. Thirty-first frontend slice
   completed: manual entity/session map prepends and relation removal now also live in
   `story-project-hub-map-state.ts`; `StoryProjectHub.tsx` is now 2735 lines. Thirty-second frontend slice
   completed: non-relation candidate-discovery draft guard and busy/finding start wiring now also lives in
   `story-project-hub-extraction-actions.ts`; `StoryProjectHub.tsx` is now 2731 lines. Thirty-third frontend
   slice completed: continue-flow selected-candidate expansion-start gating now also lives in
   `story-project-hub-extraction-actions.ts`; `StoryProjectHub.tsx` is now 2688 lines. Thirty-fourth frontend
   slice completed: non-relation layer profile-expansion action orchestration now lives in
   `story-project-hub-layer-profile-expansion-actions.ts`; `StoryProjectHub.tsx` is now 2558 lines.
   Thirty-fifth frontend slice completed: relation profile-expansion action orchestration now lives in
   `story-project-hub-relation-profile-expansion-actions.ts`; `StoryProjectHub.tsx` is now 2533 lines.
   Thirty-sixth frontend slice completed: non-relation layer candidate-discovery action orchestration now lives
   in `story-project-hub-layer-candidate-extraction-actions.ts`; `StoryProjectHub.tsx` is now 2420 lines.
   Thirty-seventh frontend slice completed: non-relation selected-profile persistence action orchestration now
   lives in `story-project-hub-layer-profile-persistence-actions.ts`; `StoryProjectHub.tsx` is now 2359 lines.
   Thirty-eighth frontend slice completed: relation selected-profile persistence action orchestration now lives
   in `story-project-hub-relation-profile-persistence-actions.ts`; `StoryProjectHub.tsx` is now 2346 lines.
   Thirty-ninth frontend slice completed: relation candidate-discovery action orchestration now lives in
   `story-project-hub-relation-candidate-extraction-actions.ts`; `StoryProjectHub.tsx` is now 2269 lines.
   Fortieth frontend slice completed: readiness audit action orchestration now lives in
   `story-project-hub-readiness-audit-actions.ts`; `StoryProjectHub.tsx` is now 2170 lines.
   Forty-first frontend slice completed: shared Story Hub assistant action helpers now live in
   `story-project-hub-assistant-actions.ts`; `StoryProjectHub.tsx` is now 2021 lines.
   Forty-second frontend slice completed: relation deletion action helpers now live in
   `story-project-hub-relation-delete-actions.ts`; `StoryProjectHub.tsx` is now 2012 lines.
   Forty-third frontend slice completed: Story Hub static template/layer content now lives in
   `story-project-hub-content.ts`; `StoryProjectHub.tsx` is now 1944 lines and below the critical threshold.
   Forty-fourth test split completed: pure Story scene preparation model tests now live in
   `tests/app/story-scene-preparation-model.test.ts`; `tests/app/story-scene-preparation-screen.test.tsx` is
   now 1979 lines and below the critical threshold.
   Forty-fifth test split completed: Story scene assistant prompt/tool/proposal tests now live in
   `tests/app/story-scene-preparation-assistant-tools.test.ts`; `tests/app/story-scene-preparation-screen.test.tsx`
   is now 1407 lines.
   Forty-sixth test split completed: shared Story scene preparation UI fixtures, bridge mock, render helpers
   and async helpers now live in `tests/app/story-scene-preparation-test-utils.tsx`;
   `tests/app/story-scene-preparation-screen.test.tsx` is now 1098 lines and in the warning range.
   Forty-seventh test split completed: shared Story session screen data fixtures, subjective proposal fixtures,
   trace/context fixtures and `renderStory` now live in `tests/app/story-session-screen-test-utils.tsx`;
   `tests/app/story-session-screen.test.tsx` is now 1187 lines and in the warning range.
   Forty-eighth test split completed: Story scenes service repository mocks, message/memory/session row
   factories and completion review fixtures now live in
   `tests/main/services/story-scenes-service-test-utils.ts`; `tests/main/services/story-scenes-service.test.ts`
   is now 832 lines and in the warning range.
   Forty-ninth frontend split completed: Story Character pure form/profile/proposal/relation model helpers were
   first extracted into `src/features/story/story-character-screen-model.ts` with focused coverage in
   `tests/app/story-character-screen-model.test.ts`; this boundary was refined again by the one hundredth
   frontend split below.
   Fiftieth frontend split completed: Story Scene pure form/assistant-profile/reference/phase helpers now live
   in `src/features/story/story-scene-screen-model.ts` with focused coverage in
   `tests/app/story-scene-screen-model.test.ts`; `src/features/story/StorySceneScreen.tsx` is now 1310 lines
   and remains a split-plan candidate for future UI/action slices.
   Fifty-first frontend split completed: Story Location pure form/profile/proposal/attribute helpers now live
   in `src/features/story/story-location-screen-model.ts` with focused coverage in
   `tests/app/story-location-screen-model.test.ts`; `src/features/story/StoryLocationScreen.tsx` is now 814
   lines and in the warning range.
   Fifty-second frontend split completed: Story Group pure form/profile/proposal/attribute helpers now live in
   `src/features/story/story-group-screen-model.ts` with focused coverage in
   `tests/app/story-group-screen-model.test.ts`; `src/features/story/StoryGroupScreen.tsx` is now 773 lines
   and in the warning range.
   Fifty-third frontend split completed: Story Draft Assistant pure prompt/runtime/message helpers now live in
   `src/features/story/story-draft-assistant-drawer-model.ts` with focused coverage in
   `tests/app/story-draft-assistant-drawer-model.test.ts`; `src/features/story/StoryDraftAssistantDrawer.tsx`
   is now 1060 lines and in the warning range.
   Fifty-fourth frontend split completed: Story Scene presentational UI now lives in
   `src/features/story/story-scene-screen-ui.tsx` with focused coverage in
   `tests/app/story-scene-screen-ui.test.tsx`; `src/features/story/StorySceneScreen.tsx` is now 965 lines and
   in the warning range.
   Fifty-fifth frontend split completed: Story Hub extracted UI CSS now lives beside its components:
   extraction dialog styles in `story-project-hub-extraction-dialogs.module.css` and node inspector,
   layer/relation sidebar, delete relation dialog and readiness audit styles in
   `story-project-hub-sidebars.module.css`; `src/features/story/StoryProjectHub.module.css` is now 970 lines
   and in the warning range.
   Fifty-sixth frontend split completed: Story Hub manual entity/scene creation action orchestration now lives
   in `story-project-hub-manual-create-actions.ts` with focused coverage in
   `tests/app/story-project-hub-manual-create-actions.test.ts`; `src/features/story/StoryProjectHub.tsx` is
   now 1886 lines.
   Fifty-seventh frontend split completed: Story Hub template selection screen now lives in
   `story-project-hub-template-screen.tsx` with local CSS in
   `story-project-hub-template-screen.module.css` and focused coverage in
   `tests/app/story-project-hub-template-screen.test.tsx`; `src/features/story/StoryProjectHub.tsx` is now
   1806 lines and `src/features/story/StoryProjectHub.module.css` is now 829 lines.
   Fifty-eighth frontend split completed: Story Hub React Flow renderers now live in
   public `story-project-hub-flow-renderers.ts`, component-only
   `story-project-hub-flow-renderer-components.tsx`, and helper
   `story-project-hub-flow-renderer-classes.ts` with focused coverage in
   `tests/app/story-project-hub-flow-renderers.test.tsx`; `src/features/story/StoryProjectHub.tsx` is now
   1632 lines.
   Fifty-ninth frontend split completed: Story Hub canvas shell now lives in
   `story-project-hub-canvas.tsx` with focused coverage in
   `tests/app/story-project-hub-canvas.test.tsx`; `src/features/story/StoryProjectHub.tsx` is now 1412
   lines.
   Sixtieth frontend split completed: Story Hub overlay composition now lives in
   `story-project-hub-overlays.tsx` with focused coverage in
   `tests/app/story-project-hub-overlays.test.tsx`; `src/features/story/StoryProjectHub.tsx` is now 1380
   lines.
   Sixty-first frontend split completed: Story Hub extraction dialog binding construction now lives in
   `story-project-hub-extraction-dialog-bindings.ts` with focused coverage in
   `tests/app/story-project-hub-extraction-dialog-bindings.test.ts`; `src/features/story/StoryProjectHub.tsx`
   is now 1370 lines.
   Sixty-second frontend split completed: Story Hub extraction selection handler-pair construction now lives in
   `story-project-hub-selection-model.ts` with focused coverage in
   `tests/app/story-project-hub-selection-model.test.ts`; `src/features/story/StoryProjectHub.tsx` is now
   1316 lines.
   Sixty-third frontend split completed: Story Hub extraction dialog binding construction now composes
   selection handler pairs internally through `story-project-hub-extraction-dialog-bindings.ts`, keeping
   per-scope selection constants out of `StoryProjectHub.tsx`; `src/features/story/StoryProjectHub.tsx` is now
   1285 lines.
   Sixty-fourth frontend split completed: Story Hub non-relation extraction handler orchestration now lives in
   `story-project-hub-layer-extraction-handlers.ts` with focused coverage in
   `tests/app/story-project-hub-layer-extraction-handlers.test.ts`; `src/features/story/StoryProjectHub.tsx`
   is now 909 lines and below the split-plan threshold.
   Sixty-fifth frontend split completed: Story Hub React Flow layout model now lives in
   `story-project-hub-flow-layout-model.ts` with focused coverage in
   `tests/app/story-project-hub-flow-layout-model.test.ts`; `src/features/story/story-project-hub-map-model.ts`
   is now 570 lines and below the warning threshold. One hundred first frontend split completed: Story Hub flow
   layer focus viewport, group-node size fallback and canvas-number rounding helpers now live in
   `src/features/story/story-project-hub-flow-viewport-model.ts`, while
   `src/features/story/story-project-hub-flow-layout-model.ts` remains the compatibility entrypoint and is now
   596 lines, below the warning threshold. One hundred second frontend split completed: Story relation prompt
   entity directory formatting and compact relation matrix participant rows now live in
   `src/features/story/story-relation-prompt-formatters.ts`; `src/features/story/story-relation-ai-tools.ts`
   keeps compatibility re-exports and is now 562 lines, below the warning threshold, while focusing on relation
   candidate parsing/resolution. One hundred fourth frontend split completed: Story Hub relation prompt category
   rules and audit matrix formatting now live in `src/features/story/story-project-hub-relation-prompt-rules.ts`
   with focused coverage in `tests/app/story-project-hub-relation-prompt-rules.test.ts`;
   `src/features/story/story-project-hub-relation-prompts.ts` is now 456 lines and keeps public prompt builder
   entrypoints, examples, scout result formatting and existing-relation formatting. One hundred fifth frontend
   split completed: Story Hub route/sidebar opening action helpers now live in
   `src/features/story/story-project-hub-navigation-actions.ts` with focused coverage in
   `tests/app/story-project-hub-navigation-actions.test.ts`; `src/features/story/StoryProjectHub.tsx` is now
   872 lines and keeps React state, `window.infinity` orchestration, extraction flows, map loading/layout,
   relation deletion and render composition. One hundred sixth frontend split completed: Story Hub derived
   state now lives in `src/features/story/story-project-hub-derived-state.ts` with focused coverage in
   `tests/app/story-project-hub-derived-state.test.ts`; `src/features/story/StoryProjectHub.tsx` is now 836
   lines and keeps React state/effects, refs, `window.infinity` orchestration, extraction flows, layout
   persistence scheduling, relation deletion actions and render composition. One hundred seventh frontend split
   completed: Story Hub relation extraction handler construction now lives in
   `src/features/story/story-project-hub-relation-extraction-handlers.ts` with focused coverage in
   `tests/app/story-project-hub-relation-extraction-handlers.test.ts`; `src/features/story/StoryProjectHub.tsx`
   is now 772 lines and keeps React state ownership, `window.infinity` wrappers, current map snapshots, project
   id, story setup draft, overlay binding and render composition. One hundred eighth frontend split completed:
   Story Hub non-relation extraction handler-set construction now lives in
   `src/features/story/story-project-hub-layer-extraction-handler-set.ts` with focused coverage in
   `tests/app/story-project-hub-layer-extraction-handler-set.test.ts`; `src/features/story/StoryProjectHub.tsx`
   is now 703 lines and keeps React state ownership, `window.infinity` wrappers, current map snapshots, project
   id, story setup draft, overlay binding and render composition. One hundred ninth frontend split completed:
   Story Hub extraction dialog handler-set binding construction now lives in
   `src/features/story/story-project-hub-extraction-dialog-bindings.ts` with focused coverage in
   `tests/app/story-project-hub-extraction-dialog-bindings.test.ts`; `src/features/story/StoryProjectHub.tsx`
   is now 671 lines and keeps React state ownership, busy flags, pipeline setters, handler-set construction,
   overlay composition, render composition and window-backed orchestration. One hundred tenth frontend split
   completed: Story Hub canvas interaction handler construction now lives in
   `src/features/story/story-project-hub-canvas-interactions.ts` with focused coverage in
   `tests/app/story-project-hub-canvas-interactions.test.ts`; `src/features/story/StoryProjectHub.tsx` is now
   640 lines and keeps React refs/state/effects, map loading, IPC-backed canvas layout save scheduling and
   render composition. One hundred eleventh frontend split completed: Story Hub screen action handler
   construction now lives in `src/features/story/story-project-hub-screen-action-handlers.ts` with focused
   coverage in `tests/app/story-project-hub-screen-action-handlers.test.ts`;
   `src/features/story/StoryProjectHub.tsx` is now 580 lines and below the warning threshold while keeping React
   state/effects/refs, current snapshots, `window.infinity` wrappers, route actions, extraction handler-set
   construction, render composition and overlay wiring. One hundred twelfth frontend split completed: Story Hub
   canvas CSS now lives in `src/features/story/story-project-hub-canvas.module.css`, Story Hub React Flow
   renderer CSS now lives in `src/features/story/story-project-hub-flow-renderers.module.css`, and
   `src/features/story/StoryProjectHub.module.css` is now a wrapper-only `canvasHub` stylesheet below the
   warning threshold. One hundred third backend
   split completed: Story Codex row-to-IPC DTO mapping
   now lives in `src/main/story/story-codex-dtos.ts` with focused coverage in
   `tests/main/story/story-codex-dtos.test.ts`; `src/main/services/story-codex-service.ts` is now 545 lines
   and keeps IPC parsing, project/session/message/entity validation, repository orchestration and optional
   semantic indexing.
   Sixty-sixth shared split completed: Story scene session/preparation contracts now live in
   `src/shared/story-scene-settings.ts` with focused coverage in
   `tests/shared/story-scene-settings.test.ts`; `src/shared/story-settings.ts` is now 935 lines and focuses on
   project parameters, canvas layout and project settings while keeping scene contracts as compatibility
   re-exports.
   Sixty-seventh frontend split completed: Story Codex Drawer pure model helpers now live in
   `src/features/story/story-codex-drawer-model.ts` with focused coverage in
   `tests/app/story-codex-drawer-model.test.ts`; `src/features/story/StoryCodexDrawer.tsx` is now 964 lines
   and keeps React state, query/mutation binding, modals, lists and JSX.
   Sixty-eighth frontend split completed: Story Character Assistant pure kind/session/prompt/message helpers now
   live in `src/features/story/story-character-assistant-drawer-model.ts` with focused coverage in
   `tests/app/story-character-assistant-drawer-model.test.ts`; `src/features/story/StoryCharacterAssistantDrawer.tsx`
   is now 667 lines and keeps UI state, model settings, stream handling, message rendering and window-backed
   assistant orchestration.
   Sixty-ninth frontend split completed: Story Draft Assistant quick-action metadata and button grid now live in
   `src/features/story/StoryDraftAssistantQuickActions.tsx` with focused coverage in
   `tests/app/story-draft-assistant-quick-actions.test.tsx`; `src/features/story/StoryDraftAssistantDrawer.tsx`
   is now 986 lines and keeps the quick-action pipeline handler, model settings, stream handling and
   window-backed assistant orchestration.
   Seventieth backend split completed: Story character profile field seed definitions now live in
   `src/main/story/story-profile-field-seeds-character.ts` with focused coverage in
   `tests/main/story/story-profile-field-seeds-character.test.ts`; `src/main/story/story-profile-field-seeds.ts`
   is now 811 lines, keeps compatibility re-exports for character factories and still owns location, faction,
   canon and storyline seed definitions.
   Seventy-first backend split completed: Story location profile field seed definitions now live in
   `src/main/story/story-profile-field-seeds-location.ts` with focused coverage in
   `tests/main/story/story-profile-field-seeds-location.test.ts`; `src/main/story/story-profile-field-seeds.ts`
   is now 564 lines, below the warning threshold, and keeps compatibility re-exports while still owning
   faction, canon and storyline seed definitions.
   Seventy-second backend split completed: Story faction/group profile field seed definitions now live in
   `src/main/story/story-profile-field-seeds-faction.ts` with focused coverage in
   `tests/main/story/story-profile-field-seeds-faction.test.ts`; `src/main/story/story-profile-field-seeds.ts`
   is now 386 lines and only owns canon and storyline seed definitions behind compatibility re-exports.
   Seventy-third backend split completed: Story canon profile field seed definitions now live in
   `src/main/story/story-profile-field-seeds-canon.ts` with focused coverage in
   `tests/main/story/story-profile-field-seeds-canon.test.ts`; `src/main/story/story-profile-field-seeds.ts`
   is now 225 lines and only owns storyline seed definitions behind compatibility re-exports.
   Seventy-fourth backend split completed: Story storyline profile field seed definitions now live in
   `src/main/story/story-profile-field-seeds-storyline.ts` with focused coverage in
   `tests/main/story/story-profile-field-seeds-storyline.test.ts`; `src/main/story/story-profile-field-seeds.ts`
   is now 21 lines and is a compatibility barrel for kind-specific seed modules.
   Seventy-fifth frontend split completed: Story Storyline pure form/profile/attribute helpers now live in
   `src/features/story/story-storyline-screen-model.ts` with focused coverage in
   `tests/app/story-storyline-screen-model.test.ts`; `src/features/story/StoryStorylineScreen.tsx` is now 555
   lines and below the warning threshold.
   Seventy-sixth frontend split completed: Story Character presentational UI now lives in
   `src/features/story/story-character-screen-ui.tsx` with focused coverage in
   `tests/app/story-character-screen-ui.test.tsx`; `src/features/story/StoryCharacterScreen.tsx` is now 751
   lines and keeps loading, React state, assistant overlay wiring, IPC-backed save/delete actions and form
   orchestration.
   Seventy-seventh frontend split completed: Story Draft Assistant message-list presentation now lives in
   `src/features/story/story-draft-assistant-drawer-ui.tsx` with focused coverage in
   `tests/app/story-draft-assistant-drawer-ui.test.tsx`; `src/features/story/StoryDraftAssistantDrawer.tsx` is
   now 925 lines and keeps UI state, model settings, stream handling, message sorting and window-backed
   assistant orchestration.
   Seventy-eighth frontend split completed: Story Scene screen content now lives in
   `src/features/story/story-scene-screen-content.tsx` with focused coverage in
   `tests/app/story-scene-screen-content.test.tsx`; `src/features/story/StorySceneScreen.tsx` was 689 lines
   after that slice and kept loading, React state, assistant overlay wiring, proposal application and
   IPC-backed save/start/delete actions until the later header/action helper split.
   Seventy-ninth frontend split completed: Story Codex Drawer draft dialog presentation now lives in
   `src/features/story/story-codex-drawer-dialogs.tsx` with focused coverage in
   `tests/app/story-codex-drawer-dialogs.test.tsx`; `src/features/story/StoryCodexDrawer.tsx` is now 583 lines,
   below the warning threshold, and keeps React Query loading/mutations, draft state, list rendering and cache
   invalidation.
   Eightieth frontend split completed: Story Parameters screen pure option/display model now lives in
   `story-parameters-screen-model.ts` with focused coverage in
   `tests/app/story-parameters-screen-model.test.ts`; `src/features/story/StoryParametersScreen.tsx` was 655
   lines after that slice and kept project loading, React state, assistant overlay lifecycle, proposal
   accept/reject state transitions, save orchestration and JSX until the later UI split.
   Eighty-first shared split completed: Story parameter contracts now live in
   `src/shared/story-parameters-settings.ts` with focused coverage in
   `tests/shared/story-parameters-settings.test.ts`; `src/shared/story-settings.ts` is now 132 lines and keeps
   compatibility re-exports plus project setup, mechanics and canvas layout schemas. One hundred thirteenth
   shared split completed: Story parameter vocabulary values, value types, metadata and NSFW genre list now
   live in `src/shared/story-parameters-vocabulary.ts`, while
   `src/shared/story-parameters-settings.ts` stays as the schema/default/legacy-normalization entrypoint and
   re-exports vocabulary contracts for compatibility. One hundred fourteenth test split completed: Story Hub
   extraction candidate discovery lifecycle coverage now lives in
   `tests/app/story-project-hub-extraction-candidate-discovery-actions.test.ts`; the original
   `tests/app/story-project-hub-extraction-actions.test.ts` is now 503 lines and keeps close, selection gate,
   profile persistence, candidate expansion, progress and profile expansion result coverage below the warning
   threshold. One hundred fifteenth frontend split completed: shared Story profile proposal CSS now lives in
   `src/features/story/story-profile-proposal.module.css`; `src/features/story/StoryCharacterScreen.module.css`
   is now 482 lines and keeps shared screen shell, header/actions, form, sidebar, checklist and agent-control
   styles below the warning threshold. One hundred sixteenth test split completed: Story session subjective
   proposal debug parser coverage now lives in
   `tests/app/story-session-subjective-proposals-model.test.ts`; `tests/app/story-session-model.test.ts` is now
   401 lines and keeps the remaining session state, completion review, choices, mechanics, character-agent,
   agentic and length-signal model coverage.
   Eighty-second frontend split completed: Story Draft Assistant window-backed runtime orchestration now lives
   in `src/features/story/story-draft-assistant-runtime.ts` with focused coverage in
   `tests/app/story-draft-assistant-runtime.test.ts`; `src/features/story/StoryDraftAssistantDrawer.tsx` is now
   620 lines and keeps React UI state, model settings handlers, stream handling, sorted-message derivation and
   user event handlers.
   Eighty-third frontend split completed: Story assistant pure model-settings patch derivation now lives in
   `src/features/story/story-assistant-model-settings.ts` with focused coverage in
   `tests/app/story-assistant-model-settings.test.ts`; `src/features/story/StoryDraftAssistantDrawer.tsx` is now
   598 lines and below the warning threshold while keeping optimistic settings persistence, model loading,
   runtime-error text, stream handling and user event handlers.
   Eighty-fourth frontend split completed: Story Location presentational UI now lives in
   `src/features/story/story-location-screen-ui.tsx` with focused coverage in
   `tests/app/story-location-screen-ui.test.tsx`; `src/features/story/StoryLocationScreen.tsx` is now 497 lines
   and below the warning threshold while keeping loading, React state, assistant overlay wiring, proposal
   application and IPC-backed save/delete actions.
   Eighty-fifth frontend split completed: Story Group presentational UI now lives in
   `src/features/story/story-group-screen-ui.tsx` with focused coverage in
   `tests/app/story-group-screen-ui.test.tsx`; `src/features/story/StoryGroupScreen.tsx` is now 462 lines and
   below the warning threshold while keeping loading, React state, assistant overlay wiring, proposal
   application and IPC-backed save/delete actions.
   Eighty-sixth frontend split completed: Story Profile Fields pure kind/options/key/sort/display model helpers
   now live in `src/features/story/story-profile-fields-screen-model.ts` with focused coverage in
   `tests/app/story-profile-fields-screen-model.test.ts`; `src/features/story/StoryProfileFieldsScreen.tsx` is
   now 564 lines and below the warning threshold while keeping loading, React state, IPC-backed create/update
   actions, form handlers and JSX.
   Eighty-seventh frontend split completed: Story Character loaded screen content now lives in
   `src/features/story/story-character-screen-ui.tsx` as `StoryCharacterScreenContent` with callback-focused
   coverage in `tests/app/story-character-screen-ui.test.tsx`; `src/features/story/StoryCharacterScreen.tsx`
   is now 564 lines and below the warning threshold while keeping loading, React state, assistant overlay
   wiring, IPC-backed save/delete actions, proposal application and relation-row derivation.
   Eighty-eighth frontend split completed: Story Relation pure form/attribute/ref/error model helpers now live
   in `src/features/story/story-relation-screen-model.ts` with focused coverage in
   `tests/app/story-relation-screen-model.test.ts`; `src/features/story/StoryRelationScreen.tsx` is now 544
   lines and below the warning threshold while keeping loading, React state, IPC-backed save/delete actions
   and JSX.
   Eighty-ninth frontend split completed: Story Relation loaded screen content and delete dialog now live in
   `src/features/story/story-relation-screen-ui.tsx` with focused coverage in
   `tests/app/story-relation-screen-ui.test.tsx`; `src/features/story/StoryRelationScreen.tsx` is now 327
   lines and below the warning threshold while keeping loading, React state, validation, IPC-backed
   save/delete/archive actions, status behavior and route callbacks.
   Ninetieth frontend split completed: Story Scene Assistant pure session/message helpers now live in
   `src/features/story/story-scene-assistant-drawer-model.ts` with focused coverage in
   `tests/app/story-scene-assistant-drawer-model.test.ts`; `src/features/story/StorySceneAssistantDrawer.tsx`
   is now 632 lines and remains in the warning range while keeping React UI state, settings persistence,
   stream handling, scene proposal callback wiring and window-backed assistant orchestration.
   Ninety-first frontend split completed: Story Scene Assistant message-list presentation now lives in
   `src/features/story/story-scene-assistant-drawer-ui.tsx` with focused coverage in
   `tests/app/story-scene-assistant-drawer-ui.test.tsx`; `src/features/story/StorySceneAssistantDrawer.tsx`
   is now 569 lines and below the warning threshold while keeping header actions, composer state, settings
   dialog, settings persistence, stream handling, scene proposal callback wiring and window-backed assistant
   orchestration.
   Ninety-second frontend split completed: Story Scene Assistant drawer shell/header/composer presentation now
   lives in `src/features/story/story-scene-assistant-drawer-ui.tsx` as `StorySceneAssistantDrawerView`;
   `src/features/story/StorySceneAssistantDrawer.tsx` is now 513 lines and keeps settings dialog lifecycle,
   settings persistence, provider/model loading, stream handling, send/regenerate/clear actions, scene
   proposal callback wiring and all `window.infinity` orchestration.
   Ninety-third frontend split completed: Story Character Assistant message-list presentation now lives in
   `src/features/story/story-character-assistant-drawer-ui.tsx` with focused coverage in
   `tests/app/story-character-assistant-drawer-ui.test.tsx`; `src/features/story/StoryCharacterAssistantDrawer.tsx`
   is now 601 lines and keeps React state, model settings, provider/model loading, stream handling,
   send/regenerate/clear orchestration and all `window.infinity` calls.
   Ninety-fourth frontend split completed: Story Character Assistant drawer shell/header/composer presentation
   now lives in `src/features/story/story-character-assistant-drawer-ui.tsx` as
   `StoryCharacterAssistantDrawerView`; `src/features/story/StoryCharacterAssistantDrawer.tsx` is now 548
   lines and below the warning threshold while keeping settings dialog lifecycle, settings persistence,
   provider/model loading, stream handling, send/regenerate/clear actions, profile proposal callback wiring and
   all `window.infinity` orchestration.
   Ninety-fifth frontend split completed: Story Parameters Assistant pure session/prompt/message/settings
   helpers now live in `src/features/story/story-parameters-assistant-drawer-model.ts` with focused coverage in
   `tests/app/story-parameters-assistant-drawer-model.test.ts`; `src/features/story/StoryParametersAssistantDrawer.tsx`
   is now 512 lines and below the warning threshold while keeping React state, settings dialog lifecycle,
   stream handling, message rendering, proposal callback wiring and all `window.infinity` orchestration.
   Ninety-sixth frontend split completed: Story Parameters Assistant drawer shell/composer/message-list
   presentation now lives in `src/features/story/story-parameters-assistant-drawer-ui.tsx` with focused coverage
   in `tests/app/story-parameters-assistant-drawer-ui.test.tsx`;
   `src/features/story/StoryParametersAssistantDrawer.tsx` is now 430 lines and keeps React state, settings
   dialog lifecycle, provider/model loading, settings persistence, stream handling, send action, proposal
   callback wiring and all `window.infinity` orchestration.
   Ninety-seventh frontend split completed: Story Parameters screen window-free presentation now lives in
   `src/features/story/story-parameters-screen-ui.tsx` with focused coverage in
   `tests/app/story-parameters-screen-ui.test.tsx`; `src/features/story/StoryParametersScreen.tsx` is now 322
   lines and keeps project loading, React state/effects, assistant overlay lifecycle, proposal accept/reject
   transitions, IPC-backed save orchestration and assistant drawer wiring.
   Ninety-eighth frontend split completed: Story Scene screen header presentation now lives in
   `src/features/story/story-scene-screen-ui.tsx`, selected-character-agent enabling now lives in
   `src/features/story/story-scene-screen-actions.ts`, and pure validation-error clearing lives in
   `src/features/story/story-scene-screen-model.ts` with focused coverage in
   `tests/app/story-scene-screen-ui.test.tsx`, `tests/app/story-scene-screen-actions.test.ts` and
   `tests/app/story-scene-screen-model.test.ts`; `src/features/story/StorySceneScreen.tsx` is now 597 lines
   and keeps loading, React state/effects, assistant overlay lifecycle, proposal transitions, IPC-backed
   save/start/delete orchestration and assistant drawer wiring.
   Ninety-ninth frontend split completed: Story Session screen header/action presentation now lives in
   `src/features/story/session/StorySessionHeader.tsx`, screen view/dialog composition now lives in
   `src/features/story/session/StorySessionScreenView.tsx` and
   `src/features/story/session/StorySessionDialogs.tsx`, and screen error fallback normalization now lives in
   `src/features/story/session/story-session-screen-errors.ts` with focused coverage in
   `tests/app/story-session-header.test.tsx`, `tests/app/story-session-screen-view.test.tsx` and
   `tests/app/story-session-screen-errors.test.ts`; `src/features/story/StorySessionScreen.tsx` is now 598
   lines and keeps React Query loading/mutations, stream/cache updates, dialog state, role draft state,
   completion review orchestration, subjective proposal review orchestration and all `window.infinity`
   bindings.
   One hundredth frontend split completed: Story Character profile/form/save helpers now live in
   `src/features/story/story-character-profile-model.ts`, assistant patch proposal creation/application helpers
   now live in `src/features/story/story-character-profile-proposal-model.ts`, shared field-key/importance/
   age-token primitives now live in `src/features/story/story-character-profile-primitives.ts`, and
   `src/features/story/story-character-screen-model.ts` is now a 127-line compatibility barrel plus relation
   rows, entity lookup/upsert, assistant chat key and error fallback helpers. Focused coverage lives in
   `tests/app/story-character-profile-model.test.ts` and the existing
   `tests/app/story-character-screen-model.test.ts`.
   One hundred seventeenth documentation split completed: oversized Story rough/rework plan detail now lives in
   `00plans/ai-interactive-story-rework-defects.md`,
   `00plans/ai-interactive-story-rework-completed-slices.md`,
   `00plans/ai-interactive-story-rough-architecture.md` and
   `00plans/ai-interactive-story-rough-stages-and-risks.md`; the short index plans stay below the warning
   threshold and `npm run audit:story-files` now reports no Story warning, split-plan or critical files.

Each stage should run `npm run test:story`, `npm run typecheck`, `npm run lint`, and `npm run build`.
Use `npm run test:story:ui` or `npm run test:story:shared` as extra narrowed lanes when a stage does not
touch backend runtime code; do not replace the final Story gate with the parallel experiment.

## Verification

- [x] `npm test -- tests/main/packaging/story-dev-workflow-scripts.test.ts`
- [x] `npm run test:story`
- [x] `npm run audit:story-files`
- [x] `npm run typecheck`
- [x] `npm run lint`
- [x] `npm run build`
- [x] `git diff --check`

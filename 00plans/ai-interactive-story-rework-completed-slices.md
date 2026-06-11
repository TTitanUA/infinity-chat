# AI Interactive Story Rework Completed Repair Slices

Source index: `00plans/ai-interactive-story-rework-plan.md`.

## Completed Repair Slices

### 2026-05-26 - Stage B/B2 First Slice

Scope:

- Removed the Story wizard settings step from project creation.
- Story creation no longer sends premise, tone, player role, template, memory, or files from the wizard.
- Story creation no longer creates a default scene/session.
- Story creation now opens `/projects/:projectId`.
- Added draft-first Story project setup state and `storySetup` DTO.
- Added an initial Story Hub template gate with persisted `Slice of life` selection.
- After template selection, Story Hub initially unlocked only the draft workspace placeholder.
- Updated the Story E2E smoke flow to enter through template selection, then seed a test-only configured project and explicit scene for the existing runtime smoke path.
- Generic Chat project hub behavior remains unchanged.

Verification:

- `npm run typecheck`
- `npm run lint`
- `npm run build`
- `npm test -- tests/shared/ipc-contracts.test.ts tests/app/new-project-screen.test.tsx tests/app/project-screen.test.tsx tests/main/services/backend-services.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/story-runtime-service.test.ts`
- `npx playwright test -c playwright.config.ts tests/e2e/ai-interactive-story-smoke.spec.ts --workers=1`
- `npx prettier --check 00plans/ai-interactive-story-rework-plan.md src/features/projects/NewProjectScreen.tsx src/features/projects/ProjectScreen.tsx src/features/story/index.ts src/features/story/StoryProjectHub.module.css src/features/story/StoryProjectHub.tsx src/main/ipc/register-ipc-handlers.ts src/main/services/mappers.ts src/main/services/projects-service.ts src/preload/index.ts src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/shared/story-settings.ts tests/app/new-project-screen.test.tsx tests/app/project-screen.test.tsx tests/e2e/ai-interactive-story-smoke.spec.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/backend-services.test.ts tests/main/services/story-runtime-service.test.ts tests/preload/domain-api.test.ts tests/shared/ipc-contracts.test.ts`

Note: full `npm run format:check` is currently blocked by pre-existing formatting drift in files outside this slice.

### 2026-05-26 - Stage B2/B3 Template Picker And Draft Entry Slice

Scope:

- Replaced the inline Story Hub template gate with a full-screen template picker.
- Added left-side template list and right-side `Slice of life` details.
- Removed inline draft placeholder/content from Story Hub.
- Added a Story Hub control-panel tile for the draft.
- Added a draft tile as the only visible Story Hub workspace entry after template selection.
- Updated Story E2E smoke to enter through the full-screen template picker and continue after the draft tile appears.

Verification:

- `npm test -- tests/app/project-screen.test.tsx`
- `npm run typecheck`
- `npm run build`
- `npx playwright test -c playwright.config.ts tests/e2e/ai-interactive-story-smoke.spec.ts --workers=1`

### 2026-05-26 - Stage B3 Draft Screen And Assistant Slice

Scope:

- Replaced the rejected draft modal with a dedicated `/projects/:projectId/story/draft` route.
- Added `StoryDraftScreen` with a Markdown editor and side AI assistant panel.
- Added `projects:updateStoryDraft` contract, preload bridge, IPC handler, and project service method to persist `storySetup.draftMarkdown`.
- Added persistent draft-assistant session creation/reuse on the draft screen.
- Added assistant history loading from `messages:listPage`.
- Wired assistant sends through `chatRuntime:sendMessage` and refreshes the session prompt with the current draft before sending.
- Kept Story Hub as a control panel: it only navigates to the draft screen and does not render draft text inline.

Verification:

- `npm test -- tests/app/project-screen.test.tsx tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/backend-services.test.ts`
- `npm run typecheck`
- `npm run lint`
- `npm run build`
- `npm test`
- `npx playwright test -c playwright.config.ts tests/e2e/ai-interactive-story-smoke.spec.ts --workers=1`

### 2026-05-26 - Stage B3 Draft Assistant Sidebar And Settings Slice

Scope:

- Removed visible duplicate Markdown labels from the draft screen while keeping the editor accessible as `Markdown черновика`.
- Moved the draft assistant out of the editor grid into a right sidebar that uses the shared shell side-drawer state.
- Added a dedicated assistant drawer with persistent draft-assistant session history and the shared composer surface.
- Added assistant provider/model controls plus temperature and Top P fields.
- Added `project_ai_chat_settings` persistence keyed by project and chat key.
- Added project AI chat settings IPC contracts, preload bridge, main IPC handlers, repository, and backend service.
- Added runtime model/sampling overrides to `chatRuntime:sendMessage`.
- Forwarded runtime `temperature` and `top_p` to OpenAI-compatible chat completions.

Verification:

- `npm test -- tests/app/project-screen.test.tsx tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/db/postgres-migration-runner.test.ts tests/main/db/repositories.test.ts tests/main/providers/openai-compatible-adapter.test.ts`
- `npm run typecheck`

### 2026-05-26 - Stage B3 Draft Assistant Canvas Tool Diff Slice

Scope:

- Added explicit assistant modes: `Обсудить` for normal chat and `Править` for canvas changes.
- Rewrote the draft assistant prompt contract so small/local models are told not to call tools by default.
- Added parsing for typed `draft.propose_patch` responses with `summary` and full `revisedMarkdown`.
- Added a line-based draft diff model with per-hunk status and reconstruction of accepted/rejected changes.
- Rendered tool proposals as reviewable canvas diffs in the main draft workbench.
- Added per-hunk `Принять правку` / `Отклонить правку` controls plus accept-all/reject-all.
- Sanitized tool-call assistant messages in the sidebar so the full revised Markdown is not dumped into chat.

Verification:

- `npm test -- tests/app/project-screen.test.tsx`
- `npm run typecheck`
- `npm run lint`

### 2026-05-26 - Stage B3 Draft Assistant Chat Controls Slice

Scope:

- Added an in-chat pending indicator while the draft assistant request is running.
- Disabled draft assistant send/regenerate/clear actions during active assistant operations.
- Added regeneration for the latest assistant answer, using the current draft prompt and per-chat provider/model/sampling settings.
- Extended `chatRuntime:regenerateAssistantMessage` to accept runtime model/sampling overrides.
- Added a clear-chat flow that confirms deletion, recreates the service `draft-assistant` session, and preserves per-chat runtime settings.

Verification:

- `npm test -- tests/app/project-screen.test.tsx tests/shared/ipc-contracts.test.ts`
- `npm run typecheck`
- `npm run lint`

### 2026-05-27 - Stage B2 Full-Canvas Story Hub Slice

Scope:

- Replaced the configured Story Hub tile panel with a full-canvas story map shell.
- Installed `@xyflow/react` and moved the map mechanics to React Flow while keeping Story entity data and sidebar ownership in the Story Hub slice.
- Added a custom Story node renderer, React Flow background grid, viewport fitting, panning/zoom controls, and typed edge styling.
- Added icon-only layer controls for characters, locations, relations, scenes, and memory.
- Moved the selected template and active layer badges into the compact Story Hub card.
- Replaced the old top-right layer badges with a layer-level icon toolbox for AI and tools.
- Added an on-demand layer tools sidebar that opens from the toolbox and switches between AI and tools modes.
- Fixed the scope rule: node inspector AI/tools are per selected element, while the layer toolbox AI/tools are for all objects in the active layer.
- Added candidate nodes per layer so the workflow can be evaluated before durable lore extraction exists.
- Added on-demand quick node inspector sidebar with summary, AI, and tools tabs.
- Kept the draft as a separate screen reachable from the hub rail.
- Added a Story-specific project workspace mode so the hub can use the full available screen.
- Ignored local `.superpowers/` visual-companion artifacts in git.

Verification:

- `npm test -- tests/app/project-screen.test.tsx`
- `npm test -- tests/app/project-workspace-css.test.ts`
- `npm run typecheck`
- `npm run lint`
- `npm run build`
- Browser smoke on `http://[::1]:5173/src/app/index.html#/projects/project-1` with a mocked Electron bridge: verified React Flow canvas rendering, layer switching, node inspector opening, compact hub card, layer toolbox placement, and no console errors.

### 2026-06-10 - Stage D Play Surface First Slice

Scope:

- Added a window-free Story session play presentation model for transcript empty states, turn labels, choice previews and scene-length labels.
- Reworked transcript copy so loading, empty and read-only states speak in Story scene language.
- Changed player and narrator turn labels to `Ход игрока` and `Нарратор`.
- Added a visible `Варианты действия` choice group with choice labels, action previews and accessible names like `Выбрать вариант: Постучать`.
- Moved scene pacing from the crowded header action row into the title block.
- Removed the old blunt wrap label `Пора подвязывать` in favor of `Можно завершать`.
- Kept `StorySessionScreen.tsx` as the state/IPC container; the new model and presentation changes stay renderer-safe and window-free.

Verification:

- `npm run test:story:ui`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`
- `npm exec -- prettier --check src/features/story/session/story-session-play-model.ts tests/app/story-session-play-model.test.ts src/features/story/session/StorySessionTranscript.tsx src/features/story/session/StorySessionHeader.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-transcript.test.tsx tests/app/story-session-header.test.tsx tests/app/story-session-screen-view.test.tsx tests/app/story-session-screen.test.tsx tests/app/story-session-screen-turn-debug.test.tsx 00plans/story-session-play-screen-rework.md --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`

### 2026-06-10 - Stage D Session Tools Surface Slice

Scope:

- Added a presentational Story session tools surface for compact secondary scene tools.
- Moved context, role, codex, psyche and completion controls into a grouped icon-first toolbar.
- Kept completion and review as the visible text action because it is part of the scene lifecycle, not just diagnostics.
- Wired `StorySessionHeader` to delegate secondary controls to the new tools surface.
- Added a compact pending psyche review badge without changing review lifecycle behavior.
- Kept `StorySessionScreen.tsx`, runtime services, preload and IPC contracts untouched.

Verification:

- `npm run test:story:ui`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`
- `npm exec -- prettier --check src/features/story/session/StorySessionToolsSurface.tsx tests/app/story-session-tools-surface.test.tsx src/features/story/session/StorySessionHeader.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-header.test.tsx tests/app/story-session-screen-view.test.tsx 00plans/story-session-tools-surface-rework.md --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`

### 2026-06-10 - Stage E Choices Lifecycle Slice

Scope:

- Added a window-free Story session choice lifecycle presentation model.
- Attached visible choice groups to their narrator beat as current, historical or saved/read-only choices.
- Kept freeform player action available as the default escape hatch when choices exist or fail to generate.
- Disabled stale choices after any later turn and guarded them from `onSelectChoice`.
- Hid choice generation after any later turn already exists, matching backend latest-turn generation rules.
- Added screen-level coverage for invalid choice JSON errors while keeping the composer usable.
- Kept `StorySessionScreen.tsx`, runtime services, preload and IPC contracts untouched.

Verification:

- `npm test -- tests/app/story-session-choice-lifecycle-model.test.ts tests/app/story-session-transcript.test.tsx tests/app/story-session-screen.test.tsx tests/main/services/story-runtime-service.choices.test.ts`
- `npm run test:story:ui`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`
- `npm exec -- prettier --check src/features/story/session/story-session-choice-lifecycle-model.ts tests/app/story-session-choice-lifecycle-model.test.ts src/features/story/session/StorySessionTranscript.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-transcript.test.tsx tests/app/story-session-screen.test.tsx 00plans/story-session-choices-lifecycle-rework.md --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`

### 2026-06-10 - Stage E Selected Choice Backend Guard Slice

Scope:

- Added a backend `selectedChoiceId` guard in the Story send-turn domain setup.
- Validated selected generated choices before token counting, player-message append, or provider streaming.
- Required the latest session message to be a completed assistant message with valid `story.choices`
  metadata tied to that assistant message id.
- Parsed stored choices through the shared `storyChoiceDtoSchema`.
- Rejected unknown, stale, malformed, streaming/incomplete, and action-text-mismatched selected choices
  before appending a player turn.
- Compared selected choice action text to parsed `playerAction`, so player self-report and OOC blocks
  remain compatible with selected choices.
- Kept freeform player actions unchanged when no `selectedChoiceId` is supplied.
- Kept `story-runtime-service.ts`, renderer, preload, IPC contracts, canon, memory, and mechanics state
  untouched.

Verification:

- `npm test -- tests/main/story/story-runtime-send-turn.test.ts tests/main/services/story-runtime-service.choices.test.ts`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`
- `npm exec -- prettier --check src/main/story/story-runtime-send-turn.ts tests/main/story/story-runtime-send-turn.test.ts tests/main/services/story-runtime-service.choices.test.ts 00plans/story-selected-choice-backend-guard.md --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`

### 2026-06-10 - Stage F Debug State Surface First Slice

Scope:

- Added a window-free Story debug sections model for grouped turn diagnostics.
- Grouped the debug dialog into readable sections: `Состояние сцены`, `Варианты действия`,
  `Agentic pipeline`, `Персонажные агенты`, and `Предложения психики`.
- Kept raw JSON/debug payloads visible as secondary inspection under their existing raw labels.
- Kept legacy `story.mechanics` displayed as scene state, including a clear empty state when no scene-state
  metadata exists.
- Added readable summaries for scene-state snapshots, rejected changes, generated choice count/state snapshot,
  player action, planner beat, writer final text, character-agent runs and subjective proposal counts.
- Preserved subjective proposal apply/reject controls, pending states and compact error rendering.
- Preserved character-agent psyche signal display and debug entity-id display redaction.
- Kept `StorySessionScreen.tsx`, runtime services, preload, IPC contracts, canon, memory and state write paths
  untouched.

Verification:

- `npm test -- tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx`
- `npm run test:story:ui`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`
- `npm exec -- prettier --check src/features/story/session/story-debug-sections-model.ts tests/app/story-debug-sections-model.test.ts src/features/story/session/StoryDebugDialog.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-screen-turn-debug.test.tsx 00plans/story-debug-state-surface-rework.md --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`

### 2026-06-10 - Stage F Debug Diagnostics Summary Slice

Scope:

- Extended the window-free Story debug sections model with actionable scene-state diagnostics.
- Kept scene-state snapshot and rejected-change count summaries, and added first rejected path/reason details
  plus remaining rejected-change count.
- Added scene-state extraction error summaries from sanitized debug metadata.
- Extended subjective proposal summaries with deterministic review status counts, sanitized error text, kept/input
  quality counts and suppressed-confidence/weak/cap counts.
- Proved the Story debug dialog renders the new summary rows while preserving raw sanitized JSON blocks.
- Kept `StoryDebugDialog.tsx`, `StorySessionScreen.tsx`, runtime services, preload, IPC contracts, canon, memory
  and state write paths untouched.

Verification:

- `npm test -- tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx`
- `npm run test:story:ui`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`
- `npm exec -- prettier --check 00plans/ai-interactive-story-rework-completed-slices.md src/features/story/session/story-debug-sections-model.ts tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`

### 2026-06-10 - Stage F State Branching Integrity Slice

Scope:

- Added runtime service regression coverage for legacy branch-linked scene-state snapshots during Story
  rollback and regenerate flows.
- Proved rollback to a legacy user branch deletes forward branch messages and state deltas, restoring the
  current scene-state snapshot to the remaining branch snapshot.
- Proved regenerate deletes the targeted assistant branch and its linked state delta, restores the remaining
  branch snapshot, and passes regenerate instructions only as transient provider input.
- Confirmed regenerated and rollback-created narrator responses still do not write new `story.mechanics`
  metadata while active story turns keep scene-state extraction disabled.
- Switched Story runtime service test routing to discover `tests/main/services/story-*.test.ts` files so future
  split Story service tests are automatically included in `npm run test:story`.
- Kept production runtime code, renderer, preload, IPC contracts, canon, memory, subjective proposal review and
  gameplay mechanics behavior untouched.

Verification:

- `npm test -- tests/main/packaging/story-dev-workflow-scripts.test.ts tests/main/services/story-runtime-service.scene-state-branching.test.ts tests/main/services/story-runtime-service.scene-state.test.ts tests/main/story/story-state-repository.test.ts tests/main/story/story-runtime-branching.test.ts`
- `npm run test:story:runtime`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`
- `npm exec -- prettier --check 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md scripts/story-test-suite.mjs tests/main/packaging/story-dev-workflow-scripts.test.ts tests/main/services/story-runtime-service.scene-state-branching.test.ts --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`

### 2026-06-10 - Stage G Completion Review Surface Slice

Scope:

- Added a window-free Story completion review section model for scene summary, memory promotion, canon event
  and patch-note counts.
- Reworked `StorySceneCompletionReviewDialog` into sectioned canon-decision groups with durable-effect copy and
  per-section selected counters.
- Kept rejected memory/canon/patch items visible in the packet review instead of filtering them out.
- Kept the existing local edit state and `storyScenes:applyCompletionReview` payload shape unchanged.
- Disabled every review checkbox and textarea while the apply action is pending.
- Kept `StorySessionScreen.tsx`, backend services, preload, IPC contracts and durable canon/memory write logic
  untouched.

Verification:

- `npm test -- tests/app/story-completion-review-sections-model.test.ts tests/app/story-scene-completion-review-dialog.test.tsx tests/app/story-session-screen.test.tsx`
- `npm run test:story:ui`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`
- `npm exec -- prettier --check 00plans/story-completion-review-surface-rework.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/features/story/StorySceneCompletionReviewDialog.tsx src/features/story/StorySceneCompletionReviewDialog.module.css src/features/story/story-completion-review-sections-model.ts tests/app/story-completion-review-sections-model.test.ts tests/app/story-scene-completion-review-dialog.test.tsx tests/app/story-session-screen.test.tsx --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`

### 2026-06-10 - Stage H Codex Context Clarity Slice

Scope:

- Added a window-free Story Codex context descriptor model for entity, event and relation rows.
- Clarified narrator-context inclusion for active visible entities, project/current-scene canon events and
  active visible relations whose endpoints are included.
- Reworked Codex drawer rows to show context badges such as `В контексте нарратора`, `В контексте сцены`,
  `В проектном каноне`, `Черновик` and `Не входит в контекст`.
- Split Codex list presentation into `story-codex-drawer-lists.tsx` so `StoryCodexDrawer.tsx` stays focused on
  state, React Query and typed `window.infinity` orchestration.
- Loaded the existing all-entities Codex list for the relations tab so non-character endpoints are resolved
  and evaluated against the same visibility/status rules as backend canon context.
- Kept character creation, relation creation and every existing IPC/preload/service contract unchanged.
- Added explanatory visibility/status option labels in Codex dialogs while preserving raw saved enum values.

Verification:

- `npm test -- tests/app/story-codex-drawer-model.test.ts tests/app/story-codex-drawer-context.test.tsx tests/app/story-codex-drawer-dialogs.test.tsx`
- `npm test -- tests/app/story-codex-drawer.test.tsx tests/app/story-codex-drawer-context.test.tsx tests/app/story-codex-drawer-model.test.ts tests/app/story-codex-drawer-dialogs.test.tsx`
- `npm run test:story:ui`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`
- `npm exec -- prettier --check 00plans/story-codex-context-clarity-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/features/story/StoryCodexDrawer.tsx src/features/story/StoryCodexDrawer.module.css src/features/story/story-codex-drawer-lists.tsx src/features/story/story-codex-drawer-model.ts src/features/story/story-codex-drawer-dialogs.tsx src/features/story/story-codex-query-keys.ts tests/app/story-codex-drawer-model.test.ts tests/app/story-codex-drawer-dialogs.test.tsx tests/app/story-codex-drawer-context.test.tsx tests/app/story-codex-drawer.test.tsx --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`

### 2026-06-10 - Stage I Character Agent Clarity Slice

Scope:

- Added a window-free Story scene agent clarity model for participant/controller/agent availability rows.
- Reworked actor controller rows so selected participants show whether the player controls them, whether they
  run as AI-personal scene characters, and whether their character agent is enabled, auto-enabled on start or
  saved-but-disabled.
- Renamed the old `AI-агенты NPC` scene-preparation section to `Дополнительные AI-персонажи` and clarified
  that AI-controlled participants already run as scene AI characters.
- Kept `StorySceneScreen.tsx` as the typed `window.infinity` state/IPC container and passed loaded character
  agents into presentational scene content.
- Kept preload, services, runtime prompts, character-agent persistence, private notes and debug metadata
  unchanged.
- Updated scene proposal labels so assistant-suggested `npcAgentsText` changes use the same visible copy as
  the screen.

Verification:

- `npm test -- tests/app/story-scene-agent-clarity-model.test.ts tests/app/story-scene-screen-ui.test.tsx tests/app/story-scene-screen-content.test.tsx tests/app/story-scene-screen-actor-controllers.test.tsx tests/app/story-scene-preparation-assistant-tools.test.ts`

### 2026-06-10 - Stage I Character Agent Debug Readability Slice

Scope:

- Added a window-free Story character-agent debug row model for sanitized intent summaries.
- Rendered readable `characterAgentIntents` rows in turn debug details while keeping raw `characterAgents`
  JSON as the secondary diagnostic block.
- Showed actor identity, status, intent, speech/action, feeling/noticed, safe image-intent summary and psyche
  signal count for each character-agent run.
- Extended raw debug display redaction so character-agent image intent target/about ids do not leak internal
  story entity ids.
- Added renderer metadata parser coverage for forbidden `story.characterAgents` fields such as private prompts,
  reasoning, provider prompts, messages and traces.
- Kept runtime prompts, provider calls, preload, IPC contracts and character-agent persistence unchanged.

Verification:

- `npm exec -- vitest run tests/app/story-debug-display.test.ts tests/app/story-character-agent-debug-model.test.ts`
- `npm exec -- vitest run tests/app/story-session-screen-turn-debug.test.tsx tests/app/story-session-model.test.ts`

### 2026-06-10 - Stage I Character Agent Same-Model Clarity Slice

Scope:

- Added runtime service regression coverage proving selected character-agent hidden intent passes and the
  narrator writer call use the same Story response-plan provider/model.
- Added a short runtime ownership comment documenting that v1 character-agent hidden passes intentionally share
  the narrator response-plan model selection.
- Clarified scene-preparation copy so additional AI-person selection does not imply separate per-character
  model settings.
- Documented the current same-provider/model limitation in the Story wiki.
- Kept runtime routing behavior, provider settings, preload, IPC contracts, character-agent persistence and
  private context handling unchanged.

Verification:

- `npm exec -- vitest run tests/main/services/story-runtime-service.agentic.test.ts tests/app/story-scene-screen-content.test.tsx`
- `npm run test:story:ui`
- `npm exec -- prettier --check 00plans/story-character-agent-same-model-clarity-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/features/story/story-scene-screen-content.tsx src/main/story/story-runtime-narrator-response.ts tests/app/story-scene-screen-content.test.tsx tests/main/services/story-runtime-service.agentic.test.ts --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`

### 2026-06-10 - Stage J Runtime Narrative Quality First Slice

Scope:

- Extracted narrator system prompt construction into `src/main/story/story-runtime-narrator-prompt.ts`.
- Added direct prompt contract coverage for scene-first policy, player-role precedence, anti-chat prose and
  choice/debug/mechanics separation.
- Added in-memory Story runtime assembly coverage proving provider messages keep narrator prompt, Story canon,
  recent turns and transient instructions in priority order.
- Kept `story-runtime-service.ts`, IPC contracts, renderer UI, provider routing, durable Story state and
  runtime orchestration behavior unchanged.

Verification:

- `npm exec -- vitest run tests/main/story/story-runtime-narrator-prompt.test.ts tests/main/story/story-runtime-assembly.test.ts tests/main/services/story-runtime-service.context-canon.test.ts`
- `npm run test:story:runtime`
- `npm exec -- prettier --check 00plans/story-runtime-narrative-quality-first-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/main/story/story-runtime-context.ts src/main/story/story-runtime-narrator-prompt.ts src/main/story/story-runtime-assembly.ts tests/main/story/story-runtime-narrator-prompt.test.ts tests/main/story/story-runtime-assembly.test.ts tests/main/services/story-runtime-service.context-canon.test.ts --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`

### 2026-06-10 - Stage J Narrator Output Guardrails Slice

Scope:

- Added a pure Story narrator output guardrail classifier for empty output, top-level JSON, fenced code,
  inline choices and debug/state metadata.
- Added an opt-in completed-content validation hook to the shared provider conversation runner.
- Wired the guardrail only into `createStoryNarratorResponse`, before completed events and complete-message
  persistence.
- Preserved raw rejected provider text on the failed assistant message for diagnostics.
- Skipped subjective proposal extraction and memory extraction after rejected narrator output.
- Kept Chat behavior, IPC, renderer UI, provider routing, canon writes and durable Story state unchanged.

Verification:

- `npm exec -- vitest run tests/main/story/story-runtime-narrator-output-guardrails.test.ts tests/main/runtime/conversation-runner.test.ts tests/main/story/story-runtime-narrator-response.test.ts tests/main/services/story-runtime-service.turn-memory.test.ts`
- `npm run test:story:runtime`
- `npm exec -- prettier --check 00plans/story-runtime-narrator-output-guardrails-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/main/runtime/conversation-runner.ts src/main/story/story-runtime-narrator-response.ts src/main/story/story-runtime-narrator-output-guardrails.ts tests/main/runtime/conversation-runner.test.ts tests/main/story/story-runtime-narrator-output-guardrails.test.ts tests/main/story/story-runtime-narrator-response.test.ts tests/main/services/story-runtime-service.turn-memory.test.ts --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`

### 2026-06-11 - Stage J Narrator Failed Turn Retry UX Slice

Scope:

- Added a retry action for the latest failed narrator turn in the playable Story transcript.
- Reused the existing `storyRuntime:regenerateAssistantMessage` IPC/preload/backend path instead of adding a
  new command.
- Kept retry eligibility in a window-free Story session presentation helper and kept `StorySessionScreen.tsx`
  as the typed `window.infinity` mutation/cache container.
- Upserted successful replacement user/assistant messages into the transcript cache and refreshed context plus
  pending subjective proposal state.
- Preserved failed retry attempts as visible runtime errors while leaving the failed narrator turn in place.
- Added backend regression coverage proving a successful retry after a guardrail failure can run normal memory
  extraction for the replacement narrator turn.

Verification:

- `npm exec -- vitest run tests/app/story-session-play-model.test.ts tests/app/story-session-transcript.test.tsx tests/app/story-session-screen.test.tsx tests/main/services/story-runtime-service.turn-memory.test.ts`
- `npm run test:story:ui`
- `npm run test:story:runtime`
- `npm exec -- prettier --check 00plans/story-narrator-failed-turn-retry-ux-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/features/story/session/story-session-play-model.ts src/features/story/session/StorySessionTranscript.tsx src/features/story/session/story-session-message-cache.ts src/features/story/session/use-story-session-stream-messages.ts src/features/story/StorySessionScreen.tsx src/features/story/StorySessionScreen.module.css tests/app/story-session-play-model.test.ts tests/app/story-session-transcript.test.tsx tests/app/story-session-screen.test.tsx tests/app/story-session-screen-test-utils.tsx tests/main/services/story-runtime-service.turn-memory.test.ts --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`

### 2026-06-11 - Stage J Narrative Quality Diagnostics Slice

Scope:

- Added a pure Story narrator narrative-quality classifier for advisory `too-short`, `chatty-assistant`,
  `meta-commentary` and `instruction-echo` signals.
- Persisted warning diagnostics as compact sanitized `metadata.story.narrativeQuality` only on completed
  narrator turns.
- Kept diagnostics separate from hard output guardrails: valid prose still completes normally, memory
  extraction remains scheduled, and subjective proposal extraction still runs.
- Parsed `narrativeQuality` metadata in the renderer with private/raw field rejection.
- Added a `Качество прозы` section to Story turn debug details while keeping raw diagnostics secondary.

Verification:

- `npm exec -- vitest run tests/main/story/story-runtime-narrative-quality.test.ts tests/main/story/story-runtime-narrator-response.test.ts tests/app/story-session-model.test.ts tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx`
- `npm run test:story:ui`
- `npm run test:story:runtime`
- `npm exec -- prettier --check 00plans/story-runtime-narrative-quality-diagnostics-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/main/story/story-runtime-narrative-quality.ts src/main/story/story-runtime-narrator-quality-metadata.ts src/main/story/story-runtime-narrator-response.ts src/features/story/story-session-model.ts src/features/story/session/story-debug-sections-model.ts src/features/story/session/StoryDebugDialog.tsx tests/main/story/story-runtime-narrative-quality.test.ts tests/main/story/story-runtime-narrator-response.test.ts tests/app/story-session-model.test.ts tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`

### 2026-06-11 - Stage J Narrator Prompt Tuning Slice

Scope:

- Tuned the Story narrator system prompt against the advisory narrative-quality diagnostics introduced in the
  previous slice.
- Added an explicit `Narrative quality policy` before project and scene setup, covering assistant/chat
  acknowledgements, model/AI/meta commentary, instruction echo and player-action-as-request drift.
- Replaced echo-prone prompt phrases such as `choices/scene-state/debug metadata` and `keep choices out` with
  less copyable Russian policy text while preserving choices, mechanics and debug separation.
- Kept prompt tuning separate from hard output guardrails: diagnostics remain soft metadata and recoverable
  narrator failures still come only from the existing guardrail classifier.
- Kept renderer, preload, IPC, provider routing, memory extraction, subjective extraction and durable Story
  state behavior unchanged.

Verification:

- `npm exec -- vitest run tests/main/story/story-runtime-narrator-prompt.test.ts tests/main/story/story-runtime-narrative-quality.test.ts tests/main/story/story-runtime-narrator-response.test.ts`
- `npm exec -- vitest run tests/main/services/story-runtime-service.context-canon.test.ts`
- `npm exec -- prettier --check 00plans/story-runtime-narrator-prompt-tuning-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/main/story/story-runtime-narrator-prompt.ts tests/main/story/story-runtime-narrator-prompt.test.ts tests/main/services/story-runtime-service.context-canon.test.ts --ignore-unknown`
- `git diff --check`
- `npm run audit:story-files`
- `npm run typecheck`
- `npm run lint`
- `npm run test:story`
- `npm run build`

### 2026-06-11 - Stage J Narrative Quality Debug Summary Slice

Scope:

- Added renderer-side `getStoryNarrativeQualitySummary` over the latest 10 completed assistant turns already
  loaded in the transcript, reusing the sanitized `narrativeQuality` parser.
- Added `Качество прозы за последние ходы` to Story turn debug details with inspected/warning/signal counts,
  without changing the selected-turn `Качество прозы` section or adding IPC/preload/backend storage.

Verification:

- Focused: `npm exec -- vitest run tests/app/story-session-model.test.ts tests/app/story-session-narrative-quality-summary-model.test.ts tests/app/story-debug-sections-model.test.ts tests/app/story-session-screen-turn-debug.test.tsx`
- Final gates: Prettier touched files, `git diff --check`, `npm run audit:story-files`, `npm run typecheck`,
  `npm run lint`, `npm run test:story`, `npm run build`.

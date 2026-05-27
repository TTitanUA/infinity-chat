# AI Interactive Story Rework Plan

> Status: live rework plan, started 2026-05-26.
>
> This plan replaces the completed 13-stage delivery plan as the working document for fixing the shipped Story MVP. The old plans describe what was built; this plan describes how to make it feel good enough to use.

## Goal

Turn the current `AI Interactive Story` implementation from a technically completed MVP into a coherent, playable story workspace.

The first target is not adding more subsystems. The target is to make the existing loop clear, pleasant, and trustworthy:

```text
Create story project -> prepare scene -> play scene -> inspect/fix story state -> complete scene -> keep approved canon
```

## Current Baseline

Implementation already exists across:

- story project creation in `src/features/projects/NewProjectScreen.tsx`;
- scene preparation in `src/features/projects/StoryScenePreparationScreen.tsx`;
- story play UI in `src/features/story/StorySessionScreen.tsx`;
- story completion review in `src/features/story/StorySceneCompletionReviewDialog.tsx`;
- story runtime in `src/main/services/story-runtime-service.ts`;
- story state/canon/agent helpers in `src/main/story`;
- shared story contracts in `src/shared/story-settings.ts`, `src/shared/story-state.ts`, `src/shared/story-codex.ts`, `src/shared/story-completion.ts`, and `src/shared/story-character-agents.ts`;
- smoke coverage in `tests/e2e/ai-interactive-story-smoke.spec.ts`.

The current wiki says Stage 13 completed the happy path. That means this rework starts from user experience and behavior quality, not from missing database plumbing.

## Rework Rules

- Treat every reported problem as a defect against the playable loop, even if the code technically passes tests.
- Prefer deleting, simplifying, or moving UI before adding new controls.
- Reuse `src/shared` UI primitives when they fit, and extract shared primitives after a fix creates repeated UI.
- Keep Story and Chat separate at the product level. Reuse infrastructure, but do not let Story feel like a renamed chat screen.
- For every fix, update this plan with the accepted scope before editing code.
- For behavior changes, add or adjust focused tests first when practical.
- For visual/flow changes, verify in the app/browser with the concrete scenario that exposed the issue.
- Do not silently change canon, memory, state, or character-agent privacy rules while fixing UI.

## Defect Intake

Each incoming issue should be captured in this shape before implementation:

```text
ID:
Area:
Symptom:
Expected:
Repro:
Severity:
Likely files:
Acceptance:
Verification:
```

Severity scale:

- `P0`: data loss, privacy leak, broken project/session creation, impossible to play.
- `P1`: core loop works but feels wrong, confusing, unreliable, or blocks normal use.
- `P2`: polish, clarity, missing affordance, weak copy, awkward layout.
- `P3`: nice-to-have follow-up.

## First-Pass Diagnosis

These are initial observations from reading the current implementation. They are not final defects until we confirm them with real usage.

- The play screen in `StorySessionScreen.tsx` is structurally close to chat: alternating message blocks, header buttons, raw debug modal, and composer.
- Story debug details are displayed mostly as raw JSON, which is useful for developers but weak as production story diagnostics.
- Scene preparation in `StoryScenePreparationScreen.tsx` is a dense form. It does not yet feel like staging a scene.
- Participants and NPC agents are split between text input and checkboxes, which can make character selection feel inconsistent.
- The scene length indicator uses blunt labels such as `Пора подвязывать`; this may be too intrusive for an interactive story workspace.
- Completion review is functional but looks like an approval form, not a story wrap-up and canon decision surface.
- The E2E smoke test validates the happy path, but it does not catch whether the flow feels usable, whether labels guide the user, or whether visual hierarchy is good.

## Stage A - Triage And Product Reset

Purpose: collect actual reported problems and define what "fixed" means before touching code.

Tasks:

- Record every user-reported issue in the Defect Log.
- Group issues by area: project creation, scene preparation, play screen, choices, narrator quality, mechanics/debug, codex, completion review, runtime/state, tests/docs.
- Mark one user-visible scenario as the primary repair scenario.
- Decide which existing features should be hidden, simplified, or demoted until they are useful.
- Update acceptance criteria for the next repair slice before implementation.

Acceptance:

- The top issues are grouped and prioritized.
- The next implementation slice has clear reproduction steps and verification.
- No broad refactor begins without a concrete user-facing failure.

## Stage B - Story Creation Rework

Purpose: make creating a Story project feel intentional and light.

Likely files:

- `src/features/projects/NewProjectScreen.tsx`
- `src/features/projects/NewProjectScreen.module.css`
- `src/shared/i18n/resources.ts`
- `tests/app/new-project-screen.test.tsx`
- `tests/app/new-project-wizard-model.test.ts`

Focus:

- Check whether Story setup asks the right fields at the right time.
- Remove or delay fields that belong to scene preparation rather than project creation.
- Make template, premise, tone, player role, and model choices understandable without explanatory clutter.
- Ensure the confirmation step summarizes Story-specific settings, not just generic project settings.
- Remove the current Story settings step if the accepted flow is direct creation after type, details, provider, and model.
- Force required Story infrastructure such as memory on by default in the creation payload instead of presenting it as an optional wizard checkbox.
- Decide whether file/RAG support should be hidden at creation time and configured later as per-project references.
- Stop auto-opening or auto-creating a scene after Story project creation. A Story session is a scene and should be created only after project lore/codex/memory setup is ready.

Acceptance:

- A user can create a Story project without feeling forced into worldbuilding.
- Story-specific inputs are visible, remembered, validated, and summarized.
- Tests cover the intended wizard behavior.
- Story project creation no longer asks for premise, tone, player role, template, memory, or files in the generic wizard unless a later approved design explicitly reintroduces one of them.
- Story project creation lands on the project/story configuration page, not on scene preparation.
- New Story projects do not create an initial scene/session automatically unless a later explicit scene creation action asks for one.
- Template selection is not part of the creation wizard, but the Story route can block on a full-screen template picker before exposing draft work.

## Stage B2 - Story Project Hub Rework

Purpose: replace the Chat-like project page for `interactive-story` with a Story control center.

Likely files:

- `src/features/projects/ProjectScreen.tsx`
- `src/features/projects/ProjectWorkspace.module.css`
- new Story hub components under `src/features/story`
- `src/features/story/StoryCodexDrawer.tsx`
- future Story setup/editor components
- `src/shared/i18n/resources.ts`
- `tests/app/project-screen.test.tsx`
- `tests/app/story-*.test.tsx`

Focus:

- Render a Story-specific project page when `project.type === 'interactive-story'`.
- Treat sessions as scenes, not as the primary project object.
- Put story base configuration first: template, premise, tone, player role, world/setting, characters, locations, relationships, routines, commitments, events, canon notes, mechanics, references, and scene list.
- On first open, block the hub with a required template selection gate if the project has no chosen template yet.
- After template selection, unlock the hub but show draft as a control-panel entry that opens its own workbench; do not render draft content inline on the hub.
- Move each lore/configuration area into its own focused window/workbench instead of cramming fields onto the project page.
- Design each workbench around structured fields plus AI assistance.
- Provide an assistant chat/tool panel in each workbench so the user can ask for changes and the assistant can propose or apply edits to lore fields through typed tools.
- Keep user approval in the loop for destructive or canon-changing edits.
- Let scene creation become a deliberate action from the Story hub after enough base material exists.

Acceptance:

- Story projects no longer use the generic Chat project hub as their main experience.
- A new Story project can exist with zero scenes and still has a useful configuration surface.
- A new Story project with no selected template shows a blocking full-screen template picker before Story Hub.
- After template selection, the draft entry/workbench is the only available first workspace until a story draft exists.
- The hub clearly separates "configure story base" from "create/play scenes".
- Lore/entity configuration happens in dedicated windows/workbenches, not inline in the session list.
- AI-assisted lore editing is designed as structured tool calls plus reviewable field changes, not freeform text dumped into the DB.
- Chat projects keep the existing project/session hub behavior.

## Stage B3 - Story Draft Canvas And Assistant

Purpose: give a brand-new Story project a useful first workspace before template, genre, tone, scene, and codex decisions are finalized.

Likely files:

- new Story draft components under `src/features/story`
- future Story assistant components under `src/features/story`
- future Story draft persistence under `src/main/story` or project settings/storage
- future Story assistant runtime/service under `src/main/services`
- `src/shared/ipc/contracts.ts`
- `src/shared/i18n/resources.ts`
- `tests/app/story-*.test.tsx`
- future service/runtime tests for draft assistant tools

Focus:

- After Story project creation, land in the Story setup flow where the first primary action is template selection and then drafting the story concept, not creating a scene.
- Before draft work starts, require a hub-level template selection. This is an intentional temporary constraint until dynamic template generation exists.
- Provide an MD editor/canvas for the story rough draft.
- Pair the canvas with a persistent AI assistant chat.
- The assistant must have tools for reading/updating the canvas, proposing patches, summarizing the draft, and extracting/storing useful durable or working memory.
- The assistant must not be a one-shot helper that only sees the latest user message. It needs its own conversation history, summarization, and memory/retrieval strategy because draft design chat can be long.
- Canvas edits proposed by the assistant should be reviewable before applying, especially when turning draft text into structured lore/canon/settings.
- Once the draft is good enough, use it to derive genre, tone, pace, player role, boundaries, and initial lore sections within the selected template.
- Do not force genre/tone/pace/player-role decisions before the user has a draft or intent.
- Account for the risk that one huge "story draft" may not fit into a single context window.

Acceptance:

- A new Story project can start with a rough markdown draft and no scenes.
- A new Story project cannot proceed past the full-screen template picker until a template is selected.
- After template selection, only the draft entry/workbench is active until a draft exists; scenes and deeper structured setup remain locked or clearly unavailable.
- The draft assistant can work over more than the latest message by using conversation history, summaries, and memory.
- The assistant can operate on the draft canvas through explicit tools instead of producing unstructured advice only.
- Draft-to-configuration flow is staged: template picker first, draft workbench second, then genre/tone/pace/story settings.
- Large drafts have a strategy: sectioning, summaries, retrieval, or splitting into story-base records instead of depending on one giant context blob.

## Stage C - Scene Preparation Rework

Purpose: make scene setup feel like preparing a scene, not filling an admin form.

Likely files:

- `src/features/projects/StoryScenePreparationScreen.tsx`
- `src/features/projects/StoryScenePreparationScreen.module.css`
- `src/features/projects/story-scene-preparation-model.ts`
- `src/main/services/story-scenes-service.ts`
- `tests/app/story-scene-preparation-screen.test.tsx`
- `tests/main/services/story-scenes-service.test.ts`

Focus:

- Rework hierarchy around location, participants, opening situation, and optional guidance.
- Replace ambiguous text entry where structured selection already exists.
- Clarify NPC agent selection and remove duplicated/confusing agent input.
- Make file/canon references feel optional and low-friction.
- Improve validation so errors point to the exact missing scene material.
- Preserve explicit confirmation before play starts.

Acceptance:

- The screen clearly answers: where are we, who is present, what is happening, what can matter.
- Required Slice of life fields are obvious.
- Agent selection does not require manually typing entity ids or hidden names.
- Scene confirmation routes to playable mode with no dead-end "ready" screen.

## Stage D - Play Screen Rework

Purpose: make the active scene feel like interactive fiction first and diagnostics second.

Likely files:

- `src/features/story/StorySessionScreen.tsx`
- `src/features/story/StorySessionScreen.module.css`
- `src/features/story/story-session-model.ts`
- `tests/app/story-session-screen.test.tsx`
- `tests/e2e/ai-interactive-story-smoke.spec.ts`

Focus:

- Improve transcript visual hierarchy: narrator prose, player actions, choices, and turn actions should read differently.
- Keep the composer grounded in "what happens next" rather than generic chat input.
- Move secondary controls away from the main story reading path.
- Make scene state, codex, context, and completion available without overcrowding the header.
- Add empty/loading/error states that match Story language.
- Ensure mobile/narrow layouts do not collapse into button soup.

Acceptance:

- The active scene reads as a story workspace, not a debug chat.
- Main action path is obvious: read, act, optionally pick choices.
- Secondary diagnostics remain reachable.
- Existing story runtime behavior still works.

## Stage E - Choices And Player Action Rework

Purpose: make generated choices useful without taking control away from the player.

Likely files:

- `src/features/story/StorySessionScreen.tsx`
- `src/features/story/story-session-model.ts`
- `src/main/services/story-runtime-service.ts`
- `src/main/story/story-runtime-assembly.ts`
- `tests/app/story-session-screen.test.tsx`
- `tests/main/services/story-runtime-service.test.ts`

Focus:

- Make choice generation feel attached to a specific narrator beat.
- Show choice labels and action text clearly enough that users know what will be submitted.
- Preserve freeform action as the default escape hatch.
- Prevent stale choices from feeling current after later turns.
- Improve error states when the model returns invalid choice JSON.

Acceptance:

- Choices are visibly optional.
- Selecting a choice submits the intended action.
- Choices cannot drift from the narrator turn they belong to.
- Invalid choice generation fails gracefully.

## Stage F - Debug, Mechanics, And State Rework

Purpose: make mechanics inspectable for humans, not just JSON-valid for tests.

Likely files:

- `src/features/story/StorySessionScreen.tsx`
- `src/features/story/story-session-model.ts`
- `src/shared/story-state.ts`
- `src/main/story/story-state-delta-extractor.ts`
- `src/main/db/repositories/story-state.ts`
- `tests/shared/story-state.test.ts`
- `tests/main/story/story-state-delta-extractor.test.ts`
- `tests/main/story/story-state-repository.test.ts`

Focus:

- Replace raw debug rows with grouped sections: state before, changes, state after, choices, agent intents, errors.
- Show rejected state changes and extraction failures in plain language.
- Check rollback/regenerate behavior against state snapshots.
- Keep mechanics out of visible prose unless explicitly requested.

Acceptance:

- A user can understand why the story state changed.
- A developer can still inspect raw payloads when needed.
- Mechanics errors do not break playable narration.
- Rollback/regenerate does not leave forward-only state.

## Stage G - Completion Review Rework

Purpose: make ending a scene feel like deciding what becomes canon.

Likely files:

- `src/features/story/StorySceneCompletionReviewDialog.tsx`
- `src/features/story/StorySceneCompletionReviewDialog.module.css`
- `src/main/story/story-scene-completion.ts`
- `src/main/services/story-scenes-service.ts`
- `src/shared/story-completion.ts`
- `tests/app/story-session-screen.test.tsx`
- `tests/main/services/story-scenes-service.test.ts`

Focus:

- Rework the dialog into review sections with clear approve/edit/reject controls.
- Separate scene summary, memory promotion, canon event, and patch-note decisions.
- Make the applied count meaningful.
- Preserve rejected items in the review packet without promoting them.
- Ensure completed scenes are read-only but still inspectable.

Acceptance:

- The user can confidently decide what carries into future scenes.
- Approved items update project memory/canon only after explicit confirmation.
- Rejected items do not leak into project-level context.

## Stage H - Codex And Canon Rework

Purpose: make manual canon useful during play without overwhelming the scene.

Likely files:

- `src/features/story/StoryCodexDrawer.tsx`
- `src/features/story/StoryCodexDrawer.module.css`
- `src/main/services/story-codex-service.ts`
- `src/main/story/story-canon-context.ts`
- `tests/app/story-codex-drawer.test.tsx`
- `tests/main/services/story-codex-service.test.ts`

Focus:

- Improve entity/event/relation editing flows.
- Make visibility and status choices understandable.
- Clarify what enters narrator context.
- Avoid exposing technical DB concepts in user-facing labels.
- Keep Codex as a drawer unless repeated usage proves a dedicated screen is needed.

Acceptance:

- Users can add a character/location/event and know whether it affects the narrator.
- Context diagnostics reflect canon inclusion.
- Archived/private/non-visible canon stays out of narrator context.

## Stage I - Character Agent Rework

Purpose: keep agents powerful but optional and understandable.

Likely files:

- `src/features/projects/StoryScenePreparationScreen.tsx`
- `src/features/story/StoryCodexDrawer.tsx`
- `src/main/story/story-character-agent-runner.ts`
- `src/main/services/story-character-agents-service.ts`
- `src/shared/story-character-agents.ts`
- `tests/app/story-scene-preparation-screen.test.tsx`
- `tests/main/services/story-character-agents-service.test.ts`

Focus:

- Make "agent enabled", "agent selected for this scene", and "character participates" distinct.
- Avoid exposing private notes anywhere outside safe backend/debug paths.
- Show sanitized agent intent in story debug in readable form.
- Keep same-model limitation explicit in code/docs, not noisy in the main UI.

Acceptance:

- Users can run Story with no agents.
- Selecting an agent for a scene is clear and reversible.
- Private agent context does not leak into narrator context, debug UI, or metadata returned to renderer.

## Stage J - Runtime Prompt And Narrative Quality Rework

Purpose: improve story output quality after the UI loop is understandable.

Likely files:

- `src/main/services/story-runtime-service.ts`
- `src/main/story/story-runtime-context.ts`
- `src/main/story/story-runtime-assembly.ts`
- `src/main/story/story-canon-context.ts`
- `tests/main/services/story-runtime-service.test.ts`

Focus:

- Audit narrator prompt for tone, role, scene setup usage, mechanics handling, and anti-chat behavior.
- Ensure story settings from project creation actually shape runtime behavior.
- Ensure scene preparation has more weight than generic project memory.
- Keep choices as a separate compact request.
- Improve invalid/partial provider response handling.

Acceptance:

- The narrator stays in story mode.
- Project premise, tone, player role, scene setup, mechanics, canon, files, and memory appear in the intended priority order.
- Runtime failures are visible and recoverable.

## Stage K - Verification And Documentation

Purpose: keep each repair slice shippable.

Likely files:

- `tests/app/*story*.test.tsx`
- `tests/main/story/*.test.ts`
- `tests/main/services/story-*.test.ts`
- `tests/e2e/ai-interactive-story-smoke.spec.ts`
- `00wiki/ai-interactive-story.md`
- this plan

Required verification for each completed slice:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
```

When a slice changes user-facing Electron behavior, also run the app and verify the concrete scenario manually.

Acceptance:

- Tests cover the fixed behavior, not just the old happy path.
- Wiki matches shipped behavior after user-facing changes.
- This plan records completed fixes and remaining issues.

## Defect Log

### STORY-REWORK-001 - Story Wizard Settings Step Is Wrong Level

Area: story project creation.

Symptom: when creating an `interactive-story` project, the wizard enters a generic `Рабочие возможности` settings step that mixes old Chat toggles, template display, and serious story-base fields: `Завязка`, `Тон`, and `Роль игрока`.

Expected: the wizard should stay small. For Story projects, template selection can happen on the project page, and premise/tone/player-role setup belongs in a dedicated project-level flow with AI assistance. Story memory should not be user-disabled during creation because the mode depends on memory/continuity. File RAG is optional and should not be presented as a default story creation toggle.

Repro: create a new project, select `Story`, proceed through details, provider, and model, then inspect the `Настройки` step shown before confirmation.

Severity: P1. The project can still be created, but the creation flow teaches the wrong mental model and asks for heavyweight decisions in a cramped generic wizard.

Likely files:

- `src/features/projects/NewProjectScreen.tsx`
- `src/features/projects/NewProjectScreen.module.css`
- `src/features/projects/new-project-wizard-model.ts`
- `src/shared/i18n/resources.ts`
- `tests/app/new-project-screen.test.tsx`
- `tests/app/new-project-wizard-model.test.ts`
- `tests/main/services/backend-services.test.ts`

Acceptance:

- The Story creation wizard no longer shows the generic settings step with template, premise, tone, player role, memory, or files.
- Story project creation can go from model selection directly to confirmation, then create the project.
- Story creation payload still stores safe defaults needed to open a draft Story project.
- Memory is enabled for Story by default and is not exposed as a creation-time toggle.
- File/RAG availability is not exposed in this wizard step; any future story reference workflow is handled inside the project/scene flow.
- Existing Chat creation keeps its current settings behavior unless a separate defect changes it.
- Tests cover the Story-specific step sequence and payload defaults.

Verification:

- Component/model tests prove Story skips the settings step while Chat does not.
- Service tests prove Story defaults are persisted.
- Manual smoke: create a Story project and confirm the wizard never asks for premise/tone/player-role before project creation.

### STORY-REWORK-002 - Story Project Creation Opens A Scene Too Early

Area: story project creation and routing.

Symptom: after creating an `interactive-story` project, the app immediately navigates to the first session/scene preparation screen. This behavior was inherited from Chat, where a default session is useful.

Expected: Story project creation should land on the project/story configuration page. A Story session is a scene, so it should be created only after the project has enough starter lore, memory, codex, template/configuration, and user intent to begin a scene.

Repro: create a new project, select `Story`, finish the wizard, observe that the route goes directly to `/projects/:projectId/sessions/:sessionId` and shows `Подготовка сцены`.

Severity: P1. The app forces users into scene creation before the story base exists, which breaks the intended mental model for Story projects.

Likely files:

- `src/features/projects/NewProjectScreen.tsx`
- `src/features/projects/ProjectScreen.tsx`
- `src/features/projects/ProjectSessionScreen.tsx`
- `src/app/routing/routePaths.ts`
- `src/main/services/projects-service.ts`
- `src/shared/ipc/contracts.ts`
- `tests/app/new-project-screen.test.tsx`
- `tests/app/project-screen.test.tsx`
- `tests/main/services/projects-service.test.ts`
- `tests/main/services/backend-services.test.ts`
- `tests/e2e/ai-interactive-story-smoke.spec.ts`

Acceptance:

- Creating a Story project navigates to `/projects/:projectId`, not directly to a session route.
- The backend Story creation path no longer creates a draft scene/session as a side effect, unless the accepted compatibility path requires returning `defaultSession: null` first.
- The project page can represent a Story project with no sessions and gives the user an explicit path to configure the story base and create a scene later.
- Chat project creation still creates/opens a default chat session.
- Tests cover Story creation without auto-session and Chat creation with default session.

Verification:

- Service tests prove no Story session is created on project creation.
- Component tests prove Story creation navigates to project page.
- Manual smoke: create a Story project and confirm the next screen is the project/story configuration surface, not `Подготовка сцены`.

### STORY-REWORK-003 - Story Project Page Is Still A Chat Project Page

Area: story project hub and story configuration.

Symptom: the Story project route currently uses the same generic project screen as Chat: header actions, project settings/memory/search, and a session list. This makes scenes look like ordinary chat sessions and leaves no proper place for configuring the story base.

Expected: an `interactive-story` project should open to a Story control center. The page should prioritize configuring story/lore/canon/mechanics/reference material, then creating scenes. Sessions are scenes, not the primary unit of project setup.

Key design direction: every serious lore/entity/settings area should open in its own focused workbench/window. Each workbench should combine structured fields with AI assistance: a chat/tool panel where the user can tell an assistant what to change, and the assistant can propose/apply typed edits to the relevant lore fields after user review.

Repro: open an `interactive-story` project route after creation or from the project list and observe that it renders the generic project/session hub instead of a Story-specific control center.

Severity: P1. The app has the wrong project-level mental model for Story, even before scene play begins.

Likely files:

- `src/features/projects/ProjectScreen.tsx`
- `src/features/projects/ProjectWorkspace.module.css`
- `src/features/story/StoryCodexDrawer.tsx`
- new Story project hub/workbench components under `src/features/story`
- `src/shared/i18n/resources.ts`
- `tests/app/project-screen.test.tsx`
- future Story hub/workbench tests

Acceptance:

- `ProjectScreen` delegates `interactive-story` projects to a Story-specific hub.
- Story hub does not lead with the generic session list.
- Story hub presents project-base configuration areas and scene creation as separate concepts.
- Lore/configuration areas open dedicated workbenches/windows.
- Workbenches support structured fields first and are designed to add AI assistant/tool interactions safely.
- The assistant/tool concept includes reviewable changes before durable canon/lore updates.
- Chat project behavior is unchanged.

Verification:

- Component tests prove Story projects render the Story hub and Chat projects render the existing project hub.
- Manual smoke: create/open a Story project with zero scenes and configure/open at least one story-base area without being forced into scene preparation.

### STORY-REWORK-004 - New Story Projects Need A Draft Canvas Before Configuration

Area: story project hub, draft workflow, and AI-assisted story setup.

Symptom: the proposed Story Hub cannot just be a list of configuration panels. At the very beginning, the user may not yet know the template, genre, tone, pace, player role, or codex structure. They need a place to develop the rough story idea first.

Expected: after creating a Story project and choosing a template, the user can open a dedicated markdown draft workbench with an AI assistant chat. The assistant can help shape the draft, edit or propose changes to the canvas, summarize long discussions, and store/retrieve working memory. Only after the draft becomes coherent should the app guide the user into choosing/deriving genre, tone, pace, and structured lore/codex setup.

Revision: template selection is the exception. Until the app can generate templates dynamically, the Story route should present a full-screen template picker first. After a template is selected, only the draft entry/workbench should be active; deeper hub areas remain locked until a usable draft exists.

Key design direction: the assistant is not a one-shot field helper. It is a long-running assistant with tools for:

- reading canvas content;
- proposing canvas patches;
- applying approved canvas patches;
- summarizing the draft and chat;
- storing/retrieving working memory;
- extracting candidate lore/settings from the draft;
- proposing structured project configuration from the draft.

Repro: create a new Story project in the current implementation. The app goes straight into scene preparation or generic project/session UI and has no draft-first workspace.

Severity: P1. Without a draft-first workspace, the app forces premature structured choices and makes serious story setup cramped and artificial.

Likely files:

- new Story Hub components under `src/features/story`
- new Story draft/canvas components under `src/features/story`
- future assistant runtime/services under `src/main/services`
- future draft persistence under `src/main/story` or project settings/storage
- `src/shared/ipc/contracts.ts`
- `src/shared/i18n/resources.ts`
- tests for Story hub/draft assistant contracts and UI

Acceptance:

- New Story projects open to a setup flow where a markdown draft workbench is available before scene creation.
- Template selection is required before the Story Hub and draft entry become available.
- Genre/tone/pace/player-role setup is downstream from the draft, not required in the wizard.
- Only the draft entry/workbench is available immediately after template selection; scene creation and deeper configuration are blocked until the story has draft material.
- The draft assistant has a persistent conversation and context-management strategy.
- The assistant can use typed canvas/memory/lore tools, with user review before durable changes.
- The design handles large drafts by sectioning/summarizing/retrieving rather than assuming one story blob fits in context.

Verification:

- Component tests prove a new Story project with no scenes exposes the template picker first and the draft workbench entry after template selection.
- Service/contract tests eventually prove draft assistant tools are typed and cannot silently write durable lore/canon without approval.
- Manual smoke: create a Story project, write draft text, ask the assistant to revise part of it, review/apply the proposed canvas change, and proceed to a later configuration step.

### STORY-REWORK-005 - Story Hub Needs A Blocking Template Gate

Area: story project hub and template selection.

Symptom: removing template selection from the creation wizard leaves the new Story Hub without a required starting template. That is too loose while the app has no dynamic template generation.

Expected: after creating a Story project, the user lands on a full-screen template picker. If no template is selected, the regular Story Hub is not visible. The initial available template can be `Slice of life`, shown in a template list with detailed description. Once selected, the hub unlocks only a draft entry that opens a separate draft workbench/window. Other areas stay blocked until the draft exists and can drive configuration.

Severity: P1. Without this gate, downstream mechanics/configuration has no stable template assumptions; with template selection in the wizard, creation becomes cramped again. The gate keeps creation light while preserving template structure.

Likely files:

- future Story Hub components under `src/features/story`
- `src/shared/story-settings.ts`
- `src/shared/ipc/contracts.ts`
- `src/main/services/projects-service.ts`
- future template-selection persistence/service code
- `tests/app/story-*.test.tsx`
- `tests/shared/ipc-contracts.test.ts`

Acceptance:

- Story creation wizard does not ask for template.
- Story setup shows a full-screen template picker until a template is selected.
- After selecting a template, the Story Hub becomes visible and shows draft as a control entry, not inline content.
- Opening the draft entry shows a dedicated draft workbench/window.
- Scene creation and deeper configuration stay unavailable until a draft exists.
- The selected template is persisted on the project and can seed mechanics/configuration defaults.

Verification:

- Component tests prove the Story route shows the full-screen template picker for an untemplated project.
- Component/service tests prove selecting `Slice of life` persists the template and unlocks the draft entry/workbench.
- Manual smoke: create Story project, select template, then see the Story Hub draft entry.

### STORY-REWORK-006 - Template Picker And Draft Must Not Be Inline Hub Content

Area: story setup flow and Story Hub.

Symptom: the initial template gate was rendered as a small block inside the Story Hub, and the draft placeholder/content was rendered directly on the hub. This still made the hub feel like a cramped settings page instead of a project control panel.

Expected: before template selection, the whole project area is a template picker with a left template list and right-side details. After template selection, Story Hub becomes a control panel. Draft is one of its entries and opens a dedicated draft screen/workbench route; draft content is not displayed inline on the hub or squeezed into a modal.

Severity: P1. The core flow still teaches the wrong project-level mental model.

Acceptance:

- Unconfigured Story projects render only the template selection screen, not Story Hub.
- Template selection screen has a list of templates and a detailed description area.
- Configured Story Hub shows a draft entry/button, not the draft body.
- Clicking the draft entry navigates to a dedicated draft screen/workbench route, not a modal.

Verification:

- Component tests cover the full-screen template picker, draft tile, and draft route/workbench.
- E2E smoke enters through the full-screen template picker and continues after the draft tile appears.

### STORY-REWORK-007 - Draft Workbench Needs Its Own Screen And Assistant

Area: story draft workflow and AI assistant.

Symptom: opening the draft from Story Hub in a modal cannot support the intended MD editor plus long-running AI assistant chat, and it keeps treating the draft like a small settings field.

Expected: draft editing happens on a separate screen/route. The screen has a Markdown editor/canvas and an assistant chat panel backed by a persistent service session. The assistant conversation must have history and can refresh its system prompt with the current draft before sending. Canvas-editing tools remain a follow-up, but the first implementation must not be a throwaway one-message helper.

Severity: P1. The first real Story workspace needs room for drafting and assistant collaboration.

Acceptance:

- Story Hub only shows a draft tile/button; no draft text is displayed there.
- Clicking the draft tile opens `/projects/:projectId/story/draft`.
- The draft screen loads and saves `storySetup.draftMarkdown` through typed IPC.
- The draft screen creates or reuses a persistent `draft-assistant` session.
- The assistant panel loads session history and sends via `chatRuntime:sendMessage`.
- Before sending, the assistant session prompt is refreshed with the current draft, truncated safely for prompt limits.
- The implementation does not silently write lore/canon/settings from assistant text.

Verification:

- Component tests cover route navigation, draft saving, assistant session creation, prompt refresh, and sending.
- Contract/preload/IPC/service tests cover `projects:updateStoryDraft`.
- Smoke keeps the project-creation/template path green.

### STORY-REWORK-008 - Draft Assistant Must Be A Real Sidebar With Per-Chat Runtime Settings

Area: story draft workflow, assistant UI, model runtime settings, and persistence.

Symptom: the draft assistant was rendered as a second panel inside the editor workbench, which made the editor cramped and repeated visible Markdown labels. The assistant composer was also bare-bones and could not choose a provider/model or tune sampling for this specific story-assistant chat.

Expected: the draft screen should keep the Markdown canvas as the main workbench. The assistant should open as a right sidebar using the same shell behavior as Chat drawers, so the main container shifts when the assistant is open. Assistant runtime settings must be stored separately per project/chat key because Story will need multiple assistant chats for different lore/configuration entities.

Severity: P1. The draft workspace is the first serious Story editing surface, so cramped inline assistant UI and global/project-only model settings create the wrong interaction model.

Likely files:

- `src/features/story/StoryDraftScreen.tsx`
- `src/features/story/StoryDraftAssistantDrawer.tsx`
- `src/app/state/ui-store.ts`
- `src/app/shell/AppShell.tsx`
- `src/shared/ipc/contracts.ts`
- `src/shared/lib/electron-api.ts`
- `src/preload/index.ts`
- `src/main/db/schema.ts`
- `src/main/db/repositories/project-ai-chat-settings.ts`
- `src/main/services/project-ai-chat-settings-service.ts`
- `src/main/services/chat-runtime-service.ts`
- `src/main/chat/runtime-model-selection.ts`
- `src/main/providers/openai-compatible-adapter.ts`

Acceptance:

- The draft editor no longer shows visible duplicate `Markdown` / `Markdown черновика` text while keeping an accessible editor label.
- The draft assistant is opened from the draft screen action bar and appears as a right sidebar, not an inline panel or modal.
- Opening the assistant sets the shell side-drawer state and shifts the main canvas.
- The assistant composer uses the shared composer surface and includes provider, model, temperature, and Top P controls.
- Provider/model/sampling settings persist in a separate `project_ai_chat_settings` table keyed by `project_id` and `chat_key`.
- `chatRuntime:sendMessage` can accept runtime model/sampling settings and use them for this assistant send without changing the whole project configuration.
- OpenAI-compatible chat requests forward runtime `temperature` and `top_p`.

Verification:

- Component tests cover sidebar opening, canvas shifting, accessible editor label, assistant sending, and settings persistence.
- Contract/preload/IPC/repository tests cover project AI chat settings.
- Provider adapter tests cover sampling forwarding.

### STORY-REWORK-009 - Draft Assistant Must Edit The Canvas Through Reviewable Tools

Area: story draft workflow, assistant tools, and canvas review UX.

Symptom: the draft assistant could answer with a rewritten Markdown block in chat, but the canvas itself did not change and the user had no diff or per-change approval flow. This makes the assistant feel like an advice bot instead of a workbench assistant.

Expected: the assistant supports both ordinary discussion and canvas editing. Discussion mode must answer in text and must not call canvas-edit tools. Edit mode must produce a typed `draft.propose_patch` tool proposal containing a summary and the full revised Markdown. The draft screen converts that tool proposal into a canvas diff where each hunk can be accepted or rejected separately, plus accept-all/reject-all controls.

Severity: P1. The first Story workbench depends on trustworthy AI-assisted editing; dumping revised text into chat is not enough.

Acceptance:

- The assistant has explicit `Обсудить` and `Править` modes.
- The system prompt explains both modes and warns models not to call `draft.propose_patch` by default.
- Discussion mode can keep normal chat behavior.
- Edit mode treats canvas changes as typed tool proposals, not freeform assistant text.
- Tool proposals render as reviewable diffs on the main canvas.
- Each diff hunk can be accepted or rejected individually.
- The assistant sidebar shows only a short proposal summary for tool calls, not the full revised draft.

Verification:

- Component tests cover discussion-mode prompt guardrails.
- Component tests cover an edit-mode `draft.propose_patch` response becoming a canvas diff.
- Component tests cover accepting a proposed hunk into the Markdown editor.
- Typecheck and lint remain green.

### STORY-REWORK-010 - Story Hub Should Be A Full-Canvas Lore Map

Area: story project hub and lore/navigation UX.

Symptom: the Story Hub as a panel/tile page still spends too much screen space on controls. It does not yet feel like the main project cockpit for a story.

Expected: after template selection, the hub should be primarily a full-screen canvas map. Layer icon buttons switch the visible object map: characters, locations, relations, scenes, and memory. The right sidebar appears only on demand after selecting a node and provides a quick preview, AI entry point, and tool entry points. Deep editing of nodes happens in separate screens/workbenches, following the draft screen pattern.

Severity: P1. The hub is the main mental model for story configuration; keeping it as panels fights the intended workflow.

Acceptance:

- Configured Story projects render a full-canvas map instead of an inline card grid.
- Layer buttons switch visible map nodes without opening sidebars.
- Selecting a map node opens an on-demand right quick-inspector sidebar.
- The sidebar contains summary, AI, and tools tabs/entry points.
- AI and tools inside a node inspector operate only on the selected node.
- AI and tools opened from the layer-level toolbox operate on all objects in the currently selected layer.
- The draft remains a separate screen and is reachable from the hub rail.
- Deep node editing is represented as separate-screen navigation/entry points, not inline forms.
- This slice may use static/candidate nodes until real lore extraction and durable Story entities are implemented.

Verification:

- Component tests cover the canvas region, layer toolbar, layer switching, node sidebar, and draft navigation.
- Manual smoke: open a configured Story project, switch layers, select/close a node sidebar, and confirm the main canvas remains the primary surface.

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

## Next Action

Evaluate `STORY-REWORK-010` in the app: tune the full-canvas Story Hub layout, decide whether the left layer rail feels right, then design the first real node workbench and lore extraction flow from the draft.

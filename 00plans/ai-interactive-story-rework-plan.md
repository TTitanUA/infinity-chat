# AI Interactive Story Rework Plan

> Status: completed rework plan, started 2026-05-26, closed 2026-06-11.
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

- `src/features/story/StorySceneScreen.tsx`
- `src/features/story/story-scene-screen-content.tsx`
- `src/features/story/story-scene-screen-ui.tsx`
- future focused model helpers under `src/features/story`
- `src/features/story/StoryCodexDrawer.tsx`
- `src/main/story/story-character-agent-runner.ts`
- `src/main/services/story-character-agents-service.ts`
- `src/shared/story-character-agents.ts`
- `tests/app/story-scene-screen-*.test.tsx`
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

Closure:

- Stage K is complete for this rework cycle. The completed repair slices recorded their focused and final
  verification gates, the Story wiki was updated where shipped behavior changed, and the final Stage J closure
  pass confirmed the runtime/narrative-quality fixes with real generated scenes.
- Future Story work should start from a new defect, backlog item, or roadmap document instead of extending this
  completed rework plan in place.

## Plan Archive Note

This file is the final retained `00plans` index for the completed AI Interactive Story rework. Historical
per-slice implementation plans, defect logs and rough plans were removed from `00plans` after completion; git
history keeps their detailed records if a future audit needs them.

## Next Action

Use `00docs/ai-interactive-story-legacy-summary.md` before picking the next Story implementation slice.
`STORY-REWORK-010` and the Story lines/readiness work are now implementation history, not the next active
task.

Stage D's play-surface/session-tools slices and Stage E's choices lifecycle slice are complete: the scene now
reads more like an interactive story surface, secondary tools are grouped away from the main read/act path,
and generated choices no longer feel current after later turns. Stage E's backend selected-choice guard is
also complete: stale, unknown, malformed, incomplete, and spoofed selected choices now fail before the player
turn is appended.

Stage F's debug/state surface slices are complete: turn debug details now open as grouped story diagnostic
sections with readable summaries, raw payloads remain available for secondary inspection, and scene-state plus
subjective proposal diagnostics now surface rejected changes, extraction errors, proposal review status counts
and quality counts in plain language.

Stage F's branching integrity slice is complete: rollback and regenerate now have regression coverage proving
legacy branch-linked scene-state deltas are removed with deleted branches and the current scene-state snapshot
falls back to the remaining branch state through existing cascades.

Recommended next code stage: start Stage G with a focused completion review plan. Make ending a scene feel like
deciding what becomes canon: group scene summary, memory promotion, canon event and patch-note decisions into
clear review sections, preserve explicit approve/reject behavior, and keep durable canon/memory writes behind
the existing user-facing completion confirmation.

Stage G's completion review surface slice is complete: scene completion review now shows sectioned canon
decisions with counts for scene summary, memory promotion, canon events and patch notes while preserving the
existing explicit apply confirmation and backend promotion behavior.

Recommended next code stage: start Stage H with a focused Codex/canon clarity plan. Make manual canon entries
and visibility/status choices easier to understand during play, clarify what enters narrator context, and keep
Codex as a drawer unless repeated use proves it needs a dedicated screen.

Stage H's Codex context clarity slice is complete: Codex rows now show narrator-context inclusion for
entities, events and relations; visibility/status options explain their canon effect while preserving raw enum
values; and relation context uses the existing all-entities Codex list so non-character endpoints are resolved
against the same visibility/status rules as backend canon context.

Stage I's first Character Agent clarity slice is complete: scene preparation now distinguishes participants,
player/AI controllers and character-agent availability while keeping runtime/provider behavior and private
agent context unchanged.

Stage I's character-agent debug/readability slice is complete: turn debug details now show readable sanitized
agent intent rows, raw debug display redacts character-agent image target ids, and renderer metadata parser
coverage rejects private character-agent fields.

Stage I's character-agent same-model clarity slice is complete: runtime coverage now locks character-agent
hidden passes to the same Story response-plan provider/model as the narrator, scene preparation states that
separate per-character models are not selected there, and the wiki documents the v1 limitation.

Stage J's runtime narrative quality first slice is complete: narrator prompt policy now lives in a focused
Story domain module, direct prompt contract coverage locks scene-first/anti-chat/choice-separation behavior,
and provider context assembly coverage locks narrator prompt, Story canon, recent turns and transient
instructions in priority order.

Stage J's narrator output guardrails slice is complete: obvious non-story provider outputs - empty responses,
service JSON/code blocks, inline choices and debug/state metadata - now fail as recoverable narrator turn
errors before completed events. Bad output is preserved on the failed assistant message for diagnostics, while
subjective extraction and memory extraction are skipped for that rejected turn.

Stage J's narrator failed-turn retry UX slice is complete: the latest failed narrator turn can be retried from
the transcript through the existing `storyRuntime:regenerateAssistantMessage` path, with replacement messages
upserted into the play screen and normal post-turn jobs resuming only after successful replacement prose.

Stage J's narrative quality diagnostics slice is complete: low-quality but valid narrator prose now receives
soft `story.narrativeQuality` metadata and a `Качество прозы` debug section without failing the turn, skipping
memory, or suppressing subjective extraction.

Stage J's narrator prompt tuning slice is complete: the narrator prompt now covers the same soft failure
families tracked by diagnostics - chat framing, model/meta commentary and instruction echo - plus
player-action request drift as prompt policy, while removing echo-prone diagnostic phrases from the visible
policy text.

Stage J's narrative quality debug summary slice is complete: Story turn debug details now aggregate the last
10 completed narrator turns already loaded in the transcript, showing inspected turn count, warning turn count
and deterministic signal counts without adding IPC, preload or backend storage.

Stage J's real-provider closure pass is complete: real Story smoke scenes were run with
`gemma4-26b-a4b-uncensored-hauhaucs-balanced` after the narrator quality and character-agent normalization
slices. The character-agent private-notes scene completed 2 turns with all personal agent runs `ok`; the
narrative-quality pressure scene completed 2 turns with no `chatty-assistant`, `meta-commentary` or
`instruction-echo` signals; both scenes reported no mechanics errors. Stage J is closed unless a future
real-scene defect produces a new recurring runtime/narrative-quality signal.

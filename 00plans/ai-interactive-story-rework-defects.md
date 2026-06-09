# AI Interactive Story Rework Defect Log

Source index: `00plans/ai-interactive-story-rework-plan.md`.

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

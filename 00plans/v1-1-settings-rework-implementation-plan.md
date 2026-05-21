# Infinity Chat v1.1 Settings Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Follow TDD: write or update the failing test first, run it red, implement, then run it green.

**Goal:** turn Settings into a real routed application screen with implemented provider management, app-level model selection, a memory-settings placeholder, and a simplified tab structure.

**Architecture:** keep renderer access through typed preload IPC. Canonical provider/model/settings data stays in Postgres through main-process services; renderer state is only transient UI state. Settings becomes a full route at `/settings`, while command palette/title bar navigate to that route instead of opening a modal overlay.

**Tech Stack:** Electron, React, TypeScript, TanStack Router, TanStack Query, Zod IPC contracts, Kysely/Postgres repositories, CSS modules, Vitest, React Testing Library, Playwright Electron smoke for routed UX.

---

## Product Decisions

- Settings is a dedicated screen, not a modal overlay.
- The Settings tab list is reduced to: `Общие`, `Провайдеры`, `Модели`, `Память`.
- `Интерфейс` tab is removed. Language and theme live in `Общие`.
- `Эксперт` tab is removed. Diagnostics/background jobs remain available through existing shell/command palette surfaces, not Settings.
- Settings mode selector remains only on `Общие`. It must not render on `Провайдеры`, `Модели`, or `Память`.
- `Провайдеры` is implemented, not a placeholder row gated by mode.
- `Модели` implements app-level model selection.
- `Память` is a settings page placeholder for now because there are no memory settings yet. Memory review/drawer is a separate workflow and must not be opened from Settings.

## File Map

### Routed Settings Screen

- Modify: `src/app/shell/TitleBar.tsx`
  - Change Settings button from `openOverlay('settings')` to route navigation to `/settings`.
- Modify: `src/features/command-palette/command-palette-model.ts`
  - Change settings command from overlay action to route action.
  - Update description to mention only `Общие`, `Провайдеры`, `Модели`, `Память`.
- Modify: `src/app/state/ui-store.ts`
  - Remove `settings` from `UiOverlay` after no callers remain.
- Modify: `src/app/shell/GlobalOverlayHost.tsx`
  - Remove `SettingsOverlay` rendering.
- Delete or stop exporting: `src/features/settings/SettingsOverlay.tsx`.
- Modify: `src/features/settings/index.ts`.
- Modify: `src/features/settings/SettingsSurface.tsx`
  - Make `onClose` unnecessary for routed Settings.
  - Remove modal-only close button and footer actions from routed view.
  - Keep shared content component if tests still need a surface wrapper.
- Modify: `src/features/settings/SettingsScreen.tsx`.
- Modify: `src/features/settings/SettingsScreen.module.css`
  - Replace modal dimensions with route-page layout.
  - Keep a bounded content width, but no backdrop, dialog footer, or modal close affordance.
- Modify tests:
  - `tests/app/shell.test.tsx`
  - `tests/app/command-palette-model.test.ts`
  - `tests/app/command-palette.test.tsx`
  - `tests/app/routing.test.tsx`
  - `tests/app/settings-surface.test.tsx`
  - `tests/app/settings-state.test.tsx`
  - `tests/e2e/first-launch-chat-smoke.spec.ts`
  - `tests/e2e/ux-polish.spec.ts`

### Settings Tabs And Panels

- Modify: `src/features/settings/settings-panels.tsx`
  - Keep `general`, `providers`, `models`, `memory`.
  - Remove `interface` and `expert` tabs/panels.
  - Keep settings mode selector inside `GeneralPanel` only.
  - Replace `MemoryPanel` with an empty placeholder.
- Modify: `src/shared/i18n/resources.ts`
  - Remove unused settings tab labels for interface/expert if no longer referenced.
  - Add placeholder text for memory settings.
- Modify tests:
  - `tests/app/settings-surface.test.tsx`
  - `tests/app/settings-state.test.tsx`

### Providers

- Modify: `src/shared/ipc/contracts.ts`
  - Add `providers:updateOpenAiCompatible`.
  - Add `providers:setEnabled`.
  - Keep `providers:saveOpenAiCompatible` as create-only.
- Modify: `src/preload/index.ts`
  - Expose new provider IPC methods.
- Modify: `src/main/ipc/register-ipc-handlers.ts`
  - Register and validate the new provider channels.
- Modify: `src/main/services/providers-service.ts`
  - Implement update for existing OpenAI-compatible providers using `repositories.providers.updateProvider`.
  - Implement enable/disable toggle using `repositories.providers.updateProvider`.
  - Reuse existing probe and sync logic.
  - Keep API keys redacted in all renderer DTOs.
- Modify: `src/main/providers/openai-compatible-settings.ts`
  - Reuse existing parsing/redaction.
  - Ensure updates preserve existing API key when the edit form submits an empty masked secret intentionally.
- Modify: `src/features/settings/settings-panels.tsx`
  - Replace provider placeholder with real provider list and form flow.
- Create: `src/features/settings/provider-settings-model.ts`
  - Pure helpers for redacted settings, provider location labels, form defaults, validation, and masked API key behavior.
- Modify tests:
  - `tests/shared/ipc-contracts.test.ts`
  - `tests/preload/domain-api.test.ts`
  - `tests/main/ipc/register-ipc-handlers.test.ts`
  - `tests/main/services/provider-settings-service.test.ts`
  - `tests/app/settings-surface.test.tsx`

### Models

- Modify: `src/shared/ipc/contracts.ts`
  - Add a typed app model selection contract instead of using raw JSON from the renderer:
    - `models:getDefaultSelection`
    - `models:setDefaultSelection`
  - Shape:
    - `providerId: string | null`
    - `chatModelId: string | null`
    - `embeddingModelId: string | null`
- Create: `src/main/services/model-selection-service.ts`
  - Persist selection in `app_settings` under one key, for example `defaultModels`.
  - Validate selected provider exists, is enabled, and selected model ids belong to that provider.
  - Require `chatModelId` to be a `chat` model when not null.
  - Require `embeddingModelId` to be an `embedding` model when not null.
- Modify: `src/main/services/index.ts`
  - Construct and expose the model selection service.
  - Pass the service or its resolver into chat runtime.
- Modify: `src/main/ipc/register-ipc-handlers.ts`.
- Modify: `src/preload/index.ts`.
- Modify: `src/features/settings/settings-panels.tsx`
  - Implement `Модели` tab as app default model selection.
  - Load providers, models for the selected provider, and current selection.
  - Save selection explicitly.
  - Show empty state if there are no enabled providers or no synced chat models.
- Modify: `src/features/projects/NewProjectScreen.tsx`
  - Preselect provider/chat model from app default selection when creating a new chat project.
  - Keep the user able to change project-specific provider/model during creation.
- Modify: `src/main/services/chat-runtime-service.ts`
  - Use project provider/model first.
  - If an existing project has no provider/model, fall back to app default selection.
  - Keep the current user-facing error if neither project nor default selection can resolve a chat model.
- Modify tests:
  - `tests/shared/ipc-contracts.test.ts`
  - `tests/preload/domain-api.test.ts`
  - `tests/main/ipc/register-ipc-handlers.test.ts`
  - `tests/main/services/chat-runtime-service.test.ts`
  - `tests/app/settings-surface.test.tsx`
  - `tests/app/new-project-screen.test.tsx`

## Task 1: Move Settings To A Dedicated Screen

**Files:**
- Modify: `src/app/shell/TitleBar.tsx`
- Modify: `src/features/command-palette/command-palette-model.ts`
- Modify: `src/app/state/ui-store.ts`
- Modify: `src/app/shell/GlobalOverlayHost.tsx`
- Modify: `src/features/settings/SettingsOverlay.tsx`
- Modify: `src/features/settings/index.ts`
- Modify: `src/features/settings/SettingsSurface.tsx`
- Modify: `src/features/settings/SettingsScreen.tsx`
- Modify: `src/features/settings/SettingsScreen.module.css`
- Test: listed routed settings tests above.

- [x] **Step 1: Write failing tests**
  - `tests/app/shell.test.tsx`: clicking the title-bar settings button navigates to `/settings`, and no settings dialog appears.
  - `tests/app/command-palette-model.test.ts`: settings command action is `{ type: 'route', to: routePaths.settings }`.
  - `tests/app/command-palette.test.tsx`: selecting settings command navigates and leaves `activeOverlay` null.
  - `tests/app/settings-surface.test.tsx`: routed settings has heading `Настройки` but no `Готово`, `Отмена`, or close button.

- [x] **Step 2: Run red**

```powershell
npm test -- tests/app/shell.test.tsx tests/app/command-palette-model.test.ts tests/app/command-palette.test.tsx tests/app/settings-surface.test.tsx
```

Expected: tests fail because Settings still opens as an overlay/dialog.

- [x] **Step 3: Implement routed Settings**
  - Use TanStack Router navigation for title-bar Settings.
  - Change command palette Settings to a route command.
  - Remove Settings from global overlay host and `UiOverlay`.
  - Remove modal footer/close UI from routed Settings.

- [x] **Step 4: Run green**

```powershell
npm test -- tests/app/shell.test.tsx tests/app/command-palette-model.test.ts tests/app/command-palette.test.tsx tests/app/routing.test.tsx tests/app/settings-surface.test.tsx
```

Expected: route navigation works; no Settings dialog is rendered.

## Task 2: Simplify Settings Navigation

**Files:**
- Modify: `src/features/settings/settings-panels.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Modify: `tests/app/settings-surface.test.tsx`
- Modify: `tests/app/settings-state.test.tsx`

- [x] **Step 1: Write failing tests**
  - Settings tabs are exactly `Общие`, `Провайдеры`, `Модели`, `Память`.
  - `Интерфейс` and `Эксперт` tabs are absent.
  - Settings mode selector is visible only on `Общие`.
  - After selecting `Expert` on `Общие`, switching to `Провайдеры` still hides the selector.

- [x] **Step 2: Run red**

```powershell
npm test -- tests/app/settings-surface.test.tsx tests/app/settings-state.test.tsx
```

Expected: tests fail while old tabs or mode row still render outside General.

- [x] **Step 3: Implement tab cleanup**
  - Remove `interface` and `expert` tab definitions.
  - Remove unused panel branches.
  - Keep theme and language rows in General.
  - Keep mode selector inside General only.

- [x] **Step 4: Run green**

```powershell
npm test -- tests/app/settings-surface.test.tsx tests/app/settings-state.test.tsx
```

Expected: simplified navigation passes.

## Task 3: Implement Providers Tab

**Files:**
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/main/services/providers-service.ts`
- Modify: `src/main/providers/openai-compatible-settings.ts`
- Create: `src/features/settings/provider-settings-model.ts`
- Modify: `src/features/settings/settings-panels.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Test: provider IPC/service/preload/app tests.

- [x] **Step 1: Write failing IPC/service tests**
  - `providers:updateOpenAiCompatible` rejects external providers without API key or accepted notice.
  - `providers:updateOpenAiCompatible` updates name/baseUrl/location/enabled/settings for an existing `openai-compatible` provider.
  - `providers:setEnabled` toggles provider enabled state.
  - provider DTO still redacts API key.

- [x] **Step 2: Run red**

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/provider-settings-service.test.ts
```

Expected: new channels are missing.

- [x] **Step 3: Implement provider backend**
  - Add IPC contracts and preload methods.
  - Add service methods using existing repository update support.
  - Preserve API key on edit when the renderer sends a sentinel value such as `__keep_existing__`.
  - Keep probe and sync model behavior unchanged.

- [x] **Step 4: Write failing provider UI tests**
  - `Провайдеры` tab has no settings mode selector.
  - Existing providers render without secrets.
  - `Добавить провайдера` opens a form for OpenAI-compatible provider.
  - Local provider can be saved without API key.
  - External provider requires API key and accepted external-data notice.
  - Probe shows model counts.
  - Sync models calls `providers:syncModels`.
  - Enable/disable toggle calls `providers:setEnabled`.

- [x] **Step 5: Run red**

```powershell
npm test -- tests/app/settings-surface.test.tsx
```

Expected: provider form controls do not exist yet.

- [x] **Step 6: Implement provider UI**
  - Provider list with name, kind, location, base URL, enabled status, model count when available.
  - Add/edit form with name, base URL, API key, local/external location, timeout, external notice checkbox.
  - Actions: `Проверить`, `Сохранить`, `Синхронизировать модели`, enable/disable.
  - No mode selector on this tab.

- [x] **Step 7: Run green**

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/provider-settings-service.test.ts tests/app/settings-surface.test.tsx
```

Expected: provider backend and UI tests pass.

## Task 4: Implement App-Level Model Selection

**Files:**
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Create: `src/main/services/model-selection-service.ts`
- Modify: `src/main/services/index.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `src/features/settings/settings-panels.tsx`
- Modify: `src/features/projects/NewProjectScreen.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Test: model selection, chat runtime, new project, settings tests.

- [x] **Step 1: Write failing backend tests**
  - Default model selection can be read when unset and returns null ids.
  - Saving a valid provider/chat model persists the selection.
  - Saving a chat selection with an embedding model id fails validation.
  - Saving a model from another provider fails validation.
  - Chat runtime falls back to default selection only when project provider/model is null.

- [x] **Step 2: Run red**

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts
```

Expected: model selection contracts/service do not exist.

- [x] **Step 3: Implement model selection backend**
  - Add typed IPC contracts and preload bridge.
  - Persist selection in `app_settings`.
  - Validate provider/model ownership and model type.
  - Update chat runtime fallback.

- [x] **Step 4: Write failing renderer tests**
  - `Модели` tab loads enabled providers.
  - Selecting provider loads its models.
  - Chat model select lists only `chat` models.
  - Embedding model select lists only `embedding` models and allows `Не выбрано`.
  - Saving calls the typed model selection IPC.
  - New project wizard preselects default provider/chat model.

- [x] **Step 5: Run red**

```powershell
npm test -- tests/app/settings-surface.test.tsx tests/app/new-project-screen.test.tsx
```

Expected: default model UI and wizard preload behavior are missing.

- [x] **Step 6: Implement renderer model selection**
  - Add Models tab query flow.
  - Add explicit save button and pending/error states.
  - Preselect defaults in New Project while preserving manual overrides.

- [x] **Step 7: Run green**

```powershell
npm test -- tests/app/settings-surface.test.tsx tests/app/new-project-screen.test.tsx tests/main/services/chat-runtime-service.test.ts
```

Expected: model selection works across settings, new project, and runtime fallback.

## Task 5: Replace Memory Settings With Placeholder

**Files:**
- Modify: `src/features/settings/settings-panels.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Modify: `tests/app/settings-surface.test.tsx`

- [x] **Step 1: Write failing test**
  - `Память` tab renders a quiet placeholder, for example `Настройки памяти пока не добавлены`.
  - `Память` tab does not call `window.infinity.health.get`.
  - `Память` tab does not render `Открыть память`.

- [x] **Step 2: Run red**

```powershell
npm test -- tests/app/settings-surface.test.tsx
```

Expected: current Memory tab still renders health/review controls.

- [x] **Step 3: Implement placeholder**
  - Remove health query from Memory settings panel.
  - Render only a quiet empty state.

- [x] **Step 4: Run green**

```powershell
npm test -- tests/app/settings-surface.test.tsx
```

Expected: placeholder-only Memory tab passes.

## Final Verification

Run targeted verification after all tasks:

```powershell
npm run typecheck
npm run lint
npm test -- tests/app/settings-surface.test.tsx tests/app/settings-state.test.tsx tests/app/shell.test.tsx tests/app/command-palette-model.test.ts tests/app/command-palette.test.tsx tests/app/routing.test.tsx tests/app/new-project-screen.test.tsx tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/chat-runtime-service.test.ts
```

Then run full stage checks:

```powershell
npm run test
npm run build
```

Manual QA checklist:

- Settings opens at `/settings`, not as a modal overlay.
- Title-bar Settings and command palette Settings both navigate to `/settings`.
- Only four Settings tabs remain: `Общие`, `Провайдеры`, `Модели`, `Память`.
- Mode selector is visible only on `Общие`.
- `Провайдеры` has implemented add/edit/probe/sync/enable behavior and never exposes API keys.
- `Модели` can save app-level default chat/embedding selection.
- New chat projects preselect the saved default chat model.
- Existing projects without explicit model can use the app default model.
- `Память` is a quiet placeholder and does not open memory review.

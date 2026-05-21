# Infinity Chat v1.1 Manual QA UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or execute the tasks in the same discipline. Steps use checkbox (`- [ ]`) syntax for tracking. Follow TDD: write/update the failing test first, run it red, implement, then run it green.

**Goal:** implement the manual QA findings captured during v1.1 testing: Full HD minimum window, remove the temporary title-bar project shortcut, align modal top positions, reshape chat layout, and move project memory into a right-side global drawer.

**Architecture:** keep Electron renderer access through typed preload IPC and keep canonical app state in the existing backend. UI-only state stays in Zustand only when it is transient shell/composer/drawer state. Prefer shared primitives/tokens for repeated layout rules instead of copying modal positioning and drawer behavior into each feature.

**Tech Stack:** Electron, React, TypeScript, TanStack Query, Zustand, CSS modules, Vitest, React Testing Library, Playwright Electron smoke when visual verification is needed.

---

## Baseline

Fresh baseline before this plan:

```powershell
npm test -- tests/app/shell.test.tsx tests/app/chat-screen.test.tsx tests/app/memory-review-overlay.test.tsx tests/app/overlay-css.test.ts tests/main/dev-renderer-url.test.ts
```

Expected baseline observed before implementation:

- 5 test files passed.
- 51 tests passed.

## Scope From Manual QA

- Minimum app window must be Full HD: `1920x1080`.
- The title-bar `Проект` shortcut is test debris and must be removed. The brand `Infinity Chat` can remain the route back to projects.
- All modals/dialogs should share one vertical top rule: choose `top: 80px` as the concrete implementation token. `5vh` remains a rejected alternative for now because the QA note asks to pin all modals to one position, and `80px` is deterministic on Full HD.
- Chat column should occupy `50%` of available content width.
- Composer width and message-list width must match.
- The message list should visually tuck behind the composer by about half the composer height.
- User messages and user metadata should align right; assistant messages remain left.
- User message dot needs a distinct color from the assistant dot.
- Remove like/dislike message actions.
- Project memory moves from centered modal to right global drawer that shifts main content like VS Code side panel.
- Memory drawer top tabs remain `Записи`, `Кандидаты`, `События`.
- Memory records/candidates lists get search, one-line trimmed rows, details modal on click, and pinned memory first.
- Memory create/edit uses a modal with scope segmented control, scope explanation, type/priority controls, pinned switch, selected-combination explanation, large Markdown textarea, and cancel/save actions.

## File Map

### Shell, Window, And Title Bar

- Modify: `src/main/index.ts`
  - Set `minimumWindowSize` to `{ width: 1920, height: 1080 }`.
  - Reconsider default window size: set default to Full HD too, so default is not smaller than minimum.
- Modify: `tests/main/dev-renderer-url.test.ts`
  - Red test for Full HD default/minimum window dimensions.
- Modify: `src/app/shell/TitleBar.tsx`
  - Remove the secondary `Проект` link and `Circle` import.
  - Keep brand link to `routePaths.projects`.
- Modify: `src/app/shell/TitleBar.module.css`
  - Remove `.projectAffordance` rules and hover grouping.
- Modify: `src/shared/i18n/resources.ts`
  - Remove unused `titleBar.projectLabel`.
- Modify: `tests/app/shell.test.tsx`
  - Red test asserting there is no separate title-bar link named `Проект`.
  - Keep existing affordance tests for brand, `Ctrl+K`, settings, health, journal, jobs, and window controls.

### Shared Modal Top Alignment

- Modify: `src/shared/theme/tokens.css`
  - Add `--modal-top-offset: 80px`.
  - Add `--modal-viewport-padding-x: 24px` and `--modal-viewport-padding-bottom: 24px` only if it reduces duplication.
- Modify: `src/features/command-palette/CommandPalette.module.css`
- Modify: `src/features/settings/SettingsScreen.module.css`
- Modify: `src/features/health/HealthScreen.module.css`
- Modify: `src/features/jobs/BackgroundJobsOverlay.module.css`
- Modify: `src/features/journal/JournalOverlay.module.css`
- Modify: `src/features/files/FileUploadOverlay.module.css`
- Modify: `src/features/chat/ChatScreen.module.css`
  - For chat search overlay only; coordinate with chat task because this file also owns chat layout.
- Modify: memory drawer CSS in the memory task, not here.
- Modify: `tests/app/overlay-css.test.ts`
  - Red test that modal backdrops use `place-items: start center`.
  - Red test that all listed modal backdrops use `padding: var(--modal-top-offset) 24px 24px` or an equivalent tokenized expression.
  - Update old tests that expected centered settings/health/jobs overlays.

### Chat Surface

- Modify: `src/features/chat/ChatScreen.module.css`
  - Add a chat width token/rule local to chat, such as `--chat-surface-width: min(50%, calc(100% - 48px))`.
  - Apply the same width expression to `.virtualMessageStack`, `.messageStack`, `.inlineMessageStatus`, `.emptyState`, `.quietState`, and `.composerForm`.
  - Give `.composerForm` a higher stacking context and negative/overlap relationship with the message viewport.
  - Increase message-list bottom padding by a token representing composer underlap, for example `calc(var(--composer-underlap) + 30px)`.
  - Add role classes for `.messageUser` and `.messageAssistant`.
  - Right-align `.messageUser`, `.messageUser .messageHeader`, and `.messageUser .messageContent`.
  - Change `.userDot` to a color visually distinct from `.assistantDot`, for example `var(--color-warning)` or another non-blue token already present.
- Modify: `src/features/chat/ChatMessageItem.tsx`
  - Add role-specific class names.
  - Remove `ThumbsUp`/`ThumbsDown` imports and buttons.
  - Keep copy action.
- Modify: `tests/app/chat-screen.test.tsx`
  - Red test for matching composer/list width expressions.
  - Red test for user role class and right alignment.
  - Red test for distinct user dot color.
  - Update message action test so copy remains and like/dislike controls are absent.
  - Keep virtualized history and pinned-to-bottom tests green.

### Memory Right Drawer

- Modify: `src/app/shell/AppShell.tsx`
  - Read `activeOverlay` and determine whether the memory drawer is open.
  - Add a wrapper class/data attribute so main content shifts when memory is open.
  - Render `GlobalOverlayHost` in a position that can include a drawer alongside content.
- Modify: `src/app/shell/AppShell.module.css`
  - Add shell grid or content wrapper rule for right drawer width.
  - Use a stable drawer width, e.g. `--memory-drawer-width: clamp(420px, 28vw, 560px)`.
  - When memory drawer is open, allocate drawer space so `.canvas` narrows instead of being covered.
- Modify: `src/app/shell/GlobalOverlayHost.tsx`
  - Parse `/projects/:projectId/sessions/:sessionId`.
  - Render memory drawer globally when `activeOverlay === 'memory'` and route has chat session scope.
  - Close memory if no valid chat scope is available or render a quiet unavailable state. Prefer not rendering outside chat scope for v1.1.
- Modify: `src/features/chat/ChatScreen.tsx`
  - Remove local `<MemoryReviewOverlay />` rendering.
  - Keep toolbar button `openOverlay('memory')`.
- Rename or create: `src/features/memory/MemoryReviewDrawer.tsx`
  - Prefer extracting from existing `MemoryReviewOverlay.tsx` rather than deleting behavior.
  - The drawer should use `role="complementary"` or `role="dialog"` only if it blocks interaction. Because it shifts content and behaves like a side panel, prefer `role="complementary"` with `aria-labelledby`.
  - Keep Escape close.
  - Keep existing queries/mutations.
- Modify or replace: `src/features/memory/MemoryReviewOverlay.tsx`
  - Either become a compatibility wrapper around drawer content for tests, or split content into smaller local components.
- Modify: `src/features/memory/MemoryReviewOverlay.module.css`
  - Replace backdrop/centered modal layout with right drawer layout and nested modal styles.
  - Ensure no dimming backdrop for drawer.
  - Ensure drawer height fits below title bar.
- Modify: `src/features/memory/memory-review-model.ts`
  - Add pure helpers for:
    - filtering memory items by debounced query;
    - filtering candidates by debounced query;
    - trimming one-line previews if a testable helper is useful;
    - scope descriptions;
    - valid memory types by scope;
    - priority labels/descriptions.
- Modify: `tests/app/memory-review-model.test.ts`
  - Red tests for scope descriptions, type options by scope, priority descriptions, search filtering, and pinned-first sorting.
- Modify: `tests/app/memory-review-overlay.test.tsx`
  - Update render target to drawer component if renamed.
  - Red tests for drawer role/name, tabs, search input, add button, one-line list rows, details modal on row click, candidate details modal, create/edit modal fields, cancel/save actions, and existing mutation behavior.
- Modify: `tests/app/chat-screen.test.tsx`
  - Existing toolbar test should assert clicking memory button opens global drawer when rendered through app shell or update to verify `activeOverlay`.
- Modify: `tests/app/shell.test.tsx`
  - Add shell-level test that command palette/chat route opens memory drawer with route project/session ids.

## Task 1: Shell Window And Title-Bar Cleanup

**Owner:** subagent worker 1.

**Files:**

- Modify: `src/main/index.ts`
- Modify: `tests/main/dev-renderer-url.test.ts`
- Modify: `src/app/shell/TitleBar.tsx`
- Modify: `src/app/shell/TitleBar.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Modify: `tests/app/shell.test.tsx`

- [x] Write failing tests:
  - `tests/main/dev-renderer-url.test.ts` expects `width: 1920`, `height: 1080`, `minWidth: 1920`, `minHeight: 1080`.
  - `tests/app/shell.test.tsx` expects `screen.queryByRole('link', { name: 'Проект' })` to be absent after title bar render.
- [x] Run red:

```powershell
npm test -- tests/main/dev-renderer-url.test.ts tests/app/shell.test.tsx
```

Expected red failures: old window sizes and existing `Проект` link.

- [x] Implement minimal code:
  - Set Electron default/minimum window sizes to Full HD.
  - Remove title-bar `Проект` affordance JSX/CSS/i18n key.
- [x] Run green:

```powershell
npm test -- tests/main/dev-renderer-url.test.ts tests/app/shell.test.tsx
```

Expected green: both test files pass.

## Task 2: Shared Modal Top Alignment

**Owner:** subagent worker 2.

**Files:**

- Modify: `src/shared/theme/tokens.css`
- Modify: `src/features/command-palette/CommandPalette.module.css`
- Modify: `src/features/settings/SettingsScreen.module.css`
- Modify: `src/features/health/HealthScreen.module.css`
- Modify: `src/features/jobs/BackgroundJobsOverlay.module.css`
- Modify: `src/features/journal/JournalOverlay.module.css`
- Modify: `src/features/files/FileUploadOverlay.module.css`
- Modify: `tests/app/overlay-css.test.ts`

- [x] Write failing CSS contract tests in `tests/app/overlay-css.test.ts`:
  - every listed backdrop uses `place-items: start center`;
  - every listed backdrop uses `var(--modal-top-offset)` in top padding;
  - no listed modal backdrop uses `place-items: center`.
- [x] Run red:

```powershell
npm test -- tests/app/overlay-css.test.ts
```

Expected red failures: settings/health/jobs centered and hard-coded offsets.

- [x] Implement minimal CSS:
  - Add `--modal-top-offset: 80px`.
  - Apply tokenized top padding.
  - Preserve z-index and fixed/absolute positioning semantics.
  - Keep long modal max-height bounded by viewport.
- [x] Run green:

```powershell
npm test -- tests/app/overlay-css.test.ts
```

Expected green: modal CSS contract passes.

## Task 3: Chat Surface Layout

**Owner:** subagent worker 3.

**Files:**

- Modify: `src/features/chat/ChatScreen.module.css`
- Modify: `src/features/chat/ChatMessageItem.tsx`
- Modify: `tests/app/chat-screen.test.tsx`

- [x] Write failing tests:
  - CSS test expects message stack and composer to share a `50%`/same-width rule.
  - CSS test expects composer/list overlap token or negative margin.
  - DOM test expects user article to have a user role class and right-aligned CSS.
  - DOM test expects copy action present but no `Ответ помог` / `Ответ не помог` buttons.
- [x] Run red:

```powershell
npm test -- tests/app/chat-screen.test.tsx
```

Expected red failures: old width rules, missing role class, feedback buttons still present.

- [x] Implement minimal code/CSS:
  - Add role-specific message classes.
  - Remove feedback buttons/imports.
  - Apply `50%` available-width layout.
  - Match composer and message list widths.
  - Add underlap/overlap behavior and right-align user messages.
- [x] Run green:

```powershell
npm test -- tests/app/chat-screen.test.tsx
```

Expected green: chat tests pass.

## Task 4: Memory Right Drawer And Memory UX

**Owner:** subagent worker 4.

**Files:**

- Modify: `src/app/shell/AppShell.tsx`
- Modify: `src/app/shell/AppShell.module.css`
- Modify: `src/app/shell/GlobalOverlayHost.tsx`
- Modify: `src/features/chat/ChatScreen.tsx`
- Create: `src/features/memory/MemoryReviewDrawer.tsx` if keeping old overlay name would be confusing.
- Modify: `src/features/memory/MemoryReviewOverlay.tsx`
- Modify: `src/features/memory/MemoryReviewOverlay.module.css`
- Modify: `src/features/memory/memory-review-model.ts`
- Modify: `tests/app/memory-review-model.test.ts`
- Modify: `tests/app/memory-review-overlay.test.tsx`
- Modify: `tests/app/chat-screen.test.tsx`
- Modify: `tests/app/shell.test.tsx`

- [x] Write failing model tests:
  - pinned records sort above unpinned records;
  - memory item search matches content/type/scope/source labels case-insensitively;
  - candidate search matches content/type/scope/source labels case-insensitively;
  - scope descriptions exist for project/session/user;
  - available memory types are scope-aware;
  - priority descriptions are stable and human-readable.
- [x] Write failing UI tests:
  - memory opens as a right drawer/global shell surface, not a centered modal backdrop;
  - chat toolbar opens the drawer through global overlay state;
  - drawer uses current route project/session ids;
  - records tab has debounced search and `+` add button;
  - pinned records appear first;
  - memory row preview is one-line/trimmed by class contract;
  - clicking a memory row opens details modal;
  - add button opens create modal with scope segmented control, scope description, type, priority, pinned switch, large Markdown field, cancel/save;
  - edit path reuses the same modal and preserves existing update behavior;
  - candidates tab has search, one-line rows, and details modal;
  - events tab keeps current event list behavior.
- [x] Run red:

```powershell
npm test -- tests/app/memory-review-model.test.ts tests/app/memory-review-overlay.test.tsx tests/app/chat-screen.test.tsx tests/app/shell.test.tsx
```

Expected red failures: centered overlay, inline form, no search/details/create modal, memory owned by chat.

- [x] Implement minimal model/UI:
  - Move memory rendering to `GlobalOverlayHost`.
  - Add shell drawer layout and content shift.
  - Refactor memory content into drawer-friendly layout.
  - Add debounced local search for records and candidates. Use a small hook/local effect; do not add a new dependency.
  - Add details and create/edit modals with shared top-position rule from Task 2 where applicable.
  - Keep existing IPC calls and mutation payloads compatible.
- [x] Run green:

```powershell
npm test -- tests/app/memory-review-model.test.ts tests/app/memory-review-overlay.test.tsx tests/app/chat-screen.test.tsx tests/app/shell.test.tsx
```

Expected green: memory/model/chat/shell tests pass.

## Final Verification

After all tasks:

```powershell
npm run typecheck
npm run lint
npm test -- tests/app/shell.test.tsx tests/app/chat-screen.test.tsx tests/app/memory-review-overlay.test.tsx tests/app/memory-review-model.test.ts tests/app/overlay-css.test.ts tests/main/dev-renderer-url.test.ts
```

If time permits after targeted green:

```powershell
npm run test
npm run build
```

Manual/browser verification target:

- Full HD window minimum.
- No title-bar `Проект` shortcut.
- Settings, health, jobs, journal, files, search, command palette open at the same top offset.
- Chat column is about half of available content width.
- User messages align right with distinct user dot.
- No like/dislike controls.
- Memory opens as a right drawer, shifts content, and supports records/candidates/events workflows.

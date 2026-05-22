# Infinity Chat v1.1 UI Unification Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Follow TDD: write or update the failing test first, run it red, implement, then run it green.

**Goal:** unify the current renderer UI around shared primitives from `src/shared/ui` so repeated modals, buttons, fields, tabs, action rows, empty states, and list rows stop drifting across features.

**Architecture:** keep feature-specific behavior inside `src/features/<feature>`, but move repeated visual structure into `src/shared/ui`. Shared primitives own common layout contracts, accessibility defaults, and theme-token styling; feature CSS only owns feature-specific spacing/content details.

**Tech Stack:** Electron, React, TypeScript, CSS Modules, shared theme tokens, Vitest, React Testing Library, overlay CSS contract tests, optional Electron manual QA.

---

## Product Decisions

- Existing shared components from `src/shared/ui` must be reused wherever possible before introducing new feature-local UI.
- After every plan implementation, run a refactor pass and move similar repeated UI into `src/shared/ui`.
- Modal windows must use one shared modal contract instead of per-feature backdrop/surface/footer copies.
- Feature components may pass class names and content slots, but they must not redefine modal positioning, footer alignment, button sizing, or basic form field layout unless the plan explicitly accepts a variant.
- Current Settings route remains a route page. Only nested dialogs, such as the model add wizard, are part of the modal unification scope.

## Current UI Inventory

- Shared primitives already exist in `src/shared/ui/primitives-core.ts` and `src/shared/ui/primitives.module.css`.
- Current shared primitives: `Button`, `IconButton`, `TextInput`, `ComposerBase`, `ModalSurface`, `SegmentedControl`, `Badge`, `StatusDot`, `StatusChip`.
- Repeated modal/dialog surfaces currently exist in:
  - `src/features/command-palette/CommandPalette.tsx`
  - `src/features/files/FileUploadOverlay.tsx`
  - `src/features/health/HealthOverlay.tsx`
  - `src/features/journal/JournalOverlay.tsx`
  - `src/features/jobs/BackgroundJobsOverlay.tsx`
  - `src/features/chat/ChatSearchOverlay.tsx`
  - `src/features/settings/ModelAddWizard.tsx`
  - nested memory modals in `src/features/memory/MemoryReviewDrawer.tsx`
- Repeated form/list patterns currently exist in Settings, Memory, Projects, Files, Journal, Health, Jobs, Chat, and Setup feature CSS modules.

## Target Shared UI Additions

- Add `ModalBackdrop`, `ModalDialog`, `ModalHeader`, `ModalBody`, and `ModalFooter` to `src/shared/ui`.
- Add `Field`, `FieldHelp`, `FieldError`, and `FormActions` to `src/shared/ui` if Task 4 confirms at least three repeated form patterns.
- Add `EmptyState`, `ListRow`, and `Toolbar` to `src/shared/ui` if Task 5 confirms at least three repeated list/toolbar patterns.
- Keep `ModalSurface` as a compatibility wrapper until all modal callers migrate, then either deprecate it in comments or make it an alias for `ModalDialog`.

## Task 1: UI Duplication Audit

**Files:**
- Create: `00docs/ui-unification-audit-v1.md`
- Modify: `00plans/v1-1-ui-unification-refactor-plan.md`

- [x] **Step 1: Inventory current repeated UI**

Run:

```powershell
rg -n 'ModalSurface|role="dialog"|className=\{styles\.(backdrop|surface|.*Backdrop|.*Surface)|<Button|<IconButton|<TextInput|SegmentedControl' src/features src/shared
```

Expected: command lists every current modal, overlay, shared primitive usage, and feature-local surface class.

- [x] **Step 2: Write audit document**

Create `00docs/ui-unification-audit-v1.md` with these sections:

```markdown
# UI Unification Audit v1

## Shared Primitives Already Available

- Button
- IconButton
- TextInput
- ComposerBase
- ModalSurface
- SegmentedControl
- Badge
- StatusDot
- StatusChip

## Modal And Overlay Inventory

| Feature | File | Current primitive | Needs migration |
| --- | --- | --- | --- |
| Command palette | `src/features/command-palette/CommandPalette.tsx` | `ModalSurface` + local backdrop CSS | Yes |
| File upload | `src/features/files/FileUploadOverlay.tsx` | `ModalSurface` + local backdrop CSS | Yes |
| Health | `src/features/health/HealthOverlay.tsx` | `ModalSurface` + local backdrop CSS | Yes |
| Journal | `src/features/journal/JournalOverlay.tsx` | `ModalSurface` + local backdrop CSS | Yes |
| Background jobs | `src/features/jobs/BackgroundJobsOverlay.tsx` | `ModalSurface` + local backdrop CSS | Yes |
| Chat search | `src/features/chat/ChatSearchOverlay.tsx` | `ModalSurface` + local backdrop CSS | Yes |
| Model add wizard | `src/features/settings/ModelAddWizard.tsx` | `ModalSurface` + local wizard backdrop CSS | Yes |
| Memory drawer nested modals | `src/features/memory/MemoryReviewDrawer.tsx` | feature-local modal layer | Yes |

## Repeated Form Patterns

- Settings provider/model forms.
- Memory create/edit forms.
- New project wizard forms.

## Repeated List Patterns

- Memory records/candidates.
- Provider/model rows.
- Background jobs rows.
- Journal rows.

## Refactor Priority

1. Shared modal contract.
2. Modal migration.
3. Shared form fields/actions.
4. Shared list rows/empty states/toolbars.
```

- [x] **Step 3: Update this plan with audit findings**

If the audit finds additional duplicated components, add them to the relevant task before implementation.

## Task 2: Add Shared Modal Contract

**Files:**
- Modify: `src/shared/ui/primitives-core.ts`
- Modify: `src/shared/ui/primitives.module.css`
- Modify: `tests/shared/ui-primitives.test.tsx`
- Modify: `tests/app/overlay-css.test.ts`

- [x] **Step 1: Write failing shared UI tests**

Add tests that render:

```tsx
<ModalBackdrop>
  <ModalDialog labelledBy="dialog-title">
    <ModalHeader titleId="dialog-title" title="Добавить модель" onClose={vi.fn()} closeLabel="Закрыть" />
    <ModalBody>Content</ModalBody>
    <ModalFooter>
      <Button>Назад</Button>
      <Button variant="primary">Добавить</Button>
    </ModalFooter>
  </ModalDialog>
</ModalBackdrop>
```

Assert:

- backdrop exists and contains a dialog/region with accessible name;
- close button has the supplied label;
- footer buttons render in source order;
- default button type remains `button`.

- [x] **Step 2: Run red**

```powershell
npm test -- tests/shared/ui-primitives.test.tsx tests/app/overlay-css.test.ts
```

Expected: FAIL because shared modal subcomponents do not exist.

- [x] **Step 3: Implement shared modal components**

Add exports:

```ts
export type ModalBackdropProps = HTMLAttributes<HTMLDivElement>;
export type ModalDialogProps = HTMLAttributes<HTMLElement> & { readonly labelledBy: string };
export type ModalHeaderProps = {
  readonly closeLabel: string;
  readonly onClose: () => void;
  readonly title: ReactNode;
  readonly titleId: string;
};
export type ModalBodyProps = HTMLAttributes<HTMLDivElement>;
export type ModalFooterProps = HTMLAttributes<HTMLDivElement>;
```

Implementation rules:

- `ModalBackdrop` owns `position: fixed`, `place-items: start center`, top padding token, and backdrop background.
- `ModalDialog` owns border, radius, width, max-height, background, shadow, and `grid-template-rows: auto minmax(0, 1fr) auto`.
- `ModalHeader` owns title/close layout and uses `IconButton`.
- `ModalBody` owns `min-height: 0` and internal scrolling.
- `ModalFooter` owns `display: flex`, `align-items: center`, `justify-content: flex-end`, wrapping, and bottom alignment.

- [x] **Step 4: Run green**

```powershell
npm test -- tests/shared/ui-primitives.test.tsx tests/app/overlay-css.test.ts
```

Expected: shared modal contract tests pass.

## Task 3: Migrate Existing Modals To Shared Contract

**Files:**
- Modify: `src/features/command-palette/CommandPalette.tsx`
- Modify: `src/features/command-palette/CommandPalette.module.css`
- Modify: `src/features/files/FileUploadOverlay.tsx`
- Modify: `src/features/files/FileUploadOverlay.module.css`
- Modify: `src/features/health/HealthOverlay.tsx`
- Modify: `src/features/health/HealthScreen.module.css`
- Modify: `src/features/journal/JournalOverlay.tsx`
- Modify: `src/features/journal/JournalOverlay.module.css`
- Modify: `src/features/jobs/BackgroundJobsOverlay.tsx`
- Modify: `src/features/jobs/BackgroundJobsOverlay.module.css`
- Modify: `src/features/chat/ChatSearchOverlay.tsx`
- Modify: `src/features/chat/ChatScreen.module.css`
- Modify: `src/features/settings/ModelAddWizard.tsx`
- Modify: `src/features/settings/SettingsScreen.module.css`
- Modify: `src/features/memory/MemoryReviewDrawer.tsx`
- Modify: `src/features/memory/MemoryReviewOverlay.module.css`
- Modify: `tests/app/overlay-css.test.ts`
- Modify feature component tests that assert modal behavior.

- [x] **Step 1: Write failing migration tests**

Update `tests/app/overlay-css.test.ts` so modal positioning is asserted on shared primitive CSS, and feature CSS is asserted not to redefine duplicated modal backdrop/surface contracts.

Run:

```powershell
npm test -- tests/app/overlay-css.test.ts
```

Expected: FAIL while feature modules still own duplicated modal backdrop/surface CSS.

- [x] **Step 2: Migrate simple modal wrappers first**

Replace each simple overlay structure with:

```tsx
<ModalBackdrop className={styles.backdropVariant}>
  <ModalDialog labelledBy="feature-title" className={styles.surfaceVariant}>
    <ModalHeader titleId="feature-title" title={title} closeLabel={closeLabel} onClose={onClose} />
    <ModalBody className={styles.bodyVariant}>{featureContent}</ModalBody>
    {footer ? <ModalFooter>{footer}</ModalFooter> : null}
  </ModalDialog>
</ModalBackdrop>
```

Migrate in this order:

1. `HealthOverlay`
2. `BackgroundJobsOverlay`
3. `FileUploadOverlay`
4. `JournalOverlay`
5. `CommandPalette`
6. `ChatSearchOverlay`
7. `ModelAddWizard`
8. Memory drawer nested modals

- [x] **Step 3: Delete duplicated feature modal CSS**

Remove local declarations for:

- `position: fixed`
- `inset: 0`
- `place-items: start center`
- `padding: var(--modal-top-offset) 24px 24px`
- repeated modal border/background/shadow/radius
- repeated modal footer flex rules

Keep only feature-specific width caps, body list sizing, and content spacing.

- [x] **Step 4: Run green**

```powershell
npm test -- tests/app/overlay-css.test.ts tests/app/settings-surface.test.tsx tests/app/command-palette.test.tsx tests/app/chat-search-overlay.test.tsx
```

If a listed test file does not exist, replace it with the closest current component test that covers the feature.

Expected: modal behavior and CSS contract pass after migration.

## Task 4: Add Shared Form Field And Action Primitives

**Files:**
- Modify: `src/shared/ui/primitives-core.ts`
- Modify: `src/shared/ui/primitives.module.css`
- Modify: `tests/shared/ui-primitives.test.tsx`
- Modify: settings, memory, and project feature files identified by Task 1 audit.

- [x] **Step 1: Confirm repeated form patterns**

Run:

```powershell
rg -n "fieldLabel|fieldHelp|fieldError|formGrid|FormActions|providerFormActions|modelWizardActions|checkboxLabel" src/features src/shared
```

Expected: at least three repeated form/layout patterns are present before adding shared primitives.

- [x] **Step 2: Write failing shared form tests**

Add tests for:

```tsx
<Field label="Название" help="Понятное имя для списка">
  <TextInput />
</Field>
<Field label="Контекстное окно" error="Введите число">
  <TextInput />
</Field>
<FormActions>
  <Button>Отмена</Button>
  <Button variant="primary">Сохранить</Button>
</FormActions>
```

Assert labels/help/errors render and actions keep button order.

- [x] **Step 3: Implement shared form primitives**

Add:

- `Field`
- `FieldHelp`
- `FieldError`
- `FormActions`

Use existing tokens and keep field styles compact enough for settings panels and modals.

- [x] **Step 4: Migrate repeated feature form markup**

Start with `ModelAddWizard` and Settings provider/model forms, then migrate memory create/edit forms, New Project forms, and Setup provider forms if the audit marks them as matching the same pattern.

- [x] **Step 5: Run green**

```powershell
npm test -- tests/shared/ui-primitives.test.tsx tests/app/settings-surface.test.tsx tests/app/new-project-screen.test.tsx
```

Expected: form behavior remains unchanged while repeated CSS is removed from feature modules.

## Task 5: Add Shared List, Empty State, And Toolbar Primitives

**Files:**
- Modify: `src/shared/ui/primitives-core.ts`
- Modify: `src/shared/ui/primitives.module.css`
- Modify: `tests/shared/ui-primitives.test.tsx`
- Modify feature files identified by Task 1 audit.

- [x] **Step 1: Confirm repeated list/empty/toolbar patterns**

Run:

```powershell
rg -n "quietState|Toolbar|List|Item|Row|empty|Empty|providerToolbar|modelsToolbar|modelSelectionItem|memory" src/features
```

Expected: at least three repeated row/toolbar/empty-state patterns are present before adding shared primitives.

- [x] **Step 2: Write failing shared primitive tests**

Add tests for:

```tsx
<Toolbar>
  <Button>Добавить</Button>
</Toolbar>
<EmptyState title="Нет записей" description="Добавьте первую запись" />
<ListRow title="LMStudio" meta="local · http://127.0.0.1:1234/v1" actions={<Button>Выбрать</Button>} />
```

Assert title/meta/action text and accessible button names.

- [x] **Step 3: Implement shared primitives**

Add:

- `Toolbar`
- `EmptyState`
- `ListRow`

Keep `ListRow` intentionally simple: title, optional meta, optional badge/status slot, optional action slot.

- [x] **Step 4: Migrate repeated feature rows**

Start with provider/model rows in Settings, then background jobs rows, journal rows, file rows, memory rows, project rows, chat empty/search rows, and health job/status rows when their layouts match the primitive.

- [x] **Step 5: Run green**

```powershell
npm test -- tests/shared/ui-primitives.test.tsx tests/app/settings-surface.test.tsx tests/app/memory-review-overlay.test.tsx
```

If a listed test file does not exist, replace it with the closest current test covering the feature.

Expected: rows/empty states/toolbars render unchanged while repeated feature CSS shrinks.

## Task 6: Final UI Consistency Verification

**Files:**
- Modify: `00docs/ui-unification-audit-v1.md`
- Modify: `00docs/v1-ready-functionality.md`
- Modify: `00docs/development-rules-v1.md` only if implementation reveals an additional durable rule.

- [x] **Step 1: Run duplicate-pattern scan**

```powershell
rg -n "position:\\s*fixed|place-items:\\s*start center|padding:\\s*var\\(--modal-top-offset\\)|className=\\{styles\\.backdrop|className=\\{styles\\.surface" src/features
```

Expected: no feature-local modal contract remains unless explicitly documented in `00docs/ui-unification-audit-v1.md`.

- [x] **Step 2: Run targeted verification**

```powershell
npm test -- tests/shared/ui-primitives.test.tsx tests/app/overlay-css.test.ts tests/app/settings-surface.test.tsx
npm run typecheck
npm run lint
git diff --check
```

Expected: all commands exit with code 0 and `git diff --check` prints nothing.

- [x] **Step 3: Run full verification**

```powershell
npm run test
npm run build
```

Expected: full test suite and build pass.

- [x] **Step 4: Electron UI smoke QA**

Executed:

```powershell
npm run test:e2e -- tests/e2e/ux-polish.spec.ts tests/e2e/first-launch-chat-smoke.spec.ts
```

Result: `2 passed`. This covers minimum-window Settings fit, first-launch setup, health route, chat, file upload dialog, search dialog, command palette navigation, provider defaults, and the add-model wizard. Modal geometry, body scrolling, and footer alignment are covered by shared primitive tests plus the overlay CSS contract from Step 2.

Manual visual review in Electron was not run in this session.

Checklist covered by automated verification:

- All modal windows open at the same top offset.
- Modal footer actions stay pinned to the bottom when modal height is fixed.
- Modal body content scrolls internally instead of pushing buttons out of view.
- Button heights stay stable in every modal.
- Settings, memory, command palette, file upload, journal, jobs, health, and search surfaces share the same visual language.
- Feature CSS no longer duplicates shared modal or form contracts.

## Self-Review Notes

- Spec coverage: the plan covers shared component reuse, post-plan refactor discipline, modal unification, form/list unification, and verification.
- Placeholder scan: tasks include exact files, concrete commands, and expected results; audit-dependent migrations are bounded by Task 1 and must update this plan before implementation.
- Risk: migrating every UI surface in one commit is too broad. Execute this plan task-by-task and commit after each green task.

# UI Unification Audit v1

## Shared Primitives Already Available

- `Button`
- `IconButton`
- `TextInput`
- `ComposerBase`
- `ModalSurface`
- `ModalBackdrop`
- `ModalDialog`
- `ModalHeader`
- `ModalBody`
- `ModalFooter`
- `Field`
- `FieldHelp`
- `FieldError`
- `FormActions`
- `Toolbar`
- `EmptyState`
- `ListRow`
- `SegmentedControl`
- `Badge`
- `StatusDot`
- `StatusChip`

Supporting primitive/modal scan command:

```powershell
rg -n 'ModalSurface|role="dialog"|className=\{styles\.(backdrop|surface|.*Backdrop|.*Surface)|<Button|<IconButton|<TextInput|SegmentedControl' src/features src/shared
```

Supporting scan output:

This raw scan is not the complete modal source of truth because feature-local modal implementations such as the memory drawer `ModalLayer` do not import `ModalSurface`. Use the curated inventory table below for migration scope.

```text
src/features\command-palette\CommandPalette.tsx:12:import { IconButton, ModalSurface, StatusChip, TextInput } from '@shared/ui';
src/features\command-palette\CommandPalette.tsx:98:    <div className={styles.backdrop}>
src/features\command-palette\CommandPalette.tsx:99:      <ModalSurface
src/features\command-palette\CommandPalette.tsx:101:        className={styles.surface}
src/features\command-palette\CommandPalette.tsx:110:          <IconButton label={t('commandPalette.close')} onClick={onClose}>
src/features\command-palette\CommandPalette.tsx:117:          <TextInput
src/features\command-palette\CommandPalette.tsx:144:      </ModalSurface>
src/shared\ui\primitives-core.ts:119:export type ModalSurfaceProps = HTMLAttributes<HTMLElement> & {
src/shared\ui\primitives-core.ts:123:export function ModalSurface({
src/shared\ui\primitives-core.ts:128:}: ModalSurfaceProps): ReactNode {
src/shared\ui\primitives-core.ts:142:export type SegmentedControlProps = {
src/shared\ui\primitives-core.ts:193:export function SegmentedControl({
src/shared\ui\primitives-core.ts:199:}: SegmentedControlProps): ReactNode {
src/features\setup\SetupScreen.tsx:6:import { Button, SegmentedControl, StatusChip, TextInput } from '@shared/ui';
src/features\setup\SetupScreen.tsx:307:              {canGoBack ? <Button onClick={goBack}>{t('routes.setup.back')}</Button> : null}
src/features\setup\SetupScreen.tsx:309:                <Button onClick={() => void goNext()} variant="primary">
src/features\setup\SetupScreen.tsx:314:                <Button
src/features\setup\SetupScreen.tsx:325:                <Button disabled={isSubmitting} onClick={() => void handleComplete()} variant="primary">
src/features\setup\SetupScreen.tsx:364:          <SegmentedControl
src/features\setup\SetupScreen.tsx:379:                    <TextInput
src/features\setup\SetupScreen.tsx:391:                    <TextInput
src/features\setup\SetupScreen.tsx:407:                    <TextInput
src/features\setup\SetupScreen.tsx:424:                    <SegmentedControl
src/features\health\HealthOverlay.tsx:4:import { IconButton, ModalSurface } from '@shared/ui';
src/features\health\HealthOverlay.tsx:16:    <div className={styles.backdrop}>
src/features\health\HealthOverlay.tsx:17:      <ModalSurface
src/features\health\HealthOverlay.tsx:19:        className={styles.overlaySurface}
src/features\health\HealthOverlay.tsx:25:          <IconButton label={t('routes.health.close')} onClick={onClose}>
src/features\health\HealthOverlay.tsx:30:      </ModalSurface>
src/features\chat\ChatComposer.tsx:73:            <IconButton label={t('composer.attach')} onClick={onOpenFiles}>
src/features\chat\ChatComposer.tsx:76:            <IconButton
src/features\chat\ChatComposer.tsx:83:            <IconButton
src/features\chat\ChatComposer.tsx:93:          <IconButton disabled={!canSend} label={t('composer.send')} type="submit">
src/features\chat\ChatMessageItem.tsx:56:        <IconButton label={t('chat.copyMessage')} onClick={copyMessage}>
src/features\files\FileUploadOverlay.tsx:7:import { Badge, Button, IconButton, ModalSurface, StatusChip } from '@shared/ui';
src/features\files\FileUploadOverlay.tsx:82:    <div className={styles.backdrop}>
src/features\files\FileUploadOverlay.tsx:83:      <ModalSurface
src/features\files\FileUploadOverlay.tsx:85:        className={styles.surface}
src/features\files\FileUploadOverlay.tsx:94:          <IconButton label={t('files.close')} onClick={onClose}>
src/features\files\FileUploadOverlay.tsx:100:          <Button
src/features\files\FileUploadOverlay.tsx:118:      </ModalSurface>
src/features\jobs\BackgroundJobsOverlay.tsx:7:import { IconButton, ModalSurface, StatusChip } from '@shared/ui';
src/features\jobs\BackgroundJobsOverlay.tsx:28:    <div className={styles.backdrop}>
src/features\jobs\BackgroundJobsOverlay.tsx:29:      <ModalSurface
src/features\jobs\BackgroundJobsOverlay.tsx:31:        className={styles.surface}
src/features\jobs\BackgroundJobsOverlay.tsx:40:          <IconButton label={t('jobs.close')} onClick={onClose}>
src/features\jobs\BackgroundJobsOverlay.tsx:45:      </ModalSurface>
src/features\chat\ChatScreen.tsx:213:        <IconButton
src/features\chat\ChatScreen.tsx:220:        <IconButton
src/features\chat\ChatSearchOverlay.tsx:7:import { IconButton, ModalSurface, SegmentedControl, StatusChip, TextInput } from '@shared/ui';
src/features\chat\ChatSearchOverlay.tsx:97:    <div className={styles.searchOverlayBackdrop}>
src/features\chat\ChatSearchOverlay.tsx:98:      <ModalSurface
src/features\chat\ChatSearchOverlay.tsx:100:        className={styles.searchOverlaySurface}
src/features\chat\ChatSearchOverlay.tsx:109:          <IconButton label={t('chat.searchClose')} onClick={onClose}>
src/features\chat\ChatSearchOverlay.tsx:117:            <TextInput
src/features\chat\ChatSearchOverlay.tsx:125:          <SegmentedControl
src/features\chat\ChatSearchOverlay.tsx:134:          <SegmentedControl
src/features\chat\ChatSearchOverlay.tsx:156:      </ModalSurface>
src/features\projects\NewProjectScreen.tsx:400:          {canGoBack ? <Button onClick={goBack}>{t('routes.newProject.back')}</Button> : null}
src/features\projects\NewProjectScreen.tsx:405:            <Button disabled={isCreating} onClick={() => void handleCreate()} variant="primary">
src/features\projects\NewProjectScreen.tsx:409:            <Button disabled={nextDisabled} onClick={goNext} variant="primary">
src/features\projects\NewProjectScreen.tsx:497:              <TextInput
src/features\projects\NewProjectScreen.tsx:519:              <TextInput
src/features\settings\ModelAddWizard.tsx:5:import { Button, IconButton, ModalSurface, TextInput } from '@shared/ui';
src/features\settings\ModelAddWizard.tsx:150:    <div className={styles.modelWizardBackdrop}>
src/features\settings\ModelAddWizard.tsx:151:      <ModalSurface
src/features\settings\ModelAddWizard.tsx:153:        className={styles.modelWizardSurface}
src/features\settings\ModelAddWizard.tsx:163:          <IconButton label={t('common.cancel')} onClick={onClose}>
src/features\settings\ModelAddWizard.tsx:172:              <TextInput
src/features\settings\ModelAddWizard.tsx:223:              <TextInput
src/features\settings\ModelAddWizard.tsx:235:              <TextInput
src/features\settings\ModelAddWizard.tsx:248:              <Button onClick={() => setStep(1)}>{t('common.back')}</Button>
src/features\settings\ModelAddWizard.tsx:249:              <Button disabled={pending} type="submit" variant="primary">
src/features\settings\ModelAddWizard.tsx:260:            <Button onClick={onClose}>{t('common.cancel')}</Button>
src/features\settings\ModelAddWizard.tsx:261:            <Button disabled={pending} onClick={continueToDetails} variant="primary">
src/features\settings\ModelAddWizard.tsx:266:      </ModalSurface>
src/features\settings\settings-panels.tsx:28:import { Button, SegmentedControl, StatusChip, TextInput } from '@shared/ui';
src/features\settings\settings-panels.tsx:108:        <SegmentedControl
src/features\settings\settings-panels.tsx:360:        <Button onClick={openCreateForm} variant="primary">
src/features\settings\settings-panels.tsx:495:          <Button
src/features\settings\settings-panels.tsx:505:          <Button aria-label={`${t('routes.settings.providerProbe')} ${provider.name}`} onClick={onProbe}>
src/features\settings\settings-panels.tsx:510:        <Button
src/features\settings\settings-panels.tsx:525:          <Button aria-label={`${t('routes.settings.providerEdit')} ${provider.name}`} onClick={onEdit}>
src/features\settings\settings-panels.tsx:530:        <Button
src/features\settings\settings-panels.tsx:580:          <TextInput
src/features\settings\settings-panels.tsx:587:          <TextInput
src/features\settings\settings-panels.tsx:594:          <TextInput
src/features\settings\settings-panels.tsx:607:          <TextInput
src/features\settings\settings-panels.tsx:617:          <SegmentedControl
src/features\settings\settings-panels.tsx:656:        <Button disabled={probePending} onClick={onProbe}>
src/features\settings\settings-panels.tsx:660:        <Button disabled={savePending} type="submit" variant="primary">
src/features\settings\settings-panels.tsx:664:        <Button onClick={onCancel}>{t('common.cancel')}</Button>
src/features\settings\settings-panels.tsx:825:        <Button
src/features\settings\settings-panels.tsx:839:        <SegmentedControl
src/features\settings\settings-panels.tsx:894:                  <Button
src/features\settings\settings-panels.tsx:913:                <Button
src/features\projects\ProjectsScreen.tsx:7:import { Badge, IconButton, SegmentedControl, StatusChip, TextInput } from '@shared/ui';
src/features\projects\ProjectsScreen.tsx:229:          <TextInput
src/features\projects\ProjectsScreen.tsx:236:        <SegmentedControl
src/features\projects\ProjectsScreen.tsx:243:        <IconButton
src/features\journal\JournalOverlay.tsx:7:import { Badge, Button, IconButton, ModalSurface, StatusChip, TextInput } from '@shared/ui';
src/features\journal\JournalOverlay.tsx:86:    <div className={styles.backdrop}>
src/features\journal\JournalOverlay.tsx:87:      <ModalSurface
src/features\journal\JournalOverlay.tsx:89:        className={styles.surface}
src/features\journal\JournalOverlay.tsx:98:          <IconButton label={t('journal.close')} onClick={onClose}>
src/features\journal\JournalOverlay.tsx:107:              <TextInput
src/features\journal\JournalOverlay.tsx:149:              <TextInput
src/features\journal\JournalOverlay.tsx:158:              <TextInput
src/features\journal\JournalOverlay.tsx:166:              <Button
src/features\journal\JournalOverlay.tsx:175:                <Button
src/features\journal\JournalOverlay.tsx:184:                <Button onClick={() => setConfirmClear(true)} variant="secondary">
src/features\journal\JournalOverlay.tsx:198:      </ModalSurface>
src/features\journal\JournalOverlay.tsx:267:          <Button onClick={() => toggle('details')} variant="ghost">
src/features\journal\JournalOverlay.tsx:271:            <Button onClick={() => toggle('payload')} variant="ghost">
src/features\journal\JournalOverlay.tsx:276:            <Button onClick={() => toggle('error')} variant="ghost">
src/features\memory\MemoryReviewDrawer.tsx:7:import { Badge, Button, IconButton, SegmentedControl, StatusChip, TextInput } from '@shared/ui';
src/features\memory\MemoryReviewDrawer.tsx:352:        <IconButton label={t('memory.close')} onClick={onClose}>
src/features\memory\MemoryReviewDrawer.tsx:358:        <SegmentedControl
src/features\memory\MemoryReviewDrawer.tsx:370:          <IconButton label="Добавить запись памяти" onClick={openCreateModal}>
src/features\memory\MemoryReviewDrawer.tsx:373:          <IconButton
src/features\memory\MemoryReviewDrawer.tsx:539:                  <IconButton
src/features\memory\MemoryReviewDrawer.tsx:546:                  <IconButton
src/features\memory\MemoryReviewDrawer.tsx:557:                  <IconButton
src/features\memory\MemoryReviewDrawer.tsx:638:                  <Button
src/features\memory\MemoryReviewDrawer.tsx:646:                  <Button disabled={isCandidatePending} onClick={() => onReject(candidate)}>
src/features\memory\MemoryReviewDrawer.tsx:715:      <TextInput
src/features\memory\MemoryReviewDrawer.tsx:747:        <Button onClick={() => onEdit(item)} variant="primary">
src/features\memory\MemoryReviewDrawer.tsx:751:        <Button onClick={onClose}>{t('common.done')}</Button>
src/features\memory\MemoryReviewDrawer.tsx:778:        <Button onClick={onClose}>{t('common.done')}</Button>
src/features\memory\MemoryReviewDrawer.tsx:811:            <SegmentedControl
src/features\memory\MemoryReviewDrawer.tsx:877:          <Button onClick={onCancel}>{t('common.cancel')}</Button>
src/features\memory\MemoryReviewDrawer.tsx:878:          <Button
src/features\memory\MemoryReviewDrawer.tsx:915:        <Button disabled={isPending} onClick={onCancel}>
src/features\memory\MemoryReviewDrawer.tsx:918:        <Button disabled={isPending} onClick={onConfirm} variant="primary">
src/features\memory\MemoryReviewDrawer.tsx:943:        className={styles.modalSurface}
src/features\memory\MemoryReviewDrawer.tsx:948:          <IconButton label="Закрыть" onClick={onClose}>
src/features\settings\SettingsSurface.tsx:21:    <section aria-labelledby="settings-title" className={styles.surface}>
```

## Modal And Overlay Inventory

| Feature | File | Current primitive | Needs migration |
| --- | --- | --- | --- |
| Command palette | `src/features/command-palette/CommandPalette.tsx` | `ModalSurface` + local `backdrop`/`surface` CSS | Yes |
| File upload | `src/features/files/FileUploadOverlay.tsx` | `ModalSurface` + local `backdrop`/`surface` CSS | Yes |
| Health | `src/features/health/HealthOverlay.tsx` | `ModalSurface` + local `backdrop` + `overlaySurface` CSS from `HealthScreen.module.css` | Yes |
| Journal | `src/features/journal/JournalOverlay.tsx` | `ModalSurface` + local `backdrop`/`surface` CSS | Yes |
| Background jobs | `src/features/jobs/BackgroundJobsOverlay.tsx` | `ModalSurface` + local `backdrop`/`surface` CSS | Yes |
| Chat search | `src/features/chat/ChatSearchOverlay.tsx` | `ModalSurface` + local `searchOverlayBackdrop`/`searchOverlaySurface` CSS from `ChatScreen.module.css` | Yes |
| Model add wizard | `src/features/settings/ModelAddWizard.tsx` | `ModalSurface` + local `modelWizardBackdrop`/`modelWizardSurface` CSS from `SettingsScreen.module.css` | Yes |
| Memory drawer nested modals | `src/features/memory/MemoryReviewDrawer.tsx` | feature-local `ModalLayer` with `modalLayer`/`modalSurface` CSS and `aria-modal="true"` | Yes |
| Settings route surface | `src/features/settings/SettingsSurface.tsx` | route-level `section` using `styles.surface` | No, route page is out of modal scope |

## Repeated Form Patterns

- Settings provider form repeats `formGrid`, `fieldLabel`, `fieldError`, `fieldHelp`, `checkboxLabel`, and `providerFormActions` in `src/features/settings/settings-panels.tsx` and `src/features/settings/SettingsScreen.module.css`.
- Settings model wizard repeats `fieldLabel`, `fieldHelp`, `fieldError`, and `modelWizardActions` in `src/features/settings/ModelAddWizard.tsx` and `src/features/settings/SettingsScreen.module.css`.
- New project wizard repeats `formGrid`, `fieldLabel`, `fieldError`, `checkRow`, and value rows in `src/features/projects/NewProjectScreen.tsx` and `src/features/projects/NewProjectScreen.module.css`.
- Memory create/edit nested modal repeats a compact form with `TextInput`, `SegmentedControl`, checkbox row, error text, and action buttons in `src/features/memory/MemoryReviewDrawer.tsx`.
- Setup provider flow uses the same shared `TextInput`, `SegmentedControl`, and wizard action button pattern in `src/features/setup/SetupScreen.tsx`; it is a candidate for shared field/action primitives after Settings and New Project.

## Repeated List Patterns

- Memory records, candidates, and events repeat `row`, `quietState`, and `emptyState` in `src/features/memory/MemoryReviewDrawer.tsx` and `src/features/memory/MemoryReviewOverlay.module.css`.
- Provider/model rows repeat toolbar/list/item/empty-state structure in `src/features/settings/settings-panels.tsx` and `src/features/settings/SettingsScreen.module.css`.
- Background jobs rows repeat `row`, `quietState`, and `emptyState` in `src/features/jobs/BackgroundJobsOverlay.tsx` and `src/features/jobs/BackgroundJobsOverlay.module.css`.
- Journal rows repeat `row` and `quietState` in `src/features/journal/JournalOverlay.tsx` and `src/features/journal/JournalOverlay.module.css`.
- Files rows repeat `row`, `quietState`, and `emptyState` in `src/features/files/FileUploadOverlay.tsx` and `src/features/files/FileUploadOverlay.module.css`.
- Projects list rows repeat clickable row/status layout in `src/features/projects/ProjectsScreen.tsx` and `src/features/projects/ProjectsScreen.module.css`.
- Chat empty/quiet states and search result rows repeat list-state styling in `src/features/chat/ChatMessageList.tsx`, `src/features/chat/ChatSearchOverlay.tsx`, and `src/features/chat/ChatScreen.module.css`.
- Health status/job rows repeat status list and job row patterns in `src/features/health/HealthScreen.tsx` and `src/features/health/HealthScreen.module.css`.

## Refactor Priority

1. Shared modal contract for backdrop, dialog, header, body, and footer.
2. Modal migration for Command Palette, Files, Health, Journal, Jobs, Chat Search, Model Add Wizard, and Memory nested modals.
3. Shared form fields/actions for Settings provider/model forms, Model Add Wizard, New Project forms, Memory create/edit forms, and then Setup provider forms if the primitive fits without route-specific concessions.
4. Shared list rows/empty states/toolbars for Settings providers/models, Background Jobs, Journal, Files, Memory, Projects, Chat, and Health rows where the layouts match the shared primitive.

## Implementation Outcome

Completed on 2026-05-22:

- Added the shared modal contract: `ModalBackdrop`, `ModalDialog`, `ModalHeader`, `ModalBody`, and `ModalFooter`.
- Migrated Command Palette, Files, Health, Journal, Background Jobs, Chat Search, Model Add Wizard, and Memory nested dialogs to the shared modal contract.
- Added shared form primitives: `Field`, `FieldHelp`, `FieldError`, and `FormActions`.
- Migrated Settings provider form and Model Add Wizard step 2 fields to shared form primitives.
- Added shared list primitives: `Toolbar`, `EmptyState`, and `ListRow`.
- Migrated Settings Providers and Models toolbar/empty/row structures to shared list primitives.

## Remaining Intentional Variants

The final duplicate-pattern scan still reports a few allowed matches:

- `ModalBackdrop className={...}` usages in overlay components are allowed feature variants. Shared `ModalBackdrop` owns the fixed positioning; feature classes only tune local sizing or bounded overlay behavior.
- `className={styles.surface}` in migrated overlays is now passed to `ModalDialog`, not to a feature-owned modal shell.
- `src/features/files/FileUploadOverlay.module.css` and `src/features/chat/ChatScreen.module.css` keep absolute, bounded backdrops because those overlays are constrained to their parent surface rather than full-window modal layers.
- `src/features/settings/SettingsSurface.tsx` and `SettingsScreen.module.css` are route-page layout, not a modal contract.
- `src/features/setup/SetupScreen.module.css` uses `position: fixed` for the toast host, not for modal layout.

## Follow-Up Candidates

- Memory, Files, Jobs, Journal, Projects, Chat, Setup, and Health still have feature-specific rows or empty states that can move to `ListRow`/`EmptyState` when their layouts fit without losing semantics.
- New Project, Setup, and Memory form controls have richer icon/checkbox/notice layouts and should only move to shared form primitives when a matching primitive exists.

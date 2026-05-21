# Provider Model Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move default provider selection into the Providers tab and turn the Models tab into a curated per-provider model manager with a two-step add wizard, provider model ids, display names, and token limits.

**Architecture:** Keep canonical provider/model data in Postgres behind main-process services and typed preload IPC. `provider_models` must store the actual provider model id separately from the display name so friendly UI labels never break provider requests. The Models tab only renders selected models; candidate models come from synced provider models plus free-form user input in the add wizard.

**Tech Stack:** Electron, React, TypeScript, TanStack Query, Zod IPC contracts, Kysely/Postgres repositories, CSS Modules, Vitest, React Testing Library, Playwright Electron smoke.

---

## Product Decisions

- The default provider is selected in `Settings -> Providers`, not in `Settings -> Models`.
- The Models tab has a provider selector only for choosing which provider's models are being configured.
- The Models tab has two inner tabs:
  - `Models` for chat-capable models.
  - `Embedding` for embedding models.
- The Models tab lists only models the user has added/selected for the chosen provider.
- Adding a model opens a two-step modal wizard:
  - Step 1: combobox/autocomplete. Suggestions come from synced provider models, but the user may type any model id.
  - Step 2: display name and token limit.
- `Display name` is a UI label only. The provider request must continue to use the actual provider model id from step 1.
- Chat models use label `Context window`.
- Embedding models use label `Input token limit`.
- Both token limit fields default to `8096`.
- Both token limit descriptions mention using a 500-1000 token safety margin below the model's advertised limit.
- If the first selected model of a type is added, it becomes that provider/type default automatically.
- Removing a selected model only removes it from the curated Settings list and clears matching app defaults; it does not have to delete the provider catalog row.
- Syncing provider models must not destroy selected model configuration or project model references.

## Data Model

### `provider_models`

Add these Postgres columns and TypeScript fields:

- `provider_model_id text`: exact id/name sent to the provider API, for example `davidau/tiefighter-holodeck`.
- `display_name text`: user-facing label, for example `Holodeck Mythomax`.

Keep existing `name` as a compatibility field during this stage:

- Existing rows migrate with `provider_model_id = name` and `display_name = name`.
- New repository writes set `name = display_name` so older renderer text paths continue to look reasonable.
- Chat runtime uses `provider_model_id`, never `name`, when sending requests to the provider.
- DTOs expose both `providerModelId` and `displayName`, and keep `name` as an alias for `displayName` until older UI call sites are removed.

### App Settings

Continue storing app model defaults under `defaultModels`:

```json
{
  "providerId": "provider-id-or-null",
  "chatModelId": "provider-model-row-id-or-null",
  "embeddingModelId": "provider-model-row-id-or-null"
}
```

Add a new app setting key `providerModelSelections`:

```json
{
  "provider-id": {
    "selectedChatModelIds": ["provider-model-row-id"],
    "selectedEmbeddingModelIds": ["provider-model-row-id"]
  }
}
```

Rules:

- Selected ids must belong to the provider.
- Chat selected ids must have `model_type = 'chat'`.
- Embedding selected ids must have `model_type = 'embedding'` or `supports_embeddings = true`.
- Defaults must either be null or be present in the matching selected list.
- If a provider is disabled, it cannot become the default provider.

## File Map

### Database And Repository

- Create: `migrations/postgres/0007_provider_model_identity.sql`
- Modify: `src/main/db/postgres-migrations.ts`
- Modify: `src/main/db/schema.ts`
- Modify: `src/main/db/repositories/providers.ts`
- Modify: `src/main/services/mappers.ts`
- Modify: `migrations/0001_initial_schema.sql`
- Modify: `src/main/migration/sqlite-to-postgres.ts`
- Test: `tests/main/db/postgres-migration-runner.test.ts`
- Test: `tests/main/db/repositories.test.ts`
- Test: `tests/main/migration/sqlite-to-postgres.test.ts`

### IPC And Services

- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/ipc/index.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/main/services/model-selection-service.ts`
- Modify: `src/main/services/providers-service.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`
- Test: `tests/main/services/model-selection-service.test.ts`
- Test: `tests/main/services/provider-settings-service.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`

### Renderer Settings

- Create: `src/features/settings/model-settings-model.ts`
- Create: `src/features/settings/ModelAddWizard.tsx`
- Modify: `src/features/settings/settings-panels.tsx`
- Modify: `src/features/settings/SettingsScreen.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/settings-surface.test.tsx`
- Test: `tests/app/overlay-css.test.ts`

### Project Creation

- Modify: `src/features/projects/NewProjectScreen.tsx`
- Modify: `src/features/projects/new-project-wizard-model.ts`
- Test: `tests/app/new-project-screen.test.tsx`
- Test: `tests/app/new-project-wizard-model.test.ts`

## IPC Contract Shape

Add these channels:

```ts
'models:setDefaultProvider': {
  input: z.object({ providerId: entityIdSchema.nullable() }).strict(),
  output: defaultModelSelectionSchema,
}

'models:getProviderSelections': {
  input: z.object({ providerId: entityIdSchema }).strict(),
  output: z.object({
    providerId: entityIdSchema,
    selectedModels: z.array(providerModelDtoSchema),
    defaultChatModelId: entityIdSchema.nullable(),
    defaultEmbeddingModelId: entityIdSchema.nullable(),
  }).strict(),
}

'models:addProviderModel': {
  input: z.object({
    providerId: entityIdSchema,
    providerModelId: nonEmptyTextSchema,
    displayName: nonEmptyTextSchema,
    modelType: providerModelTypeSchema.extract(['chat', 'embedding']),
    tokenLimit: z.number().int().min(256).max(1000000).default(8096),
  }).strict(),
  output: providerModelDtoSchema,
}

'models:updateProviderModel': {
  input: z.object({
    modelId: entityIdSchema,
    displayName: nonEmptyTextSchema,
    tokenLimit: z.number().int().min(256).max(1000000),
  }).strict(),
  output: providerModelDtoSchema,
}

'models:removeProviderModelSelection': {
  input: z.object({
    providerId: entityIdSchema,
    modelId: entityIdSchema,
  }).strict(),
  output: z.object({ providerId: entityIdSchema }).strict(),
}

'models:setDefaultProviderModel': {
  input: z.object({
    providerId: entityIdSchema,
    modelType: z.enum(['chat', 'embedding']),
    modelId: entityIdSchema.nullable(),
  }).strict(),
  output: defaultModelSelectionSchema,
}
```

Keep `models:getDefaultSelection` and `models:setDefaultSelection` during this stage for compatibility with existing tests and project creation.

## Task 1: Persist Provider Model Identity And Display Name

**Files:**
- Create: `migrations/postgres/0007_provider_model_identity.sql`
- Modify: `src/main/db/postgres-migrations.ts`
- Modify: `src/main/db/schema.ts`
- Modify: `src/main/db/repositories/providers.ts`
- Modify: `src/main/services/mappers.ts`
- Modify: `migrations/0001_initial_schema.sql`
- Modify: `src/main/migration/sqlite-to-postgres.ts`
- Test: `tests/main/db/postgres-migration-runner.test.ts`
- Test: `tests/main/db/repositories.test.ts`
- Test: `tests/main/migration/sqlite-to-postgres.test.ts`

- [x] **Step 1: Write failing migration/repository tests**
  - `tests/main/db/repositories.test.ts`: creating a provider model with `providerModelId: 'real-model-id'` and `displayName: 'Friendly Model'` returns a row with `provider_model_id = 'real-model-id'`, `display_name = 'Friendly Model'`, and `name = 'Friendly Model'`.
  - `tests/main/db/postgres-migration-runner.test.ts`: imported migration ids include `0007_provider_model_identity` and migration count increases by one.
  - `tests/main/migration/sqlite-to-postgres.test.ts`: imported legacy provider models set `provider_model_id` and `display_name` from the legacy `name`.

- [x] **Step 2: Run red**

```powershell
npm test -- tests/main/db/repositories.test.ts tests/main/db/postgres-migration-runner.test.ts tests/main/migration/sqlite-to-postgres.test.ts
```

Expected: FAIL because the columns and migration id do not exist.

- [x] **Step 3: Add Postgres migration**

Create `migrations/postgres/0007_provider_model_identity.sql`:

```sql
ALTER TABLE provider_models
  ADD COLUMN provider_model_id text,
  ADD COLUMN display_name text;

UPDATE provider_models
SET provider_model_id = name,
    display_name = name
WHERE provider_model_id IS NULL
   OR display_name IS NULL;

ALTER TABLE provider_models
  ALTER COLUMN provider_model_id SET NOT NULL,
  ALTER COLUMN display_name SET NOT NULL;

ALTER TABLE provider_models
  DROP CONSTRAINT IF EXISTS provider_models_provider_id_name_key;

ALTER TABLE provider_models
  ADD CONSTRAINT provider_models_provider_id_provider_model_id_key
  UNIQUE (provider_id, provider_model_id);
```

- [x] **Step 4: Register migration**

Modify `src/main/db/postgres-migrations.ts`:

```ts
import providerModelIdentitySql from '../../../migrations/postgres/0007_provider_model_identity.sql?raw';
```

Append:

```ts
{
  id: '0007_provider_model_identity',
  name: 'provider model identity and display name',
  sql: providerModelIdentitySql,
}
```

- [x] **Step 5: Update fresh schemas and TypeScript schema**
  - Keep `migrations/postgres/0001_initial_schema.sql` unchanged for already-applied Postgres migration checksums; fresh Postgres schemas receive `provider_model_id` and `display_name` by applying migrations `0001..0007`.
  - In the legacy SQLite initial schema, add `provider_model_id` and `display_name` to `provider_models`.
  - In the legacy SQLite initial schema, change the unique constraint to `UNIQUE (provider_id, provider_model_id)`.
  - In `src/main/db/schema.ts`, add:

```ts
provider_model_id: string;
display_name: string;
```

- [x] **Step 6: Update provider repository**
  - Extend `CreateProviderModelInput` with:

```ts
readonly providerModelId?: string;
readonly displayName?: string;
```

  - Create rows with:

```ts
const providerModelId = input.providerModelId ?? input.name;
const displayName = input.displayName ?? input.name;

{
  name: displayName,
  provider_model_id: providerModelId,
  display_name: displayName,
}
```

  - Add repository methods:

```ts
getModel(id: string): Promise<ProviderModelRow | null>;
findModelByProviderModelId(input: {
  readonly providerId: string;
  readonly providerModelId: string;
}): Promise<ProviderModelRow | null>;
updateModel(input: {
  readonly id: string;
  readonly displayName?: string;
  readonly contextWindow?: number | null;
}): Promise<ProviderModelRow>;
```

- [x] **Step 7: Update mapper and DTO**
  - `providerModelDtoSchema` gains `providerModelId` and `displayName`.
  - `mapProviderModel(row)` returns:

```ts
{
  id: row.id,
  providerId: row.provider_id,
  providerModelId: row.provider_model_id,
  displayName: row.display_name,
  name: row.display_name,
  modelType: row.model_type,
  contextWindow: row.context_window,
  supportsStreaming: mapDbBoolean(row.supports_streaming),
  supportsVision: mapDbBoolean(row.supports_vision),
  supportsEmbeddings: mapDbBoolean(row.supports_embeddings),
  createdAt: normalizeTimestamp(row.created_at),
  updatedAt: normalizeTimestamp(row.updated_at),
}
```

- [x] **Step 8: Update SQLite-to-Postgres importer**
  - When importing legacy `provider_models`, insert `provider_model_id: row.name`, `display_name: row.name`, and `name: row.name`.

- [x] **Step 9: Run green**

```powershell
npm test -- tests/main/db/repositories.test.ts tests/main/db/postgres-migration-runner.test.ts tests/main/migration/sqlite-to-postgres.test.ts
```

Expected: PASS.

## Task 2: Add Model Selection Service APIs

**Files:**
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/ipc/index.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/main/services/model-selection-service.ts`
- Modify: `src/main/services/providers-service.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/preload/domain-api.test.ts`
- Test: `tests/main/ipc/register-ipc-handlers.test.ts`
- Test: `tests/main/services/model-selection-service.test.ts`
- Test: `tests/main/services/provider-settings-service.test.ts`

- [x] **Step 1: Write failing IPC/preload tests**
  - Contracts accept the new channels listed in the "IPC Contract Shape" section.
  - Preload exposes:

```ts
window.infinity.models.setDefaultProvider
window.infinity.models.getProviderSelections
window.infinity.models.addProviderModel
window.infinity.models.updateProviderModel
window.infinity.models.removeProviderModelSelection
window.infinity.models.setDefaultProviderModel
```

- [x] **Step 2: Write failing service tests**
  - `setDefaultProvider({ providerId })` stores the provider id and preserves chat/embedding defaults only when they belong to the same provider.
  - `setDefaultProvider` rejects disabled or missing providers.
  - `addProviderModel` creates a catalog row for a free-form model id, sets `context_window = 8096` when omitted, selects it for the provider/type, and makes it default when that type has no default.
  - `addProviderModel` reuses an existing synced model row when `providerModelId` already exists.
  - `updateProviderModel` changes display name and token limit without changing `provider_model_id`.
  - `removeProviderModelSelection` removes the id from the curated list and clears matching defaults.
  - `setDefaultProviderModel` rejects models not selected for that provider/type.

- [x] **Step 3: Run red**

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/model-selection-service.test.ts
```

Expected: FAIL because the channels and service methods do not exist.

- [x] **Step 4: Implement app setting parser**

In `src/main/services/model-selection-service.ts`, add a strict parser for `providerModelSelections`:

```ts
type ProviderModelSelections = Record<
  string,
  {
    readonly selectedChatModelIds: readonly string[];
    readonly selectedEmbeddingModelIds: readonly string[];
  }
>;
```

Parsing rules:

- Missing setting returns `{}`.
- Non-object values return `{}` after Zod validation fails only inside service tests that pass malformed values deliberately.
- Persist normalized arrays without duplicate ids.

- [x] **Step 5: Implement default provider API**
  - `setDefaultProvider({ providerId: null })` stores `{ providerId: null, chatModelId: null, embeddingModelId: null }`.
  - `setDefaultProvider({ providerId })` validates the provider exists and is enabled.
  - If current default chat/embedding models do not belong to the new provider, clear those ids.

- [x] **Step 6: Implement curated model APIs**
  - `getProviderSelections` returns only selected model rows plus current defaults.
  - `addProviderModel` creates or updates a model row:

```ts
{
  providerModelId: input.providerModelId.trim(),
  displayName: input.displayName.trim(),
  modelType: input.modelType,
  contextWindow: input.tokenLimit,
  supportsStreaming: input.modelType === 'chat',
  supportsEmbeddings: input.modelType === 'embedding',
}
```

  - Add selected row id to `selectedChatModelIds` or `selectedEmbeddingModelIds`.
  - `updateProviderModel` updates only display name and context window.
  - `removeProviderModelSelection` removes the row id from selected arrays and clears matching default ids.
  - `setDefaultProviderModel` writes to `defaultModels.chatModelId` or `defaultModels.embeddingModelId`.

- [x] **Step 7: Keep provider sync stable**
  - Change sync implementation so synced provider models are upserted by `(provider_id, provider_model_id)` instead of deleting and recreating all rows.
  - Preserve existing row ids, `display_name`, `context_window`, and curated selections when a synced model already exists.
  - Insert new synced rows with `display_name = providerModelId` and `selected = false` by default through app setting behavior.

- [x] **Step 8: Register handlers and preload bridge**
  - Add handlers in `register-ipc-handlers.ts`.
  - Add `models` methods in `preload/index.ts`.
  - Extend `ElectronBridge` in `src/shared/lib/electron-api.ts`.

- [x] **Step 9: Run green**

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/model-selection-service.test.ts tests/main/services/provider-settings-service.test.ts
```

Expected: PASS.

## Task 3: Use Provider Model Id At Runtime

**Files:**
- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `src/main/services/projects-service.ts`
- Modify: `src/features/projects/new-project-wizard-model.ts`
- Modify: `src/features/projects/NewProjectScreen.tsx`
- Test: `tests/main/services/chat-runtime-service.test.ts`
- Test: `tests/main/services/backend-services.test.ts`
- Test: `tests/app/new-project-wizard-model.test.ts`
- Test: `tests/app/new-project-screen.test.tsx`

- [x] **Step 1: Write failing runtime tests**
  - Chat runtime sends `provider_model_id` to the adapter even when display name differs.
  - New Project preselects default provider from `defaultModels.providerId`.
  - New Project preselects default chat model only if it is selected for that provider.

- [x] **Step 2: Run red**

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts tests/app/new-project-screen.test.tsx tests/app/new-project-wizard-model.test.ts
```

Expected: FAIL because runtime still uses `chatModel.name`.

- [x] **Step 3: Update chat runtime**
  - Replace adapter input:

```ts
model: chatModel.provider_model_id
```

  - Keep journal/log metadata user-friendly:

```ts
modelName: chatModel.display_name
providerModelId: chatModel.provider_model_id
```

- [x] **Step 4: Update project creation defaults**
  - New Project uses `models:getDefaultSelection` for default provider and chat model.
  - If the provider has no selected default chat model, the model step must show the same "model required" behavior as today.
  - Do not auto-pick an unselected synced model.

- [x] **Step 5: Run green**

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts tests/app/new-project-screen.test.tsx tests/app/new-project-wizard-model.test.ts
```

Expected: PASS.

## Task 4: Move Default Provider UI Into Providers Tab

**Files:**
- Modify: `src/features/settings/settings-panels.tsx`
- Modify: `src/features/settings/provider-settings-model.ts`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/settings-surface.test.tsx`

- [x] **Step 1: Write failing UI tests**
  - Providers tab renders a "provider by default" control for enabled providers.
  - Selecting a default provider calls `window.infinity.models.setDefaultProvider({ providerId })`.
  - Disabled providers cannot be selected as default.
  - Models tab does not render `Провайдер по умолчанию`.

- [x] **Step 2: Run red**

```powershell
npm test -- tests/app/settings-surface.test.tsx
```

Expected: FAIL because default provider control still lives in Models.

- [x] **Step 3: Implement Providers default control**
  - Load current default selection in `ProvidersPanel`.
  - Each provider row shows either:
    - `По умолчанию` status for selected provider.
    - `Сделать по умолчанию` button for other enabled providers.
  - The button calls `models:setDefaultProvider`.
  - Invalidate `['settings', 'models', 'default-selection']` after success.
  - Show mutation error with existing provider mutation error UI.

- [x] **Step 4: Remove provider-default controls from Models tab**
  - Models tab keeps only "provider to configure" selector.
  - It no longer saves provider default directly.

- [x] **Step 5: Run green**

```powershell
npm test -- tests/app/settings-surface.test.tsx
```

Expected: PASS.

## Task 5: Build Curated Models Tab And Add Wizard

**Files:**
- Create: `src/features/settings/model-settings-model.ts`
- Create: `src/features/settings/ModelAddWizard.tsx`
- Modify: `src/features/settings/settings-panels.tsx`
- Modify: `src/features/settings/SettingsScreen.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/settings-surface.test.tsx`
- Test: `tests/app/overlay-css.test.ts`

- [x] **Step 1: Write failing pure model tests inside `settings-surface.test.tsx` or a new focused test file**
  - Candidate filtering returns suggestions by provider model id and display name.
  - Free-form typed value is accepted when not present in suggestions.
  - Active inner tab maps to `modelType: 'chat'` for `Models` and `modelType: 'embedding'` for `Embedding`.
  - Default token limit is `8096`.

- [x] **Step 2: Write failing component tests**
  - Models tab shows inner tabs `Models` and `Embedding`.
  - The selected list initially shows only models returned by `models:getProviderSelections`.
  - It does not render every model returned by `providers:listModels`.
  - `Добавить модель` opens a two-step modal.
  - Step 1 autocomplete shows suggestions and allows typing any model id.
  - Step 2 has `Отображаемое название` with description text.
  - Step 2 on Models tab has `Контекстное окно` with default `8096` and 500-1000 token margin text.
  - Step 2 on Embedding tab has `Лимит входа` with default `8096` and 500-1000 token margin text.
  - Submit calls `models:addProviderModel`.
  - Default button calls `models:setDefaultProviderModel`.
  - Remove button calls `models:removeProviderModelSelection`.

- [x] **Step 3: Run red**

```powershell
npm test -- tests/app/settings-surface.test.tsx tests/app/overlay-css.test.ts
```

Expected: FAIL because the wizard and curated tab do not exist.

- [x] **Step 4: Implement `model-settings-model.ts`**
  - Export helpers:

```ts
export const DEFAULT_MODEL_TOKEN_LIMIT = 8096;

export function getTokenLimitLabel(modelType: 'chat' | 'embedding'): string {
  return modelType === 'embedding' ? 'Лимит входа' : 'Контекстное окно';
}

export function getTokenLimitHelp(modelType: 'chat' | 'embedding'): string {
  return modelType === 'embedding'
    ? 'Максимум токенов текста, который можно отправить в embedding-модель за один запрос. Лучше указывать значение на 500-1000 токенов меньше заявленного лимита модели, чтобы индексация не падала на длинных фрагментах.'
    : 'Сколько токенов модель стабильно держит в контексте. Лучше указывать значение на 500-1000 токенов меньше заявленного лимита модели, так ответы и память работают стабильнее.';
}
```

  - Export combobox filtering and form validation helpers.

- [x] **Step 5: Implement `ModelAddWizard.tsx`**
  - Render a modal/dialog, not a nested card.
  - Step 1:
    - input role `combobox`.
    - suggestions list from provider catalog.
    - user can type any non-empty model id.
  - Step 2:
    - display name input defaults to chosen model id.
    - token limit input defaults to `8096`.
    - descriptions are visible below the fields.
  - Submit emits:

```ts
{
  providerId,
  providerModelId,
  displayName,
  modelType,
  tokenLimit
}
```

- [x] **Step 6: Implement Models panel**
  - Provider selector chooses provider to configure.
  - Load:
    - `providers:list` for providers.
    - `providers:listModels` for suggestions.
    - `models:getProviderSelections` for selected models and defaults.
  - Render selected models only.
  - Render empty state per tab:
    - Models: `Добавьте chat-модель для этого провайдера.`
    - Embedding: `Добавьте embedding-модель для индексации файлов и памяти.`
  - Save/update selected rows through model-selection IPC.

- [x] **Step 7: Run green**

```powershell
npm test -- tests/app/settings-surface.test.tsx tests/app/overlay-css.test.ts
```

Expected: PASS.

## Task 6: Integration Polish And E2E Coverage

**Files:**
- Modify: `tests/e2e/first-launch-chat-smoke.spec.ts`
- Modify: `tests/e2e/ux-polish.spec.ts`
- Modify: `tests/e2e/support/postgres.ts`
- Modify: `00docs/v1-ready-functionality.md`
- Test: e2e specs above.

- [x] **Step 1: Update smoke expectations**
  - Settings flow opens `/settings`.
  - Providers tab can mark a provider as default.
  - Models tab opens add wizard and completes a manual model addition using `8096`.
  - The settings screen fits inside the minimum supported window.

- [x] **Step 2: Run targeted e2e red if tests were changed before implementation**

```powershell
npm run build
npm run test:e2e
```

Expected before implementation: FAIL on missing UI controls.

- [x] **Step 3: Update docs**
  - `00docs/v1-ready-functionality.md` notes:
    - default provider is selected in Providers settings.
    - curated model management supports display names.
    - chat context window and embedding input token limit default to `8096`.

- [x] **Step 4: Run e2e green**

```powershell
npm run build
npm run test:e2e
```

Expected: PASS, with packaged smoke skipped if the project's Playwright config skips it in this environment.

Verification notes:

- `npm run build` passed after updating the e2e fixture and smoke expectations.
- `npm run test:e2e` initially failed in project creation because the seeded mock provider model was present in the catalog but not selected in `providerModelSelections`; `tests/e2e/support/postgres.ts` now seeds the curated selection while leaving provider default selection to the Settings flow.
- `npm run test:e2e` passed after the fixture and smoke navigation updates: first-launch smoke and UX polish passed, packaged smoke was skipped by config.
- Spec review follow-up: `tests/e2e/support/postgres.ts` no longer seeds `defaultModels.providerId`, so `tests/e2e/first-launch-chat-smoke.spec.ts` must click the Providers tab `Сделать по умолчанию E2E Mock Provider` button before the default status appears.

## Final Verification

Run fresh commands after all tasks and after any code-review fixes:

```powershell
npm run typecheck
npm run lint
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/db/repositories.test.ts tests/main/db/postgres-migration-runner.test.ts tests/main/migration/sqlite-to-postgres.test.ts tests/main/services/model-selection-service.test.ts tests/main/services/provider-settings-service.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/services/backend-services.test.ts tests/app/settings-surface.test.tsx tests/app/new-project-screen.test.tsx tests/app/new-project-wizard-model.test.ts tests/app/overlay-css.test.ts
npm run test
npm run build
npm run test:e2e
git diff --check
```

Expected:

- `typecheck`, `lint`, targeted tests, full tests, and build exit with code 0.
- `test:e2e` passes the runnable Electron specs and only skips specs explicitly skipped by config or test annotations.
- `git diff --check` prints no whitespace errors.

## Manual QA Checklist

- Providers tab shows which provider is app default.
- Disabled provider cannot be selected as default.
- Models tab no longer has "default provider" controls.
- Models tab provider selector only changes which provider is being configured.
- Models tab shows only selected models, not every synced provider model.
- Add Model wizard step 1 suggests provider models and allows arbitrary free-form input.
- Add Model wizard step 2 explains display name and token limit.
- Chat model token field says `Контекстное окно`, defaults to `8096`, and mentions the 500-1000 token margin.
- Embedding token field says `Лимит входа`, defaults to `8096`, and mentions the 500-1000 token margin.
- Friendly display name is shown in UI.
- Chat runtime still sends the real provider model id to the provider API.
- Syncing provider models does not clear selected models, defaults, or project model references.

## Self-Review Notes

- Spec coverage: default provider, curated model lists, two-step add wizard, free-form combobox, display names, chat context window, embedding input token limit, and 500-1000 margin text are covered by Tasks 2-6.
- Type consistency: use `providerModelId` for API id, `displayName` for UI label, and `contextWindow`/`tokenLimit` for persisted numeric limits.
- Execution note: the working tree may already contain the previous outline padding fix in `src/features/settings/SettingsScreen.module.css` and `tests/app/overlay-css.test.ts`; preserve those changes during implementation.

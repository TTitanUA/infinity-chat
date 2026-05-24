# Real Tokenizer Accounting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace rough-only context accounting with a tokenizer-aware accounting path that can show exact or explicitly labeled fallback counts for the next-send preview and the latest assembled provider request.

**Architecture:** Token counting stays in the Electron main process behind a `TokenizerRuntime` boundary. Context assembly becomes report-producing and tokenizer-aware, while the renderer only consumes typed IPC DTOs that label every number as exact, fallback, or unavailable.

**Tech Stack:** TypeScript, Electron main process, Kysely/Postgres migrations, Zod IPC contracts, React renderer, Vitest, existing `@huggingface/transformers` `AutoTokenizer` API (`AutoTokenizer.from_pretrained`, `tokenizer.encode`) checked through Context7 against `/huggingface/transformers.js`.

---

## Current Code Map

- `src/main/chat/context-budget.ts` owns rough token estimation, budget ratios, and rough text trimming.
- `src/main/chat/context-assembler.ts` builds provider messages synchronously and trims/drops using `estimateTextTokens`.
- `src/main/chat/chat-context-state.ts` builds the current context modal payload with rough estimates.
- `src/main/services/chat-runtime-service.ts` resolves the effective model, retrieves memory/file context, assembles provider messages, journals provider requests, and calls provider adapters.
- `src/shared/ipc/contracts.ts` defines `chatRuntime:getContextState`, `providerModelDtoSchema`, and model settings contracts.
- `src/features/chat/ContextUsageDialog.tsx` renders the current context modal.
- `provider_models` currently has `context_window` but no tokenizer profile column.
- `messages.token_count` exists, but it is not populated by tokenizer-aware runtime code and is not tied to a tokenizer profile.

## Target Data Shape

Add a tokenizer profile per provider model. A profile is optional; when absent, counts must remain available through rough fallback and be labeled.

```ts
export const tokenizerProfileSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('estimated') }).strict(),
  z
    .object({
      kind: z.literal('hf'),
      tokenizerId: z.string().trim().min(1).max(300),
      revision: z.string().trim().min(1).max(120).optional(),
      localOnly: z.boolean().default(true),
      trustRemoteCode: z.boolean().default(false),
      chatTemplate: z.enum(['auto', 'contentOnlyFallback']).default('auto'),
    })
    .strict(),
]);

export type TokenCountSource = 'exact' | 'estimatedFallback' | 'unavailable';
```

The first implementation must treat `kind: 'hf'` with a loadable tokenizer as exact for raw text. Message-array accounting is exact only when the tokenizer runtime can apply a chat template. If no chat template is available, the runtime must fall back to rough message counting and set `source: 'estimatedFallback'`.

## Task 1: Tokenizer Domain Types And Rough Runtime

**Files:**
- Create: `src/main/chat/tokenizer-runtime.ts`
- Test: `tests/main/chat/tokenizer-runtime.test.ts`

- [ ] **Step 1: Write the failing runtime tests**

Create `tests/main/chat/tokenizer-runtime.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createEstimatedTokenizerRuntime } from '@main/chat/tokenizer-runtime';

describe('tokenizer runtime', () => {
  it('counts text through the estimated fallback runtime with source metadata', async () => {
    const runtime = createEstimatedTokenizerRuntime();

    await expect(runtime.countText({ text: 'Привет мир' })).resolves.toEqual({
      tokens: 3,
      source: 'estimatedFallback',
      profile: { kind: 'estimated' },
      tokenizer: {
        id: 'estimateTextTokens',
        family: 'rough-char-div-4',
        version: 1,
      },
    });
  });

  it('counts chat messages with role overhead through the estimated fallback runtime', async () => {
    const runtime = createEstimatedTokenizerRuntime();

    await expect(
      runtime.countMessages({
        messages: [
          { role: 'system', content: 'Ты полезный ассистент.' },
          { role: 'user', content: 'Ответь кратко.' },
        ],
      }),
    ).resolves.toEqual({
      tokens: 18,
      source: 'estimatedFallback',
      profile: { kind: 'estimated' },
      tokenizer: {
        id: 'estimateMessageTokens',
        family: 'rough-char-div-4-plus-role-overhead',
        version: 1,
      },
    });
  });
});
```

- [ ] **Step 2: Run the tests and verify red**

Run:

```powershell
npm test -- tests/main/chat/tokenizer-runtime.test.ts
```

Expected: FAIL because `@main/chat/tokenizer-runtime` does not exist.

- [ ] **Step 3: Implement the runtime boundary**

Create `src/main/chat/tokenizer-runtime.ts`:

```ts
import type { ProviderChatMessage } from '@main/providers/types';
import { estimateMessageTokens, estimateTextTokens } from './context-budget';

export type TokenizerProfile =
  | { readonly kind: 'estimated' }
  | {
      readonly kind: 'hf';
      readonly tokenizerId: string;
      readonly revision?: string;
      readonly localOnly: boolean;
      readonly trustRemoteCode: boolean;
      readonly chatTemplate: 'auto' | 'contentOnlyFallback';
    };

export type TokenCountSource = 'exact' | 'estimatedFallback' | 'unavailable';

export type TokenizerMetadata = {
  readonly id: string;
  readonly family: string;
  readonly version: number | string;
};

export type TokenCountResult = {
  readonly tokens: number;
  readonly source: TokenCountSource;
  readonly profile: TokenizerProfile;
  readonly tokenizer: TokenizerMetadata;
};

export type CountTextInput = {
  readonly text: string;
  readonly profile?: TokenizerProfile;
};

export type CountMessagesInput = {
  readonly messages: readonly ProviderChatMessage[];
  readonly profile?: TokenizerProfile;
};

export type TokenizerRuntime = {
  readonly countText: (input: CountTextInput) => Promise<TokenCountResult>;
  readonly countMessages: (input: CountMessagesInput) => Promise<TokenCountResult>;
};

export function createEstimatedTokenizerRuntime(): TokenizerRuntime {
  const profile = { kind: 'estimated' } as const;

  return {
    async countText(input) {
      return {
        tokens: estimateTextTokens(input.text),
        source: 'estimatedFallback',
        profile,
        tokenizer: {
          id: 'estimateTextTokens',
          family: 'rough-char-div-4',
          version: 1,
        },
      };
    },
    async countMessages(input) {
      return {
        tokens: input.messages.reduce((sum, message) => sum + estimateMessageTokens(message), 0),
        source: 'estimatedFallback',
        profile,
        tokenizer: {
          id: 'estimateMessageTokens',
          family: 'rough-char-div-4-plus-role-overhead',
          version: 1,
        },
      };
    },
  };
}
```

- [ ] **Step 4: Run the tests and verify green**

Run:

```powershell
npm test -- tests/main/chat/tokenizer-runtime.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/main/chat/tokenizer-runtime.ts tests/main/chat/tokenizer-runtime.test.ts
git commit -m "feat: add tokenizer runtime boundary"
```

## Task 2: Persist Tokenizer Profiles On Provider Models

**Files:**
- Create: `migrations/postgres/0011_provider_model_tokenizer_profile.sql`
- Modify: `src/main/db/postgres-migrations.ts`
- Modify: `src/main/db/schema.ts`
- Modify: `src/main/db/repositories/providers.ts`
- Modify: `src/main/services/mappers.ts`
- Modify: `src/shared/ipc/contracts.ts`
- Test: `tests/main/db/postgres-migration-runner.test.ts`
- Test: `tests/main/db/repositories.test.ts`
- Test: `tests/shared/ipc-contracts.test.ts`

- [ ] **Step 1: Write failing contract and repository tests**

Add this assertion to the provider model DTO test in `tests/shared/ipc-contracts.test.ts`:

```ts
expect(
  ipcContracts['models:addProviderModel'].input.parse({
    providerId: 'provider-1',
    providerModelId: 'qwen/qwen3',
    displayName: 'Qwen 3',
    modelType: 'chat',
    tokenLimit: 32768,
    tokenizerProfile: {
      kind: 'hf',
      tokenizerId: 'Qwen/Qwen3-8B',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto',
    },
  }),
).toEqual({
  providerId: 'provider-1',
  providerModelId: 'qwen/qwen3',
  displayName: 'Qwen 3',
  modelType: 'chat',
  tokenLimit: 32768,
  tokenizerProfile: {
    kind: 'hf',
    tokenizerId: 'Qwen/Qwen3-8B',
    localOnly: true,
    trustRemoteCode: false,
    chatTemplate: 'auto',
  },
});
```

Add this repository assertion in `tests/main/db/repositories.test.ts` where provider models are created:

```ts
const modelWithTokenizer = await repos.providers.createModel({
  providerId: provider.id,
  name: 'Qwen 3',
  providerModelId: 'qwen/qwen3',
  modelType: 'chat',
  contextWindow: 32768,
  tokenizerProfile: {
    kind: 'hf',
    tokenizerId: 'Qwen/Qwen3-8B',
    localOnly: true,
    trustRemoteCode: false,
    chatTemplate: 'auto',
  },
});

expect(modelWithTokenizer.tokenizer_profile_json).toEqual({
  kind: 'hf',
  tokenizerId: 'Qwen/Qwen3-8B',
  localOnly: true,
  trustRemoteCode: false,
  chatTemplate: 'auto',
});
```

- [ ] **Step 2: Run tests and verify red**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/db/repositories.test.ts tests/main/db/postgres-migration-runner.test.ts
```

Expected: FAIL because tokenizer profile schemas and the database column do not exist.

- [ ] **Step 3: Add the database migration**

Create `migrations/postgres/0011_provider_model_tokenizer_profile.sql`:

```sql
ALTER TABLE provider_models
ADD COLUMN tokenizer_profile_json jsonb NOT NULL DEFAULT '{"kind":"estimated"}'::jsonb;
```

Update `src/main/db/postgres-migrations.ts`:

```ts
import providerModelTokenizerProfileSql from '../../../migrations/postgres/0011_provider_model_tokenizer_profile.sql?raw';

export const postgresMigrations = [
  {
    id: '0001_initial_schema',
    name: 'initial Postgres schema',
    sql: initialSchemaSql,
  },
  {
    id: '0002_jobs_claiming',
    name: 'durable Postgres job claiming',
    sql: jobsClaimingSql,
  },
  {
    id: '0003_files_and_chunks',
    name: 'files and RAG chunks',
    sql: filesAndChunksSql,
  },
  {
    id: '0004_file_chunks_scope_integrity',
    name: 'file chunks scope integrity',
    sql: fileChunksScopeIntegritySql,
  },
  {
    id: '0005_story_memory_foundations',
    name: 'story memory foundations',
    sql: storyMemoryFoundationsSql,
  },
  {
    id: '0006_observability_journal',
    name: 'observability journal',
    sql: observabilityJournalSql,
  },
  {
    id: '0007_provider_model_identity',
    name: 'provider model identity and display name',
    sql: providerModelIdentitySql,
  },
  {
    id: '0008_provider_model_reranker_type',
    name: 'provider model reranker type',
    sql: providerModelRerankerTypeSql,
  },
  {
    id: '0009_project_reranker_model',
    name: 'project reranker model selection',
    sql: projectRerankerModelSql,
  },
  {
    id: '0010_project_status_lifecycle',
    name: 'project status lifecycle',
    sql: projectStatusLifecycleSql,
  },
  {
    id: '0011_provider_model_tokenizer_profile',
    name: 'provider_model_tokenizer_profile',
    sql: providerModelTokenizerProfileSql,
  },
] as const;
```

When editing, preserve the existing migration variable names and append only the new import and entry.

- [ ] **Step 4: Update schema and repository inputs**

In `src/main/db/schema.ts`, extend `ProviderModelsTable`:

```ts
tokenizer_profile_json: JsonColumn;
```

In `src/main/db/repositories/providers.ts`, import the shared tokenizer type after it exists in Task 3 or temporarily type the repository field as `unknown` in this task:

```ts
readonly tokenizerProfile?: unknown;
```

Write `tokenizer_profile_json: jsonb(input.tokenizerProfile ?? { kind: 'estimated' })` in both provider model insert paths and allow `updateModel` to set it:

```ts
readonly tokenizerProfile?: unknown;
```

```ts
...(input.tokenizerProfile !== undefined
  ? { tokenizer_profile_json: jsonb(input.tokenizerProfile) }
  : {}),
```

- [ ] **Step 5: Add IPC schemas**

In `src/shared/ipc/contracts.ts`, add:

```ts
export const tokenizerProfileSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('estimated') }).strict(),
  z
    .object({
      kind: z.literal('hf'),
      tokenizerId: z.string().trim().min(1).max(300),
      revision: z.string().trim().min(1).max(120).optional(),
      localOnly: z.boolean().default(true),
      trustRemoteCode: z.boolean().default(false),
      chatTemplate: z.enum(['auto', 'contentOnlyFallback']).default('auto'),
    })
    .strict(),
]);
```

Extend `providerModelDtoSchema`, `models:addProviderModel`, and `models:updateProviderModel` with:

```ts
tokenizerProfile: tokenizerProfileSchema.default({ kind: 'estimated' }),
```

For `models:updateProviderModel`, make the field optional:

```ts
tokenizerProfile: tokenizerProfileSchema.optional(),
```

- [ ] **Step 6: Map provider models**

In `src/main/services/mappers.ts`, parse the stored profile:

```ts
const tokenizerProfile = tokenizerProfileSchema.catch({ kind: 'estimated' }).parse(
  model.tokenizer_profile_json,
);

return {
  id: model.id,
  providerId: model.provider_id,
  providerModelId: model.provider_model_id,
  displayName: model.display_name,
  name: model.name,
  modelType: model.model_type,
  contextWindow: model.context_window,
  supportsStreaming: isDbTrue(model.supports_streaming),
  supportsVision: isDbTrue(model.supports_vision),
  supportsEmbeddings: isDbTrue(model.supports_embeddings),
  tokenizerProfile,
  createdAt: timestampToIso(model.created_at),
  updatedAt: timestampToIso(model.updated_at),
};
```

- [ ] **Step 7: Run tests and verify green**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/db/repositories.test.ts tests/main/db/postgres-migration-runner.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit**

```powershell
git add migrations/postgres/0011_provider_model_tokenizer_profile.sql src/main/db/postgres-migrations.ts src/main/db/schema.ts src/main/db/repositories/providers.ts src/main/services/mappers.ts src/shared/ipc/contracts.ts tests/shared/ipc-contracts.test.ts tests/main/db/repositories.test.ts tests/main/db/postgres-migration-runner.test.ts
git commit -m "feat: persist model tokenizer profiles"
```

## Task 3: Wire Tokenizer Profiles Through Model Settings

**Files:**
- Modify: `src/main/services/model-selection-service.ts`
- Modify: `src/main/services/providers-service.ts`
- Modify: `src/features/settings/ModelAddWizard.tsx`
- Modify: `src/features/settings/model-settings-model.ts`
- Modify: `src/features/settings/settings-panels.tsx`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/main/services/model-selection-service.test.ts`
- Test: `tests/main/services/provider-settings-service.test.ts`
- Test: `tests/app/settings-surface.test.tsx`

- [ ] **Step 1: Write failing service tests**

In `tests/main/services/model-selection-service.test.ts`, extend the add/update model cases:

```ts
await service.addProviderModel({
  providerId: provider.id,
  providerModelId: 'qwen/qwen3',
  displayName: 'Qwen 3',
  modelType: 'chat',
  tokenLimit: 32768,
  tokenizerProfile: {
    kind: 'hf',
    tokenizerId: 'Qwen/Qwen3-8B',
    localOnly: true,
    trustRemoteCode: false,
    chatTemplate: 'auto',
  },
});

const models = await repositories.providers.listModels(provider.id);
expect(models[0]?.tokenizer_profile_json).toEqual({
  kind: 'hf',
  tokenizerId: 'Qwen/Qwen3-8B',
  localOnly: true,
  trustRemoteCode: false,
  chatTemplate: 'auto',
});
```

In `tests/app/settings-surface.test.tsx`, add a UI assertion:

```ts
expect(screen.getByLabelText('Hugging Face tokenizer id')).toBeInTheDocument();
fireEvent.change(screen.getByLabelText('Hugging Face tokenizer id'), {
  target: { value: 'Qwen/Qwen3-8B' },
});
fireEvent.click(screen.getByRole('button', { name: 'Добавить модель' }));
await waitFor(() => {
  expect(window.infinity.models.addProviderModel).toHaveBeenCalledWith(
    expect.objectContaining({
      tokenizerProfile: {
        kind: 'hf',
        tokenizerId: 'Qwen/Qwen3-8B',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    }),
  );
});
```

- [ ] **Step 2: Run tests and verify red**

Run:

```powershell
npm test -- tests/main/services/model-selection-service.test.ts tests/app/settings-surface.test.tsx
```

Expected: FAIL because services and settings UI do not pass tokenizer profiles.

- [ ] **Step 3: Pass profiles through services**

In `src/main/services/model-selection-service.ts`, include `tokenizerProfile` in create/update calls:

```ts
tokenizerProfile: parsed.tokenizerProfile,
```

In `src/main/services/providers-service.ts`, when syncing discovered provider models, default the profile:

```ts
tokenizerProfile: { kind: 'estimated' },
```

- [ ] **Step 4: Add settings form fields**

In `src/features/settings/model-settings-model.ts`, add:

```ts
export type TokenizerProfileDraft = {
  readonly mode: 'estimated' | 'hf';
  readonly tokenizerId: string;
};

export function toTokenizerProfileInput(draft: TokenizerProfileDraft) {
  if (draft.mode === 'estimated' || draft.tokenizerId.trim().length === 0) {
    return { kind: 'estimated' as const };
  }

  return {
    kind: 'hf' as const,
    tokenizerId: draft.tokenizerId.trim(),
    localOnly: true,
    trustRemoteCode: false,
    chatTemplate: 'auto' as const,
  };
}
```

In `src/features/settings/ModelAddWizard.tsx`, add a tokenizer mode select and tokenizer id input for chat models. Keep defaults local-first:

```tsx
<label>
  <span>{t('settings.modelWizardTokenizerMode')}</span>
  <select
    value={tokenizerMode}
    onChange={(event) => setTokenizerMode(event.target.value as 'estimated' | 'hf')}
  >
    <option value="estimated">{t('settings.modelWizardTokenizerEstimated')}</option>
    <option value="hf">{t('settings.modelWizardTokenizerHf')}</option>
  </select>
</label>
{tokenizerMode === 'hf' ? (
  <label>
    <span>{t('settings.modelWizardTokenizerId')}</span>
    <input
      aria-label={t('settings.modelWizardTokenizerId')}
      value={tokenizerId}
      onChange={(event) => setTokenizerId(event.target.value)}
    />
  </label>
) : null}
```

Pass `tokenizerProfile: toTokenizerProfileInput({ mode: tokenizerMode, tokenizerId })` into `models:addProviderModel`.

- [ ] **Step 5: Show tokenizer profile in model cards**

In `src/features/settings/settings-panels.tsx`, show a compact line:

```tsx
<span>
  {model.tokenizerProfile.kind === 'hf'
    ? `${t('settings.modelTokenizerExact')}: ${model.tokenizerProfile.tokenizerId}`
    : t('settings.modelTokenizerEstimated')}
</span>
```

- [ ] **Step 6: Run tests and verify green**

Run:

```powershell
npm test -- tests/main/services/model-selection-service.test.ts tests/main/services/provider-settings-service.test.ts tests/app/settings-surface.test.tsx
```

Expected: PASS.

- [ ] **Step 7: Commit**

```powershell
git add src/main/services/model-selection-service.ts src/main/services/providers-service.ts src/features/settings/ModelAddWizard.tsx src/features/settings/model-settings-model.ts src/features/settings/settings-panels.tsx src/shared/i18n/resources.ts tests/main/services/model-selection-service.test.ts tests/main/services/provider-settings-service.test.ts tests/app/settings-surface.test.tsx
git commit -m "feat: configure tokenizer profiles for models"
```

## Task 4: Hugging Face Tokenizer Runtime

**Files:**
- Modify: `src/main/chat/tokenizer-runtime.ts`
- Test: `tests/main/chat/tokenizer-runtime.test.ts`

- [ ] **Step 1: Write failing tests with a fake loader**

Extend `tests/main/chat/tokenizer-runtime.test.ts`:

```ts
import { createTokenizerRuntime } from '@main/chat/tokenizer-runtime';

it('uses a Hugging Face tokenizer profile when the tokenizer loads', async () => {
  const runtime = createTokenizerRuntime({
    loadHfTokenizer: async () => ({
      encode: (text: string) => text.split(/\s+/u).filter(Boolean).map((_, index) => index + 1),
    }),
  });

  await expect(
    runtime.countText({
      text: 'one two three',
      profile: {
        kind: 'hf',
        tokenizerId: 'local/test-tokenizer',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    }),
  ).resolves.toEqual({
    tokens: 3,
    source: 'exact',
    profile: {
      kind: 'hf',
      tokenizerId: 'local/test-tokenizer',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto',
    },
    tokenizer: {
      id: 'local/test-tokenizer',
      family: 'huggingface',
      version: '@huggingface/transformers',
    },
  });
});

it('falls back to estimated counting when a configured tokenizer cannot load', async () => {
  const runtime = createTokenizerRuntime({
    loadHfTokenizer: async () => {
      throw new Error('missing tokenizer files');
    },
  });

  const result = await runtime.countText({
    text: 'abcd',
    profile: {
      kind: 'hf',
      tokenizerId: 'local/missing-tokenizer',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto',
    },
  });

  expect(result.source).toBe('estimatedFallback');
  expect(result.tokens).toBe(1);
});
```

- [ ] **Step 2: Run tests and verify red**

Run:

```powershell
npm test -- tests/main/chat/tokenizer-runtime.test.ts
```

Expected: FAIL because `createTokenizerRuntime` does not exist.

- [ ] **Step 3: Implement cached HF loading**

In `src/main/chat/tokenizer-runtime.ts`, add:

```ts
type HfTokenizer = {
  readonly encode: (text: string) => readonly number[];
  readonly apply_chat_template?: (
    messages: readonly ProviderChatMessage[],
    options?: Record<string, unknown>,
  ) => string | readonly number[];
};

type TokenizerRuntimeOptions = {
  readonly loadHfTokenizer?: (profile: Extract<TokenizerProfile, { kind: 'hf' }>) => Promise<HfTokenizer>;
};

export function createTokenizerRuntime(options: TokenizerRuntimeOptions = {}): TokenizerRuntime {
  const estimated = createEstimatedTokenizerRuntime();
  const cache = new Map<string, Promise<HfTokenizer>>();

  async function loadHf(profile: Extract<TokenizerProfile, { kind: 'hf' }>): Promise<HfTokenizer> {
    const cacheKey = `${profile.tokenizerId}@${profile.revision ?? 'default'}`;
    const existing = cache.get(cacheKey);

    if (existing !== undefined) {
      return existing;
    }

    const promise =
      options.loadHfTokenizer === undefined
        ? loadTransformersJsTokenizer(profile)
        : options.loadHfTokenizer(profile);
    cache.set(cacheKey, promise);

    return promise;
  }

  return {
    async countText(input) {
      const profile = input.profile ?? { kind: 'estimated' as const };

      if (profile.kind === 'estimated') {
        return estimated.countText(input);
      }

      try {
        const tokenizer = await loadHf(profile);

        return {
          tokens: tokenizer.encode(input.text).length,
          source: 'exact',
          profile,
          tokenizer: {
            id: profile.tokenizerId,
            family: 'huggingface',
            version: '@huggingface/transformers',
          },
        };
      } catch {
        return estimated.countText(input);
      }
    },
    async countMessages(input) {
      const profile = input.profile ?? { kind: 'estimated' as const };

      if (profile.kind !== 'hf') {
        return estimated.countMessages(input);
      }

      try {
        const tokenizer = await loadHf(profile);

        if (typeof tokenizer.apply_chat_template !== 'function') {
          return estimated.countMessages(input);
        }

        const templated = tokenizer.apply_chat_template(input.messages, { tokenize: true });
        const tokens = Array.isArray(templated)
          ? templated.length
          : tokenizer.encode(String(templated)).length;

        return {
          tokens,
          source: 'exact',
          profile,
          tokenizer: {
            id: profile.tokenizerId,
            family: 'huggingface-chat-template',
            version: '@huggingface/transformers',
          },
        };
      } catch {
        return estimated.countMessages(input);
      }
    },
  };
}

async function loadTransformersJsTokenizer(
  profile: Extract<TokenizerProfile, { kind: 'hf' }>,
): Promise<HfTokenizer> {
  const { AutoTokenizer } = await import('@huggingface/transformers');
  const options = {
    ...(profile.revision === undefined ? {} : { revision: profile.revision }),
    local_files_only: profile.localOnly,
    trust_remote_code: profile.trustRemoteCode,
  };

  return AutoTokenizer.from_pretrained(profile.tokenizerId, options) as Promise<HfTokenizer>;
}
```

- [ ] **Step 4: Run tests and verify green**

Run:

```powershell
npm test -- tests/main/chat/tokenizer-runtime.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/main/chat/tokenizer-runtime.ts tests/main/chat/tokenizer-runtime.test.ts
git commit -m "feat: load huggingface tokenizers for token counts"
```

## Task 5: Report-Producing Context Assembly

**Files:**
- Create: `src/main/chat/context-assembly-report.ts`
- Modify: `src/main/chat/context-assembler.ts`
- Test: `tests/main/chat/context-assembler.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`

- [ ] **Step 1: Write failing assembler report tests**

Add tests to `tests/main/chat/context-assembler.test.ts`:

```ts
it('returns provider messages with token report segments', async () => {
  const tokenizer = createEstimatedTokenizerRuntime();
  const result = await assembleChatContextWithReport({
    project,
    session,
    recentMessages: [
      messageRow({ role: 'user', content: 'Скажи привет', order_index: 1 }),
    ],
    tokenizerRuntime: tokenizer,
    tokenizerProfile: { kind: 'estimated' },
  });

  expect(result.messages.at(-1)).toEqual({ role: 'user', content: 'Скажи привет' });
  expect(result.report.segments.map((segment) => segment.id)).toEqual([
    'systemPrompt',
    'projectSettings',
    'recentMessages',
  ]);
  expect(result.report.totalInputTokens).toBeGreaterThan(0);
  expect(result.report.source).toBe('estimatedFallback');
});

it('records dropped optional segments in the report', async () => {
  const result = await assembleChatContextWithReport({
    project,
    session,
    pinnedMemoryContextMessage: { role: 'system', content: 'Pinned memory' },
    relevantMemoryContextMessage: { role: 'system', content: 'Relevant memory that will not fit' },
    fileContextMessage: { role: 'system', content: 'File context that will not fit' },
    recentMessages: [messageRow({ role: 'user', content: 'Question', order_index: 1 })],
    selectedModelContextWindow: 64,
    tokenizerRuntime: createEstimatedTokenizerRuntime(),
    tokenizerProfile: { kind: 'estimated' },
  });

  expect(result.report.decisions.some((decision) => decision.action === 'drop')).toBe(true);
});
```

- [ ] **Step 2: Run tests and verify red**

Run:

```powershell
npm test -- tests/main/chat/context-assembler.test.ts
```

Expected: FAIL because `assembleChatContextWithReport` and report types do not exist.

- [ ] **Step 3: Add report types**

Create `src/main/chat/context-assembly-report.ts`:

```ts
import type { TokenCountSource, TokenizerMetadata, TokenizerProfile } from './tokenizer-runtime';

export type ChatContextSegmentId =
  | 'systemPrompt'
  | 'projectSettings'
  | 'pinnedMemory'
  | 'relevantMemory'
  | 'summary'
  | 'fileContext'
  | 'recentMessages'
  | 'transientInstruction';

export type ChatContextSegmentReport = {
  readonly id: ChatContextSegmentId;
  readonly label: string;
  readonly tokenCountBefore: number;
  readonly tokenCountAfter: number;
  readonly budget: number | null;
  readonly source: TokenCountSource;
  readonly included: boolean;
};

export type ChatContextAssemblyDecision = {
  readonly segmentId: ChatContextSegmentId;
  readonly action: 'include' | 'trim' | 'drop';
  readonly reason: string;
};

export type ChatContextAssemblyReport = {
  readonly version: 1;
  readonly totalInputTokens: number;
  readonly inputBudget: number;
  readonly outputHeadroom: number;
  readonly contextWindow: number;
  readonly source: TokenCountSource;
  readonly tokenizerProfile: TokenizerProfile;
  readonly tokenizer: TokenizerMetadata;
  readonly segments: readonly ChatContextSegmentReport[];
  readonly decisions: readonly ChatContextAssemblyDecision[];
};
```

- [ ] **Step 4: Implement `assembleChatContextWithReport`**

In `src/main/chat/context-assembler.ts`, keep `assembleChatContextV0` temporarily for existing callers and add an async exported function:

```ts
export async function assembleChatContextWithReport(input: AssembleChatContextInput & {
  readonly tokenizerRuntime: TokenizerRuntime;
  readonly tokenizerProfile: TokenizerProfile;
}): Promise<{
  readonly messages: ProviderChatMessage[];
  readonly report: ChatContextAssemblyReport;
}> {
  const messages = assembleChatContextV0(input);
  const budget = createChatContextBudget(
    input.selectedModelContextWindow === undefined
      ? {}
      : { contextWindow: input.selectedModelContextWindow },
  );
  const total = await input.tokenizerRuntime.countMessages({
    messages,
    profile: input.tokenizerProfile,
  });
  const segmentReports = await buildSegmentReports({
    input,
    messages,
    budget,
    tokenizerRuntime: input.tokenizerRuntime,
    tokenizerProfile: input.tokenizerProfile,
  });

  return {
    messages,
    report: {
      version: 1,
      totalInputTokens: total.tokens,
      inputBudget: budget.inputBudget,
      outputHeadroom: budget.outputHeadroom,
      contextWindow: budget.contextWindow,
      source: total.source,
      tokenizerProfile: total.profile,
      tokenizer: total.tokenizer,
      segments: segmentReports.segments,
      decisions: segmentReports.decisions,
    },
  };
}
```

Implement `buildSegmentReports` by counting the final text content for system prompt, project settings, optional messages that survived, and recent messages. For this task, it is acceptable that decisions are coarse (`include`, `drop`) while exact trimming attribution lands in Task 6.

- [ ] **Step 5: Run tests and verify green**

Run:

```powershell
npm test -- tests/main/chat/context-assembler.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add src/main/chat/context-assembly-report.ts src/main/chat/context-assembler.ts tests/main/chat/context-assembler.test.ts
git commit -m "feat: report token usage from context assembly"
```

## Task 6: Integrate Reports Into Runtime And Journal

**Files:**
- Modify: `src/main/services/index.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`

- [ ] **Step 1: Write failing runtime journal tests**

In `tests/main/services/chat-runtime-service.test.ts`, add:

```ts
it('journals a redacted context assembly report before provider request', async () => {
  const fixture = await createBackendFixture();
  const journal = { record: vi.fn(async () => null) };
  const fakeAdapter: ProviderAdapter = {
    kind: 'mock',
    async *streamChat() {
      yield { type: 'delta', delta: 'ok' };
    },
    listModels: vi.fn(),
  };
  const runtime = createChatRuntimeService(
    fixture.backend.repositories,
    { get: () => fakeAdapter },
    journal,
    {
      tokenizerRuntime: createEstimatedTokenizerRuntime(),
    },
  );
  const project = await createMockChatProject(fixture.backend);

  await runtime.sendMessage({
    projectId: project.project.id,
    sessionId: project.defaultSession.id,
    content: 'Проверь контекст',
  }, vi.fn());

  const contextCall = journal.record.mock.calls.find(
    ([entry]) => entry.event === 'chat.context_assembled',
  );
  expect(contextCall?.[0]).toEqual(
    expect.objectContaining({
      level: 'debug',
      source: 'main',
      area: 'chat',
      event: 'chat.context_assembled',
      projectId: project.project.id,
      sessionId: project.defaultSession.id,
      payload: expect.objectContaining({
        totalInputTokens: expect.any(Number),
        segments: expect.any(Array),
      }),
    }),
  );
});
```

- [ ] **Step 2: Run tests and verify red**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts
```

Expected: FAIL because runtime does not accept `tokenizerRuntime` and does not journal `chat.context_assembled`.

- [ ] **Step 3: Pass tokenizer runtime through backend services**

In `src/main/services/index.ts`, import and create the runtime:

```ts
import { createTokenizerRuntime } from '@main/chat/tokenizer-runtime';
```

Inside `createBackendServices`:

```ts
const tokenizerRuntime = createTokenizerRuntime();
```

Pass it into chat runtime dependencies:

```ts
tokenizerRuntime,
```

- [ ] **Step 4: Integrate assembly report in chat runtime**

In `src/main/services/chat-runtime-service.ts`, extend `ChatRuntimeContextDependencies`:

```ts
readonly tokenizerRuntime?: TokenizerRuntime;
```

Resolve the profile from `chatModel.tokenizer_profile_json`:

```ts
const tokenizerProfile = tokenizerProfileSchema
  .catch({ kind: 'estimated' })
  .parse(chatModel.tokenizer_profile_json);
```

Replace `assembleChatContextV0` call in `createAssistantResponse`:

```ts
const assembly = await assembleChatContextWithReport({
  project,
  session,
  pinnedMemoryContextMessage: memoryContext.pinnedMessage,
  relevantMemoryContextMessage: memoryContext.relevantMessage,
  summaryContextMessage: memoryContext.summaryMessage,
  fileContextMessage: fileContext.message,
  recentMessages,
  selectedModelContextWindow: chatModel.context_window,
  tokenizerRuntime: contextDependencies.tokenizerRuntime ?? createEstimatedTokenizerRuntime(),
  tokenizerProfile,
});
const messages = [...assembly.messages];
```

Record before `provider.chat.request`:

```ts
await recordJournalSafely(journal, {
  level: 'debug',
  source: 'main',
  area: 'chat',
  event: 'chat.context_assembled',
  message: 'Assembled chat context for provider request.',
  projectId: project.id,
  sessionId: session.id,
  providerId: provider.id,
  runId,
  details: {
    modelId: chatModel.id,
    providerModelId: chatModel.provider_model_id,
    tokenizerSource: assembly.report.source,
  },
  payload: assembly.report,
});
```

After transient regeneration instruction is appended, recalculate or add a `transientInstruction` segment before journaling. Do not journal unredacted message contents in this event.

- [ ] **Step 5: Run tests and verify green**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add src/main/services/index.ts src/main/services/chat-runtime-service.ts tests/main/services/chat-runtime-service.test.ts
git commit -m "feat: journal tokenized context assembly reports"
```

## Task 7: Extend Context State IPC With Preview And Last Run

**Files:**
- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/main/chat/chat-context-state.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Test: `tests/shared/ipc-contracts.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`
- Test: `tests/preload/domain-api.test.ts`

- [ ] **Step 1: Write failing IPC tests**

In `tests/shared/ipc-contracts.test.ts`, extend `chatRuntime:getContextState` expected output:

```ts
expect(
  ipcContracts['chatRuntime:getContextState'].output.parse({
    model: {
      id: 'model-1',
      displayName: 'Local Chat',
      providerModelId: 'local-chat',
      source: 'project',
      contextWindow: 8192,
    },
    budget: {
      contextWindow: 8192,
      contextWindowSource: 'model',
      inputBudget: 6963,
      outputHeadroom: 1228,
    },
    usage: {
      estimatedInputTokens: 64,
      ratio: 0.01,
    },
    tokenizer: {
      source: 'estimatedFallback',
      profile: { kind: 'estimated' },
      tokenizer: {
        id: 'estimateMessageTokens',
        family: 'rough-char-div-4-plus-role-overhead',
        version: 1,
      },
    },
    preview: {
      totalInputTokens: 64,
      source: 'estimatedFallback',
      segments: [],
      decisions: [],
    },
    lastRun: null,
    segments: [],
  }),
).toEqual(expect.objectContaining({ lastRun: null }));
```

- [ ] **Step 2: Run tests and verify red**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/services/chat-runtime-service.test.ts
```

Expected: FAIL because the schema and service payload do not include tokenizer, preview, and lastRun.

- [ ] **Step 3: Extend Zod schemas**

In `src/shared/ipc/contracts.ts`, add DTO schemas:

```ts
export const tokenCountSourceSchema = z.enum(['exact', 'estimatedFallback', 'unavailable']);

export const tokenizerMetadataDtoSchema = z
  .object({
    id: nonEmptyTextSchema,
    family: nonEmptyTextSchema,
    version: z.union([z.number(), z.string()]),
  })
  .strict();

export const contextAssemblyDecisionDtoSchema = z
  .object({
    segmentId: nonEmptyTextSchema,
    action: z.enum(['include', 'trim', 'drop']),
    reason: nonEmptyTextSchema,
  })
  .strict();
```

Extend segment rows with:

```ts
tokenCountBefore: z.number().int().nonnegative().optional(),
tokenCountAfter: z.number().int().nonnegative().optional(),
source: tokenCountSourceSchema.or(contextSegmentSourceSchema),
included: z.boolean().optional(),
```

Add `tokenizer`, `preview`, and `lastRun` to `chatContextStateSchema`.

- [ ] **Step 4: Build preview and latest run in main process**

In `src/main/chat/chat-context-state.ts`, rename `buildRoughChatContextState` to keep compatibility and add:

```ts
export async function buildChatContextState(input: RoughChatContextStateInput & {
  readonly tokenizerRuntime: TokenizerRuntime;
  readonly tokenizerProfile: TokenizerProfile;
  readonly latestAssemblyReport: ChatContextAssemblyReport | null;
}) {
  const rough = buildRoughChatContextState(input);
  const preview = await assembleChatContextWithReport({
    project: input.project,
    session: input.session,
    recentMessages: input.recentMessages,
    selectedModelContextWindow: input.modelSelection.chatModel.context_window,
    tokenizerRuntime: input.tokenizerRuntime,
    tokenizerProfile: input.tokenizerProfile,
  });

  return {
    ...rough,
    usage: {
      estimatedInputTokens: preview.report.totalInputTokens,
      ratio: preview.report.totalInputTokens / rough.budget.inputBudget,
    },
    tokenizer: {
      source: preview.report.source,
      profile: preview.report.tokenizerProfile,
      tokenizer: preview.report.tokenizer,
    },
    preview: {
      totalInputTokens: preview.report.totalInputTokens,
      source: preview.report.source,
      segments: preview.report.segments,
      decisions: preview.report.decisions,
    },
    lastRun:
      input.latestAssemblyReport === null
        ? null
        : {
            totalInputTokens: input.latestAssemblyReport.totalInputTokens,
            source: input.latestAssemblyReport.source,
            segments: input.latestAssemblyReport.segments,
            decisions: input.latestAssemblyReport.decisions,
          },
  };
}
```

In `chatRuntime:getContextState`, fetch the latest journal entry:

```ts
const latestContextAssembly = journal === undefined
  ? null
  : (await journal.list({
      projectId: project.id,
      sessionId: session.id,
      areas: ['chat'],
      query: 'chat.context_assembled',
      limit: 1,
    }))[0] ?? null;
```

Parse `latestContextAssembly.payload` into `ChatContextAssemblyReport | null`.

- [ ] **Step 5: Run tests and verify green**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/main/services/chat-runtime-service.test.ts tests/preload/domain-api.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add src/shared/ipc/contracts.ts src/main/chat/chat-context-state.ts src/main/services/chat-runtime-service.ts src/shared/lib/electron-api.ts tests/shared/ipc-contracts.test.ts tests/main/services/chat-runtime-service.test.ts tests/preload/domain-api.test.ts
git commit -m "feat: expose tokenized context state"
```

## Task 8: Renderer Context Debug Modal

**Files:**
- Modify: `src/features/chat/chat-context-state-model.ts`
- Modify: `src/features/chat/ContextUsageDialog.tsx`
- Modify: `src/features/chat/ChatScreen.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Test: `tests/app/chat-screen.test.tsx`
- Test: `tests/app/overlay-css.test.ts`

- [ ] **Step 1: Write failing renderer tests**

In `tests/app/chat-screen.test.tsx`, extend the context modal test:

```ts
installInfinityMock({
  contextState: chatContextState({
    tokenizer: {
      source: 'exact',
      profile: {
        kind: 'hf',
        tokenizerId: 'Qwen/Qwen3-8B',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
      tokenizer: {
        id: 'Qwen/Qwen3-8B',
        family: 'huggingface-chat-template',
        version: '@huggingface/transformers',
      },
    },
    preview: {
      totalInputTokens: 1200,
      source: 'exact',
      segments: [
        {
          id: 'systemPrompt',
          label: 'Системный промпт',
          tokenCountBefore: 300,
          tokenCountAfter: 250,
          budget: 800,
          source: 'exact',
          included: true,
        },
      ],
      decisions: [
        { segmentId: 'systemPrompt', action: 'trim', reason: 'reservation budget' },
      ],
    },
    lastRun: null,
  }),
});

fireEvent.click(await screen.findByRole('button', { name: /Контекст сессии:/i }));

expect(await screen.findByText('Токенайзер')).toBeInTheDocument();
expect(screen.getByText('Qwen/Qwen3-8B')).toBeInTheDocument();
expect(screen.getByText('exact')).toBeInTheDocument();
expect(screen.getByText('До: 300')).toBeInTheDocument();
expect(screen.getByText('После: 250')).toBeInTheDocument();
expect(screen.getByText('reservation budget')).toBeInTheDocument();
```

- [ ] **Step 2: Run tests and verify red**

Run:

```powershell
npm test -- tests/app/chat-screen.test.tsx tests/app/overlay-css.test.ts
```

Expected: FAIL because the modal does not render tokenizer/debug fields.

- [ ] **Step 3: Update formatting helpers**

In `src/features/chat/chat-context-state-model.ts`, add:

```ts
export function formatTokenSource(source: string): string {
  if (source === 'exact') {
    return 'exact';
  }

  if (source === 'estimatedFallback' || source === 'estimated') {
    return 'estimate';
  }

  if (source === 'reserved') {
    return 'reserved';
  }

  return 'unavailable';
}
```

- [ ] **Step 4: Render preview and last-run sections**

In `src/features/chat/ContextUsageDialog.tsx`, add sections:

```tsx
<section className={styles.contextDebugSection}>
  <h3>{t('chat.contextTokenizerTitle')}</h3>
  <dl className={styles.contextUsageStats}>
    <div>
      <dt>{t('chat.contextTokenizerSource')}</dt>
      <dd>{formatTokenSource(state.tokenizer.source)}</dd>
    </div>
    <div>
      <dt>{t('chat.contextTokenizerId')}</dt>
      <dd>{state.tokenizer.tokenizer.id}</dd>
    </div>
  </dl>
</section>
<ContextReportView title={t('chat.contextPreviewTitle')} report={state.preview} />
{state.lastRun ? (
  <ContextReportView title={t('chat.contextLastRunTitle')} report={state.lastRun} />
) : null}
```

Implement `ContextReportView` in the same file with rows for before/after counts, source labels, inclusion state, and decisions.

- [ ] **Step 5: Add CSS**

In `src/features/chat/ChatScreen.module.css`, add:

```css
.contextDebugSection {
  display: grid;
  gap: 10px;
}

.contextDebugSection h3 {
  margin: 0;
  color: var(--color-text-primary);
  font-size: 14px;
}

.contextDecisionList {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.contextDecisionItem {
  color: var(--color-text-muted);
  font-size: 12px;
}
```

- [ ] **Step 6: Run tests and verify green**

Run:

```powershell
npm test -- tests/app/chat-screen.test.tsx tests/app/overlay-css.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit**

```powershell
git add src/features/chat/chat-context-state-model.ts src/features/chat/ContextUsageDialog.tsx src/features/chat/ChatScreen.module.css src/shared/i18n/resources.ts tests/app/chat-screen.test.tsx tests/app/overlay-css.test.ts
git commit -m "feat: show tokenizer context debug details"
```

## Task 9: Token-Aware Message Token Counts

**Files:**
- Modify: `src/main/services/messages-service.ts`
- Modify: `src/main/db/repositories/messages.ts`
- Modify: `src/main/services/chat-runtime-service.ts`
- Test: `tests/main/services/messages-service.test.ts`
- Test: `tests/main/services/chat-runtime-service.test.ts`

- [ ] **Step 1: Write failing tests**

Add a chat runtime test:

```ts
it('stores tokenizer-aware token counts on created and updated chat messages', async () => {
  const fixture = await createBackendFixture();
  const project = await createMockChatProject(fixture.backend);
  const runtime = createChatRuntimeService(
    fixture.backend.repositories,
    { get: () => fakeAdapterReturning('ok') },
    { record: vi.fn(async () => null) },
    { tokenizerRuntime: createEstimatedTokenizerRuntime() },
  );

  const result = await runtime.sendMessage({
    projectId: project.project.id,
    sessionId: project.defaultSession.id,
    content: 'abcd',
  }, vi.fn());

  const user = await fixture.backend.repositories.messages.getMessage(result.userMessage.id);
  expect(user?.token_count).toBe(1);
});
```

- [ ] **Step 2: Run tests and verify red**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts tests/main/services/messages-service.test.ts
```

Expected: FAIL because token counts are not computed before writes.

- [ ] **Step 3: Count runtime-created messages**

In `chat-runtime-service.ts`, before `appendMessage` and `updateMessageContent`, count user content:

```ts
const userTokenCount = await tokenizerRuntime.countText({
  text: parsed.content,
  profile: tokenizerProfile,
});
```

Pass `tokenCount: userTokenCount.tokens` into repository writes.

After assistant completion, count assistant content and update:

```ts
const assistantTokenCount = await tokenizerRuntime.countText({
  text: content,
  profile: tokenizerProfile,
});
await repositories.messages.updateMessage({
  id: assistantMessageId,
  content,
  status: 'complete',
  tokenCount: assistantTokenCount.tokens,
});
```

- [ ] **Step 4: Preserve manual message update behavior**

In `messages-service.ts`, keep `messages:update` accepting content only. Do not attempt exact recount there because it does not have model context. Set `token_count` to `null` on manual edits until a session-aware recount job exists:

```ts
tokenCount: null,
```

- [ ] **Step 5: Run tests and verify green**

Run:

```powershell
npm test -- tests/main/services/chat-runtime-service.test.ts tests/main/services/messages-service.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add src/main/services/messages-service.ts src/main/db/repositories/messages.ts src/main/services/chat-runtime-service.ts tests/main/services/messages-service.test.ts tests/main/services/chat-runtime-service.test.ts
git commit -m "feat: persist tokenizer-aware message counts"
```

## Task 10: Verification And Documentation

**Files:**
- Modify: `00docs/session-chat-controls-design-v1.md`
- Test: full relevant suites

- [ ] **Step 1: Update the design doc**

Add an implementation status section to `00docs/session-chat-controls-design-v1.md`:

```md
## Real Tokenizer Accounting Implementation Status

- Provider models can store a tokenizer profile.
- The main process owns token counting through `TokenizerRuntime`.
- Context assembly produces a redacted report for preview and last-run debugging.
- Renderer context modal labels exact and estimated values separately.
- Models without a configured tokenizer remain supported through explicit `estimatedFallback`.
```

- [ ] **Step 2: Run focused test suites**

Run:

```powershell
npm test -- tests/main/chat/tokenizer-runtime.test.ts tests/main/chat/context-assembler.test.ts tests/main/services/chat-runtime-service.test.ts tests/main/services/model-selection-service.test.ts tests/app/chat-screen.test.tsx tests/app/settings-surface.test.tsx tests/shared/ipc-contracts.test.ts
```

Expected: PASS.

- [ ] **Step 3: Run global verification**

Run:

```powershell
npm run typecheck
npm run lint
git diff --check
```

Expected: all commands exit 0.

- [ ] **Step 4: Commit**

```powershell
git add 00docs/session-chat-controls-design-v1.md
git commit -m "docs: record tokenizer accounting implementation status"
```

## Execution Notes

- Do not remove rough estimates. They remain the fallback for models without an exact tokenizer profile.
- Do not let renderer import tokenizer libraries.
- Do not silently label fallback values as exact.
- Do not store unredacted memory/file context contents in `chat.context_assembled`.
- Treat `@huggingface/transformers` tokenizer loading as cacheable and potentially slow; never load it in render path.
- If `apply_chat_template` is unavailable for a tokenizer, message-array accounting must return `estimatedFallback`, even when raw text counting is exact.

## Self-Review

- Spec coverage: The plan covers tokenizer profiles, runtime counting, context assembly reports, runtime/journal integration, context modal UI, message token persistence, tests, and docs.
- Placeholder scan: No task contains `TBD`, `TODO`, or an unbounded "add tests" instruction.
- Type consistency: `TokenizerProfile`, `TokenCountSource`, `TokenizerRuntime`, `ChatContextAssemblyReport`, and `chat.context_assembled` names are consistent across tasks.
- Scope check: This is one cohesive subsystem. It intentionally does not include provider-side token usage reconciliation from API responses; that can be added later if providers expose reliable usage metadata.

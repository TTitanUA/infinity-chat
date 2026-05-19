# Stage 8: Big Histories And Text Search Implementation Plan

> **Post-migration status:** HISTORICAL. This plan was written before the Docker/Postgres/Qdrant/file-vault cutover. Do not execute it task-by-task. Use it only as UX/product context together with `00plans/v1-rough-implementation-plan.md` and `00plans/v1-stages-0-8-post-migration-audit-and-rewrite-plan.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** подготовить чат к большим историям: виртуализировать список сообщений, добавить lazy-loading старых сообщений, реализовать быстрый FTS5-поиск с контекстом и переходом к найденному сообщению.

**Architecture:** SQLite остается canonical source для сообщений и FTS5-индекса. Main process предоставляет typed IPC для постраничной истории, поиска и загрузки окна вокруг найденного сообщения; renderer хранит страницы сообщений в TanStack Query и только transient UI markers в Zustand. Search UI живет как overlay поверх чат-экрана, а message list рендерится через headless virtualizer без постоянных sidebars или панелей.

**Tech Stack:** Electron, React, TypeScript, TanStack Query, TanStack Virtual, Zustand, CSS Modules, CSS custom properties, i18next/react-i18next, lucide-react, Zod, SQLite FTS5, Kysely, Vitest, React Testing Library, npm.

---

## Sources And Current State

- Stage source: `00plans/v1-rough-implementation-plan.md`, раздел `Stage 8: Большие истории и текстовый поиск`.
- Required rules: `00docs/development-rules-v1.md`.
- Technical source: `00docs/technical-spec-v1.md`, разделы `Поиск`, `База данных`, `State management`, `IPC`.
- Design source: `00docs/design-v1.md`, разделы `Главный чат-экран`, `Модалки и overlays`, `Нельзя делать без отдельного решения`.
- Existing chat implementation: `src/features/chat/ChatScreen.tsx`, `src/features/chat/ChatMessageList.tsx`, `src/features/chat/chat-message-model.ts`, `src/features/chat/state/chat-ui-store.ts`.
- Existing message persistence: `src/main/db/repositories/messages.ts`, `src/main/services/messages-service.ts`, `src/shared/ipc/contracts.ts`.
- Existing FTS5 baseline: `migrations/0001_initial_schema.sql` already creates `messages_fts` and sync triggers.
- Existing overlay state: `src/app/state/ui-store.ts` already includes `search`.
- TanStack Virtual docs checked during planning through Context7 CLI:
  - selected library ID: `/websites/tanstack_virtual`;
  - relevant APIs: `useVirtualizer`, `getVirtualItems()`, `getTotalSize()`, `measureElement`, `scrollToIndex()`, `overscan`, dynamic row virtualization and infinite-scroll pattern.

## Stage Decisions

- Install `@tanstack/react-virtual` and use `useVirtualizer` for variable-height text messages.
- Keep `messages:listRecent` for backward compatibility and tests, but move ChatScreen to a new paged API: `messages:listPage`.
- Add `messages:getAround` for jump-to-result. It returns a window around a target message so the UI can load old search results without loading every earlier page.
- Add `messages:search` as a typed IPC call returning result message, FTS rank, snippet, and nearby context rows.
- Treat Stage 8 FTS work as hardening the existing Stage 2 schema, not a new migration. The plan verifies triggers and adds query normalization, result DTOs, filters and context.
- Use a conservative FTS query normalizer. User input is tokenized into unicode words and joined as prefix terms; raw FTS operators from user text are not passed through.
- Search filters are project, session and message role. The rough-plan word `тип` maps to existing message `role` (`user`, `assistant`, `system`, `tool`) for Stage 8.
- Search overlay defaults to the active session, can widen to the project, and never becomes a permanent panel.
- Zustand remains UI-only: overlay open state, focused/highlighted message id, search input draft if needed. Message rows and search results stay in TanStack Query and backend DTOs.
- New streaming rows are merged into the first/latest message page. Jumping to an old result seeds the message-page cache with the returned window and scrolls to the target.
- Stage 8 does not implement semantic/vector search, file search, summary search, command palette, Playwright Electron smoke, markdown rendering, or RAG.

## File Structure

- Modify: `package.json` - add exact runtime dependency `@tanstack/react-virtual`.
- Modify: `package-lock.json` - lock `@tanstack/react-virtual`.
- Modify: `src/shared/ipc/contracts.ts` - add paged history, search, get-around schemas and channels.
- Modify: `src/shared/lib/electron-api.ts` - expose typed `messages.listPage`, `messages.search`, `messages.getAround`.
- Modify: `src/preload/index.ts` - wire new message bridge calls.
- Modify: `src/main/ipc/register-ipc-handlers.ts` - register new message handlers.
- Create: `src/main/search/message-search.ts` - safe FTS query normalization and snippet constants.
- Modify: `src/main/db/repositories/messages.ts` - add page, get-around, search-with-context repository methods.
- Modify: `src/main/services/messages-service.ts` - map repository results to DTOs.
- Modify: `src/features/chat/chat-query-keys.ts` - add page/search query keys.
- Create: `src/features/chat/chat-message-pages.ts` - pure helpers for paged message cache.
- Create: `src/features/chat/chat-search-model.ts` - pure snippet splitting and role labels.
- Modify: `src/features/chat/ChatScreen.tsx` - switch to paged query, handle jump-to-result and overlay state.
- Modify: `src/features/chat/ChatMessageList.tsx` - delegate rendering to virtualized list.
- Create: `src/features/chat/VirtualizedMessageList.tsx` - headless virtualized message viewport.
- Create: `src/features/chat/ChatSearchOverlay.tsx` - modal/overlay search UI and result list.
- Modify: `src/features/chat/ChatScreen.module.css` - virtualized viewport and search overlay styles.
- Modify: `src/features/chat/index.ts` - export new pieces only if needed by tests.
- Modify: `src/shared/i18n/resources.ts` - search, pagination and empty/result copy.
- Test: `tests/main/search/message-search.test.ts`.
- Test: `tests/main/db/message-history-pagination.test.ts`.
- Test: `tests/main/db/message-search.test.ts`.
- Modify: `tests/main/services/backend-services.test.ts`.
- Modify: `tests/shared/ipc-contracts.test.ts`.
- Create: `tests/app/chat-message-pages.test.ts`.
- Create: `tests/app/chat-search-model.test.ts`.
- Modify: `tests/app/chat-screen.test.tsx`.
- Create: `tests/app/chat-search-overlay.test.tsx`.
- Modify: `00plans/v1-rough-implementation-plan.md` - add Stage 8 detailed plan link.

## IPC Surface

Add these contracts in `src/shared/ipc/contracts.ts`:

```ts
export const listMessagesPageInputSchema = z
  .object({
    sessionId: entityIdSchema,
    beforeOrderIndex: z.number().int().nonnegative().optional(),
    limit: z.number().int().min(1).max(100).default(50),
  })
  .strict();

export const getMessagesAroundInputSchema = z
  .object({
    messageId: entityIdSchema,
    beforeLimit: z.number().int().min(0).max(80).default(40),
    afterLimit: z.number().int().min(0).max(80).default(20),
  })
  .strict();

export const searchMessagesInputSchema = z
  .object({
    query: z.string().trim().min(2).max(200),
    projectId: entityIdSchema.optional(),
    sessionId: entityIdSchema.optional(),
    role: messageRoleSchema.optional(),
    limit: z.number().int().min(1).max(50).default(20),
    contextLimit: z.number().int().min(0).max(5).default(2),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (!input.projectId && !input.sessionId) {
      ctx.addIssue({
        code: 'custom',
        message: 'Search requires projectId or sessionId.',
        path: ['projectId'],
      });
    }
  });

export const messagePageInfoDtoSchema = z
  .object({
    oldestOrderIndex: z.number().int().nonnegative().nullable(),
    newestOrderIndex: z.number().int().nonnegative().nullable(),
    hasMoreBefore: z.boolean(),
    hasMoreAfter: z.boolean(),
    targetMessageId: entityIdSchema.nullable().optional(),
  })
  .strict();

export const messagePageDtoSchema = z
  .object({
    messages: z.array(messageDtoSchema),
    pageInfo: messagePageInfoDtoSchema,
  })
  .strict();

export const messageSearchResultDtoSchema = z
  .object({
    message: messageDtoSchema,
    rank: z.number(),
    snippet: z.string(),
    contextBefore: z.array(messageDtoSchema),
    contextAfter: z.array(messageDtoSchema),
  })
  .strict();
```

Add channels:

```ts
'messages:listPage': {
  input: listMessagesPageInputSchema,
  output: messagePageDtoSchema,
},
'messages:getAround': {
  input: getMessagesAroundInputSchema,
  output: messagePageDtoSchema,
},
'messages:search': {
  input: searchMessagesInputSchema,
  output: z.array(messageSearchResultDtoSchema),
},
```

Renderer calls:

```ts
await window.infinity.messages.listPage({
  sessionId,
  limit: 50,
});

await window.infinity.messages.listPage({
  sessionId,
  beforeOrderIndex: oldestOrderIndex,
  limit: 50,
});

await window.infinity.messages.search({
  query,
  projectId,
  sessionId,
  role,
  limit: 20,
  contextLimit: 2,
});

await window.infinity.messages.getAround({
  messageId,
  beforeLimit: 40,
  afterLimit: 20,
});
```

## Task 1: Preflight, Docs And Dependency

**Files:**

- Read: `AGENTS.md`
- Read: `00docs/development-rules-v1.md`
- Read: `00docs/technical-spec-v1.md`
- Read: `00docs/design-v1.md`
- Read: `00plans/v1-rough-implementation-plan.md`
- Modify: `package.json`
- Modify: `package-lock.json`

- [ ] **Step 1: Confirm workspace**

Run:

```powershell
Get-Location
```

Expected: `F:\projects\infinity-chat`.

- [ ] **Step 2: Inspect worktree state**

Run:

```powershell
git status --short
```

Expected: preserve unrelated user edits. Do not format files outside Stage 8 scope.

- [ ] **Step 3: Create implementation branch**

Run:

```powershell
git checkout -b codex/v1-stage-8-big-histories-text-search
```

If the branch exists, run:

```powershell
git switch codex/v1-stage-8-big-histories-text-search
```

- [ ] **Step 4: Read required project instructions**

Run:

```powershell
Get-Content -Raw -Encoding UTF8 AGENTS.md
Get-Content -Raw -Encoding UTF8 00docs\development-rules-v1.md
Get-Content -Raw -Encoding UTF8 00docs\technical-spec-v1.md
Get-Content -Raw -Encoding UTF8 00docs\design-v1.md
Get-Content -Raw -Encoding UTF8 00plans\v1-rough-implementation-plan.md
```

Expected: instructions confirm plans in `00plans`, typed IPC, SQLite canonical state, renderer no Node access, Zustand UI-only, search in overlay and final verification with `typecheck`, `lint`, `test`, `build`.

- [ ] **Step 5: Check TanStack Virtual docs through Context7**

Run:

```powershell
npx ctx7@latest library "TanStack Virtual" "Stage 8 message list virtualization lazy loading scroll to item React TypeScript @tanstack/react-virtual"
npx ctx7@latest docs "/websites/tanstack_virtual" "React TypeScript useVirtualizer virtual list variable size scrollToIndex lazy loading chat messages"
```

Expected: Context7 returns current `useVirtualizer` docs. If the chosen library ID differs, use the best exact TanStack Virtual match from the library output. If quota is exhausted, stop and ask the user to run `npx ctx7@latest login` or set `CONTEXT7_API_KEY`.

- [ ] **Step 6: Install virtualizer dependency**

Run:

```powershell
npm install @tanstack/react-virtual
```

Expected: `package.json` and `package-lock.json` gain exact locked dependency.

- [ ] **Step 7: Run baseline checks**

Run:

```powershell
npm run typecheck
npm run test
```

Expected: current Stage 0-7 code passes before Stage 8 edits.

- [ ] **Step 8: Commit dependency**

Run:

```powershell
git add package.json package-lock.json
git commit -m "chore: add chat list virtualizer"
```

Expected: commit succeeds.

## Task 2: Backend Pagination And Safe FTS Search

**Files:**

- Create: `src/main/search/message-search.ts`
- Modify: `src/main/db/repositories/messages.ts`
- Test: `tests/main/search/message-search.test.ts`
- Test: `tests/main/db/message-history-pagination.test.ts`
- Test: `tests/main/db/message-search.test.ts`

- [ ] **Step 1: Write FTS normalizer tests**

Create `tests/main/search/message-search.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { normalizeMessageSearchQuery, SEARCH_HIT_CLOSE, SEARCH_HIT_OPEN } from '@main/search/message-search';

describe('message search helpers', () => {
  it('builds a conservative prefix FTS query from unicode words', () => {
    expect(normalizeMessageSearchQuery('  найди странный - символ  ')).toBe(
      '"найди"* AND "странный"* AND "символ"*',
    );
    expect(normalizeMessageSearchQuery('"roleplay" OR secret')).toBe(
      '"roleplay"* AND "OR"* AND "secret"*',
    );
  });

  it('rejects input without searchable tokens', () => {
    expect(normalizeMessageSearchQuery('---')).toBeNull();
    expect(normalizeMessageSearchQuery('')).toBeNull();
  });

  it('uses non-rendered snippet markers', () => {
    expect(SEARCH_HIT_OPEN).toBe('\u0002');
    expect(SEARCH_HIT_CLOSE).toBe('\u0003');
  });
});
```

- [ ] **Step 2: Run normalizer test to verify it fails**

Run:

```powershell
npm run test -- tests/main/search/message-search.test.ts
```

Expected: FAIL because `@main/search/message-search` does not exist.

- [ ] **Step 3: Add FTS helper module**

Create `src/main/search/message-search.ts`:

```ts
export const SEARCH_HIT_OPEN = '\u0002';
export const SEARCH_HIT_CLOSE = '\u0003';

const SEARCH_TOKEN_PATTERN = /[\p{L}\p{N}_]+/gu;

function quoteFtsPrefixToken(token: string): string {
  return `"${token.replaceAll('"', '""')}"*`;
}

export function normalizeMessageSearchQuery(input: string): string | null {
  const tokens = input.match(SEARCH_TOKEN_PATTERN)?.map((token) => token.trim()).filter(Boolean) ?? [];

  if (tokens.length === 0) {
    return null;
  }

  return tokens.map(quoteFtsPrefixToken).join(' AND ');
}
```

- [ ] **Step 4: Write pagination repository tests**

Create `tests/main/db/message-history-pagination.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { sqlMigrations } from '@main/db/migrations';
import { runSqlMigrations } from '@main/db/migration-runner';
import { createRepositories } from '@main/db/repositories';
import { createTemporaryDb } from './test-db';

async function createFixture() {
  const temporaryDb = await createTemporaryDb();
  runSqlMigrations(temporaryDb.connection.native, sqlMigrations);
  const repos = createRepositories(temporaryDb.connection.db);
  const project = await repos.projects.createProject({ title: 'Big History', type: 'chat', tags: [] });
  const session = await repos.sessions.createSession({ projectId: project.id, title: 'Default' });

  for (let index = 0; index < 125; index += 1) {
    await repos.messages.appendMessage({
      projectId: project.id,
      sessionId: session.id,
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `Сообщение номер ${index}`,
    });
  }

  return { ...temporaryDb, project, repos, session };
}

describe('message history pagination', () => {
  it('loads the latest page ascending and reports older history', async () => {
    const fixture = await createFixture();

    try {
      const page = await fixture.repos.messages.listMessagePage({
        sessionId: fixture.session.id,
        limit: 50,
      });

      expect(page.messages).toHaveLength(50);
      expect(page.messages[0]?.order_index).toBe(75);
      expect(page.messages.at(-1)?.order_index).toBe(124);
      expect(page.pageInfo).toMatchObject({
        oldestOrderIndex: 75,
        newestOrderIndex: 124,
        hasMoreBefore: true,
        hasMoreAfter: false,
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('loads older pages before a cursor', async () => {
    const fixture = await createFixture();

    try {
      const older = await fixture.repos.messages.listMessagePage({
        sessionId: fixture.session.id,
        beforeOrderIndex: 75,
        limit: 50,
      });

      expect(older.messages[0]?.order_index).toBe(25);
      expect(older.messages.at(-1)?.order_index).toBe(74);
      expect(older.pageInfo.hasMoreBefore).toBe(true);
      expect(older.pageInfo.hasMoreAfter).toBe(true);
    } finally {
      await fixture.cleanup();
    }
  });

  it('loads a window around a target message for jump-to-result', async () => {
    const fixture = await createFixture();

    try {
      const target = (await fixture.repos.messages.listMessagePage({
        sessionId: fixture.session.id,
        beforeOrderIndex: 61,
        limit: 1,
      })).messages[0];

      expect(target?.order_index).toBe(60);

      const around = await fixture.repos.messages.getMessagesAround({
        messageId: target.id,
        beforeLimit: 2,
        afterLimit: 2,
      });

      expect(around.messages.map((message) => message.order_index)).toEqual([58, 59, 60, 61, 62]);
      expect(around.pageInfo.targetMessageId).toBe(target.id);
      expect(around.pageInfo.hasMoreBefore).toBe(true);
      expect(around.pageInfo.hasMoreAfter).toBe(true);
    } finally {
      await fixture.cleanup();
    }
  });
});
```

- [ ] **Step 5: Write search repository tests**

Create `tests/main/db/message-search.test.ts`:

```ts
// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { sqlMigrations } from '@main/db/migrations';
import { runSqlMigrations } from '@main/db/migration-runner';
import { createRepositories } from '@main/db/repositories';
import { SEARCH_HIT_CLOSE, SEARCH_HIT_OPEN } from '@main/search/message-search';
import { createTemporaryDb } from './test-db';

async function createSearchFixture() {
  const temporaryDb = await createTemporaryDb();
  runSqlMigrations(temporaryDb.connection.native, sqlMigrations);
  const repos = createRepositories(temporaryDb.connection.db);
  const projectA = await repos.projects.createProject({ title: 'Project A', type: 'chat', tags: [] });
  const projectB = await repos.projects.createProject({ title: 'Project B', type: 'chat', tags: [] });
  const sessionA = await repos.sessions.createSession({ projectId: projectA.id, title: 'A' });
  const sessionB = await repos.sessions.createSession({ projectId: projectB.id, title: 'B' });

  await repos.messages.appendMessage({ projectId: projectA.id, sessionId: sessionA.id, role: 'user', content: 'Контекст до поиска' });
  const target = await repos.messages.appendMessage({ projectId: projectA.id, sessionId: sessionA.id, role: 'assistant', content: 'FTS найдет синюю луну' });
  await repos.messages.appendMessage({ projectId: projectA.id, sessionId: sessionA.id, role: 'user', content: 'Контекст после поиска' });
  await repos.messages.appendMessage({ projectId: projectB.id, sessionId: sessionB.id, role: 'assistant', content: 'Синяя луна в другом проекте' });

  return { ...temporaryDb, projectA, projectB, repos, sessionA, sessionB, target };
}

describe('message FTS search', () => {
  it('finds messages with project, session and role filters plus context', async () => {
    const fixture = await createSearchFixture();

    try {
      const results = await fixture.repos.messages.searchMessages({
        query: 'синюю луну',
        projectId: fixture.projectA.id,
        sessionId: fixture.sessionA.id,
        role: 'assistant',
        contextLimit: 1,
        limit: 10,
      });

      expect(results).toHaveLength(1);
      expect(results[0]?.message.id).toBe(fixture.target.id);
      expect(results[0]?.snippet).toContain(SEARCH_HIT_OPEN);
      expect(results[0]?.snippet).toContain(SEARCH_HIT_CLOSE);
      expect(results[0]?.contextBefore[0]?.content).toBe('Контекст до поиска');
      expect(results[0]?.contextAfter[0]?.content).toBe('Контекст после поиска');
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps FTS rows synchronized after message updates', async () => {
    const fixture = await createSearchFixture();

    try {
      await fixture.repos.messages.updateMessage({
        id: fixture.target.id,
        content: 'Теперь тут зеленая комета',
      });

      await expect(
        fixture.repos.messages.searchMessages({
          query: 'синюю',
          projectId: fixture.projectA.id,
          limit: 10,
        }),
      ).resolves.toHaveLength(0);
      await expect(
        fixture.repos.messages.searchMessages({
          query: 'зеленая комета',
          projectId: fixture.projectA.id,
          limit: 10,
        }),
      ).resolves.toHaveLength(1);
    } finally {
      await fixture.cleanup();
    }
  });
});
```

- [ ] **Step 6: Run repository tests to verify they fail**

Run:

```powershell
npm run test -- tests/main/search/message-search.test.ts tests/main/db/message-history-pagination.test.ts tests/main/db/message-search.test.ts
```

Expected: normalizer may pass after Step 3; repository tests fail because new methods do not exist.

- [ ] **Step 7: Add repository types and methods**

Modify `src/main/db/repositories/messages.ts` to add these types:

```ts
export type ListMessagePageInput = {
  readonly sessionId: string;
  readonly beforeOrderIndex?: number;
  readonly limit?: number;
};

export type GetMessagesAroundInput = {
  readonly messageId: string;
  readonly beforeLimit?: number;
  readonly afterLimit?: number;
};

export type MessagePage = {
  readonly messages: MessageRow[];
  readonly pageInfo: {
    readonly oldestOrderIndex: number | null;
    readonly newestOrderIndex: number | null;
    readonly hasMoreBefore: boolean;
    readonly hasMoreAfter: boolean;
    readonly targetMessageId?: string | null;
  };
};

export type SearchMessagesInput = {
  readonly query: string;
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly role?: MessageRow['role'];
  readonly limit?: number;
  readonly contextLimit?: number;
};

export type MessageSearchResult = {
  readonly message: MessageRow;
  readonly rank: number;
  readonly snippet: string;
  readonly contextBefore: MessageRow[];
  readonly contextAfter: MessageRow[];
};
```

Extend `MessagesRepository`:

```ts
listMessagePage(input: ListMessagePageInput): Promise<MessagePage>;
getMessagesAround(input: GetMessagesAroundInput): Promise<MessagePage>;
searchMessages(input: SearchMessagesInput): Promise<MessageSearchResult[]>;
```

Implementation requirements:

- `listMessagePage()` queries `messages` by `session_id`, optional `order_index < beforeOrderIndex`, `orderBy('order_index', 'desc')`, `limit`, then reverses to ascending order.
- `getMessagesAround()` loads target by `id`, `before` rows by same `session_id` and lower `order_index`, `after` rows by higher `order_index`, then returns `before.reverse(), target, after`.
- `searchMessages()` calls `normalizeMessageSearchQuery()`. If it returns `null`, return `[]`.
- `searchMessages()` uses `messages_fts MATCH normalizedQuery`, joins `messages AS m`, filters by project/session/role, orders by rank and message order, limits to max 50.
- For snippets, select:

```sql
snippet(messages_fts, 4, ${SEARCH_HIT_OPEN}, ${SEARCH_HIT_CLOSE}, '...', 12) AS snippet
```

- Context rows are same-session rows around each match and limited by `contextLimit`.

- [ ] **Step 8: Run backend repository tests**

Run:

```powershell
npm run test -- tests/main/search/message-search.test.ts tests/main/db/message-history-pagination.test.ts tests/main/db/message-search.test.ts tests/main/db/repositories.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit backend repository work**

Run:

```powershell
git add src/main/search src/main/db/repositories/messages.ts tests/main/search/message-search.test.ts tests/main/db/message-history-pagination.test.ts tests/main/db/message-search.test.ts tests/main/db/repositories.test.ts
git commit -m "feat: add paged message history and search repository"
```

Expected: commit succeeds.

## Task 3: Typed IPC And Message Service

**Files:**

- Modify: `src/shared/ipc/contracts.ts`
- Modify: `src/shared/lib/electron-api.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/ipc/register-ipc-handlers.ts`
- Modify: `src/main/services/messages-service.ts`
- Modify: `tests/shared/ipc-contracts.test.ts`
- Modify: `tests/main/services/backend-services.test.ts`

- [ ] **Step 1: Add contract tests**

Extend `tests/shared/ipc-contracts.test.ts` with:

```ts
it('validates paged message and search contracts', () => {
  expect(ipcContracts['messages:listPage'].input.parse({
    sessionId: 'session-1',
    limit: 25,
  })).toEqual({
    sessionId: 'session-1',
    limit: 25,
  });

  expect(() =>
    ipcContracts['messages:search'].input.parse({
      query: 'луна',
    }),
  ).toThrow(/projectId|sessionId/i);

  expect(ipcContracts['messages:search'].input.parse({
    query: 'луна',
    projectId: 'project-1',
    role: 'assistant',
  })).toMatchObject({
    query: 'луна',
    projectId: 'project-1',
    role: 'assistant',
  });
});
```

- [ ] **Step 2: Run contract test to verify it fails**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts
```

Expected: FAIL because new contracts are missing.

- [ ] **Step 3: Add IPC schemas and channels**

Modify `src/shared/ipc/contracts.ts` using the schemas from the `IPC Surface` section.

Expected: `IpcRequest<'messages:listPage'>`, `IpcResponse<'messages:listPage'>`, `IpcRequest<'messages:getAround'>`, `IpcResponse<'messages:getAround'>`, `IpcRequest<'messages:search'>` and `IpcResponse<'messages:search'>` are available.

- [ ] **Step 4: Expose bridge methods**

Modify `MessagesBridge` in `src/shared/lib/electron-api.ts`:

```ts
export type MessagesBridge = {
  readonly listRecent: (
    input: IpcRequest<'messages:listRecent'>,
  ) => Promise<IpcResponse<'messages:listRecent'>>;
  readonly listPage: (
    input: IpcRequest<'messages:listPage'>,
  ) => Promise<IpcResponse<'messages:listPage'>>;
  readonly getAround: (
    input: IpcRequest<'messages:getAround'>,
  ) => Promise<IpcResponse<'messages:getAround'>>;
  readonly search: (
    input: IpcRequest<'messages:search'>,
  ) => Promise<IpcResponse<'messages:search'>>;
  readonly append: (
    input: IpcRequest<'messages:append'>,
  ) => Promise<IpcResponse<'messages:append'>>;
};
```

Modify `src/preload/index.ts`:

```ts
messages: {
  listRecent: (input) => invokeDomain('messages:listRecent', input),
  listPage: (input) => invokeDomain('messages:listPage', input),
  getAround: (input) => invokeDomain('messages:getAround', input),
  search: (input) => invokeDomain('messages:search', input),
  append: (input) => invokeDomain('messages:append', input),
},
```

- [ ] **Step 5: Add service methods**

Modify `MessagesService` in `src/main/services/messages-service.ts`:

```ts
listPage(input: IpcRequest<'messages:listPage'>): Promise<IpcResponse<'messages:listPage'>>;
getAround(input: IpcRequest<'messages:getAround'>): Promise<IpcResponse<'messages:getAround'>>;
search(input: IpcRequest<'messages:search'>): Promise<IpcResponse<'messages:search'>>;
```

Implementation shape:

```ts
function mapMessagePage(page: Awaited<ReturnType<Repositories['messages']['listMessagePage']>>): IpcResponse<'messages:listPage'> {
  return {
    messages: page.messages.map(mapMessage),
    pageInfo: page.pageInfo,
  };
}

function mapSearchResult(result: Awaited<ReturnType<Repositories['messages']['searchMessages']>>[number]): IpcResponse<'messages:search'>[number] {
  return {
    message: mapMessage(result.message),
    rank: result.rank,
    snippet: result.snippet,
    contextBefore: result.contextBefore.map(mapMessage),
    contextAfter: result.contextAfter.map(mapMessage),
  };
}
```

- [ ] **Step 6: Register IPC handlers**

Modify `createHandlers()` in `src/main/ipc/register-ipc-handlers.ts`:

```ts
'messages:listPage': async (payload) =>
  ok(await services.messages.listPage(ipcContracts['messages:listPage'].input.parse(payload))),
'messages:getAround': async (payload) =>
  ok(await services.messages.getAround(ipcContracts['messages:getAround'].input.parse(payload))),
'messages:search': async (payload) =>
  ok(await services.messages.search(ipcContracts['messages:search'].input.parse(payload))),
```

- [ ] **Step 7: Add backend service coverage**

Extend `tests/main/services/backend-services.test.ts` with a test that:

```ts
const page = await fixture.backend.services.messages.listPage({ sessionId: session.id, limit: 10 });
const search = await fixture.backend.services.messages.search({
  query: 'Привет',
  projectId: project.id,
  sessionId: session.id,
});
const around = await fixture.backend.services.messages.getAround({ messageId: message.id });

expect(page.messages).toHaveLength(1);
expect(search[0]?.message.id).toBe(message.id);
expect(around.pageInfo.targetMessageId).toBe(message.id);
```

- [ ] **Step 8: Run IPC and service tests**

Run:

```powershell
npm run test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/backend-services.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit IPC and services**

Run:

```powershell
git add src/shared/ipc/contracts.ts src/shared/lib/electron-api.ts src/preload/index.ts src/main/ipc/register-ipc-handlers.ts src/main/services/messages-service.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/backend-services.test.ts
git commit -m "feat: expose message paging and search ipc"
```

Expected: commit succeeds.

## Task 4: Renderer Message Page Model

**Files:**

- Modify: `src/features/chat/chat-query-keys.ts`
- Create: `src/features/chat/chat-message-pages.ts`
- Create: `src/features/chat/chat-search-model.ts`
- Test: `tests/app/chat-message-pages.test.ts`
- Test: `tests/app/chat-search-model.test.ts`

- [ ] **Step 1: Write page helper tests**

Create `tests/app/chat-message-pages.test.ts`:

```ts
import type { InfiniteData } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { flattenMessagePages, seedMessageWindow, upsertMessageIntoPages } from '@features/chat/chat-message-pages';

type Message = IpcResponse<'messages:listPage'>['messages'][number];
type Page = IpcResponse<'messages:listPage'>;

function message(id: string, orderIndex: number): Message {
  return {
    id,
    projectId: 'project-1',
    sessionId: 'session-1',
    orderIndex,
    role: 'user',
    status: 'complete',
    content: id,
    metadata: {},
    tokenCount: null,
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
  };
}

function page(messages: Message[]): Page {
  return {
    messages,
    pageInfo: {
      oldestOrderIndex: messages[0]?.orderIndex ?? null,
      newestOrderIndex: messages.at(-1)?.orderIndex ?? null,
      hasMoreBefore: false,
      hasMoreAfter: false,
    },
  };
}

describe('chat message pages', () => {
  it('flattens pages into ascending unique messages', () => {
    const data: InfiniteData<Page, number | undefined> = {
      pageParams: [undefined, 75],
      pages: [page([message('m2', 2), message('m3', 3)]), page([message('m1', 1), message('m2', 2)])],
    };

    expect(flattenMessagePages(data).map((row) => row.id)).toEqual(['m1', 'm2', 'm3']);
  });

  it('upserts new streamed messages into the latest page', () => {
    const data: InfiniteData<Page, number | undefined> = {
      pageParams: [undefined],
      pages: [page([message('m1', 1)])],
    };

    const next = upsertMessageIntoPages(data, message('m2', 2));

    expect(flattenMessagePages(next).map((row) => row.id)).toEqual(['m1', 'm2']);
  });

  it('seeds an around-message window as a fresh infinite query', () => {
    const seeded = seedMessageWindow(page([message('m10', 10)]));

    expect(seeded.pages).toHaveLength(1);
    expect(seeded.pageParams).toEqual([undefined]);
  });
});
```

- [ ] **Step 2: Write search snippet tests**

Create `tests/app/chat-search-model.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { splitSearchSnippet } from '@features/chat/chat-search-model';

describe('chat search model', () => {
  it('splits snippets with FTS hit markers into safe text parts', () => {
    expect(splitSearchSnippet('До \u0002луна\u0003 после')).toEqual([
      { text: 'До ', hit: false },
      { text: 'луна', hit: true },
      { text: ' после', hit: false },
    ]);
  });

  it('treats broken marker text as plain text', () => {
    expect(splitSearchSnippet('До \u0002луна')).toEqual([{ text: 'До луна', hit: false }]);
  });
});
```

- [ ] **Step 3: Run helper tests to verify they fail**

Run:

```powershell
npm run test -- tests/app/chat-message-pages.test.ts tests/app/chat-search-model.test.ts
```

Expected: FAIL because helper files do not exist.

- [ ] **Step 4: Add query keys**

Modify `src/features/chat/chat-query-keys.ts`:

```ts
export const chatQueryKeys = {
  all: ['chat'] as const,
  sessionMessages: (sessionId: string) => ['chat', 'sessionMessages', sessionId] as const,
  sessionMessagePages: (sessionId: string) => ['chat', 'sessionMessagePages', sessionId] as const,
  messageSearch: (input: {
    readonly projectId: string;
    readonly query: string;
    readonly role: string | null;
    readonly scope: 'project' | 'session';
    readonly sessionId: string;
  }) =>
    [
      'chat',
      'messageSearch',
      input.projectId,
      input.sessionId,
      input.scope,
      input.role,
      input.query,
    ] as const,
};
```

- [ ] **Step 5: Add page helpers**

Create `src/features/chat/chat-message-pages.ts` with pure helpers:

```ts
import type { InfiniteData } from '@tanstack/react-query';
import type { IpcResponse } from '@shared/ipc';
import { mergeMessage, sortMessagesForDisplay, type ChatMessage } from './chat-message-model';

export type MessagePage = IpcResponse<'messages:listPage'>;
export type MessagePagesData = InfiniteData<MessagePage, number | undefined>;

export function flattenMessagePages(data: MessagePagesData | undefined): ChatMessage[] {
  const messages = data?.pages.flatMap((page) => page.messages) ?? [];
  const byId = new Map<string, ChatMessage>();

  for (const message of messages) {
    byId.set(message.id, message);
  }

  return sortMessagesForDisplay([...byId.values()]);
}

export function upsertMessageIntoPages(
  data: MessagePagesData | undefined,
  nextMessage: ChatMessage,
): MessagePagesData {
  if (!data || data.pages.length === 0) {
    return seedMessageWindow({
      messages: [nextMessage],
      pageInfo: {
        oldestOrderIndex: nextMessage.orderIndex,
        newestOrderIndex: nextMessage.orderIndex,
        hasMoreBefore: false,
        hasMoreAfter: false,
      },
    });
  }

  const [latestPage, ...restPages] = data.pages;

  return {
    pageParams: data.pageParams,
    pages: [
      {
        ...latestPage,
        messages: mergeMessage(latestPage.messages, nextMessage),
        pageInfo: {
          ...latestPage.pageInfo,
          newestOrderIndex: Math.max(latestPage.pageInfo.newestOrderIndex ?? nextMessage.orderIndex, nextMessage.orderIndex),
        },
      },
      ...restPages,
    ],
  };
}

export function seedMessageWindow(page: MessagePage): MessagePagesData {
  return {
    pageParams: [undefined],
    pages: [page],
  };
}
```

- [ ] **Step 6: Add search snippet helpers**

Create `src/features/chat/chat-search-model.ts`:

```ts
export type SearchSnippetPart = {
  readonly text: string;
  readonly hit: boolean;
};

const HIT_OPEN = '\u0002';
const HIT_CLOSE = '\u0003';

export function splitSearchSnippet(snippet: string): SearchSnippetPart[] {
  const parts: SearchSnippetPart[] = [];
  let rest = snippet;

  while (rest.length > 0) {
    const openIndex = rest.indexOf(HIT_OPEN);

    if (openIndex === -1) {
      parts.push({ text: rest, hit: false });
      break;
    }

    const closeIndex = rest.indexOf(HIT_CLOSE, openIndex + HIT_OPEN.length);

    if (closeIndex === -1) {
      parts.push({ text: rest.replaceAll(HIT_OPEN, '').replaceAll(HIT_CLOSE, ''), hit: false });
      break;
    }

    if (openIndex > 0) {
      parts.push({ text: rest.slice(0, openIndex), hit: false });
    }

    parts.push({
      text: rest.slice(openIndex + HIT_OPEN.length, closeIndex),
      hit: true,
    });
    rest = rest.slice(closeIndex + HIT_CLOSE.length);
  }

  return parts.filter((part) => part.text.length > 0);
}
```

- [ ] **Step 7: Run helper tests**

Run:

```powershell
npm run test -- tests/app/chat-message-pages.test.ts tests/app/chat-search-model.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit renderer model helpers**

Run:

```powershell
git add src/features/chat/chat-query-keys.ts src/features/chat/chat-message-pages.ts src/features/chat/chat-search-model.ts tests/app/chat-message-pages.test.ts tests/app/chat-search-model.test.ts
git commit -m "feat: add chat page and search models"
```

Expected: commit succeeds.

## Task 5: Virtualized Message List And Lazy Older Loading

**Files:**

- Modify: `src/features/chat/ChatScreen.tsx`
- Modify: `src/features/chat/ChatMessageList.tsx`
- Create: `src/features/chat/VirtualizedMessageList.tsx`
- Modify: `src/features/chat/ChatScreen.module.css`
- Modify: `tests/app/chat-screen.test.tsx`

- [ ] **Step 1: Update chat screen tests for paged history**

Modify `installInfinityMock()` in `tests/app/chat-screen.test.tsx` so `window.infinity.messages` includes:

```ts
listPage: vi.fn(async () => ({
  messages: options.messages ?? [],
  pageInfo: {
    oldestOrderIndex: options.messages?.[0]?.orderIndex ?? null,
    newestOrderIndex: options.messages?.at(-1)?.orderIndex ?? null,
    hasMoreBefore: false,
    hasMoreAfter: false,
  },
})),
getAround: vi.fn(),
search: vi.fn(async () => []),
```

Update the persisted-history expectation:

```ts
expect(window.infinity.messages.listPage).toHaveBeenCalledWith({
  sessionId: 'session-1',
  limit: 50,
});
```

Add a test:

```ts
it('renders a virtualized history viewport', async () => {
  installInfinityMock({
    messages: Array.from({ length: 100 }, (_, index) =>
      message({ id: `message-${index}`, orderIndex: index, content: `Сообщение ${index}` }),
    ),
  });

  renderChat();

  expect(await screen.findByTestId('virtualized-message-list')).toBeInTheDocument();
  expect(screen.getByTestId('virtualized-message-spacer')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run chat tests to verify they fail**

Run:

```powershell
npm run test -- tests/app/chat-screen.test.tsx
```

Expected: FAIL because ChatScreen still calls `listRecent` and no virtualized list exists.

- [ ] **Step 3: Add virtualized list component**

Create `src/features/chat/VirtualizedMessageList.tsx`:

```tsx
import type { JSX } from 'react';
import { useEffect, useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { ChatMessage } from './chat-message-model';
import { ChatMessageItem } from './ChatMessageItem';
import { selectIsMessageStreaming, useChatUiStore } from './state';
import styles from './ChatScreen.module.css';

type VirtualizedMessageListProps = {
  readonly highlightedMessageId: string | null;
  readonly messages: readonly ChatMessage[];
  readonly onLoadOlder: () => void;
  readonly canLoadOlder: boolean;
  readonly loadingOlder: boolean;
  readonly sessionId: string;
  readonly jumpToMessageId: string | null;
  readonly onJumpHandled: () => void;
};

export function VirtualizedMessageList({
  highlightedMessageId,
  messages,
  onLoadOlder,
  canLoadOlder,
  loadingOlder,
  sessionId,
  jumpToMessageId,
  onJumpHandled,
}: VirtualizedMessageListProps): JSX.Element {
  const parentRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 132,
    overscan: 8,
  });
  const virtualItems = rowVirtualizer.getVirtualItems();
  const firstVirtualIndex = virtualItems[0]?.index;
  const jumpIndex = useMemo(
    () => messages.findIndex((message) => message.id === jumpToMessageId),
    [jumpToMessageId, messages],
  );

  useEffect(() => {
    if (firstVirtualIndex !== undefined && firstVirtualIndex <= 3 && canLoadOlder && !loadingOlder) {
      onLoadOlder();
    }
  }, [canLoadOlder, firstVirtualIndex, loadingOlder, onLoadOlder]);

  useEffect(() => {
    if (jumpIndex === -1 || jumpToMessageId === null) {
      return;
    }

    rowVirtualizer.scrollToIndex(jumpIndex, { align: 'center' });
    onJumpHandled();
  }, [jumpIndex, jumpToMessageId, onJumpHandled, rowVirtualizer]);

  return (
    <div ref={parentRef} className={styles.messageList} data-testid="virtualized-message-list">
      <div
        className={styles.virtualMessageStack}
        data-testid="virtualized-message-spacer"
        style={{ height: rowVirtualizer.getTotalSize() }}
      >
        {virtualItems.map((virtualRow) => {
          const message = messages[virtualRow.index];

          if (!message) {
            return null;
          }

          return (
            <div
              key={virtualRow.key}
              ref={rowVirtualizer.measureElement}
              className={styles.virtualMessageRow}
              data-index={virtualRow.index}
              style={{ transform: `translateY(${virtualRow.start}px)` }}
            >
              <ConnectedVirtualMessageItem
                highlighted={message.id === highlightedMessageId}
                message={message}
                sessionId={sessionId}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

type ConnectedVirtualMessageItemProps = {
  readonly highlighted: boolean;
  readonly message: ChatMessage;
  readonly sessionId: string;
};

function ConnectedVirtualMessageItem({
  highlighted,
  message,
  sessionId,
}: ConnectedVirtualMessageItemProps): JSX.Element {
  const streaming = useChatUiStore(selectIsMessageStreaming(sessionId, message.id));

  return <ChatMessageItem highlighted={highlighted} message={message} streaming={streaming} />;
}
```

Also modify `ChatMessageItem` props to accept `highlighted?: boolean` and add `styles.messageHighlighted` when true.

- [ ] **Step 4: Switch ChatScreen to paged infinite query**

Modify `src/features/chat/ChatScreen.tsx`:

- replace `useQuery` for history with `useInfiniteQuery`;
- call `window.infinity.messages.listPage({ sessionId, limit: 50, beforeOrderIndex })`;
- flatten pages with `flattenMessagePages`;
- use `upsertMessageIntoPages` for stream/mutation cache writes;
- use `chatQueryKeys.sessionMessagePages(sessionId)`.

Implementation shape:

```tsx
const queryKey = useMemo(() => chatQueryKeys.sessionMessagePages(sessionId), [sessionId]);
const [jumpToMessageId, setJumpToMessageId] = useState<string | null>(null);
const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);

const messagesQuery = useInfiniteQuery({
  queryKey,
  initialPageParam: undefined as number | undefined,
  queryFn: ({ pageParam }) =>
    window.infinity.messages.listPage({
      sessionId,
      limit: 50,
      ...(pageParam !== undefined ? { beforeOrderIndex: pageParam } : {}),
    }),
  getNextPageParam: (lastPage) =>
    lastPage.pageInfo.hasMoreBefore && lastPage.pageInfo.oldestOrderIndex !== null
      ? lastPage.pageInfo.oldestOrderIndex
      : undefined,
});

const messages = flattenMessagePages(messagesQuery.data);
```

For cache writes:

```ts
queryClient.setQueryData<MessagePagesData>(queryKey, (current) =>
  upsertMessageIntoPages(current, result.userMessage),
);
```

For jump:

```ts
async function handleJumpToMessage(messageId: string): Promise<void> {
  const page = await window.infinity.messages.getAround({
    messageId,
    beforeLimit: 40,
    afterLimit: 20,
  });
  queryClient.setQueryData<MessagePagesData>(queryKey, seedMessageWindow(page));
  setHighlightedMessageId(messageId);
  setJumpToMessageId(messageId);
  closeOverlay();
}
```

- [ ] **Step 5: Delegate message rendering**

Modify `src/features/chat/ChatMessageList.tsx` so non-empty state returns:

```tsx
<VirtualizedMessageList
  canLoadOlder={canLoadOlder}
  highlightedMessageId={highlightedMessageId}
  jumpToMessageId={jumpToMessageId}
  loadingOlder={loadingOlder}
  messages={sortedMessages}
  onJumpHandled={onJumpHandled}
  onLoadOlder={onLoadOlder}
  sessionId={sessionId}
/>
```

Add props:

```ts
readonly canLoadOlder: boolean;
readonly highlightedMessageId: string | null;
readonly jumpToMessageId: string | null;
readonly loadingOlder: boolean;
readonly onJumpHandled: () => void;
readonly onLoadOlder: () => void;
```

- [ ] **Step 6: Update CSS for virtual rows**

Modify `src/features/chat/ChatScreen.module.css`:

```css
.virtualMessageStack {
  position: relative;
  width: min(var(--chat-column-width), 100%);
  margin-top: auto;
}

.virtualMessageRow {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  padding-bottom: 20px;
}

.messageHighlighted {
  border-top-color: var(--color-accent);
  background:
    linear-gradient(
      90deg,
      color-mix(in srgb, var(--color-accent) 10%, transparent),
      transparent 42%
    );
}
```

Keep `.messageList` as the scroll container with `overflow-y: auto`, `contain: strict` if it does not break sticky composer layout, and no permanent side panels.

- [ ] **Step 7: Run chat tests**

Run:

```powershell
npm run test -- tests/app/chat-message-pages.test.ts tests/app/chat-screen.test.tsx tests/app/chat-message-model.test.ts
```

Expected: PASS.

- [ ] **Step 8: Commit virtualized history**

Run:

```powershell
git add src/features/chat tests/app/chat-screen.test.tsx
git commit -m "feat: virtualize chat history"
```

Expected: commit succeeds.

## Task 6: Search Overlay UI And Jump-To-Result

**Files:**

- Create: `src/features/chat/ChatSearchOverlay.tsx`
- Modify: `src/features/chat/ChatScreen.tsx`
- Modify: `src/features/chat/ChatScreen.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Create: `tests/app/chat-search-overlay.test.tsx`
- Modify: `tests/app/chat-screen.test.tsx`

- [ ] **Step 1: Write search overlay tests**

Create `tests/app/chat-search-overlay.test.tsx`:

```tsx
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { ChatSearchOverlay } from '@features/chat/ChatSearchOverlay';
import type { IpcResponse } from '@shared/ipc';

type SearchResult = IpcResponse<'messages:search'>[number];

function result(): SearchResult {
  const message = {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    orderIndex: 10,
    role: 'assistant',
    status: 'complete',
    content: 'Синяя луна найдена',
    metadata: {},
    tokenCount: null,
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
  } satisfies IpcResponse<'messages:listPage'>['messages'][number];

  return {
    message,
    rank: -1,
    snippet: 'Синяя \u0002луна\u0003 найдена',
    contextBefore: [],
    contextAfter: [],
  };
}

describe('ChatSearchOverlay', () => {
  it('runs scoped search and jumps to a selected result', async () => {
    const onClose = vi.fn();
    const onJumpToMessage = vi.fn();
    const search = vi.fn(async () => [result()]);

    render(
      <ChatSearchOverlay
        onClose={onClose}
        onJumpToMessage={onJumpToMessage}
        projectId="project-1"
        searchMessages={search}
        sessionId="session-1"
      />,
    );

    fireEvent.change(screen.getByLabelText('Поиск по сообщениям'), {
      target: { value: 'луна' },
    });

    expect(await screen.findByText('луна')).toBeInTheDocument();
    expect(search).toHaveBeenCalledWith({
      query: 'луна',
      projectId: 'project-1',
      sessionId: 'session-1',
      limit: 20,
      contextLimit: 2,
    });

    fireEvent.click(screen.getByRole('button', { name: /Перейти к сообщению/i }));

    await waitFor(() => {
      expect(onJumpToMessage).toHaveBeenCalledWith('message-1');
    });
  });
});
```

- [ ] **Step 2: Run overlay test to verify it fails**

Run:

```powershell
npm run test -- tests/app/chat-search-overlay.test.tsx
```

Expected: FAIL because overlay component does not exist.

- [ ] **Step 3: Add i18n keys**

Modify `src/shared/i18n/resources.ts` under `chat`:

```ts
searchOpen: 'Поиск по сообщениям',
searchTitle: 'Поиск по сообщениям',
searchPlaceholder: 'Найти в истории...',
searchScopeSession: 'Сессия',
searchScopeProject: 'Проект',
searchRoleAll: 'Все',
searchRoleUser: 'Вы',
searchRoleAssistant: 'Infinity',
searchRoleSystem: 'Система',
searchRoleTool: 'Инструмент',
searchEmpty: 'Введите минимум два символа.',
searchNoResults: 'Ничего не найдено.',
searchLoading: 'Ищем...',
searchError: 'Не удалось выполнить поиск.',
searchJump: 'Перейти к сообщению',
searchContextBefore: 'До',
searchContextAfter: 'После',
loadOlder: 'Загружаем старые сообщения...',
```

- [ ] **Step 4: Add search overlay component**

Create `src/features/chat/ChatSearchOverlay.tsx`:

```tsx
import type { JSX } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { Button, IconButton, ModalSurface, SegmentedControl, TextInput } from '@shared/ui';
import { chatQueryKeys } from './chat-query-keys';
import { splitSearchSnippet } from './chat-search-model';
import styles from './ChatScreen.module.css';

type SearchScope = 'session' | 'project';

type ChatSearchOverlayProps = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly onClose: () => void;
  readonly onJumpToMessage: (messageId: string) => void | Promise<void>;
  readonly searchMessages?: (
    input: IpcRequest<'messages:search'>,
  ) => Promise<IpcResponse<'messages:search'>>;
};

export function ChatSearchOverlay({
  projectId,
  sessionId,
  onClose,
  onJumpToMessage,
  searchMessages = window.infinity.messages.search,
}: ChatSearchOverlayProps): JSX.Element {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('session');
  const [role, setRole] = useState<IpcRequest<'messages:search'>['role'] | undefined>(undefined);
  const trimmedQuery = query.trim();
  const enabled = trimmedQuery.length >= 2;
  const searchQuery = useQuery({
    enabled,
    queryKey: chatQueryKeys.messageSearch({
      projectId,
      query: trimmedQuery,
      role: role ?? null,
      scope,
      sessionId,
    }),
    queryFn: () =>
      searchMessages({
        query: trimmedQuery,
        projectId,
        ...(scope === 'session' ? { sessionId } : {}),
        ...(role ? { role } : {}),
        limit: 20,
        contextLimit: 2,
      }),
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const roleOptions = useMemo(
    () => [
      { id: 'all', label: t('chat.searchRoleAll') },
      { id: 'user', label: t('chat.searchRoleUser') },
      { id: 'assistant', label: t('chat.searchRoleAssistant') },
      { id: 'system', label: t('chat.searchRoleSystem') },
      { id: 'tool', label: t('chat.searchRoleTool') },
    ],
    [t],
  );

  return (
    <div className={styles.searchBackdrop} role="presentation">
      <ModalSurface className={styles.searchOverlay} labelledBy="chat-search-title" role="dialog">
        <div className={styles.searchHeader}>
          <Search size={18} aria-hidden="true" />
          <h2 id="chat-search-title">{t('chat.searchTitle')}</h2>
          <IconButton label={t('common.cancel')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </div>
        <TextInput
          aria-label={t('chat.searchOpen')}
          autoFocus
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('chat.searchPlaceholder')}
          value={query}
        />
        <div className={styles.searchFilters}>
          <SegmentedControl
            ariaLabel={t('chat.searchTitle')}
            onSelect={(id) => setScope(id === 'project' ? 'project' : 'session')}
            selectedId={scope}
            segments={[
              { id: 'session', label: t('chat.searchScopeSession') },
              { id: 'project', label: t('chat.searchScopeProject') },
            ]}
          />
          <SegmentedControl
            ariaLabel={t('chat.searchRoleAll')}
            onSelect={(id) => setRole(id === 'all' ? undefined : (id as NonNullable<typeof role>))}
            selectedId={role ?? 'all'}
            segments={roleOptions}
          />
        </div>
        <SearchResults
          enabled={enabled}
          error={searchQuery.isError}
          loading={searchQuery.isLoading}
          onJumpToMessage={onJumpToMessage}
          results={searchQuery.data ?? []}
        />
      </ModalSurface>
    </div>
  );
}
```

Add a local `SearchResults` function in the same file. It must render plain React text/spans from `splitSearchSnippet()` and must not use `dangerouslySetInnerHTML`.

- [ ] **Step 5: Wire overlay into ChatScreen**

Modify `ChatScreen.tsx`:

- read `activeOverlay`, `openOverlay`, `closeOverlay` from `useUiStore`;
- render `ChatSearchOverlay` when `activeOverlay === 'search'`;
- add a quiet icon-only search button near composer or message viewport actions with `label={t('chat.searchOpen')}`;
- add a `Ctrl+F` / `Meta+F` keydown handler that opens the overlay and prevents browser find inside Electron renderer.

Implementation shape:

```tsx
useEffect(() => {
  function handleFind(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      openOverlay('search');
    }
  }

  window.addEventListener('keydown', handleFind);
  return () => window.removeEventListener('keydown', handleFind);
}, [openOverlay]);
```

- [ ] **Step 6: Add overlay CSS**

Modify `ChatScreen.module.css`:

```css
.searchBackdrop {
  position: fixed;
  inset: 0;
  z-index: 30;
  display: grid;
  place-items: start center;
  padding: 92px 24px 24px;
  background: color-mix(in srgb, var(--color-background) 62%, transparent);
}

.searchOverlay {
  display: grid;
  width: min(720px, 100%);
  max-height: min(720px, calc(100vh - 124px));
  gap: 14px;
  overflow: hidden;
}

.searchHeader {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
}

.searchHeader h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 0;
}

.searchFilters {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 10px;
}

.searchResults {
  display: grid;
  gap: 8px;
  min-height: 0;
  overflow-y: auto;
  padding-right: 4px;
}

.searchResult {
  display: grid;
  gap: 8px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: 12px;
  background: var(--color-surface-muted);
  color: var(--color-text);
  text-align: left;
}

.searchHit {
  color: var(--color-accent);
  font-weight: 600;
}

.searchContext {
  color: var(--color-text-muted);
  font-size: 13px;
  line-height: 1.5;
}
```

- [ ] **Step 7: Run overlay tests**

Run:

```powershell
npm run test -- tests/app/chat-search-model.test.ts tests/app/chat-search-overlay.test.tsx tests/app/chat-screen.test.tsx
```

Expected: PASS.

- [ ] **Step 8: Commit search overlay**

Run:

```powershell
git add src/features/chat src/shared/i18n/resources.ts tests/app/chat-search-overlay.test.tsx tests/app/chat-screen.test.tsx
git commit -m "feat: add message search overlay"
```

Expected: commit succeeds.

## Task 7: Integration Verification And Documentation Link

**Files:**

- Modify: `00plans/v1-rough-implementation-plan.md`
- Verify: `src/main`
- Verify: `src/preload`
- Verify: `src/shared`
- Verify: `src/app`
- Verify: `src/features`
- Verify: `tests`

- [ ] **Step 1: Link the detailed Stage 8 plan**

In `00plans/v1-rough-implementation-plan.md`, under `## Stage 8: Большие истории и текстовый поиск`, add:

```markdown
**Детальный implementation plan:** `00plans/v1-stage-8-big-histories-text-search-plan.md`.
```

Expected: Stage 8 matches previous stage documentation style.

- [ ] **Step 2: Run targeted Stage 8 tests**

Run:

```powershell
npm run test -- tests/main/search/message-search.test.ts tests/main/db/message-history-pagination.test.ts tests/main/db/message-search.test.ts tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/main/services/backend-services.test.ts tests/app/chat-message-pages.test.ts tests/app/chat-search-model.test.ts tests/app/chat-search-overlay.test.tsx tests/app/chat-screen.test.tsx
```

Expected: PASS.

- [ ] **Step 3: Run TypeScript**

Run:

```powershell
npm run typecheck
```

Expected: PASS.

- [ ] **Step 4: Run lint**

Run:

```powershell
npm run lint
```

Expected: PASS with zero warnings.

- [ ] **Step 5: Run all tests**

Run:

```powershell
npm run test
```

Expected: PASS.

- [ ] **Step 6: Run production build**

Run:

```powershell
npm run build
```

Expected: PASS.

- [ ] **Step 7: Scan renderer for forbidden backend imports**

Run:

```powershell
$files = Get-ChildItem -Path src\app,src\features,src\shared -Recurse -File -Include *.ts,*.tsx
foreach ($file in $files) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "from 'electron'|from `"electron`"|ipcRenderer|from 'node:|from `"node:|better-sqlite3|kysely|@main/") {
    $file.FullName
  }
}
```

Expected: no output.

- [ ] **Step 8: Scan Zustand boundary**

Run:

```powershell
$stores = Get-ChildItem -Path src\app\state,src\features -Recurse -File -Include *store*.ts,*state*.ts
foreach ($file in $stores) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "MessageDto|messages:|searchResults|contextBefore|contextAfter|content:") {
    $file.FullName
  }
}
```

Expected: no production store stores message rows, search results or canonical message content. If `chat-ui-store.ts` appears because drafts contain user text, inspect manually and confirm it stores composer drafts only.

- [ ] **Step 9: Scan for unsafe search rendering**

Run:

```powershell
$chatFiles = Get-ChildItem -Path src\features\chat -Recurse -File -Include *.tsx,*.ts
foreach ($file in $chatFiles) {
  $content = Get-Content -Raw -Encoding UTF8 $file.FullName
  if ($content -match "dangerouslySetInnerHTML") {
    $file.FullName
  }
}
```

Expected: no output.

- [ ] **Step 10: Optional manual dev verification**

Run:

```powershell
npm run dev
```

Expected manual checks:

- Open a `Chat` project session with generated or existing long history.
- The chat screen remains responsive with 1,000+ messages.
- Scrolling upward loads older messages without moving the composer off-screen.
- Sending a new message still streams into the list.
- `Ctrl+F` opens search overlay.
- Searching inside the current session finds matching messages quickly.
- Project-scope search can find messages in another session of the same project.
- Role filter narrows user/assistant messages.
- Selecting a search result closes the overlay, loads a window around the result and scrolls to the target.
- The target message gets a quiet highlight.
- No permanent sidebar, right panel, dashboard grid or search panel appears.

- [ ] **Step 11: Commit documentation link and verification fixes**

Run:

```powershell
git status --short
git add 00plans/v1-rough-implementation-plan.md src tests package.json package-lock.json
git commit -m "docs: link stage 8 implementation plan"
```

Expected: commit succeeds if files changed after previous commits. If there are no changes, `git status --short` is clean.

## Acceptance Checklist

- [ ] `@tanstack/react-virtual` is installed and locked.
- [ ] `messages_fts` triggers are verified by tests for insert/update search behavior.
- [ ] User search input is normalized before being passed to SQLite FTS5.
- [ ] Search does not expose raw FTS operators from user input.
- [ ] `messages:listPage` returns ascending messages and page metadata.
- [ ] `messages:getAround` returns a message window around a target message.
- [ ] `messages:search` returns message, rank, snippet, context before and context after.
- [ ] Search filters support project, session and message role.
- [ ] New IPC payloads are validated with Zod.
- [ ] Preload exposes only typed bridge methods, not `ipcRenderer`.
- [ ] ChatScreen uses paged message queries instead of loading all history.
- [ ] Message pages are flattened and de-duplicated by pure helpers.
- [ ] Stream events update the paged cache without duplicating rows.
- [ ] Message list uses `useVirtualizer` with dynamic measurement.
- [ ] Older messages lazy-load when the user scrolls near the top.
- [ ] Composer remains fixed in the chat grid and is not pushed off-screen by long history.
- [ ] Search UI opens as overlay/modal.
- [ ] Search overlay defaults to current session and can widen to project scope.
- [ ] Search result snippets are rendered as safe React text/spans, not raw HTML.
- [ ] Clicking a result loads a window around the target and scrolls to it.
- [ ] Target message receives a quiet highlight.
- [ ] Zustand does not store canonical messages or search results.
- [ ] No permanent sidebar, right panel, dashboard grid or permanent search panel is added.
- [ ] Renderer does not import Electron, Node.js, Kysely, SQLite, filesystem, `@main`, or `ipcRenderer`.
- [ ] `npm run typecheck` passes.
- [ ] `npm run lint` passes.
- [ ] `npm run test` passes.
- [ ] `npm run build` passes.

## Risks And Mitigations

- Risk: virtualized dynamic text rows jump when older pages are prepended.
  Mitigation: use `measureElement`, overscan, and keep jump/anchor logic in one `VirtualizedMessageList` component so scroll adjustments are testable and contained.

- Risk: jump-to-result fights lazy-loading because the result is outside currently loaded pages.
  Mitigation: use `messages:getAround` to seed the cache with a target-centered window before calling `scrollToIndex()`.

- Risk: raw FTS syntax causes confusing errors or query injection-like behavior.
  Mitigation: tokenize user input into conservative unicode prefix terms and return no results for empty token sets.

- Risk: search snippets become an XSS path.
  Mitigation: never use `dangerouslySetInnerHTML`; split sentinel markers into React text spans.

- Risk: search grows into global multi-entity search.
  Mitigation: Stage 8 searches messages only. Files, summaries and memory FTS are later-stage work.

- Risk: renderer starts storing history/search results in Zustand for convenience.
  Mitigation: use TanStack Query for message pages and search query results; keep Zustand limited to overlay and transient UI state.

- Risk: SQLite FTS5 behavior differs for Russian inflection.
  Mitigation: Stage 8 uses `unicode61` prefix token matching and documents that morphology/stemming is out of v1 scope.

## Self-Review

- Spec coverage: the plan covers virtualization, lazy-loading old messages, SQLite FTS5 hardening, search overlay, result context, jump-to-message and filters by project/session/role.
- Current-state fit: it builds on existing Stage 7 chat, existing `messages_fts` migration, typed IPC, TanStack Query and app-level overlay state.
- Scope check: it does not implement semantic search, files/RAG search, memory search, summaries search, command palette, Playwright smoke or markdown rendering.
- Placeholder scan: file paths, channel names, schemas, helper names, tests, commands, expected outputs and commit messages are concrete.
- Type consistency: DTO names, channel names, query keys and component props consistently use `messages:listPage`, `messages:getAround`, `messages:search`, `MessagePage`, `MessagePagesData`, `ChatSearchOverlay`, `VirtualizedMessageList`, `projectId`, `sessionId` and `role`.

## Execution Handoff

Plan complete and saved to `00plans/v1-stage-8-big-histories-text-search-plan.md`.

Two execution options:

1. Subagent-Driven - dispatch a fresh subagent per task, review between tasks, fast iteration.
2. Inline Execution - execute tasks in this session using batch checkpoints.

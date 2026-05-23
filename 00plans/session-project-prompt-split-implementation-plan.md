# Session And Project Prompt Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the project system prompt project-scoped, add a separate session/chat system prompt, and send both prompts to the provider for chat projects.

**Architecture:** Project prompt remains in `project.settings_json.prompts.systemPrompt`. Session prompt lives in `session.settings_json.prompts.systemPrompt` and is exposed through the existing `sessions:update` DTO. The chat context assembler reads both settings blobs and appends the session prompt after the project prompt, so the more specific chat/session instruction is closest to the conversation context.

**Tech Stack:** Electron, React, TypeScript strict mode, TanStack Query, Zod IPC contracts, Kysely/Postgres JSON settings, CSS Modules, Vitest, React Testing Library.

---

## File Map

- Modify `src/shared/ipc/contracts.ts`: allow `sessions:update` to accept a typed `settings.prompts.systemPrompt` payload while preserving title/status updates.
- Create `src/main/projects/session-configuration.ts`: normalize and merge session prompt settings.
- Modify `src/main/db/repositories/sessions.ts`: persist `settings_json` updates.
- Modify `src/main/services/sessions-service.ts`: merge session settings before saving and return the mapped session DTO.
- Modify `src/main/chat/system-prompt.ts`: read project prompt and session prompt separately.
- Modify `src/features/chat/ChatScreen.tsx`: add a session prompt editor overlay on the chat/session page.
- Modify `src/features/chat/ChatScreen.module.css`: style the left session prompt action near the requested top-left area without shifting messages.
- Modify `src/shared/i18n/resources.ts`: add labels for session prompt editing.
- Test `tests/shared/ipc-contracts.test.ts`, `tests/main/chat/context-assembler.test.ts`, `tests/main/services/backend-services.test.ts`, and `tests/app/chat-screen.test.tsx`.

## Task 1: Session Prompt Contract And Persistence

- [ ] **Step 1: Write failing contract/service tests**

Add assertions that `sessions:update` accepts:

```ts
{
  id: 'session-1',
  settings: {
    prompts: {
      systemPrompt: 'Сессионная инструкция.',
    },
  },
}
```

and that backend services persist it in `session.settings.prompts.systemPrompt`.

- [ ] **Step 2: Run red tests**

Run:

```bash
npm test -- tests/shared/ipc-contracts.test.ts tests/main/services/backend-services.test.ts
```

Expected: fails because `settings` is not allowed in `sessions:update`.

- [ ] **Step 3: Implement contract and persistence**

Add a session prompt schema in `src/shared/ipc/contracts.ts`, include optional `settings` in `updateSessionInputSchema`, merge prompt settings in a new `src/main/projects/session-configuration.ts`, and persist `settings_json` in `src/main/db/repositories/sessions.ts`.

- [ ] **Step 4: Run green tests**

Run:

```bash
npm test -- tests/shared/ipc-contracts.test.ts tests/main/services/backend-services.test.ts
```

Expected: both files pass.

## Task 2: Runtime Uses Both Prompts

- [ ] **Step 1: Write failing context assembler test**

Add a test where project settings contain `Проектная инструкция.` and session settings contain `Сессионная инструкция.`. Assert the system prompt contains both and labels them separately.

- [ ] **Step 2: Run red test**

Run:

```bash
npm test -- tests/main/chat/context-assembler.test.ts
```

Expected: fails because session prompt is not included.

- [ ] **Step 3: Implement prompt assembly**

Extend `buildProjectSystemPrompt(project, session)` to read `getSessionSystemPromptOverride(session.settings_json)` and append a separate section:

```ts
'Сессионный системный промпт ниже является инструкцией пользователя для этой сессии:'
```

- [ ] **Step 4: Run green test**

Run:

```bash
npm test -- tests/main/chat/context-assembler.test.ts
```

Expected: context assembler tests pass.

## Task 3: Chat Page Session Prompt Editor

- [ ] **Step 1: Write failing UI test**

Add a `ChatScreen` test that opens `Редактировать промпт сессии`, edits the textarea, applies it, saves through `sessions:update`, and asserts the payload contains `settings.prompts.systemPrompt`.

- [ ] **Step 2: Run red test**

Run:

```bash
npm test -- tests/app/chat-screen.test.tsx
```

Expected: fails because the session prompt action is missing.

- [ ] **Step 3: Implement UI**

Use existing shared modal primitives in `ChatScreen`: add a left-side icon action, fetch `sessions:get`, open a modal editor, call `window.infinity.sessions.update({ id: sessionId, settings: { prompts: { systemPrompt } } })`, and invalidate/update the session query.

- [ ] **Step 4: Run green test**

Run:

```bash
npm test -- tests/app/chat-screen.test.tsx
```

Expected: chat screen tests pass.

## Task 4: Verification

- [ ] **Step 1: Run focused verification**

Run:

```bash
npm test -- tests/shared/ipc-contracts.test.ts tests/main/chat/context-assembler.test.ts tests/main/services/backend-services.test.ts tests/app/chat-screen.test.tsx
```

- [ ] **Step 2: Run full verification**

Run:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
git diff --check
```

Expected: all commands exit with code 0.

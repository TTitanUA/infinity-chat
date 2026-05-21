# Infinity Chat v1.1 Rough Implementation Plan

> **Для агентных исполнителей:** это грубый stage-based план. Перед реализацией отдельного этапа развернуть его в detailed implementation plan с тестами, файлами и проверками. Все новые планы хранить в `00plans`.

**Goal:** закрыть file-aware chat gap после v1: безопасный список файлов в контексте чата, явные `@file` mentions в composer и ограничение RAG выбранными файлами.

**Architecture:** v1.1 строится поверх готового v1 baseline: Electron renderer работает только через typed preload IPC, canonical state остается в Postgres, file bytes остаются в file-vault, semantic chunks остаются в Qdrant. Новая логика не вводит новый storage layer и не возвращает SQLite/LanceDB/pgvector/Redis/MinIO.

**Tech Stack:** Electron, React, TypeScript, TanStack Query, Zustand для transient composer UI state, Zod IPC contracts, Postgres/Kysely repositories, Qdrant semantic search, file-vault, Vitest, React Testing Library, Playwright Electron smoke.

---

## Источники требований

- `00docs/v1-ready-functionality.md` - текущий готовый v1 baseline и известный gap.
- `00docs/technical-spec-v1.md` - архитектура v1, которая остается baseline для v1.1.
- `00docs/development-rules-v1.md` - правила разработки, state boundaries и проверки.
- `00docs/design-v1.md` и `00docs/ui-ref/chat.png` - визуальные ограничения composer/overlay UX.

## Почему это v1.1

v1 уже покрывает базовый file/RAG pipeline: загрузка `txt/md`, индексирование через background jobs, хранение metadata в Postgres, bytes в file-vault и chunks в Qdrant. Но чат пока получает только broad semantic file chunks по query. Это недостаточно для двух пользовательских сценариев:

- "Какие файлы у тебя есть?" - нужен детерминированный safe manifest, а не случайные semantic hits.
- `@test-file.md расскажи об этом файле` - нужен canonical file id, переданный через IPC/runtime, а не попытка модели угадать по тексту.

## Stage 1: Safe File Manifest Foundation

**Цель:** добавить backend helpers и IPC contract shape для безопасного manifest/context.

**Основные работы:**

- Расширить `chatRuntime:sendMessage` полем `referencedFileIds` с лимитом и Zod-валидацией.
- Добавить repository helper для safe file manifest по `projectId`.
- Добавить helper для indexed chunks by explicit file ids.
- Manifest должен включать только безопасные поля:
  - file id;
  - original name;
  - kind;
  - status;
  - size;
  - created/updated timestamps;
  - indexed chunks count.
- Manifest не должен включать:
  - local paths;
  - storage keys;
  - file-vault tokens;
  - hashes, если они не нужны UI;
  - Qdrant vector ids;
  - backend-only service details.

**Acceptance criteria:**

- IPC schema принимает `referencedFileIds` и отклоняет слишком длинный список.
- Repository tests доказывают, что manifest не раскрывает local paths/storage keys/vector ids.
- Explicit chunk helper возвращает только файлы текущего проекта и только indexed text chunks.

## Stage 2: File Intent And Runtime Context

**Цель:** сделать runtime надежным для inventory questions и explicit file context.

**Основные работы:**

- Добавить pure intent detector для file inventory questions:
  - `Какие файлы у тебя есть?`;
  - `Что загружено в проект?`;
  - `list files`;
  - близкие русские/английские формулировки.
- Добавить manifest context builder для provider system message.
- Если inventory intent true, включать safe manifest context независимо от semantic RAG hits.
- Если `referencedFileIds` переданы, ограничивать file RAG только этими файлами.
- Если выбранный файл еще не indexed text, включать честную manifest note о том, что текстовый контекст пока недоступен.
- Journal должен фиксировать включение manifest без секретов и local paths.

**Acceptance criteria:**

- Вопрос о доступных файлах получает deterministic manifest context.
- Empty manifest не приводит к hallucinated inventory.
- Explicit file ids ограничивают retrieved chunks выбранными файлами.
- Broad semantic file RAG без `@file` продолжает работать как в v1.

## Stage 3: Composer @file Mentions

**Цель:** дать пользователю UI для выбора файла и отправки canonical file ids в runtime.

**Основные работы:**

- Подгружать project files в chat screen через typed IPC/TanStack Query.
- Расширить feature-level chat UI state только transient mention state:
  - открыт ли список suggestions;
  - текущий query после `@`;
  - выбранные mentions для текущего draft.
- При вводе `@` показывать suggestions по файлам проекта.
- При выборе suggestion сохранять canonical file id и вставлять user-visible `@filename`.
- Send должен передавать `referencedFileIds` вместе с content.
- Raw `@filename` без выбора suggestion можно auto-resolve только при единственном точном совпадении; неоднозначные или отсутствующие совпадения остаются plain text.

**Acceptance criteria:**

- Selecting `@file` sends canonical `referencedFileIds` to `chatRuntime:sendMessage`.
- Raw ambiguous `@filename` does not silently bind to the wrong file.
- Zustand хранит только transient composer mention state, а canonical file rows остаются в Postgres/TanStack Query.
- Composer остается спокойным и не превращается в постоянный toolbar.

## Stage 4: Tests, E2E And Docs

**Цель:** зафиксировать v1.1 behavior как пользовательский flow и обновить документацию.

**Основные работы:**

- Unit tests:
  - IPC schema for `referencedFileIds`;
  - file intent detector;
  - manifest context builder;
  - safe repository manifest;
  - explicit file-context retrieval;
  - chat runtime manifest inclusion.
- Component tests:
  - composer `@` suggestions;
  - send with canonical file ids;
  - ambiguous raw mention behavior.
- E2E smoke:
  - upload `txt/md`;
  - wait for visible indexed state if available in test harness;
  - ask "Какие файлы у тебя есть?";
  - send an explicit `@file` question;
  - verify no local paths/secrets appear in UI.
- Update docs:
  - move v1.1 items from known gap to completed functionality after implementation;
  - update release checklist if v1.1 becomes release target.

**Acceptance criteria:**

- `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build` pass.
- Relevant Playwright smoke passes locally with Docker backend stack.
- Packaged smoke still passes after the IPC/UI change.
- `00docs/v1-ready-functionality.md` clearly distinguishes v1 and v1.1 status.

## Что считается v1.1 done

v1.1 можно считать готовой, если пользователь может:

- загрузить `txt/md` файл;
- увидеть безопасный статус файла;
- спросить чат, какие файлы доступны в проекте;
- получить ответ на основе safe manifest, а не hallucinated inventory;
- явно сослаться на файл через `@filename` в composer;
- получить ответ, ограниченный выбранным файлом, если indexed text context доступен;
- получить честное сообщение, если выбранный файл еще не проиндексирован;
- пользоваться обычным broad RAG без explicit `@file`.

## Что не входит в v1.1

- Полный file manager.
- Folder-level ingestion.
- PDF/DOCX parsing.
- Multi-file advanced query planner.
- External embedding provider selection in Basic mode.
- Agentic file librarian или автоматическое переименование/классификация файлов.

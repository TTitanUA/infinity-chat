# Infinity Chat v1 Rough Implementation Plan

> **Для агентных исполнителей:** план грубый и stage-based. Перед реализацией отдельного этапа нужно развернуть его в детальный implementation plan с тестами, файлами и проверками. Этапы можно выполнять по одному через `makestage`.

**Goal:** собрать v1 local-first desktop-приложения Infinity Chat с базовым `Chat`-типом проекта, проектами, настройками, провайдерами, сообщениями, поиском, файлами/RAG и первой версией памяти.

**Architecture:** Electron-приложение с React renderer, Node/Electron main process как orchestration layer, Docker Compose backend stack, Postgres как canonical database, Qdrant как semantic/vector memory index, custom file-vault для bytes и Postgres-backed durable jobs. Renderer работает только через typed IPC; тяжелая обработка уходит в worker/container boundary.

**Tech Stack:** Electron, React, TypeScript, Vite/electron-vite, CSS Modules, CSS custom properties, TanStack Router, TanStack Query, Zustand, React Hook Form, Zod, i18next/react-i18next, Postgres, Kysely, Qdrant, custom file-vault, Docker Compose, Vitest, React Testing Library, Playwright.

---

## Источники требований

- `00docs/concept-v1.md` - продуктовый концепт.
- `00docs/technical-spec-v1.md` - технический стек и архитектура.
- `00docs/design-v1.md` - правила интерфейса.
- `00docs/ui-ref` - визуальные референсы.
- `AGENTS.md` - документация в `00docs`, планы в `00plans`.

## Стратегия реализации

Реализация идет от фундамента к пользовательским сценариям:

1. сначала каркас приложения и архитектурные границы;
2. затем локальный Docker backend baseline и доменная модель;
3. затем проекты, настройки и health check;
4. затем chat runtime;
5. затем поиск, файлы/RAG и память;
6. затем визуальная полировка, smoke/e2e и упаковка.

**Completed backend migration:** `00plans/v1-docker-postgres-qdrant-migration-plan.md`.

**Post-migration stages 3-8 summary:** `00plans/v1-stage-3-8-postgres-rewrite-summary.md`.

**Backend baseline rule:** migration to Docker/Postgres/Qdrant/file-vault is complete and is now the current baseline, not a prerequisite to re-run. Any future detailed plan that touches persistence, jobs, search, files, memory, health, setup, providers or services must target the implemented Postgres/Qdrant/file-vault architecture directly. Older pre-migration detailed stage plans are historical and may be used only as UI/product context unless they are rewritten to this backend baseline.

Каждый этап должен завершаться рабочим, запускаемым состоянием приложения и отдельным коммитом.

## Актуальное состояние после backend migration

`00plans/v1-docker-postgres-qdrant-migration-plan.md` выполнен и оставлен как execution record для архитектурного cutover.

Текущая база v1 уже включает:

- Docker dev/prod stack с Postgres, Qdrant, file-vault и dev pgAdmin на approved localhost ports.
- npm scripts для управления dev Docker stack.
- `src/main/config/local-services.ts` для service config, generated local secrets и localhost URLs.
- Postgres как canonical database через `src/main/db/postgres.ts`, SQL migrations в `migrations/postgres` и Postgres-compatible repositories.
- Postgres full-text search для сообщений.
- Durable Postgres job queue через `FOR UPDATE SKIP LOCKED`.
- Qdrant client, collection policy и semantic index для rebuildable vectors.
- file-vault client, file metadata in Postgres, ingestion pipeline и worker-facing file processing.
- Story/RP и memory foundation tables plus semantic point mappers.
- Legacy SQLite-to-Postgres import utility; SQLite остается только legacy import source.
- Health/setup/service integration for local backend services.
- README workflow for local backend stack.

Новые stage plans не должны возвращать `better-sqlite3`, SQLite FTS5, LanceDB, pgvector, Redis или MinIO как v1 target architecture без отдельного изменения `00docs/technical-spec-v1.md` и `00docs/docker-backend-stack-v1.md`.

Эта актуализация закрывает backend architecture gap, но не означает автоматическое завершение всех user-facing stage acceptance criteria: UI flows, polish, smoke/e2e и packaging по-прежнему закрываются соответствующими этапами ниже.

## State management strategy

Zustand нужен для v1, но вводится не как замена persistence layer, а как renderer-local UI state foundation.

**План добавления:** `00plans/v1-zustand-state-management-plan.md`.

Границы ответственности:

- Postgres через Electron main/backend service layer остается canonical state для проектов, сессий, сообщений, памяти, файлов, настроек, provider/model configuration и background jobs.
- TanStack Query отвечает за async/server-like state поверх typed IPC.
- Zustand отвечает за локальное состояние интерфейса, которое пересекает компоненты, routes, overlays или keyboard shortcuts.
- Простое состояние одного компонента остается на `useState`.
- `zustand/persist` не используется без отдельного documented persistence decision; пользовательские настройки сохраняются через backend `app_settings`.

## Stage 0: Подготовка репозитория и правил разработки

**Детальный implementation plan:** `00plans/v1-stage-0-repository-preparation-plan.md`.

**Цель:** подготовить техническую основу проекта без реализации бизнес-логики.

**Основные работы:**

- Инициализировать Node/Electron проект.
- Настроить TypeScript, Vite/electron-vite.
- Настроить ESLint/Prettier или выбранный форматтер.
- Настроить Vitest.
- Настроить базовую структуру директорий:
  - `src/app`;
  - `src/shared/ui`;
  - `src/shared/lib`;
  - `src/shared/i18n`;
  - `src/shared/theme`;
  - `src/features`;
  - `src/main`;
  - `src/workers`;
  - `src/preload`;
  - `tests`;
  - `migrations`.
- Добавить минимальные npm-скрипты:
  - dev;
  - build;
  - test;
  - lint/typecheck.

**Acceptance criteria:**

- Приложение запускается в dev-режиме.
- TypeScript проходит typecheck.
- Пустой тест Vitest проходит.
- Есть Electron window с React renderer.

**Риски:**

- Неправильный стартовый шаблон Electron может мешать IPC/security позже.
- Нужно сразу включить context isolation и не давать renderer прямой Node-доступ.

## Stage 1: UI shell, темы и routing

**Детальный implementation plan:** `00plans/v1-stage-1-ui-shell-theme-routing-plan.md`.

**Цель:** создать визуальный каркас `Empty Canvas + Windows Title Bar`.

**Основные работы:**

- Реализовать Windows-style title bar:
  - app/project title;
  - health/status dot;
  - `Ctrl+K` affordance;
  - settings/menu icon;
  - minimize/maximize/close controls.
- Настроить TanStack Router для крупных экранов:
  - `/setup`;
  - `/health`;
  - `/projects`;
  - `/projects/new`;
  - `/projects/:projectId`;
  - `/projects/:projectId/sessions/:sessionId`;
  - `/settings`.
- Настроить CSS Modules и theme tokens через CSS custom properties.
- Реализовать стартовую тему `Infinity Dark`.
- Добавить Shared UI primitives:
  - button;
  - icon button;
  - input;
  - textarea/composer base;
  - modal surface;
  - tabs/segments;
  - badge;
  - status dot;
  - progress/status chip.
- Настроить i18next с локалью `ru`.

**Acceptance criteria:**

- Все основные routes открываются.
- UI не имеет постоянного sidebar.
- Тема применяется через tokens.
- Тексты базового shell идут через i18n.
- Визуально shell соответствует `00docs/design-v1.md` и `00docs/ui-ref/chat.png`.

**Риски:**

- Есть соблазн добавить sidebar для удобства разработки; для v1 это запрещено без отдельного решения.
- Нужно не расплодить прямые цвета в CSS Modules.

## Stage 2: Docker backend stack, Postgres, Kysely и SQL migrations

**Статус:** выполнен через `00plans/v1-docker-postgres-qdrant-migration-plan.md`.

**Исторический detailed plan:** `00plans/v1-stage-2-sqlite-kysely-migrations-plan.md` superseded и не должен выполняться как есть.

**Цель:** создать локальный Docker-backed persistence layer.

**Основные работы:**

- Поднять dev/prod Docker Compose backend stack.
- Подключить Postgres.
- Подключить Kysely.
- Сделать SQL-first Postgres migration runner в `migrations/postgres`.
- Создать базовые таблицы:
  - app settings;
  - dev/local generated tokens and hidden/encrypted local settings for local services;
  - providers;
  - provider models;
  - projects;
  - sessions;
  - messages;
  - files;
  - background jobs;
  - memory events;
  - memory items;
  - memory candidates;
  - summaries.
- Добавить foundation-таблицы для story/RP entities, events и relations.
- Создать служебные индексы.
- Добавить начальную Postgres full-text search структуру для сообщений.
- Добавить repository/service layer для доступа к данным.

**Acceptance criteria:**

- Миграции применяются к пустой базе.
- Повторный запуск миграций безопасен.
- Unit tests покрывают migration runner и базовые repository операции.
- Postgres доступен только через approved localhost/Docker Compose настройки.

**Риски:**

- Нужно не смешивать UI state и domain persistence.
- Postgres full-text search может потребовать отдельной схемы индексации и обновления.
- SQLite остается только как legacy import source через import utility, не как target v1 persistence.
- Production service secrets берутся из environment/config; renderer DTOs и logs не раскрывают tokens, passwords или connection strings.

## Stage 3: IPC boundary и backend services

**Исторический detailed plan:** `00plans/v1-stage-3-ipc-boundary-backend-services-plan.md` можно использовать только как UI/product context. Backend services, IPC contracts вокруг services и jobs должны опираться на текущий Postgres/Qdrant/file-vault baseline.

**Цель:** создать безопасный typed bridge между renderer и main process.

**Основные работы:**

- Добавить renderer state foundation:
  - `zustand` для UI-only state;
  - app-level store в `src/app/state`;
  - typed selectors/actions;
  - первый store для settings mode и active overlay state.
- Реализовать preload API без прямого доступа к `ipcRenderer`.
- Описать typed contracts для:
  - app settings;
  - projects;
  - sessions;
  - messages;
  - providers;
  - health;
  - files;
  - memory.
- Добавить Zod-валидацию входных данных.
- Реализовать единый формат ошибок для UI.
- Реализовать базовую систему durable background jobs в Postgres.

**Acceptance criteria:**

- Zustand установлен, покрыт unit tests и используется только для UI-only state.
- Renderer не имеет прямого Node-доступа.
- IPC вызовы валидируют payload.
- UI получает user-facing ошибки.
- Background job можно создать, обновить и показать в UI.

**Риски:**

- Нельзя складывать canonical domain data в Zustand ради удобства. Это нарушит local-first модель и восстановление после restart.
- Если IPC API разрастется без структуры, дальше будет больно подключать фичи.
- Нужно держать контракты маленькими и доменными.

## Stage 4: First launch setup и health check

**Исторический detailed plan:** `00plans/v1-stage-4-first-launch-setup-health-check-plan.md` можно использовать только как UI/product context. Setup, health и local service readiness должны опираться на текущий Postgres/Qdrant/file-vault baseline.

**Цель:** реализовать первый пользовательский вход в приложение.

**Основные работы:**

- Реализовать определение состояния `app configured / not configured`.
- Создать setup wizard:
  - приветствие;
  - выбор/подтверждение локали `ru`;
  - выбор директории данных или дефолта;
  - базовая настройка провайдера;
  - финальное подтверждение.
- Реализовать health screen:
  - Postgres;
  - Qdrant;
  - file-vault;
  - провайдеры;
  - модели;
  - embeddings как отдельный внутренний memory/RAG capability, а не обязательную provider-модель;
  - vision capabilities;
  - фоновые задачи.
- Добавить quiet status presentation.
- Использовать Zustand только для локального состояния wizard/overlay, если оно реально пересекает несколько компонентов; `app configured` и health data идут через backend/IPC.

**Acceptance criteria:**

- При первом запуске открывается `/setup`.
- После setup открывается `/projects`.
- При обычном запуске проходит `/health` и затем `/projects`.
- Пользователь видит понятный статус, если провайдер не настроен.

**Риски:**

- Setup не должен стать конфигуратором для продвинутых пользователей.
- Advanced provider настройки лучше прятать.

## Stage 5: Projects screen и Create Project wizard

**Исторический detailed plan:** `00plans/v1-stage-5-projects-screen-create-project-wizard-plan.md` можно использовать только как UI/product context. Project/session persistence должен использовать текущий Postgres repository/service layer.

**Цель:** реализовать пользовательскую модель проектов.

**Основные работы:**

- Реализовать экран проектов по `00docs/ui-ref/projects.png`.
- Реализовать список проектов:
  - название;
  - тип;
  - теги;
  - язык;
  - `NSFW` badge;
  - дата последнего открытия;
  - тихий статус.
- Реализовать поиск и базовые фильтры.
- Реализовать Create Project wizard:
  - тип проекта;
  - название, теги, язык;
  - провайдер и модели;
  - настройки по типу;
  - финальное подтверждение.
- Для v1 полноценно создавать только `Chat`, остальные типы показывать как будущие/ограниченные, если UX этого требует.
- Создавать default session для проекта типа `Chat`.

**Acceptance criteria:**

- Пользователь может создать `Chat`-проект.
- После создания открывается проект/default session.
- Список проектов обновляется.
- `NSFW` отображается как спокойный бейдж, не как предупреждение.
- Даты отображаются человеко-читаемо.

**Риски:**

- Wizard может перегрузиться provider/model настройками.
- Нужно отделить Basic от Advanced уже на этом этапе.

## Stage 6: Provider adapters и mocked chat runtime

**Исторический detailed plan:** `00plans/v1-stage-6-provider-adapters-mocked-chat-runtime-plan.md` можно использовать только как provider UI/product context. Provider/model persistence и setup integration должны использовать текущий Postgres repository/service layer.
**Исторический hotfix plan:** `00plans/v1-stage-6-1-openai-compatible-first-run-setup-plan.md` можно использовать только как context, если он не конфликтует с текущим Docker/Postgres/Qdrant/file-vault baseline.

**Цель:** построить слой провайдеров и сначала подключить его к mock-провайдеру.

**Основные работы:**

- Описать provider adapter interface.
- Реализовать mock provider для разработки и тестов.
- Реализовать OpenAI-compatible adapter:
  - chat streaming;
  - model list;
  - embeddings capability flag как provider metadata для будущего Advanced/Expert режима;
  - vision capability flag;
  - error normalization.
- Реализовать предупреждение для внешнего провайдера.
- Сохранить provider/model настройки в Postgres.

**Acceptance criteria:**

- Chat может получить streaming response от mock provider.
- OpenAI-compatible adapter имеет unit tests на success/error/streaming.
- UI показывает понятную ошибку провайдера.
- Внешний provider требует явного предупреждения в UI.

**Риски:**

- Не нужно сразу поддерживать все варианты OpenAI Responses API.
- В v1 достаточно устойчивого Chat Completions/SSE baseline.

## Stage 7: Chat screen, composer и messages

**Исторический detailed plan:** `00plans/v1-stage-7-chat-screen-composer-messages-plan.md` можно использовать только как chat UI/product context. Message persistence, context assembly storage и service boundaries должны использовать текущий Postgres repository/service layer.

**Цель:** реализовать основной чатовый опыт.

**Основные работы:**

- Реализовать chat screen по `00docs/ui-ref/chat.png`.
- Реализовать message list:
  - user messages;
  - AI messages;
  - streaming state;
  - error state;
  - hover/focus actions.
- Реализовать composer:
  - multiline input;
  - send;
  - attach affordance;
  - macros/suggestions affordance;
  - disabled/loading states.
- Хранить composer draft, pending attachment UI и transient streaming markers в feature-level Zustand store только как UI state.
- Сохранять сообщения в Postgres.
- Добавить recent window builder.
- Добавить простой context assembler v0:
  - system prompt;
  - project settings;
  - recent messages.

**Acceptance criteria:**

- Пользователь может отправить сообщение.
- Ответ стримится в UI.
- История сохраняется после перезапуска.
- Composer не превращается в toolbar-комбайн.
- Основной экран остается пустым и спокойным.

**Риски:**

- Виртуализацию сообщений лучше заложить рано, даже если сначала сообщений мало.
- Message actions не должны быть видны постоянно.

## Stage 8: Большие истории и текстовый поиск

**Исторический detailed plan:** `00plans/v1-stage-8-big-histories-text-search-plan.md` superseded for search/backend architecture. Postgres full-text search is the current backend baseline; старый план можно читать только как UX context.

**Цель:** подготовить приложение к большому количеству сообщений.

**Основные работы:**

- Добавить виртуализацию message list.
- Добавить lazy-loading старых сообщений.
- Настроить Postgres full-text search для сообщений.
- Реализовать search overlay:
  - строка поиска;
  - результаты;
  - переход к сообщению;
  - контекст вокруг найденного сообщения.
- Добавить фильтры по проекту/сессии/типу.

**Acceptance criteria:**

- История с большим количеством сообщений не подвешивает UI.
- Поиск быстро находит сообщения.
- Переход к найденному сообщению работает.
- Search UI живет в overlay/modal, а не как постоянная панель.

**Риски:**

- Виртуализация и jump-to-result могут конфликтовать.
- Нужно тестировать на искусственно больших историях.
- Старый Stage 8 search plan с SQLite/FTS5 должен считаться историческим и неисполняемым.

## Stage 9: Files v1 и RAG ingestion pipeline

**Детальный implementation plan:** `00plans/v1-stage-9-files-rag-ingestion-plan.md`.
**Follow-up implementation plan:** `00plans/v1-stage-9-5-file-aware-chat-and-at-mentions-plan.md`.

**Backend baseline:** files/RAG backend architecture реализован через `00plans/v1-docker-postgres-qdrant-migration-plan.md`. Если Stage 9 нужен новый detailed plan, писать его нужно поверх существующих Postgres jobs, file-vault и Qdrant modules, не возвращая удаленный pre-migration plan.

**Цель:** добавить загрузку файлов и первый pipeline индексации.

**Основные работы:**

- Реализовать file upload modal.
- Поддержать `txt` и `md` для RAG.
- Зарегистрировать изображения `jpg/png/webp/gif` как вложения с vision capability check.
- Реализовать file metadata и ingestion state в Postgres.
- Реализовать byte storage через custom file-vault.
- Реализовать background pipeline через durable Postgres jobs:
  - register;
  - parse;
  - chunk;
  - embedding job через внутренний локальный embedding runtime приложения;
  - write semantic points to Qdrant;
  - update Postgres status and metadata.
- Подключить минимальный Files context v0 к chat runtime:
  - embed текущий вопрос через внутренний local runtime;
  - найти релевантные `knowledge_chunks` по `projectId/sessionId`;
  - добавить выдержки из индексированных файлов в provider context;
  - залогировать выбранные chunks в журнал.
- Подготовить file-aware chat follow-up:
  - отвечать на вопросы вида `Какие файлы у тебя есть?` через безопасный manifest загруженных файлов проекта;
  - добавить `@file` macro в composer для явного указания файла в вопросе;
  - передавать выбранные file ids в chat runtime, чтобы RAG ограничивался указанными файлами.
- Реализовать file status UI.

**Acceptance criteria:**

- Пользователь может прикрепить `txt/md`.
- Файл проходит индексацию как background job.
- После статуса `Индекс готов` чат может ответить на вопрос по содержимому индексированного файла.
- После Stage 9.5 чат может ответить на вопрос о списке доступных файлов без hallucinated inventory.
- После Stage 9.5 пользователь может написать `@test-file.md расскажи о чем этот файл`, и runtime ограничит file context выбранным файлом.
- Индексация не требует embedding-модели выбранного chat-провайдера.
- Статус виден тихо и раскрывается по клику.
- Ошибки parsing/indexing показываются понятно.

**Риски:**

- Qdrant/file-vault требуют доступного Docker backend stack и health diagnostics.
- Embeddings provider может быть не настроен; UI должен это объяснять.
- Старый Stage 9 plan был начат до Docker/Postgres/Qdrant cutover и больше не является execution source.

## Stage 9.5: File-aware chat queries и @ file mentions

**Детальный implementation plan:** `00plans/v1-stage-9-5-file-aware-chat-and-at-mentions-plan.md`.

**Цель:** сделать файлы адресуемыми в чате не только через semantic RAG, но и через явный file inventory/context control.

**Основные работы:**

- Научить chat runtime распознавать вопросы о доступных файлах:
  - `Какие файлы у тебя есть?`;
  - `Что загружено в проект?`;
  - `list files`.
- Добавлять в provider context безопасный file manifest:
  - имя файла;
  - тип;
  - статус индексации;
  - размер;
  - количество indexed chunks.
- Не добавлять в manifest:
  - local paths;
  - storage keys;
  - file-vault tokens;
  - Qdrant vector ids;
  - backend-only fields.
- Расширить `chatRuntime:sendMessage` полем `referencedFileIds`.
- Реализовать `@` suggestions в composer:
  - typing `@` открывает список файлов проекта;
  - выбор `@test-file.md` сохраняет canonical file id;
  - send передает `referencedFileIds` вместе с текстом.
- Ограничить file RAG выбранными файлами, если пользователь явно указал `@file`.
- Для raw `@filename` без выбора suggestion делать auto-resolve только при единственном точном совпадении.

**Acceptance criteria:**

- Вопрос `Какие файлы у тебя есть?` возвращает безопасный список файлов проекта, а не случайные RAG chunks.
- Вопрос `@test-file.md расскажи о чем этот файл` использует контекст именно этого файла.
- Если файл не проиндексирован, чат честно сообщает, что indexed text context еще недоступен.
- UI не показывает local paths, storage keys, vector ids или service secrets.
- Canonical file rows остаются в Postgres/TanStack Query; Zustand хранит только transient composer mention state.

**Риски:**

- Модель может продолжать hallucinate inventory, если manifest не включать детерминированно.
- Raw `@filename` может быть неоднозначным; нужно требовать exact unique match или user selection.
- Explicit file context может разрастись; нужны лимиты на количество referenced files and chunks per file.

## Stage 10: Memory v1

**Детальный implementation plan:** `00plans/v1-stage-10-memory-v1-plan.md`.

**Backend baseline:** canonical memory/story rows, story/RP foundation tables and semantic point mappers already exist in Postgres/Qdrant. This stage focuses on product behavior, review UX, extraction/candidate flow and context assembly quality.

**Цель:** реализовать первую полезную версию памяти без полноценного agentic manager.

**Основные работы:**

- Реализовать memory items:
  - scope;
  - type;
  - status;
  - priority;
  - source;
  - timestamps;
  - source message/file link.
- Реализовать memory events.
- Хранить canonical memory rows, events, candidates и summaries в Postgres.
- Индексировать relevant memory/story points в Qdrant как rebuildable semantic index.
- Реализовать memory review modal:
  - список записей;
  - candidates;
  - approve;
  - reject;
  - edit;
  - pin/unpin.
- Реализовать manual memory CRUD.
- Реализовать memory candidates pipeline v0:
  - простой extractor через mock/manual trigger;
  - позже provider-backed extraction.
- Расширить context assembler:
  - pinned memory;
  - relevant structured memory;
  - active summary;
  - recent window;
  - relevant vector/file chunks.

**Acceptance criteria:**

- Пользователь видит, что приложение помнит.
- Пользователь может добавить/изменить/удалить память.
- Candidate не становится canonical memory без подтверждения.
- Context assembler покрыт unit tests.
- Память не отображается постоянной правой панелью.

**Риски:**

- Автоматическое извлечение памяти на локальных моделях может быть нестабильным.
- В v1 лучше сделать candidates надежнее, чем пытаться сделать “умную память” полностью автоматической.
- Story/RP foundations требуют relational integrity и audit trail, поэтому не должны уходить в embedded-only storage.

## Stage 11: Settings, command palette и overlays

**Детальный implementation plan:** `00plans/v1-stage-11-settings-command-palette-overlays-plan.md`.

**Цель:** собрать управление приложением без нарушения empty-canvas подхода.

**Основные работы:**

- Реализовать settings modal по `00docs/ui-ref/settings.png`.
- Секции:
  - `Общие`;
  - `Провайдеры`;
  - `Модели`;
  - `Память`;
  - `Интерфейс`;
  - `Эксперт`.
- Реализовать Basic/Advanced/Expert visibility.
- Реализовать command palette `Ctrl+K`:
  - открыть проект;
  - создать проект;
  - открыть настройки;
  - открыть память;
  - открыть файлы;
  - поиск по сообщениям.
- Реализовать health/status overlay.
- Реализовать background jobs overlay.
- Держать active overlay, command palette state и settings visibility mode в app-level Zustand store.

**Acceptance criteria:**

- Настройки открываются как centered modal/surface.
- Command palette не дублирует постоянную навигацию.
- Advanced/Expert не перегружают Basic.
- Фоновые задачи доступны по клику из тихого индикатора.

**Риски:**

- Settings может стать слишком плотным экраном.
- Нужно жестко держать правило: вторичное в overlays, не в постоянные панели.

## Stage 12: Playwright smoke/e2e и UX-polish

**Детальный implementation plan:** `00plans/v1-stage-12-playwright-smoke-e2e-ux-polish-plan.md`.

**Цель:** проверить основные сценарии как пользовательские flows.

**Основные работы:**

- Настроить Playwright для Electron.
- Добавить smoke tests:
  - first launch;
  - setup wizard;
  - health screen;
  - create Chat project;
  - open project;
  - send message via mock provider;
  - upload `txt/md`;
  - search messages;
  - switch theme;
  - open settings.
- Довести визуальные состояния:
  - loading;
  - empty;
  - error;
  - background task;
  - disabled provider.

**Acceptance criteria:**

- Smoke tests проходят локально.
- Основные состояния не оставляют пользователя без объяснения.
- Если Playwright оказывается нестабильным, есть документированное решение оставить только unit/component tests до следующего этапа.

**Риски:**

- Playwright + Electron может потребовать настройки запуска/путей.
- Не стоит блокировать весь v1 из-за experimental e2e слоя.

## Stage 13: Packaging и локальная проверка v1

**Детальный implementation plan:** `00plans/v1-stage-13-packaging-local-v1-verification-plan.md`.

**Цель:** подготовить v1 к ручному использованию.

**Основные работы:**

- Настроить production build.
- Настроить упаковку Electron.
- Проверить user data directory.
- Проверить Docker backend stack и Postgres migrations на чистом профиле.
- Проверить повторный запуск приложения.
- Проверить базовый backup/export сценарий для Postgres data, file-vault volume и пользовательской директории данных.
- Подготовить short release checklist.

**Acceptance criteria:**

- Приложение собирается.
- Приложение запускается из packaged build.
- Первый запуск, создание проекта и чат работают на чистом профиле.
- Данные сохраняются после перезапуска.

**Риски:**

- Docker Compose и local service token/config handling должны быть проверены на Windows.
- Нужно проверить Windows в первую очередь, потому что top bar и desktop UX ориентированы на Windows.

## Что считается v1 done

v1 можно считать готовой, если пользователь может:

- запустить приложение впервые;
- пройти setup;
- увидеть health check для Postgres, Qdrant, file-vault, providers, models и background jobs;
- создать `Chat`-проект;
- настроить provider/model в базовом режиме;
- открыть проект;
- вести чат;
- сохранять историю;
- искать по истории;
- загрузить `txt/md` файл для RAG;
- спросить чат, какие файлы доступны в проекте;
- явно сослаться на файл через `@filename` в composer;
- видеть статус фоновых задач;
- открыть и отредактировать память;
- открыть настройки;
- пользоваться приложением без постоянных sidebars и dashboard-перегруза.

## Что осознанно переносится после v1

- Полный `AI Interactive Story`.
- Полный `AI Roleplay`.
- Graph memory.
- Полноценный agentic memory manager.
- Multi-user/server deployment.
- Несколько поставляемых локалей.
- Сложные игровые механики.
- Полноценная автоматическая memory conflict resolution.

## Рекомендуемый порядок коммитов

- `chore: scaffold electron react app`
- `feat: add app shell and theme tokens`
- `feat: add docker backend baseline`
- `feat: add typed ipc boundary`
- `feat: add setup and health flows`
- `feat: add projects and create project wizard`
- `feat: add provider adapters and mock streaming`
- `feat: add chat screen and message persistence`
- `feat: add postgres message search`
- `feat: add docker-backed file ingestion pipeline`
- `feat: add memory review and context assembler`
- `feat: add settings and command palette`
- `test: add electron smoke coverage`
- `chore: package v1 desktop build`

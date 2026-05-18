# Infinity Chat: техническая спецификация v1

## Статус документа

Документ фиксирует базовый технический стек и архитектурные решения для v1.

Основной продуктовый документ: `00docs/concept-v1.md`.

## Цели v1

Технический стек должен поддерживать:

- local-first desktop-приложение;
- чистый интерфейс для обычного пользователя;
- продвинутые настройки без перегруза основного UI;
- долгие чаты с большим количеством сообщений;
- активную и долговременную память;
- локальные файлы для RAG;
- vision-вложения, если выбранный провайдер и модель это поддерживают;
- фоновые задачи с понятным статусом;
- русскую локаль на старте и архитектурную готовность к мультиязычности;
- будущие типы проектов `AI Interactive Story` и `AI Roleplay`.

## Главный архитектурный принцип

Node.js/Electron backend в v1 используется как orchestration layer.

Он отвечает за:

- управление приложением;
- IPC;
- доступ к локальной базе;
- файловые операции;
- очередь фоновых задач;
- adapters к AI-провайдерам;
- сборку контекста;
- координацию memory pipeline.

Он не должен выполнять тяжелую работу в основном event loop.

Тяжелые или потенциально долгие операции выносятся в:

- `worker_threads`;
- Electron `utilityProcess`;
- отдельный sidecar-процесс;
- внешний локальный сервис, если это потребуется позже.

Такой подход должен позволить не упереться в Node.js при добавлении следующих типов проектов и агентной памяти.

## Базовый стек

### Desktop runtime

Выбор v1: `Electron`.

Причины:

- зрелая desktop-экосистема;
- удобная интеграция с Node.js;
- проще работать с локальными файлами, SQLite, workers и streaming;
- весь основной стек можно держать в TypeScript;
- проще быстро итеративно развивать memory core.

`Tauri` не выбирается для v1, потому что добавляет Rust/backend-слой и упаковочную сложность. Его можно пересмотреть позже, если Electron начнет реально мешать по ресурсам или размеру приложения.

### Frontend

Выбор v1:

- `React`;
- `TypeScript`;
- `Vite` / `electron-vite`;
- `CSS Modules`;
- `CSS custom properties` для theme tokens;
- feature-based структура;
- `Shared UI` для общих компонентов;
- `lucide-react` для иконок.

Tailwind CSS не используется.

### UI-компоненты

Базовый подход:

- свои компоненты в `Shared UI`;
- feature-specific компоненты внутри соответствующих фич;
- при необходимости можно использовать headless/primitives-библиотеки вроде `Radix UI`, но без привязки к готовой визуальной системе.

UI не должен зависеть от utility-class подхода. Стили компонента живут рядом с компонентом через CSS Modules.

### Темизация

Темизация строится на CSS custom properties.

Правила:

- компоненты не используют прямые значения цветов, если есть token;
- темы задают semantic tokens;
- CSS variables являются низкоуровневым механизмом темы;
- CSS Modules отвечают за структуру и локальные стили компонента.

### Routing

Выбор v1: оставить routing.

Предпочтительный вариант: `TanStack Router`.

Зачем он нужен:

- стабильные smoke/e2e-сценарии через Playwright;
- восстановление экрана после reload/restart;
- будущие deep links к проектам, сессиям и сообщениям;
- понятное разделение крупных экранов.

Routing не должен дробить интерфейс слишком мелко. Роуты нужны для крупных экранов, а не для каждой вкладки или панели.

Базовые роуты:

- `/setup`;
- `/health`;
- `/projects`;
- `/projects/new`;
- `/projects/:projectId`;
- `/projects/:projectId/sessions/:sessionId`;
- `/settings`.

### State management

Рекомендуемый набор:

- `TanStack Query` для async/server-like state;
- `Zustand` для локального UI state;
- `React Hook Form` для форм;
- `Zod` для runtime-валидации и схем.

Правило: данные, которые являются частью домена приложения, не должны жить только в UI state. Проекты, сообщения, память, файлы и настройки сохраняются в локальном backend-слое.

Решение по Zustand для v1: он нужен, но только как тонкий renderer-local слой для состояния интерфейса, которое пересекает несколько компонентов, routes или overlays. Текущий Stage 1/2 код может обходиться локальным `useState`, но начиная с IPC/setup/projects/chat/settings этапов без общего UI store появятся prop drilling, несогласованные overlay-состояния и риск складывать временное состояние в роуты или доменные сервисы.

Zustand можно использовать для:

- открытой command palette;
- активного overlay/modal: settings, health details, background jobs, search, memory review, files;
- режима видимости настроек `Basic / Advanced / Expert`;
- временных UI-предпочтений текущей renderer-сессии;
- draft/composer UI state, если оно должно переживать переходы между дочерними компонентами активной сессии;
- optimistic-only UI markers, которые не являются canonical domain data.

Zustand нельзя использовать для:

- проектов, сессий и сообщений как источника истины;
- provider/model configuration;
- memory items, candidates, events и summaries;
- файлов и статусов ingestion pipeline;
- background jobs как canonical состояния;
- данных, которые должны переживать restart без явного persistence-контракта.

Persistent state по умолчанию идет через SQLite/backend и IPC. `zustand/persist` можно подключать только для явно UI-only данных с versioned migration и `partialize`; для v1 предпочтительнее сохранять пользовательские настройки через backend `app_settings`, а не через renderer `localStorage`.

Структура store:

- app-level UI store живет в `src/app/state`;
- feature-specific UI stores живут в `src/features/<feature>/state`;
- store экспортирует typed selectors и actions;
- компоненты подписываются на минимальные slices через selectors, а не на весь store;
- actions живут рядом с state внутри store, чтобы не размазывать переходы по компонентам.

### Локализация

Выбор v1:

- `i18next`;
- `react-i18next`.

На старте доступна только локаль `ru`.

Интерфейс, промпты, warnings, ошибки, suggestions, макросы, подписи памяти и статусы фоновых задач должны идти через i18n-слой.

## Backend внутри Electron

### Процессы

Приложение делится на:

- `renderer` - React UI;
- `main process` - lifecycle приложения, окна, IPC, доступ к OS API;
- `preload` - безопасный typed bridge между UI и backend;
- `workers` / `utilityProcess` - фоновые и тяжелые задачи.

Renderer не получает прямой доступ к Node.js, базе данных и файловой системе.

### IPC

IPC должен быть typed и ограниченным.

Правила:

- не прокидывать `ipcRenderer` напрямую в renderer;
- не открывать renderer полный доступ к файловой системе;
- все входные данные валидировать через Zod или аналогичный слой;
- публичный API preload должен быть маленьким и явно описанным.

## База данных

### Canonical database

Выбор v1: `SQLite`.

SQLite хранит canonical state приложения:

- настройки приложения;
- провайдеры;
- проекты;
- сессии;
- сообщения;
- файлы;
- memory events;
- memory items;
- memory candidates;
- summaries;
- background jobs;
- статусы индексации;
- user/project/session settings.

Причины выбора:

- local-first без отдельного сервера;
- низкий порог входа;
- простое резервное копирование;
- достаточно для single-user desktop v1;
- поддержка FTS5 для поиска.

### Query layer

Выбор v1: `Kysely`.

Причины:

- SQL-like query builder;
- меньше ORM-магии;
- проще агентная разработка;
- проще читать и исправлять запросы;
- хорошо подходит для event log, projections, FTS и сложных выборок;
- проще использовать raw SQL там, где это нужно.

### Миграции

Выбор v1: SQL-first migrations.

Правила:

- миграции пишутся SQL-файлами;
- Kysely используется для runtime-запросов;
- схема БД должна быть явно читаемой без знания ORM DSL;
- нестандартные возможности SQLite не прячутся за абстракцией.

Особенно важно сохранить свободу для:

- FTS5;
- индексов;
- views;
- triggers, если они понадобятся;
- generated columns, если они понадобятся;
- ручной оптимизации запросов.

## Поиск

### Текстовый поиск

Выбор v1: `SQLite FTS5`.

FTS5 используется для:

- поиска по сообщениям;
- поиска по загруженным текстовым файлам;
- поиска по summary;
- поиска по memory items.

Требования:

- быстрый поиск по большим историям;
- переход к найденному сообщению;
- сохранение контекста вокруг найденного сообщения;
- возможность фильтрации по проекту, сессии, типу записи и вложениям.

### Семантический поиск

Выбор v1: `LanceDB`.

LanceDB используется как embedded vector store для:

- embeddings сообщений;
- embeddings чанков файлов;
- embeddings summary;
- embeddings memory items.

LanceDB отвечает только за хранение и поиск векторов. Генерация embeddings в v1 не должна зависеть от выбранного AI-провайдера чата.

Базовое решение для embeddings:

- embedding runtime является внутренним локальным компонентом приложения;
- тяжелая генерация векторов выносится за пределы Electron main event loop в worker / utilityProcess / sidecar boundary;
- базовый UI создания проекта не предлагает выбирать provider embedding model;
- внешний AI-провайдер не используется для embeddings в Basic flow, чтобы файлы, память и сообщения не уходили наружу неявно;
- provider-level `embedding` capability можно хранить как metadata адаптера и использовать позже в Advanced/Expert режиме только после отдельного явного предупреждения.

Кандидаты на локальные embedding-модели фиксируются на уровне memory/RAG runtime, а не на уровне chat provider: например Qwen3-Embedding-0.6B или BGE-M3. Конкретный способ поставки модели (bundled binary, downloaded asset, local sidecar, ONNX/llama.cpp backend) должен быть выбран на этапе реализации memory/RAG pipeline.

Причины выбора:

- подходит для embedded/local-first сценария;
- не требует отдельного сервера в базовом режиме;
- хорошо ложится на RAG и memory retrieval;
- не заставляет тащить Postgres/Qdrant в v1.

Альтернативы:

- `Qdrant` - сильный вариант для server/advanced mode, но не базовый v1;
- `pgvector` - имеет смысл при Postgres, но Postgres не выбран для v1;
- `Chroma` - возможная альтернатива, но хуже совпадает с целью минимального локального runtime;
- `sqlite-vec` - интересный fallback/исследовательский вариант, но не основной выбор v1.

## Память

### Выбор v1

Выбор v1: event-sourced hybrid memory.

Память строится не как одна таблица и не как один summary. Она состоит из нескольких слоев.

Минимальные слои:

- полный журнал сообщений;
- recent window;
- summaries;
- structured memory;
- file/RAG memory;
- vector memory;
- pinned memory;
- memory candidates.

### Message log

Полный журнал сообщений хранится в SQLite.

Он нужен для:

- восстановления истории;
- поиска;
- повторной индексации;
- пересборки summary;
- проверки источников памяти;
- будущего rollback/debug.

### Recent window

Recent window - последние сообщения, которые напрямую попадают в контекст модели.

Размер окна зависит от модели, настроек проекта и context assembler.

### Summaries

Summary используется для сжатого состояния старого диалога.

В v1 достаточно summary уровня сессии/фрагмента. Для будущих story/roleplay-сценариев нужно оставить путь к hierarchical summaries:

- сцена;
- глава/день;
- глобальная дуга.

### Structured memory

Structured memory хранится в SQLite как редактируемые записи.

Примеры типов:

- факт;
- предпочтение;
- правило;
- заметка;
- инструкция;
- состояние проекта;
- состояние сессии.

Каждая запись должна иметь:

- scope;
- source;
- status;
- priority;
- timestamps;
- связь с исходным сообщением или файлом, если она есть.

### Memory events

Все изменения памяти пишутся как события.

Примеры событий:

- создать запись;
- обновить запись;
- удалить запись;
- отклонить candidate;
- отметить конфликт;
- закрепить запись;
- снять закрепление.

Это нужно для:

- audit trail;
- rollback;
- объяснения пользователю, откуда взялась память;
- будущей переиндексации;
- будущей агентной памяти.

### Memory candidates

Автоматическое извлечение памяти не должно сразу создавать canonical facts.

В v1 extractor создает candidates:

- пользователь может подтвердить;
- пользователь может отклонить;
- пользователь может отредактировать;
- система может применять мягкие правила автопринятия только для низкорисковых записей, если такая политика будет включена.

### Context assembler

Context assembler отвечает за сборку prompt context перед вызовом модели.

Приоритеты по умолчанию:

1. системные правила;
2. pinned memory;
3. настройки проекта и сессии;
4. relevant structured memory;
5. active session summary;
6. recent window;
7. relevant vector memory;
8. relevant file/RAG chunks.

Context assembler должен быть отдельным модулем, который можно тестировать без UI и без реального провайдера.

### Agentic memory

Полноценный agentic memory manager не входит в v1.

Но архитектура должна позволять добавить его позже как отдельный worker/sidecar, который:

- читает события;
- предлагает candidates;
- обновляет summaries;
- находит конфликты;
- пересчитывает приоритеты;
- готовит memory review для пользователя.

## Файлы и RAG

В v1 поддерживаются:

- `txt`;
- `md`;
- `jpg`;
- `png`;
- `webp`;
- `gif`.

`txt` и `md` используются для RAG.

Изображения используются для vision-анализа только если выбранный провайдер и модель это поддерживают.

Обработка файлов должна идти через фоновые задачи:

1. регистрация файла;
2. извлечение содержимого или metadata;
3. chunking;
4. embeddings;
5. запись в LanceDB;
6. обновление статуса.

## AI providers

В v1 все провайдеры подключаются через adapters.

Базовый протокол: OpenAI-compatible HTTP/SSE.

Adapter должен изолировать:

- base URL;
- auth;
- список моделей;
- streaming;
- chat completions/responses различия;
- vision capabilities;
- embedding capabilities как metadata провайдера, не как обязательный источник embeddings для памяти/RAG;
- ошибки провайдера;
- предупреждения о внешнем провайдере.

UI не должен напрямую знать детали конкретного provider API.

## Background jobs

Фоновые задачи хранятся в SQLite.

Типы задач v1:

- health check;
- file parsing;
- chunking;
- embedding;
- indexing;
- summary update;
- memory extraction;
- provider model sync.

Каждая задача должна иметь:

- тип;
- статус;
- project/session scope;
- progress;
- краткий user-facing статус;
- подробности для раскрытия по клику;
- ошибку, если задача завершилась неуспешно.

## Feature-based структура

Предпочтительная структура исходников:

- `app` - инициализация приложения, providers верхнего уровня, routing;
- `shared/ui` - общие UI-примитивы;
- `shared/lib` - общие утилиты;
- `shared/i18n` - локализация;
- `shared/theme` - темы и tokens;
- `features/projects`;
- `features/setup`;
- `features/health`;
- `features/chat`;
- `features/memory`;
- `features/files`;
- `features/providers`;
- `features/settings`;
- `main/db`;
- `main/ipc`;
- `main/providers`;
- `main/jobs`;
- `main/memory`;
- `main/files`;
- `main/search`;
- `workers`.

Точная структура может уточняться при реализации, но границы feature/shared/main должны сохраняться.

## Тестирование

### Unit tests

Выбор v1: `Vitest`.

Покрывать в первую очередь:

- context assembler;
- memory policies;
- provider adapters;
- file parsing/chunking;
- migrations;
- search queries;
- job transitions;
- validation schemas.

### Component tests

Выбор v1: `React Testing Library`.

Покрывать:

- визарды;
- composer;
- project list;
- health screen;
- memory review;
- file status UI;
- настройки provider/model.

### Smoke/e2e

Выбор v1: попробовать `Playwright` для Electron.

Smoke-сценарии:

- первый запуск;
- setup wizard;
- health screen;
- создание проекта;
- открытие проекта;
- отправка сообщения через mocked provider;
- загрузка `txt/md` файла;
- поиск по сообщениям;
- переключение темы.

Если Playwright для Electron окажется тяжелым или нестабильным, этот слой можно удалить без влияния на unit/component tests.

## Что не входит в v1

В v1 не входят:

- полноценный graph memory;
- полноценный agentic memory manager;
- multi-user/server deployment;
- Postgres как обязательная БД;
- Qdrant как обязательный vector store;
- Tauri;
- поддержка нескольких локалей в поставке;
- сложные игровые механики `AI Roleplay`.

Архитектура не должна блокировать добавление этих возможностей позже.

## Зафиксированные решения

- Desktop runtime: `Electron`.
- Language: `TypeScript`.
- UI: `React`.
- Build: `Vite` / `electron-vite`.
- Styling: `CSS Modules + CSS custom properties`.
- UI architecture: feature-based + Shared UI.
- Routing: `TanStack Router`.
- Async state: `TanStack Query`.
- Local UI state: `Zustand`.
- Forms: `React Hook Form`.
- Validation: `Zod`.
- i18n: `i18next + react-i18next`.
- Canonical DB: `SQLite`.
- Query builder: `Kysely`.
- Migrations: SQL-first migrations.
- Text search: `SQLite FTS5`.
- Vector store: `LanceDB`.
- Memory architecture: event-sourced hybrid memory.
- Tests: `Vitest`, `React Testing Library`, experimental `Playwright` for Electron smoke/e2e.

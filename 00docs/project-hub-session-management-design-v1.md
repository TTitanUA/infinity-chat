# Project Hub And Session Management Design v1

Дата: 2026-05-23

## Цель

Сделать страницу проекта самостоятельным рабочим центром вместо текущего редиректа с `/projects/:projectId` в первую сессию. Пользователь должен видеть сессии проекта, управлять настройками проекта, памятью, поиском и жизненным циклом сессий без обязательного входа в конкретный чат.

## Текущее Состояние

- `/projects/:projectId` сейчас реализован как промежуточный экран: он загружает `sessions:list`, выбирает активную или первую сессию и делает `replace`-редирект на `/projects/:projectId/sessions/:sessionId`.
- `ProjectSessionScreen` оборачивает `ChatScreen`, а чат содержит действия поиска, памяти и настроек проекта.
- `ProjectSettingsOverlay` уже умеет менять провайдера, модели, системный промпт и настройки памяти проекта.
- `MemoryReviewDrawer` уже поддерживает `sessionId: null`, что подходит для project-level памяти.
- `ChatSearchOverlay` уже умеет искать по проекту, но его UI сейчас завязан на chat/session context.
- В backend уже есть `projects:get`, `projects:getConfiguration`, `projects:updateConfiguration`, `sessions:list`, `sessions:create`, но нет полного project/session lifecycle API.

## Scope

В scope входят:

- новая hub-страница проекта на `/projects/:projectId`;
- список сессий проекта с фильтрами активных, архивных и всех сессий;
- создание, переименование, архивирование, восстановление и удаление сессий;
- project-level настройки: общее, провайдер, модель, память/промпт;
- project-level поиск по сообщениям проекта;
- project-level память через существующий drawer;
- архивирование проекта с сокрытием из общего списка проектов;
- фильтр общего списка проектов для показа архивных проектов;
- физическое удаление проекта с подтверждением.

Вне scope этой переделки:

- новые типы проектов beyond существующих `chat`, `interactive-story`, `roleplay`;
- вложенные подпроекты или папки;
- batch-действия над несколькими проектами или сессиями;
- изменение runtime отправки сообщений;
- новая система прав доступа или синхронизация между устройствами.

## UX

### Страница Проекта

`/projects/:projectId` показывает рабочее пространство проекта без редиректа:

- верхний блок с названием проекта, типом, языком, NSFW, статусом провайдера и модели;
- кнопка назад к `/projects`;
- действия проекта: поиск, память, настройки, новая сессия;
- основной список сессий.

Layout повторяет ритм `ProjectsScreen`: компактный header, toolbar, затем список строк. Не добавляется dashboard-сетка и не вводятся декоративные cards.

### Список Сессий

Строка сессии показывает:

- название;
- дату последнего сообщения, если она есть, иначе дату создания;
- статус `active` или `archived`;
- быстрые действия: переименовать, архивировать/восстановить, удалить.

Клик по основной части строки открывает `/projects/:projectId/sessions/:sessionId`.

Toolbar содержит фильтр `Активные / Архивные / Все`. По умолчанию показываются активные сессии. Если активных сессий нет, отображается empty state с действием создания новой сессии.

### Настройки Проекта

Используется текущая модалка `ProjectSettingsOverlay`, но вкладки приводятся к project-level структуре:

- `Общее`: переименование проекта, NSFW, архивировать/восстановить, удалить;
- `Провайдер`: выбор включенного провайдера проекта;
- `Модель`: выбор chat, embedding и reranker моделей проекта;
- `Память/Промпт`: существующие project memory settings и системный промпт, если они остаются в этом же surface.

Опасные действия требуют отдельного подтверждения через shared modal primitives:

- архивирование проекта объясняет, что проект исчезнет из обычного списка и будет доступен через фильтр архивных;
- удаление проекта объясняет, что будут удалены сессии, сообщения, файлы, память и связанные фоновые данные.

### Память Проекта

Project hub открывает `MemoryReviewDrawer` с `projectId` и `sessionId: null`.

Поведение project-level режима:

- показывает project/user/file-scope записи, относящиеся к проекту;
- не показывает unrelated global user memory без связи с текущим проектом;
- не требует текущей сессии;
- session-specific extraction скрывается или отключается, потому что `memory:extractCandidates` требует конкретную сессию;
- контекстная debug-вкладка не пытается грузить session-only journal context, если нет `sessionId`.

### Поиск Проекта

Project hub использует общий message search overlay в project-only режиме:

- input вызывает `messages:search` с `{ projectId, query, role?, limit, contextLimit }`;
- переключатель `Сессия / Проект` скрыт, потому что scope уже задан страницей проекта;
- role-фильтр остается полезным;
- клик по результату ведет в `/projects/:projectId/sessions/:sessionId` соответствующего сообщения.

Для подсветки результата chat route принимает `messageId` через search parameter `?messageId=<id>`. `ChatScreen` использует существующую логику `messages:getAround` и highlight, а после успешного jump может очистить search parameter через router navigation replace.

### Список Проектов

`ProjectsScreen` по умолчанию показывает только активные проекты. В расширенных фильтрах добавляется `Показывать архивные`.

Архивные проекты:

- не видны без фильтра;
- при включенном фильтре получают спокойный статус-бейдж `Архив`;
- остаются открываемыми, чтобы пользователь мог восстановить или удалить проект.

## Backend И IPC

### Project Status

Добавляется поле проекта `status: active | archived`.

Требуется миграция Postgres:

- добавить `status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived'))` в `projects`;
- добавить индекс `idx_projects_status_updated_at` по `status, updated_at DESC`, чтобы active-only список не сканировал архивные проекты;
- обновить Kysely schema и DTO.

### Project API

Обновить или добавить IPC:

- `projects:list` принимает `{ includeArchived?: boolean }` и по умолчанию возвращает только active;
- `projects:get` возвращает `status`;
- `projects:updateDetails` принимает `id`, `title?`, `nsfw?`, `status?` и возвращает project DTO;
- `projects:delete` принимает `id` и возвращает `{ id }`.

`projects:updateConfiguration` остается за провайдером, моделями, prompts и memory configuration. General details не смешиваются с configuration payload, чтобы не раздувать один DTO разными ответственностями.

Удаление проекта физическое. Существующие foreign keys с cascade должны удалить sessions, messages, files, jobs, memory, summaries и story entities where applicable. Implementation plan должен проверить все связанные таблицы и добавить недостающие cascade/cleanup только если обнаружится пробел.

### Session API

Добавить IPC:

- `sessions:update` принимает `id`, `title?`, `status?` и возвращает session DTO;
- `sessions:delete` принимает `id` и возвращает `{ id, projectId }`.

`sessions:list` продолжает принимать `projectId` и возвращает все сессии проекта. Фильтрация active/archived выполняется в renderer, если объем данных остается умеренным. Если позже появятся сотни сессий, API можно расширить status-фильтром без изменения UX.

## Frontend Boundaries

### ProjectScreen

`ProjectScreen` становится owner страницы проекта:

- загружает `projects:get`;
- загружает `sessions:list`;
- управляет фильтром сессий;
- открывает project-level overlays;
- invalidates `projects:list`, `projects:get`, `sessions:list` после mutations.

### ProjectSessionScreen И ChatScreen

`ProjectSessionScreen` остается тонкой route-оберткой над `ChatScreen`.

`ChatScreen` сохраняет session-specific функции:

- отправка сообщений;
- session/project search из чата;
- session-aware память;
- файлы с `sessionId`;
- настройки проекта могут остаться доступными из чата как shortcut, но их source of truth не должен жить внутри chat-only кода.

### Reusable Overlays

Поиск:

- извлечь общую основу из `ChatSearchOverlay`;
- поддержать два режима: `session` и `projectOnly`;
- сохранить существующие tests для chat режима и добавить tests для project mode.

Память:

- использовать `MemoryReviewDrawer` напрямую или через тонкий project wrapper;
- внутри drawer явно обработать `sessionId: null` для действий, которые требуют сессию.

Настройки:

- расширить `ProjectSettingsOverlay` вкладкой `Общее`;
- не дублировать провайдера/модели в новом компоненте;
- вынести подтверждения destructive actions в shared modal primitives, если похожего shared-компонента еще нет.

## Error Handling

- Проект не найден: показать quiet state с действием назад к проектам.
- Сессии не загрузились: показать warning state на странице проекта без падения всего shell.
- Создание сессии не удалось: показать inline warning около action area.
- Rename/archive/delete conflict: показывать user-facing ошибку и оставлять текущие данные на экране.
- Удаление проекта успешно: закрыть overlays и перейти на `/projects`.
- Удаление текущей сессии из chat route успешно: перейти на `/projects/:projectId`.
- Архивный проект открыт напрямую: показывать его страницу и статус, не редиректить.

## Testing

Frontend tests:

- routing: `/projects/:projectId` больше не редиректит в сессию;
- `ProjectsScreen`: active-only default, `includeArchived` filter, archived badge;
- `ProjectScreen`: загружает проект и сессии, показывает сессии, открывает сессию;
- `ProjectScreen`: создает новую сессию и открывает ее;
- `ProjectScreen`: фильтрует active/archived/all sessions;
- project settings: rename, NSFW, archive/restore, delete confirmation;
- session management: rename, archive/restore, delete confirmation;
- project search: вызывает `messages:search` с `projectId` и переходит в нужную session route;
- project memory: открывает drawer с `sessionId: null` и не запускает session-only extraction.

Backend tests:

- project DTO включает `status`;
- `projects:list` скрывает archived by default и возвращает их при `includeArchived: true`;
- `projects:updateDetails` валидирует пустой title и меняет NSFW/status;
- `projects:delete` удаляет проект и связанные session/message rows;
- `sessions:update` валидирует title/status;
- `sessions:delete` возвращает projectId и удаляет связанные messages.

Verification commands for implementation:

- `npm run typecheck`
- `npm run lint`
- `npm run test`
- `npm run build`

## Acceptance Criteria

- Открытие проекта из списка ведет на `/projects/:projectId`, а не сразу в чат.
- На странице проекта виден список сессий и можно открыть конкретную сессию.
- На странице проекта можно создать, переименовать, архивировать, восстановить и удалить сессию.
- Настройки проекта доступны со страницы проекта и включают общее, провайдера и модель.
- Проект можно переименовать, переключить NSFW, архивировать, восстановить и удалить.
- Архивный проект скрыт из списка проектов по умолчанию и появляется при включении фильтра архивных.
- Project-level поиск ищет по всем сообщениям проекта и ведет в нужную сессию.
- Project-level память открывается без session context и не ломает session-specific память в чате.
- Существующий chat route продолжает отправлять сообщения и работать с историей.

## Risks

- `ProjectSettingsOverlay` сейчас живет в `features/chat`; перенос или переиспользование нужно сделать аккуратно, чтобы не создать циклические зависимости.
- `MemoryReviewDrawer` имеет действия, завязанные на `sessionId`; project-level режим требует явных guards.
- Удаление проекта полагается на cascade; перед реализацией нужно проверить все таблицы, где есть `project_id`.
- Навигация к search result потребует стабильного способа передать `messageId` в chat route без ломки текущего highlight flow.

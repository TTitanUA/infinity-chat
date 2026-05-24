# Память проекта

## Основные сущности

Память хранится в Postgres и индексируется в Qdrant как rebuildable semantic index.

Есть три уровня:

- memory candidates - предложения, которые еще не стали канонической памятью;
- memory items - подтвержденные записи памяти;
- memory events - аудит создания, подтверждения, изменения, удаления и отклонения.

## Типы памяти

Поддержаны типы:

- fact;
- preference;
- rule;
- note;
- project-state;
- session-state.

Поддержаны scopes:

- user;
- project;
- session;
- file.

## Как добавить память вручную

1. Откройте память проекта.
2. Нажмите добавление записи.
3. Укажите scope, type, priority и текст.
4. При необходимости включите pinned.
5. Сохраните запись.

Pinned memory имеет приоритет при сборке контекста и попадает в provider request раньше semantic hits.

## Как работает автоматическое извлечение

После завершения assistant-ответа runtime ставит background job `memory.extract`.

Worker:

1. Читает последние сообщения сессии.
2. Выбирает runtime chat-модель проекта или сессии.
3. Отправляет compact JSON в LLM memory extractor.
4. Ожидает строгий JSON с кандидатами.
5. Валидирует type, confidence и sourceMessageId.
6. Сохраняет pending candidates.
7. Если LLM extractor ничего не вернул или provider ошибся, использует deterministic fallback markers.

## Review flow

В Memory drawer доступны:

- список активных записей;
- список кандидатов;
- события памяти;
- контекст последнего retrieval;
- ручной запуск поиска кандидатов;
- approve/reject;
- редактирование content/type перед approve;
- pin-on-approve;
- reject reason.

## Runtime retrieval

При запросе в чат runtime:

1. Берет visible memory для проекта/сессии.
2. Сначала выбирает pinned memory с учетом token budget.
3. Затем ищет relevant memory через semantic index.
4. При наличии reranker settings пробует rerank candidates.
5. Записывает selected/dropped decisions в journal и trace.
6. Передает safe memory context в provider request.

## Диагностика

Если память не сработала, проверьте:

- есть ли candidate;
- подтвержден ли candidate;
- active ли memory item;
- pinned ли критичный факт;
- попал ли memory segment в context dialog;
- что показывает trace node `memoryRetrieval`;
- не был ли факт вытеснен budget limit;
- не отключена ли память в настройках проекта.

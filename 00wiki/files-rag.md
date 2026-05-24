# Файлы и RAG

## Что поддержано

Файлы используются как источник RAG-контекста и, для текстовых файлов, как источник кандидатов памяти.

Поддержаны:

- `.txt`;
- `.md`;
- image registration для `jpg`, `png`, `webp`, `gif` с учетом vision metadata.

## Как загрузить файл

1. Откройте Chat-проект.
2. Нажмите attach в composer или откройте файловый overlay.
3. Выберите файл.
4. Дождитесь завершения background ingestion job.

## Что происходит внутри

Pipeline:

1. Регистрация файла в Postgres.
2. Сохранение bytes в file-vault.
3. Parse.
4. Chunk.
5. Embedding через internal local embedding runtime.
6. Запись vector points в Qdrant.
7. Обновление статуса файла в Postgres.
8. Создание pending file-scoped memory candidates для текстовых файлов, если extractor находит устойчивые факты.

## Как файл попадает в ответ

Chat runtime получает query последнего user-сообщения и ищет релевантные chunks в Qdrant. Подходящий file context добавляется в provider request отдельным system-сегментом.

В v1 broad semantic RAG уже работает, но deterministic `@file` manifest и строгий file inventory control остаются задачей следующей версии.

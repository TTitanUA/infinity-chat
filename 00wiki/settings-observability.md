# Настройки, диагностика и трейсы

## Settings

В Settings есть разделы:

- General;
- Providers;
- Models;
- Memory.

General хранит UI-level режим видимости: Basic, Advanced, Expert.

Providers отвечает за OpenAI-compatible endpoints, ключи, enable/probe/sync/default-provider.

Models отвечает за selected/default chat, embedding и reranker модели.

Memory отвечает за app-wide параметры:

- automatic extraction;
- summary refresh;
- retrieval budget;
- candidate review strictness;
- manual reindex.

## Command Palette

`Ctrl+K` открывает command palette. Через нее можно быстро открыть:

- проекты;
- настройки;
- память проекта;
- файлы;
- поиск;
- health;
- background jobs;
- journal.

## Health

Health показывает состояние:

- Postgres;
- Qdrant;
- file-vault;
- provider/model capability summary;
- background jobs.

## Journal

Journal overlay показывает локальные события приложения:

- chat request/response;
- context assembly;
- memory retrieval;
- file retrieval;
- background jobs;
- provider errors.

Секреты и memory-derived provider content редактируются перед попаданием в renderer-visible вывод.

## Message Trace

Trace доступен только в dev-режиме. Кнопка находится в actions assistant-сообщения перед copy.

Trace dialog показывает линейный список узлов:

- user input;
- model selection;
- file retrieval;
- memory retrieval;
- context assembly;
- provider request;
- provider response или provider error;
- memory extraction.

Если данных нет, dialog показывает `Данных нет`.

Trace хранится в Postgres в `chat_message_traces` и удаляется вместе с сообщением, сессией или проектом.

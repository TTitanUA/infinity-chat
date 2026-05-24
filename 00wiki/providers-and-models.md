# Провайдеры и модели

![Экран настроек](assets/screenshots/settings.png)

## Провайдеры

Infinity Chat v1 поддерживает:

- `mock` провайдера для тестов и локальной разработки;
- OpenAI-compatible провайдера для LM Studio, локальных серверов и совместимых API.

В настройках провайдера доступны:

- название;
- Base URL;
- API key;
- local/external location;
- timeout;
- enable/disable;
- probe;
- sync models;
- default provider.

Для external-провайдера приложение показывает предупреждение о передаче данных наружу.

## Модели

Модели управляются отдельно от провайдера. У каждой модели есть:

- provider model id - id, который реально отправляется в provider request;
- display name - удобное имя в интерфейсе;
- тип: chat, embedding, vision или reranker;
- context window или token limit;
- tokenizer profile;
- streaming/vision/embedding capability flags.

## Chat-модель

Chat-модель выбирается при создании проекта и может быть переопределена на уровне сессии.

Runtime использует выбранную модель для:

- streaming chat completion;
- LLM memory extraction worker;
- расчета context budget через context window.

## Embedding-модели

В v1 базовые embeddings для файлов, памяти и RAG идут через внутренний local embedding runtime. Provider-backed embedding модели остаются metadata/advanced областью.

## Reranker

Reranker-модели можно добавлять в Settings -> Models. Для reranker runtime можно указать:

- endpoint rerank-запроса;
- API key;
- model id, отправляемый в body rerank-запроса.

Это нужно потому, что не каждый OpenAI-compatible сервер поддерживает rerank на том же endpoint, что chat.

# Infinity Chat Next-Version Backlog

Этот файл содержит только то, что еще требуется спроектировать и реализовать после текущего v1 release baseline. Готовый функционал перенесен в `00wiki` и кратко зафиксирован в `00docs/v1-release.md`.

## File-Aware Chat

Нужен deterministic file-aware chat control поверх уже готового broad semantic RAG.

Scope:

- safe file manifest context для вопросов вида `Какие файлы у тебя есть?`;
- canonical `referencedFileIds` в `chatRuntime:sendMessage`;
- composer `@file` suggestions;
- explicit-file RAG constraints;
- запрет утечек local path, storage key, token и vector id;
- UI для выбранных файлов в composer;
- тесты на inventory questions и explicit file citation.

## Custom Data Directory

Нужно дать пользователю возможность выбрать custom data root во время setup или в Advanced settings.

Потенциальная структура:

```text
<custom-data-root>/
  postgres/
  qdrant/
  file-vault/
  files/
  backups/
```

Требования:

- хранить в Electron `userData` только bootstrap-конфиг;
- не ломать backup/restore;
- оставить SQLite только как legacy import/source compatibility;
- добавить migration/relocation checks.

## Very Large History Memory Window

Текущая история грузится страницами и не тянет всю сессию при старте. Следующий шаг - ограничить количество страниц, удерживаемых renderer cache после долгого ручного просмотра истории.

Scope:

- bounded window around viewport/search target;
- eviction дальних страниц из React Query cache;
- восстановление cursor metadata для reload on demand;
- сохранение bottom-pinned поведения для новых сообщений;
- stress-тесты на 1,000 / 10,000 / 100,000 stored messages.

## Production Embedding Runtime

Сейчас file/memory pipelines используют internal local embedding runtime, а provider-backed embedding models остаются metadata/advanced областью.

Нужно решить:

- оставить ли `projects.embedding_model_id` только для Advanced provider-backed embeddings;
- заменить ли его app-level internal embedding runtime config;
- как поставлять production локальные embedding модели: bundled asset, downloaded asset, worker, utilityProcess, sidecar, ONNX, llama.cpp или другой backend;
- как версионировать embedding model metadata и reindex policy.

## Future Product Modes

В v1 полноценно готов Chat. Следующая версия может отдельно спроектировать:

- AI Interactive Story;
- AI Roleplay;
- graph memory;
- structured world/entity memory;
- multi-locale setup;
- multi-user/server deployment.

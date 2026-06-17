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

## Убрать поле «Дополнительные AI-персонажи» из подготовки сцены

Поле `Дополнительные AI-персонажи` (`npcAgentsText`) в подготовке сцены сейчас не несёт самостоятельной функции. В новой модели актёров AI-участник (`controller: 'ai-personal'`) и «дополнительный AI-персонаж» — одно и то же: `buildStoryScenePreparationPayload` сводит оба списка в единый `actors`, дедуплицируя пересечение (участник побеждает, дубль из доп-списка молча отбрасывается). Это легаси от прежних «NPC-агентов» с собственной моделью на персонажа; per-character model selection уже убран. Поле путает: можно отметить тех же персонажей, что и в «Участниках», без эффекта.

Scope:

- убрать UI-секцию `Дополнительные AI-персонажи` из `story-scene-screen-content.tsx` и связанные хендлеры (`onNpcAgentReferenceChange`) / валидацию (`npcAgentsText`);
- единственная остаточная семантика, которую надо сохранить, — возможность дать AI-актёра персонажу, не делая его видимым участником: решить, нужна ли она вообще, или все AI-персонажи обязаны быть участниками с контроллером `ai-personal`;
- почистить модель: `npcAgentsText` в драфте/форме, `npcAgents` payload, `getNpcAgentIds`/`getAiPersonalActorIds` fallback в `deriveStoryScenePreparationDraft`, persisted `sceneSetup.npcAgents` в `story-settings.ts`;
- сохранить обратную совместимость чтения старых сцен (мигрировать persisted `npcAgents` в `actors` при загрузке);
- ассистентские алиасы (`npcAgentRefSlugs`, `aiActorRefSlugs`) и нормализацию в `story-scene-proposals.ts` свести к актёрам;
- обновить wiki (`00wiki/story-guide/running-scenes.md` и экран подготовки) и тесты подготовки сцены.

## Макрос для «живого подтекста» персонажа игрока (turn-loop v2)

В дизайне хода v2 канал `(Я: ...)` решено сделать **чисто приватным** — он идёт только в экстракцию
приватной памяти персонажа игрока, но **не** передаётся писателю (чтобы не рисковать утечкой в прозу
и держать firewall чистым). Влиять на текущий ход автор может через `(OOC: ...)`.

Идея на будущее: отдельный **новый макрос** (например `(Подтекст: ...)`), который даёт писателю
приватную строку-хинт для текущего хода — сыграть скрытое состояние игрока подтекстом, не выводя его
в видимую прозу. Делать только если по фидбеку OOC окажется недостаточно для «живого подтекста прямо
сейчас». Требует аккуратной рамки в промпте писателя (подтекст, не реплика/не действие) и проверки,
что он не ломает firewall-инвариант.

## Цели персонажей в сцене (turn-loop v2)

Сейчас цели персонажа (`goals`) берутся из статического конфига character-agent и одинаковы для
всех сцен. Нужно сделать цели **сценовыми и динамическими**.

Scope:

- **Перед стартом сцены** задавать цели каждому персонажу сцены (и игроку, и НПС) — автоматически
  (вывести из премиса/роли/опенинга) и/или вручную в экране подготовки сцены.
- Хранить цели **в стейте сцены на каждого персонажа** (приватный слой `SceneMemory.private`),
  а не только в конфиге агента; начальные цели — из подготовки сцены.
- Цели **могут меняться по ходу**: экстракт-проход (шаг 5/9b) обновляет/закрывает/добавляет цели
  персонажа из развития сцены (review-gated, как durable-психика).
- Агент НПС и rerank-запрос берут цели из стейта сцены (актуальные), а не из статического конфига.
- UI: секция целей в подготовке сцены (на персонажа), и отображение текущих целей в инспекторе стейта.

Связано с приватным слоем памяти сцены и экстрактом v2; делать вместе с/после шага 5.

## Future Product Modes

В v1 полноценно готов Chat. Следующая версия может отдельно спроектировать:

- AI Interactive Story;
- AI Roleplay;
- graph memory;
- structured world/entity memory;
- multi-locale setup;
- multi-user/server deployment.

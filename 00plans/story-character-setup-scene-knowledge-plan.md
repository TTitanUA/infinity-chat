# План: агент подготовки персонажа = персонаж со знаниями сцены + RAG-добор

## Цель
Переделать `StoryCharacterSceneSetupProfile` так, чтобы ассистент-персонаж на этапе подготовки
сцены знал ровно то же, что знал бы этот персонаж в самом ходе сцены, и мог **добирать
воспоминания через РАГ** — и автоматически (сид при открытии чата), и по требованию (tool в
ходе диалога).

Решения пользователя (зафиксированы):
- **RAG-механика:** оба варианта — авто-сид при открытии + on-demand tool `recall`.
- **Источник RAG:** оба — проектная память (как в ходе, через reranker) + канон-семантика (эмбеддинги).
- **Глубина знаний:** полный паритет с рантаймом — firewall-профиль + субъективка (скрытые
  мысли/драйв/убеждения/фантомы/чувства) + связи + состояние сцены.

## Архитектура
Тяжёлые знания (профиль с firewall, субъективка, связи, канон, проектная память) живут на сервере.
Фронтовый диалог имеет только `character.attributes`. Значит — два новых серверных IPC-канала под
`storyRuntime` (там уже есть нужные зависимости: `repositories`, `storyCanonSemanticRetriever`,
`storyReranker`):

- `storyRuntime:getCharacterSceneKnowledge` — собрать срез знаний ОДНОГО персонажа теми же
  билдерами, что рантайм (`buildStoryNpcProfileContextByHolder`, `buildStorySubjectiveContextByHolder`,
  `buildStorySceneRelationFacts`, `buildStoryCanonContext`), + сид-RAG проектной памяти.
- `storyRuntime:recallCharacterMemories` — RAG-добор по произвольному запросу (оба источника),
  гидрация в читаемые сниппеты.

Фронт компонует промпт (Design A): сервер отдаёт текстовые блоки, фронтовый
`buildCharacterSceneSetupAssistantPrompt` оставляет in-character-обвязку и инструкции tool'ов,
вставляя серверные блоки + сид-воспоминания. Дровер ловит tool `character.recall_memories` в ответе
и догоняет память (мини-агентный цикл).

## Статус: Ф0–Ф6 реализованы (коммиты 0bb8a833, 140f5868, + тесты). Локальный прогон на
живой модели — остаётся за ручной проверкой после pull (как обычно для рантайм-эффектов).

## Фазы

- **Ф0 — Контракты (shared).** Zod-схемы input/output обоих каналов в `contracts.ts`; обновить
  http-client (`window.infinity.storyRuntime.*`) и preload (`electron-api.ts`). Тесты контрактов.
- **Ф1 — Серверный ассемблер знаний.** Новый модуль
  `packages/server/src/story/story-character-setup-knowledge.ts`:
  `buildStoryCharacterSceneKnowledge({ repositories, project, session, entityId, sceneEntityIds,
  presentEntityIds, seedQuery, canonRetriever, reranker, rerankerSelection })` → блоки + сид-память.
  Переиспользует существующие билдеры; firewall с `viewerEntityId = entityId`.
- **Ф2 — RAG-добор.** `recallStoryCharacterMemories({ ... query })`: проектная память (rerank →
  top-K, фолбэк на упорядоченный top-N при отсутствии селекшена) + канон (`buildStoryCanonContext`
  с `semanticQuery=query`). Гидрация в строки.
- **Ф3 — Хендлеры/сервис/IPC.** Методы на `StoryRuntimeService` + регистрация в
  `register-ipc-handlers.ts`. Тесты регистрации.
- **Ф4 — Фронт: знания в промпт.** `StorySceneActorSetupDialog` тянет знания при открытии (или при
  открытии дровера); `StoryCharacterSceneSetupProfile` расширяется серверными блоками; промпт-билдер
  вставляет профиль/субъективку/связи/канон + сид-воспоминания; документирует tool `recall`.
- **Ф5 — Дровер: агентный recall-цикл.** Парсер `parseCharacterRecallToolCall`; при наличии —
  вызов `recallCharacterMemories`, подмешать результат и продолжить ход (кап на N итераций).
- **Ф6 — Тесты + локальная проверка.** Юниты ассемблера/recall/промпта; прогон затронутых тестов;
  ручная браузерная проверка флоу.

## Заметки
- На этапе подготовки сцена может быть ещё не сохранена → `sceneEntityIds`/`presentEntityIds` шлём
  из живого черновика диалога, не из БД. ✅ Состав сцены протянут: scene-screen считает
  `collectStorySceneCastEntityIds(form, characters)` (участники + акторы + роль игрока) и передаёт
  через диалог в дровер → viewer видит свой полный профиль + публичные атрибуты остальных present.
- Субъективка на старте может быть пустой (копится по ходу) — это нормально, блок выводит «none».
- Reranker может быть не сконфигурён → фолбэк на упорядоченную проектную память.

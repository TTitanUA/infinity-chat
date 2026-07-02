# Карта кода для Ф5 (диспетчер + операции v1) — разведка

> **Статус:** разведка, код НЕ менялся. **Дата:** 2026-07-03. **Ветка:** `v2`.
> Контекст: план `00plans/story-author-copilot-plan.md` (Ф5). Ф4 (хранение тредов+proposals)
> уже реализована — `packages/server/src/services/copilot-service.ts`,
> `packages/shared/src/story-copilot.ts`. Ф1 (model roles) готова — `copilot-dispatcher`/
> `copilot-executor` chat_keys + `resolveStoryStageCall`. Этот документ — карта анкеров
> (пути:строки + сигнатуры + выводы) для следующего захода, который будет писать Ф5.

---

## 1. Образец агентного цикла — `story-character-setup-knowledge.ts`

Файл: `packages/server/src/story/story-character-setup-knowledge.ts` (294 строки).

**Важное открытие: это НЕ агентный ReAct-цикл с итерациями.** Это одноразовый
**детерминированный срез + один RAG-сид-запрос**, без цикла "модель решает, что ещё
запросить". Два экспортируемых входа:

- `buildStoryCharacterSceneKnowledge(input)` (:56–134) — полный срез знаний ОДНОГО
  персонажа: `profileContext` + `subjectiveContext` + `relationFacts` + `canonContext` +
  `memories` (top-8 по реранкеру под `seedQuery`). Вызывается ОДИН раз при открытии
  ассистента подготовки сцены.
- `recallStoryCharacterMemories(input)` (:136–165) — узкий "добор": канон+память под
  ПРОИЗВОЛЬНЫЙ `query`, вызывается клиентом заново на каждый новый вопрос пользователя в
  диалоге ассистента. Именно ЭТО и есть повторяемый "recall-цикл" — но итерации
  НЕТ на сервере, она на клиенте (пользователь печатает новый вопрос → клиент шлёт новый
  `recallCharacterMemories` запрос → LLM получает добор в следующем сообщении диалога).

**Как собран срез (детерминированные билдеры, переиспользуемы диспетчером):**
- `loadStorySceneContext` (`story-runtime-setup.ts`) — грузит project+session.
- `loadProjectStoryEntities` + `mapStoryEntityRefs` — список сущностей проекта.
- `buildStoryNpcProfileContextByHolder` (`story-runtime-profile-context.ts`) — L1-профиль
  холдера (firewall: свой полный + чужой публичный).
- `buildStorySubjectiveContextByHolder` (`story-subjective-context.ts`) — психика/убеждения.
- `buildStoryCharacterRelationFacts` (:170–200, локальная функция) — связи, которые ЗНАЕТ
  персонаж: публичные (`buildStorySceneRelationFacts`) + собственные секреты
  (`buildStoryRelationCandidates` + фильтр `secret===true && subjectEntityId===entityId`).
- `buildStoryCanonContext` (`story-canon-context.ts`) — канон под `semanticQuery`.
- `selectStoryProjectMemories` (:225–270, локальная функция) — **это и есть образец
  RAG-recall для памяти проекта**: грузит `repositories.memory.listProjectMemory`,
  фильтрует активные, если есть реранкер-selection и непустой query — реранкает top-K,
  фолбэк (реранкер не сконфигурирован ИЛИ запрос пуст ИЛИ реранкер упал try/catch) —
  упорядоченный срез (pinned/priority/updated) top-N. **Никакого fail-loud здесь** (в
  отличие от боевого хода v2, где `assertStoryRerankerSelection` роняет ход) — сознательно
  мягкий контур ассистента.

**Ограничение объёма:** `SEED_MEMORY_TOP_K = 8`, `RECALL_MEMORY_TOP_K = 8` (:52–53),
`STORY_CANDIDATE_TEXT_MAX = 600` символов на кандидата (:54, при передаче в реранкер).

**Вывод для диспетчера Ф5:** нет готового "агентного цикла с tool-calls" для копирования
1-в-1 — паттерн "детерминированный срез + один RAG recall-вызов на сообщение" ближе к
тому, что нужно диспетчеру (о срезе — см. п.4). Настоящий tool-calling цикл (LLM решает,
дёргать ли recall) в кодовой базе пока НЕ встречается — придётся спроектировать с нуля
(см. п.9), опираясь на `resolveStoryRerankerSelection` + `createHttpStoryReranker` как
на готовый инструмент, а не на цикл вокруг него.

---

## 2. Образец пайплайна стадий — `story-turn-v2-pipeline.ts` + `story-v2-planner.ts`

### 2.1 Форма стадии (на примере планировщика, `story-v2-planner.ts:165–249`)

Сигнатура `runStoryScenePlanner(input): Promise<StoryPlannerOutput>`:
- **Вход**: `adapter/providerId/model/settings` (уже резолвленный `StoryStageCall`, см. п.9
  ниже про model roles) + доменные данные (`plannerView`, `stimulus`, `presentNpcs`, …) +
  опциональные `signal`, `captureTrace`.
- **Выход**: типизированный доменный объект (`StoryPlannerOutput` — Zod-схема
  `storyPlannerOutputSchema` в `@shared/story-scene-memory`), НЕ сырой текст.
- **Барьер "нечего решать" (короткое замыкание до вызова LLM)**: если `presentIds.length
  <= 1` — вернуть тривиальный результат, не тратя вызов (:191–199). Такой же паттерн
  стоит применить и к операциям диспетчера, где это уместно.

**Retry-цикл на мусорном JSON (:208–249) — ключевой паттерн для Ф5:**
```
const baseMessages = buildStoryPlannerMessages({...});
for (let attempt = 1; attempt <= STORY_PLANNER_MAX_ATTEMPTS; attempt += 1) {  // = 3
  const messages = attempt === 1
    ? baseMessages
    : [...baseMessages, { role: 'system', content: STORY_PLANNER_RETRY_HINT }];
  const completion = await input.adapter.completeChat({ providerId, model, messages, settings, signal });
  input.captureTrace?.(toStoryStageTrace(messages, completion.content, { providerId, model }));
  const parsed = storyPlannerOutputSchema.safeParse(
    sanitizeStoryPlannerRaw(extractStoryJsonObject(completion.content)),
  );
  if (parsed.success) { return normalizeStoryReactorPlan(parsed.data, ...); }
  lastError = parsed.error;
}
throw new StoryPlannerError(`... после ${STORY_PLANNER_MAX_ATTEMPTS} попыток.`, { cause: lastError });
```
- Retry-подсказка — **отдельная system-реплика, ДОБАВЛЯЕМАЯ** к базовым сообщениям
  (не замена промпта): `STORY_PLANNER_RETRY_HINT = 'Прошлый ответ не распарсился. Верни
  строго валидный JSON по схеме без markdown и пояснений.'` (:555–556).
- `extractStoryJsonObject` (`story-llm-json.ts:44–62`) — защитная экстракция JSON из
  болтливого ответа локалки: пробует ` ```json ` фенс → сырой текст → срез между первой
  `{` и последней `}`. Каждый кандидат гоняется через `JSON.parse` в try/catch.
- `sanitizeStoryPlannerRaw` (:378–411) — **best-effort нормализация формы ДО Zod**:
  локалка кладёт лишние ключи (`beatHint` внутрь узлов dag вместо top-level) — санитайзер
  срезает узлы до `{npcEntityId, dependsOn, initiative}`, поднимает `beatHint` наверх.
  Это отдельный слой ПЕРЕД `.safeParse`, не полагается на Zod `.strict()` отбраковку —
  сначала подчистить форму, потом валидировать по контракту.
- `normalizeStoryReactorPlan` (:272–368) — пост-валидационная доменная нормализация
  (adressed-пол, кап, разрыв циклов и т.д.) — это уже НЕ про мусорный JSON, а про
  доменные инварианты поверх валидного, но "неидеального" выбора модели.

**Fail-loud vs fail-soft:** после `STORY_PLANNER_MAX_ATTEMPTS` попыток — `throw`
(останавливает весь ход). NPC-агент (`story-npc-agent.ts:197–243`) поступает МЯГЧЕ:
`STORY_NPC_AGENT_MAX_ATTEMPTS` попыток то же самое (retry+hint+extractJson), но при полном
провале — не throw, а `salvageStoryNpcLine` (спасти хоть какую-то прозу как реплику) →
если и это не вышло — `degradedStoryNpcOutcome` (деградированный, но валидный по форме
результат). **Для операций Ф5 (proposal должен либо появиться валидным, либо явно
провалиться) уместнее модель планировщика (fail-loud после N попыток)**, а не NPC
(тихая деградация) — предложение с "спасённым" мусором в БД хуже, чем явная ошибка
пользователю.

### 2.2 `StoryStageTrace` и запись трасс

`story-llm-json.ts:1–35`:
```ts
export type StoryStageTrace = {
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly rawResponse: string;
  readonly model?: { readonly providerId: string; readonly model: string };
};
export function toStoryStageTrace(messages, rawResponse, model?): StoryStageTrace
```
Собирается ИЗ реально отправленных `messages` (join system/user отдельно) — не
конструируется вручную. `captureTrace?: (trace) => void` — колбэк-инъекция (стадия сама не
знает, КУДА пишется трасса, только отдаёт готовый объект наружу; вызывающий пайплайн
складывает трассы в `StoryTurnV2Debug.npcs[].trace` / `.planner.trace`).

Финальная сборка графа для messageTraces — `story-runtime-narrator-trace.ts`:
`recordStoryV2TraceGraph(recorder, {debug, writerOutput, writerModel, ...})` (:64–258)
читает `StoryTurnV2Debug` и на каждую стадию делает `recorder.recordNode({id, kind,
title, status, details, payload:{input,output}})` + `recorder.addEdge(from, to)`. Кind'ы
узлов графа: `storyRetrieval`, `storyPlanner`, `storyNpcAgent` (per-NPC), `storyWriter`,
`storySceneExtraction`, `storyPsycheExtraction`. Персист — `persistStoryTraceSafely`
(:391–412): `repositories.messageTraces.upsertTrace({projectId, sessionId,
assistantMessageId, runId, graph})`, обёрнуто в try/catch (трасса — диагностика,
никогда не должна ронять ход).

**Вывод для Ф5:** диспетчер должен породить свой `MessageTraceRecorder`
(`createMessageTraceRecorder` из `@main/chat`) и по аналогии с
`recordStoryV2TraceGraph` собрать граф `dispatcher → operation → stage×N`. Готовой
функции для ЭТОГО графа нет — придётся написать `recordCopilotTraceGraph` по образцу.

---

## 3. RAG-recall для диспетчера

### 3.1 Готовые серверные строительные блоки

- **Реранкер (cross-encoder, НЕ LLM)**: `story-reranker.ts`.
  `StoryReranker.rerank({query, candidates, selection, topK}): Promise<StoryRerankResult>`
  (:45–52). `createHttpStoryReranker(options?)` (:83–141) — HTTP-клиент.
  `assertStoryRerankerSelection` (:62–75) — fail-loud precheck (throws
  `StoryRerankerUnavailableError`, если endpoint/model пусты). Селекшн резолвится
  `resolveStoryRerankerSelection(repositories, project)` (см. использование в
  `story-character-setup-knowledge.ts:246`) — по проектной конфигурации реранкера.
- **Семантический поиск по кодексу (эмбеддинги + Qdrant)**:
  `story-canon-semantic-retriever.ts:24–83`. `StoryCanonSemanticRetriever.retrieve({
  projectId, sessionId, query}): Promise<{entityIds, eventIds, scores}>`. Внутри:
  эмбеддинг запроса → поиск в `qdrantCollections.narrativeEntities` +
  `.narrativeEvents` (лимит 48 каждая) → гидратация из `storyCodex.listEntities/
  listEvents` → фильтр видимости (`status==='active'`, `visibility!=='private'`) →
  merge+sort по score. Ленивый реиндекс проекта при первом обращении
  (`storyCanonSemanticReindexer`).
- **Сборка текстового канон-контекста** поверх ретривера — `buildStoryCanonContext`
  (`story-canon-context.ts`, вызывается из `buildCharacterCanonContext` в
  character-setup-knowledge.ts:202–221) — отдаёт `{message:{content}}` строкой,
  готовой класть в промпт.
- **Память проекта под запрос** — см. п.1, `selectStoryProjectMemories`
  (character-setup-knowledge.ts:225–270) — переиспользуемый ПАТТЕРН (не экспортируемая
  функция, приватная в файле; для диспетчера либо экспортировать её, либо написать
  копию `selectCopilotProjectMemories` с теми же шагами).

### 3.2 Контракты `storyRuntime:recall*` (для сравнения — это RPC-обёртки над теми же
билдерами, не отдельная RAG-реализация)

`packages/shared/src/ipc/contracts.ts:2924–2960`:
```ts
'storyRuntime:getCharacterSceneKnowledge': {
  input: z.object({ projectId, sessionId, entityId, sceneEntityIds: [], presentEntityIds: [], seedQuery: '' }).strict(),
  output: z.object({ profileContext, subjectiveContext, relationFacts: [], canonContext, memories: [] }).strict(),
},
'storyRuntime:recallCharacterMemories': {
  input: z.object({ projectId, sessionId, entityId, query: min(1).max(600) }).strict(),
  output: z.object({ memories: [], canonContext }).strict(),
},
```
Хендлеры — `packages/server/src/services/story-runtime-service.ts:282–305` — тонкие
обёртки, напрямую зовут `buildStoryCharacterSceneKnowledge` /
`recallStoryCharacterMemories` из п.1. **Вывод**: диспетчеру Ф5 НЕ нужен отдельный IPC
recall-канал — он может звать те же серверные функции ИЗНУТРИ сервиса (тот же процесс),
без похода через RPC. Если понадобится узкий "поиск по кодексу под текст" —
`storyCanonSemanticRetriever.retrieve` + `storyCodex.listEntities` уже достаточно, без
нового контракта.

---

## 4. Срез проекта (детерминированный вход диспетчера)

Нет единой готовой функции "собрать полный срез проекта" — есть 4 независимых источника,
которые предстоит скомпоновать в Ф5:

1. **Параметры истории**: `project.settings_json.story` (жанры/тон/подача — см.
   `@shared/story-parameter-presets` и `storyProjectDraftSettingsSchema` в
   `@shared/story-settings`, используется в `story-readiness-service.ts:55–62` как образец
   чтения).
2. **Список сущностей с важностью**: `repositories.storyCodex.listEntities({projectId,
   includeArchived?})` (`story-codex.ts:118,143`) → `mapStoryCodexEntity` (маппер в
   `story-codex-dtos.ts`, используется в `story-readiness-service.ts:3,40`) даёт DTO с
   `attributes` (внутри — `importance` числом/строкой, см. readiness-checklist
   `isImportantEntity`/`readRecordNumber`, :230–234).
3. **Аудит Ф2**: `buildStoryReadinessChecklist(input): StoryReadinessChecklistItem[]`
   (`packages/server/src/story/story-readiness-checklist.ts:66–79`) — ЧИСТАЯ функция,
   вход `{draftMarkdown, sceneSessions, entities, agents}` (типы :8–64), 6 правил (pending-
   review/scene-unprepared/agent-without-goals/draft-not-extracted/entity-missing-fields/
   no-scenes). Обёртка-сервис — `story-readiness-service.ts:createStoryReadinessService`
   (:18–53) — уже собирает все 4 входа из репозиториев (`sessions.listSessions`,
   `storyCodex.listEntities`, `storyCharacterAgents.listByProject`, `project.settings_json`)
   и валидирует их через `parseStoryReadinessSceneSettings`/`storyProjectDraftSettingsSchema`.
   **Диспетчер может звать `getChecklist` сервиса напрямую** (тот же проект-scoped вход)
   вместо повторной сборки.
4. **Дайджест сводок закрытых тредов**: НЕ СУЩЕСТВУЕТ ГОТОВЫМ. Ф4 пишет
   `closedSummary` в `session.settings_json` при закрытии треда (детерминированный
   протокол применённых предложений — `copilot-service.ts closeThread` +
   `buildClosedThreadSummary`, см. `copilot-service.ts` целиком, не читан построчно в этом
   заходе, но сигнатура видна из `createCopilotService` :81–92). Дайджест ("последние N
   сводок в одну строку контекста") придётся написать в Ф5 — источник данных
   (`repositories.sessions.listSessions` + фильтр `isCopilotThreadSession` + `status==
   'archived'` + non-null `closedSummary`, отсортировать по `updated_at`, взять top-N) уже
   есть, самой агрегирующей функции нет.

**Вывод**: "срез проекта" для диспетчера = новая функция-компоновщик (условно
`buildCopilotProjectSnapshot`), которая ВЫЗЫВАЕТ уже существующие 3 источника (2 и 3
готовы как есть, 1 — простое чтение settings) + ПИШЕТ новый агрегатор для источника 4.
Ничего не нужно проектировать заново — только собрать.

---

## 5. SSE-канал: что нужно для `copilot:sendTurn`

**Реестр стриминговых каналов** — `packages/server/src/http/streaming-channels.ts`
(20 строк, читан целиком):
```ts
export const STREAMING_CHANNELS: ReadonlySet<IpcChannel> = new Set<IpcChannel>([
  'chatRuntime:sendMessage',
  'chatRuntime:rollbackToMessage',
  'chatRuntime:regenerateAssistantMessage',
  'storyRuntime:sendTurn',
  'storyRuntime:rollbackToMessage',
  'storyRuntime:regenerateAssistantMessage',
]);
export function isStreamingChannel(channel: IpcChannel): boolean { return STREAMING_CHANNELS.has(channel); }
```
Это единственное место, определяющее, какие каналы получают SSE-обработку на HTTP-слое.
**Чтобы добавить `copilot:sendTurn` (SSE) нужно РОВНО ДВА шага:**

1. Добавить `'copilot:sendTurn'` в этот `Set` (одна строка).
2. Зарегистрировать `'copilot:sendTurn'` в `ipcContracts` (`@shared/ipc/contracts.ts`) с
   input/output-схемами — как обычный канал, никакой SSE-специфики в самой схеме не
   требуется (см. `sendChatMessageInputSchema`/`sendChatMessageResultSchema` — обычные
   Zod-объекты).

**Как транспорт превращает это в SSE** — `packages/server/src/http/adapter.ts:44–79`
(`registerRpcRoutes`, читан целиком): если `isStreamingChannel(channel)` — `reply.hijack()`
+ raw `writeHead(200, {'Content-Type':'text/event-stream', ...})`, дальше создаётся
`IpcEventLike` с `sender.send: (_streamChannel, payload) => writeSseFrame(raw, 'stream',
payload)`, и это `event` передаётся в `executeChannel(services, handlers, channel,
request.body, event)`. Хендлер сервиса САМ решает, когда звать `emit(payload)` (второй
аргумент функции хендлера — см. `chat-runtime-service.ts:314` `async sendMessage(input,
emit)`) — каждый вызов `emit(...)` кладёт `event: stream` фрейм; когда промис хендлера
резолвится — финальный `event: result` с полным `IpcEnvelope`.

**Что означает для copilot-сервиса:** `CopilotService.sendTurn` должен иметь сигнатуру
`(input, emit: ChatRuntimeEventEmitter-подобный) => Promise<IpcResponse<'copilot:sendTurn'>>`
и вызывать `emit({...})` на каждое прогресс-событие (например: "диспетчер думает" →
"выбрана операция X" → "стадия N/M операции" → финальный `result`). Форма
прогресс-события — на усмотрение Ф5 (нет готового шаблона "прогресс-событий" в
кодовой базе; `chatRuntime:sendMessage` эмиттит дельты текста, не абстрактные прогресс-
шаги — своя форма для копилота).

---

## 6. Трассы для НЕ-хода (тред соавтора)

### 6.1 Как ход пишет трассу (`assistantMessageId` — якорь)

`createStoryNarratorTraceRecorder` (`story-runtime-narrator-trace.ts:28–59`):
```ts
export function createStoryNarratorTraceRecorder(input: {
  traceMode?; projectId; sessionId; runId; assistantMessageId; userMessage; modelSelection; variant?;
}): StoryNarratorTraceRecorder {
  const recorder = createMessageTraceRecorder({ mode, projectId, sessionId, runId, assistantMessageId });
  recordStoryTraceUserInput(recorder, input.userMessage);
  if (variant === 'legacy') { recordStoryTraceEdges(recorder); recordStoryTraceModelSelection(...); }
  return recorder;
}
```
Персист — `persistStoryTraceSafely(repositories, recorder)` (:391–412):
`repositories.messageTraces.upsertTrace({projectId, sessionId, assistantMessageId, runId,
graph: traceGraphToJson(recorder.graph())})`, best-effort try/catch. `messageTraces:get`
(IPC) читает по этому же ключу `{sessionId, assistantMessageId}`.

### 6.2 Как `chatRuntime:sendMessage` создаёт пары сообщений (образец для треда)

`packages/server/src/services/chat-runtime-service.ts:314–367` (`sendMessage`, читан
целиком) + `createAssistantResponse` (:371–…):
1. Резолвит project/session, `referencedFileIds`, `responsePlan`
   (`resolveAssistantResponsePlan`) — модель/токенайзер.
2. Считает токены входа (`safeCountTextWithProfile`).
3. `runId = createId()`.
4. **User-сообщение**: `repositories.messages.appendMessage({projectId, sessionId,
   role:'user', content, status:'complete', metadata:{runId}, tokenCount})` — это ОДНА
   строка в таблице messages.
5. Зовёт `createAssistantResponse({... userMessage, runId, contextMode})`, внутри которого
   (:415–429): **Assistant-сообщение** создаётся ДО генерации как "стриминговая
   заглушка": `repositories.messages.createStreamingAssistantMessage({projectId,
   sessionId, metadata:{runId, providerId, providerKind, modelId, modelName,
   providerModelId}})` → `assistantMessageId = assistantStreamingMessage.id`. Именно
   ЭТОТ id становится якорем трассы (`createMessageTraceRecorder({..., assistantMessageId})`
   тут же на :428).
6. Дальше идёт собственно генерация (стриминг дельт через `emit`, финализация сообщения,
   персист трассы) — не читано построчно дальше :430 в этом заходе, но принцип ясен:
   **пара user+assistant — это ДВЕ строки в `messages` с общим `runId` в метаданных**,
   трасса привязана к `assistantMessageId` конкретно ассистентского сообщения.

**Вывод для тредов соавтора:** раз тред = обычная `session` (Ф4, `settings_json.kind =
'copilot-thread'`), то `copilot:sendTurn` может ПОЛНОСТЬЮ переиспользовать
`repositories.messages.appendMessage` + `createStreamingAssistantMessage` +
`createMessageTraceRecorder` 1-в-1 с тем же паттерном, что `chatRuntime:sendMessage` —
никакой новой инфраструктуры сообщений/трасс не требуется, только новая orchestration-
функция (диспетчер вместо прямого completeChat) между шагами 4 и 6. `messageTraces:get`
уже умеет отдавать трассу по любому `assistantMessageId` вне зависимости от того, чья это
сессия (chat/story/copilot-thread) — контракт session-агностичен.

---

## 7. Существующие extraction-пайплайны как стадии операций

### 7.1 `story-scene-codex-extraction.ts:193–235` (сигнатура для переиспользования)

```ts
export async function completeStoryCodexExtractionText(input: {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly messages: readonly ProviderChatMessage[];
  readonly settings: JsonValue;
}): Promise<string> {
  const completion = await input.adapter.completeChat({ providerId, model, messages, settings, signal: new AbortController().signal });
  return completion.content;
}

export function parseStoryCodexExtractionJson(rawText: string): unknown {
  // fenced ```json → raw trimmed → first{..last} slice, JSON.parse каждого по очереди
  // throw RangeError('Модель не вернула корректный JSON...') если ВСЕ кандидаты не распарсились
}
export function safeParseStoryCodexExtractionJson(rawText: string): unknown {
  try { return parseStoryCodexExtractionJson(rawText); } catch { return null; }
}
```
Заметка: это **третья независимая копия** того же паттерна экстракции JSON (после
`extractStoryJsonObject` в `story-llm-json.ts` и парсера в `story-draft-assistant-tools.ts`
на клиенте) — с той разницей, что THROW вместо null на не-JSON (fail-loud вариант) плюс
отдельный `safeParse*`-обёртка на null. Для операции `entity.create` в Ф5 сигнатура
`completeStoryCodexExtractionText` + `parseStoryCodexExtractionJson` подходит как
готовый "один шаг стадии" (вызов+парсинг), но **без retry-цикла** — retry придётся
обернуть отдельно (как в планировщике, п.2.1), эта функция сама не ретраит.

Также в файле — `matchDirectoryByName`, `normalizeModelRelation` (:243–278) и
`pickExtractionRecord`/`pickExtractionArray` (:150–191, только начало читано) —
хелперы разбора "директории" сущностей проекта для матчинга имён в extraction-выходе;
пригодятся операции `entity.create`, если она резолвит упомянутые по имени связи.

### 7.2 Клиентские промпты ассистентов (переносятся в Ф5/Ф7)

`packages/web/src/features/story/story-character-assistant-drawer-model.ts`:
```ts
export function buildEntityAssistantSessionCreateInput({assistantKind, characterId, profile, project}):
  IpcRequest<'sessions:create'> {
  return {
    projectId: project.id,
    title: `${copy.title}: ${getAssistantSessionEntityLabel(profile)}`,
    settings: {
      createdBy: getAssistantCreatedBy(assistantKind),
      prompts: { systemPrompt: buildEntityAssistantPrompt(assistantKind, project, profile) },
      settingsVersion: 1,
      ...createAssistantSessionMarker(assistantKind, characterId),
    },
  };
}
```
`buildEntityAssistantPrompt(assistantKind, project, profile, context?)` (:244–259) —
диспетчер по виду сущности (`group`/`location`/`character`) на 3 разных билдера промпта
(`buildGroupAssistantPrompt`/`buildLocationAssistantPrompt`/`buildCharacterAssistantPrompt`
— тела НЕ читаны в этом заходе, только точка входа). Рядом — семейство парсеров
tool-calls (:261–307): `parseEntityContextRequestToolCall` (только `character`),
`parseEntityProfilePatchToolCall` (все 3 вида, разные реализации),
`parseEntityAgentPatchToolCall`/`parseEntityBeliefPatchToolCall` (только `character`).
`formatProfileFieldHints` (:309–316) форматирует список полей профиля в промпт-блок
(общая утилита `formatStoryProfileFieldPromptBlock`).

**Вывод**: блоки контекста, которые собирает клиентский ассистент —
(а) сериализованный профиль сущности (поля+значения+видимость), (б) статичный
"copy"-текст роли ассистента, (в) опциональный `CharacterAssistantExtraContext` (не
изучен подробно — вероятно, то, что в серверном мире уже даёт
`buildStoryCharacterSceneKnowledge`, п.1). При миграции в операцию `entity.patch`
(Ф5, п.2 плана) эти билдеры промпта нужно **перенести на сервер почти как есть** (это
чистые строковые функции без побочных эффектов — судя по сигнатурам, безопасны для
copy-paste), а парсеры tool-calls — заменить на Zod-схемы уже существующего
`copilotEntityPatchPayloadSchema` (`@shared/story-copilot.ts`, Ф4 готова).

---

## 8. Jobs (для долгих операций)

Две связанных, НЕ идентичных абстракции:

### 8.1 `jobs-service.ts` (IPC-уровень, тонкий)
```ts
export type JobsService = {
  create(input: IpcRequest<'jobs:create'>): Promise<IpcResponse<'jobs:create'>>;
  update(input: IpcRequest<'jobs:update'>): Promise<IpcResponse<'jobs:update'>>;
  listActive(): Promise<IpcResponse<'jobs:listActive'>>;
};
```
`createJobsService(repositories, jobQueue?)` — если `jobQueue` не передан, деградирует до
`repositories.jobs.{createJob,updateJob,listActiveJobs}` напрямую (без реальной очереди с
FOR UPDATE SKIP LOCKED). `create` — если `status`/`progress` не в input, просто мапит
только что созданный job; иначе сразу обновляет.

### 8.2 `postgres-job-queue.ts` (полная реализация очереди)
```ts
export type PostgresJobQueue = {
  enqueue(input: EnqueueJobInput): Promise<BackgroundJobRow>;
  claimNext(types: readonly string[]): Promise<BackgroundJobRow | null>;
  updateProgress(jobId, input: UpdateJobProgressInput): Promise<BackgroundJobRow>;
  complete(jobId, result: unknown): Promise<BackgroundJobRow>;
  fail(jobId, error: unknown): Promise<BackgroundJobRow>;
  updateJob(jobId, input: UpdateJobInput): Promise<BackgroundJobRow>;
  getJob(jobId): Promise<BackgroundJobRow | null>;
  listActive(): Promise<BackgroundJobRow[]>;
};
export type EnqueueJobInput = {
  type: string; userStatus: string; scopeType?: BackgroundJobRow['scope_type'];
  projectId?; sessionId?; fileId?; details?; priority?; runAfter?; maxAttempts?;
};
```
`claimNext(types)` (:135–159) — атомарный `FOR UPDATE SKIP LOCKED` по `status='queued' AND
run_after<=now() AND type=ANY(types)`, ORDER BY priority DESC, created_at ASC LIMIT 1 →
переводит в `running`, ставит `locked_by=workerId`. `updateProgress` (:161+) требует, чтобы
job реально принадлежал этому `workerId` в статусе `running` (иначе throw
`ownedRunningErrorMessage`) — защита от гонки нескольких воркеров.

**Вывод для Ф5**: если операция (`entity.create`, `scene.propose`) окажется достаточно
долгой, чтобы не влезать в один SSE-запрос — использовать `PostgresJobQueue.enqueue({type:
'copilot-operation', scopeType:'project', projectId, sessionId: threadSessionId, details:
{operationKind, payload}})`, отдельный воркер зовёт `claimNext(['copilot-operation'])` и
пишет `updateProgress`/`complete`/`fail`. UI "Фоновые задачи" уже существует (по журналу
плана Ф4) — новых UI-компонентов для статуса job не нужно. Открытый вопрос: где именно
регистрируется воркер, обрабатывающий очередь (`claimNext`-луп) — НЕ найден в этом заходе
(см. «Открытые вопросы»).

---

## 9. Рекомендуемый каркас Ф5 (синтез)

### 9.1 Модули

```
packages/server/src/story/
  copilot-dispatcher.ts          — цикл диспетчера (интент → recall | ответить текстом | запустить операцию)
  copilot-dispatcher-prompt.ts    — сборка system/user-промпта диспетчера (срез + история треда)
  copilot-project-snapshot.ts     — buildCopilotProjectSnapshot() — компоновщик п.4 (параметры+сущности+аудит+дайджест)
  copilot-operations/
    types.ts                      — общий контракт CopilotOperation<TInput,TPayload>
    entity-patch.ts                — операция 1
    entity-create.ts               — операция 2 (композитная: персонаж → связи → перспективы, стадии)
    audit-fill.ts                  — операция 3
    scene-propose.ts               — операция 4
  copilot-trace.ts                 — recordCopilotTraceGraph (по образцу story-runtime-narrator-trace.ts)

packages/server/src/services/
  copilot-service.ts (РАСШИРИТЬ)  — добавить sendTurn(input, emit) поверх copilot-dispatcher.ts
```

### 9.2 Сигнатура операции (единый контракт)

По образцу `runStoryScenePlanner`/`runStoryNpcAgent` (п.2), НЕ по образцу character-setup
(там нет retry/схемы) — операции ближе к боевым стадиям хода, чем к ассистенту:

```ts
export type CopilotOperationStageResult<TPayload> = {
  readonly payload: TPayload;             // готовый typed payload для copilot_proposals
  readonly proposalKind: CopilotProposalKind;
  readonly trace: StoryStageTrace;        // для messageTraces-графа
};

export type CopilotOperationInput = {
  readonly call: StoryStageCall;          // резолвлено резолвером Ф1 по copilot-executor
  readonly projectSnapshot: CopilotProjectSnapshot;   // срез п.4
  readonly recall: CopilotRecallTool;      // тонкая обёртка над storyCanonSemanticRetriever+memory-select (п.3)
  readonly instruction: string;            // что решил сделать диспетчер (аргументы вызова операции)
  readonly signal?: AbortSignal;
};

export async function runEntityPatchOperation(
  input: CopilotOperationInput,
): Promise<CopilotOperationStageResult<CopilotEntityPatchPayload>> {
  // 1..N узких LLM-стадий (одна операция = один аспект — П4 плана), каждая:
  //   - строит messages
  //   - retry×3 (как runStoryScenePlanner) с sanitize→extractStoryJsonObject→zodSafeParse
  //   - на провале ВСЕХ попыток — throw (fail-loud, НЕ salvage как NPC-агент, см. п.2.1)
  // 2. Собирает copilotEntityPatchPayloadSchema.parse(...) как финальный шаг — валидация
  //    payload'а ПЕРЕД тем, как отдать его наверх (та же схема, что уже проверяет
  //    copilot-service.ts createProposal).
}
```

### 9.3 Поток `sendTurn`

```
copilot:sendTurn(threadSessionId, userMessage) → emit прогресс-события → IpcResponse
  1. appendMessage(role:'user', content=userMessage)                      [п.6.2]
  2. createStreamingAssistantMessage(...) → assistantMessageId            [п.6.2]
  3. createMessageTraceRecorder({assistantMessageId, runId})              [п.2.2/6.1]
  4. emit({type:'dispatcher-thinking'})
  5. buildCopilotProjectSnapshot(projectId)                               [п.4, новое]
  6. resolveStoryStageCall(..., chatKey: STORY_COPILOT_DISPATCHER_CHAT_KEY) [Ф1 готово]
  7. runCopilotDispatcher({call, snapshot, threadHistory, recallTool, userMessage})
       → либо {kind:'reply', text}                    (диспетчер отвечает текстом)
       → либо {kind:'operation', operation, args}      (диспетчер решил вызвать операцию)
  8. если 'operation':
       emit({type:'operation-started', operation})
       resolveStoryStageCall(..., chatKey: STORY_COPILOT_EXECUTOR_CHAT_KEY)
       result = await runXxxOperation({call, snapshot, recallTool, instruction: args})  [п.9.2]
       proposalRow = repositories.copilotProposals.create({...result.payload, provenance:{source:'thread', operation}})
       emit({type:'operation-completed', proposalId})
       assistantReplyText = "строю предложение: <краткое summary>"        (карточка рендерится клиентом по proposalId)
     если 'reply':
       assistantReplyText = result.text
  9. finalizeAssistantMessage(assistantMessageId, assistantReplyText, metadata:{proposalId?})
  10. recordCopilotTraceGraph(recorder, {dispatcherTrace, operationTrace?})  [новое, по образцу п.2.2/6.1]
  11. persistStoryTraceSafely(repositories, recorder)                     [готово]
  12. emit result envelope (авто, через event:'result' — адаптер сам финализирует, см. п.5)
```

### 9.4 Где живут промпты

Промпт диспетчера и промпты операций — **на сервере**, рядом с кодом стадии (как
`buildStoryPlannerMessages` лежит в `story-v2-planner.ts` рядом с `runStoryScenePlanner`,
НЕ в отдельном "prompts"-файле) — так проще держать промпт и Zod-схему выхода в
поле зрения одновременно. Единственное исключение — если промпт операции реально большой
(`entity.create` композитная, несколько стадий) — тогда отдельный `*-prompt.ts` рядом с
`*-operation.ts`, по аналогии с `story-project-hub-readiness-audit-prompts.ts` +
`-actions.ts` (существующая клиентская пара, которая тоже мигрирует в Ф5/audit.deep).

### 9.5 Как тестировать с мок-LLM

Паттерн уже виден в существующих тестах (`tests/main/story/story-v2-planner.test.ts` —
судя по gitStatus, изменяется в этой же ветке параллельно; не читан в этом заходе, но
структура очевидна из сигнатуры `runStoryScenePlanner`): `adapter.completeChat` —
единственная точка выхода к LLM, мокается как `{completeChat: async () => ({content:
'...json...'})}` без реального провайдера. Для операций Ф5:
- **Валидный JSON первой попытки** → happy path, payload проходит Zod, proposal создаётся.
- **Мусор все 3 попытки** → throw, sendTurn эмиттит `operation-failed`, assistantReplyText
  = текст ошибки (НЕ создавать proposal с частичными данными).
- **Мусор попытка 1, валидный попытка 2** → трасса содержит retry-hint во втором вызове
  messages (проверить, что `STORY_..._RETRY_HINT`-аналог реально добавлен, а не заменил
  промпт).
- **Диспетчер выбирает несуществующую операцию** → fail-loud с понятной ошибкой
  ("неизвестная операция X"), не молчаливый no-op.
- **Snapshot фикстуры**: `buildCopilotProjectSnapshot` должна тестироваться отдельно как
  чистая композиция (мокать repositories, не реальную БД) — по образцу
  `story-readiness-checklist.test.ts` (не читан, но по аналогии с чистой функцией
  `buildStoryReadinessChecklist`, которая тестируется на литеральных фикстурах без БД).

---

## Открытые вопросы

1. **Кто обрабатывает `PostgresJobQueue.claimNext`-луп** (воркер-процесс/интервал)? Не
   найден в этом заходе — если для долгих операций Ф5 (`entity.create` композитная,
   `scene.propose`) решат использовать очередь, а не синхронный SSE-проход, нужно сначала
   найти или спроектировать этот воркер-цикл.
2. **`CharacterAssistantExtraContext`** (параметр `buildEntityAssistantPrompt`,
   `story-character-assistant-drawer-model.ts:248`) — тип и его наполнение не изучены
   подробно (не открывал определение типа/вызывающий код, который его строит). Неясно,
   пересекается ли он с `StoryCharacterSceneKnowledge` (п.1) один-в-один или несёт что-то
   ещё специфичное для drawer-режима.
3. **`buildClosedThreadSummary` (Ф4, `copilot-service.ts`)** — файл читан только на первые
   ~250 строк (createThread/listThreads/closeThread/createProposal/…/applyEntityPatchProposal
   начало); сама функция сборки детерминированной сводки и `applyEntityCreateProposal`
   (упомянута в описании плана Ф4 как "валидирует связи до записей") не дочитаны до конца
   файла — для дайджеста тредов (п.4, источник 4) стоит перечитать целиком перед
   реализацией агрегатора.
4. **`buildGroupAssistantPrompt`/`buildLocationAssistantPrompt`/
   `buildCharacterAssistantPrompt`** (клиентские билдеры промптов, вызываемые из
   `buildEntityAssistantPrompt`) — тела функций НЕ читаны, только точка диспетчеризации
   (:244–259). Перед переносом в операцию `entity.patch` (Ф7 по журналу, но Ф5 готовит
   почву) нужно прочитать их полностью — какие блоки контекста (профиль, история сцены,
   память) они реально включают, есть ли скрытые побочные эффекты/импорты клиентских
   утилит, которые не перенесутся на сервер тривиально.
5. **Тесты `story-v2-planner.test.ts`/`story-v2-perception-log.test.ts`/`story-state.ts`**
   в gitStatus помечены как изменённые (uncommitted) на момент разведки — не читаны в
   этом заходе (задача была не трогать код и не разбираться в незакоммиченном дифе).
   Если в них уже есть свежий паттерн тестирования retry/fail-loud стадий — стоит свериться
   перед написанием тестов операций Ф5, чтобы не разойтись со свежей конвенцией.
6. **Форма прогресс-событий `emit(...)` для `copilot:sendTurn`** — не имеет прямого
   образца в кодовой базе (`chatRuntime:sendMessage` эмиттит текстовые дельты стрима
   прозы, не абстрактные шаги "диспетчер думает / операция началась"). Придётся
   спроектировать с нуля — возможно, стоит посмотреть, как фронт (`packages/web`)
   планирует рендерить прогресс в панели соавтора (Ф6), прежде чем фиксировать форму
   событий в Ф5, чтобы не пришлось потом их менять.
7. **Где именно резолвится `copilot-dispatcher`/`copilot-executor` chat_keys в проектных
   настройках UI** (Ф1 упоминает "вкладка Модель — таблица ролей") — не проверялось,
   попадают ли уже эти два ключа в UI таблицы ролей или только зарегистрированы в shared
   реестре без UI-строки; для Ф5 это не блокер (резолвер работает и без строки — fallback
   на модель проекта), но стоит проверить перед демонстрацией живого прогона.

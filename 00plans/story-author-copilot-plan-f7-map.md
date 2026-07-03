# Карта кода для Ф7 (миграция ассистентов и снос) — разведка

> **Статус:** разведка, код НЕ менялся. **Дата:** 2026-07-03. **Ветка:** `v2`.
> Контекст: план `00plans/story-author-copilot-plan.md` (Ф7). Ф5 (диспетчер+операции) и Ф6
> (панель) выполнены: операции живут в `packages/server/src/story/copilot-operations/`
> (контракт `types.ts`: `CopilotOperationContext/Result`, retry-хелпер
> `completeCopilotStageJson`), панель — `packages/web/src/features/story/copilot/`.
> Гейт-цифра сноса: **331 упоминание «AssistantDrawer» в packages/web** → после Ф7 ≈ 0.

## 0. Предлагаемая разбивка на подфазы (по паритету, П1)

- **Ф7a — черновик**: операции `draft.patch` + `draft.extract` (мульти-proposal!) +
  `beliefs.extract`; снос draft-ассистента и диалога belief-extraction. Черновик — главный
  путь будущего Ф8-онбординга, поэтому первым.
- **Ф7b — сущности + параметры**: паритет entity-ассистентов (character/group/location)
  УЖЕ есть (entity.patch Ф5 покрывает профиль+агент; belief-патчи одиночные — через
  beliefs.extract или инструкцию диспетчеру) → переключение точек входа на панель
  (scope-тред) и снос трёх drawer'ов; новая мелкая операция `parameters.patch`
  (канал `projects:updateStoryParameters` есть) → снос parameters-drawer.
- **Ф7c — мини-формы**: scene-setup / scene-actor / profile-field / library. Паритет
  требует новых kind'ов proposal (`scene.patch`, `profile-field.create`,
  `attribute-template.create`) с тривиальными аппликаторами (каналы существуют) и
  промптами, мигрированными с клиента. Либо — осознанное решение с пользователем
  о судьбе этих трёх ассистентов (они слабо-сессионные, почти локальные формы).

## 1. Draft-ассистент → draft.patch / draft.extract

- `packages/web/src/features/story/story-draft-assistant-runtime.ts:28–68` —
  `ensureDraftAssistantSession` (session c маркером `storyDraftAssistant`), промпты
  `buildDraftDiscussionPrompt` / `buildDraftRouterPrompt` / `buildDraftCreativePatchPrompt`
  / `buildDraftFormatterPrompt`; `:70–97` — `resolveDraftAssistantRoute` (явный паттерн →
  LLM-роутер 'discuss'|'patch') — мини-прообраз диспетчера, при миграции НЕ нужен
  (диспетчер Ф5 уже решает intent; draft.patch зовётся операцией по instruction).
- `story-draft-assistant-tools.ts:1–44` — `parseDraftPatchToolCall` → `{revisedMarkdown,
  summary}`. **Патч = ПОЛНЫЙ revisedMarkdown, НЕ диффы/хунки** (формулировка плана
  «hunk-правки» на практике = полная замена markdown; formatter-промпт прямо требует
  полный документ).
- Применение: `StoryDraftScreen.tsx:107` → `projects:updateStoryDraft({projectId,
  markdown})`.
- **Операция draft.patch**: payload `{revisedMarkdown, summary}` (kind 'draft.patch'),
  вход — текущий draftMarkdown (project.settings.story.draftMarkdown; в снапшот Ф5 он
  сознательно НЕ тянулся — операция читает сама из project) + instruction; аппликатор =
  серверный эквивалент updateStoryDraft (projectsService). Карточка в панели: summary +
  счётчик слов до/после; полный дифф — Ф6-карточка умеет только строки, для markdown
  достаточно summary.
- **Операция draft.extract**: переиспользовать серверные экстракторы
  `story-scene-codex-extraction.ts:16–100` (`StorySceneCodexExtractorInput`,
  `projectStoryCodexDirectory`, `formatStoryCodexDirectoryForPrompt`) с draftMarkdown
  вместо sceneSummary. Выход — НЕСКОЛЬКО предложений entity.create (по сущности на
  proposal). **ТРЕБУЕТ расширения контракта**: `CopilotOperationResult` сейчас несёт ОДИН
  payload; вариант — `CopilotOperationResult.additionalProposals?: {kind, payload,
  summaryText}[]` + sendTurn создаёт все (metadata.proposalIds массивом уже поддержан,
  completed.proposalIds кап 10 в схеме — проверить/поднять кап). Панель Ф6 отрисует
  карточки по одной — «Принять всё (N)» из скетча панели станет уместен именно тут.

## 2. beliefs.extract

- Клиент: `story-draft-belief-extraction.ts:1–100` — `DRAFT_BELIEF_EXTRACTION_TOOL_NAME=
  'draft.extract_beliefs'`, `buildDraftBeliefExtractionPrompt` (roster персонажей),
  `parseDraftBeliefCandidates` → `DraftBeliefCandidate {holderEntityId, targetEntityId,
  aboutAttribute, belief, confidence, verdictVsActuality}`. UI —
  `StoryDraftBeliefExtractionDialog.tsx` (диалог, НЕ drawer), применение opt-in через
  канал `storyCodex:authorCharacterBelief`.
- Сервер-образец: `story-subjective-proposal-extractor.ts:1–100` (v2-парсер субъективных
  предложений с валидацией по known entities/attributes).
- **Операция beliefs.extract**: новый kind proposal `belief.author` {holderEntityId,
  targetEntityId, aboutAttribute?, belief, confidence} — по кандидату на proposal
  (мульти-proposal, как draft.extract); аппликатор — серверный вызов той же механики,
  что канал `storyCodex:authorCharacterBelief` (найти сервис-метод). Резолв
  holder/target по директории снапшота (resolveCopilotEntityRef).

## 3. Инвентаризация drawer-ассистентов (9 + 1 вспомогательный)

| # | Drawer | Вид | Применение | Паритет |
|---|--------|-----|-----------|---------|
| 1 | StoryDraftAssistantDrawer | draft | projects:updateStoryDraft | Ф7a: draft.patch/extract |
| 2 | StoryCharacterAssistantDrawer | character | form-apply + authorCharacterBelief | Ф5 entity.patch (+beliefs Ф7a) |
| 3 | — тот же drawer | group | form-apply | Ф5 entity.patch |
| 4 | — тот же drawer | location | form-apply | Ф5 entity.patch |
| 5 | StorySceneAssistantDrawer | scene (sceneSetup) | form-apply → storyScenes:updateScene | Ф7c: scene.patch |
| 6 | StoryParametersAssistantDrawer | parameters | projects:updateStoryParameters | Ф7b: parameters.patch |
| 7 | StoryProfileFieldAssistantDrawer | profile-field | form-apply → updateProfileFields | Ф7c |
| 8 | StoryAttributeLibraryAssistantDrawer | library-template (без session!) | form-apply → updateAttributeLibrary | Ф7c |
| 9 | StoryCharacterSceneSetupDrawer | scene-actor | form-apply → sceneSetup.actors[] | Ф7c |
| + | StoryAssistantModelSettingsDialog | общий диалог модели | — | остаётся (используется панелью?проверить) |

- Character/group/location — ОДИН компонент `StoryCharacterAssistantDrawer.tsx` +
  `story-character-assistant-drawer-model.ts` + тройка tools-файлов
  (`story-character-assistant-tools.ts`, `story-group-…`, `story-location-…`).
- Parameters: `story-parameters-assistant-tools.ts` —
  `parseStoryParametersPatchToolCall` → `{patch: {genres[], toneTags[], pace, perspective,
  detailLevel, agencyMode, rating, genreDynamics}}`; применение
  `projects:updateStoryParameters({projectId, patch})`. Операция parameters.patch: payload
  = этот patch (Zod уже есть в shared story-settings? проверить), аппликатор — сервис
  projects.
- Scene-actor (StoryCharacterSceneSetupDrawer) — «подготовка актёра»: НЕ путать с
  character-setup-knowledge (серверный recall). Патчит sceneSetup.actors[] локально.

## 4. Сессии ассистентов vs треды

Маркеры в settings_json: storyCharacterAssistant/storyGroupAssistant/…/storyDraftAssistant
и т.п. (см. `createAssistantSessionMarker`, drawer-model:184–215). После сноса старые
сессии ОСТАЮТСЯ в БД (миграция не нужна), новые не создаются. Треды соавтора — отдельный
kind 'copilot-thread' (Ф4), не пересекаются.

## 5. Списки на снос (Ф7a → Ф7c, по мере паритета)

Web story: StoryDraftAssistantDrawer.tsx(+css+ui) / StoryDraftAssistantQuickActions.tsx /
story-draft-assistant-{runtime,tools,drawer-model,quick-actions-model}.ts /
story-draft-belief-extraction.ts / StoryDraftBeliefExtractionDialog.tsx /
StoryCharacterAssistantDrawer.tsx / story-character-assistant-{drawer-model,drawer-ui,
tools}.ts / story-{group,location}-assistant-tools.ts / StoryParametersAssistantDrawer.tsx
/ story-parameters-assistant-{drawer-model,drawer-ui,tools}.ts /
StorySceneAssistantDrawer.tsx / story-scene-assistant-{drawer-model,drawer-ui,prompt,
tools}.ts / StoryProfileFieldAssistantDrawer.tsx / story-profile-field-assistant-tools.ts
/ StoryCharacterSceneSetupDrawer.tsx / story-character-scene-setup-*.ts; library:
StoryAttributeLibraryAssistantDrawer.tsx. Тесты: tests/app/story-*assistant*.
`story-assistant-model-settings.ts` — проверить переиспользование до сноса.

## 6. Открытые вопросы к реализации

1. **Мульти-proposal контракт** (draft.extract, beliefs.extract): расширение
   CopilotOperationResult + sendTurn-цикл создания + кап proposalIds в
   copilotStreamEventSchema/output (сейчас max 10) — поднять или батчить.
2. **Судьба Ф7c-ассистентов** (scene-setup/actor/profile-field/library): строить три
   мелких kind'а или согласовать с пользователем упрощение (например, оставить формы без
   LLM-помощника). П1 требует паритета до сноса — без решения не сносить.
3. **StoryAssistantModelSettingsDialog** — общий диалог настроек модели: используется ли
   он вне drawer'ов (панель соавтора настраивается через projectAiChats copilot-ключи в
   диалоге стадий Ф1) — если только drawer'ы, сносится в Ф7c.
4. **draft.patch payload-размер**: revisedMarkdown до 32k токенов в клиентском промпте —
   payload_json в copilot_proposals стерпит, но проверить капы Zod (5000 в text-полях
   Ф4-схем НЕ подходят — нужен свой кап ~200k символов).
5. **Points of entry после сноса**: кнопки «Соавтор» на экранах черновика/персонажа/
   параметров → controller.open (образец Ф6-вики) со scope и префиллом.

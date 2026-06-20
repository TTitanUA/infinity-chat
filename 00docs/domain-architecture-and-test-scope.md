# Domain Architecture And Test Scope

Дата: 2026-06-06

Статус: архитектурное правило перед продолжением `AI Interactive Story`.

`infinity-chat` больше нельзя рассматривать как одно приложение с общей кучей backend services и frontend
screens. Внутри репозитория живут как минимум три продуктовых приложения:

- `Chat` - обычный чат, memory, files, providers;
- `Story` - интерактивная история, scenes, codex, agentic runtime, subjective psyche;
- `Roleplay` - будущий отдельный режим, который может переиспользовать часть инфраструктуры, но не должен
  раствориться в Story или Chat.

> **Раскладка путей (v2 monorepo).** Этот документ написан в терминах долегаси-раскладки `src/...`. После
> миграции на npm-workspaces monorepo физические пути сместились, но логические границы и алиасы импортов
> сохранены. Маппинг: `src/main/*` → `packages/server/src/*` (`@main`), `src/features/*` →
> `packages/web/src/features/*` (`@features`), `src/app/*` → `packages/web/src/app/*` (`@app`),
> `src/shared/*` → `packages/shared/src/*` (`@shared`). Везде ниже читай `src/...` как соответствующий
> `packages/*/src/...`; правила границ остаются в силе без изменений. Backend больше не за IPC, а за
> HTTP/SSE-адаптером Fastify (`POST /rpc/:channel`), но «service facade → domain use case →
> repositories/adapters» — то же самое.

## 1. Backend Boundary

`src/main/services` должен быть application/API слоем, а не местом, где лежит вся доменная логика.

Правило:

```text
IPC/service facade -> domain use case -> repositories/adapters
```

Для Story это значит:

- `src/main/services/story-*.ts` принимает DTO, валидирует внешние request boundaries и оркестрирует
  транзакции;
- `src/main/story/*` владеет Story domain logic: context assembly, runtime pipeline, proposals, codex,
  scene completion, subjective state, image-poise, story-state compatibility;
- новые Story use cases добавляются в `src/main/story`, а не раздувают `story-runtime-service.ts`;
- cross-app infrastructure остается в `src/main/chat`, `src/main/db`, `src/main/files`, `src/main/memory`,
  `src/main/providers`, `src/main/rag`, `src/main/jobs`;
- shared IPC/schema contracts остаются в `src/shared`, но не должны становиться свалкой application logic.

Целевой сервисный файл должен быть тонким: parse input, call domain use case, map output.

## 2. Frontend Boundary

`src/features/story` является Story-app frontend domain, но его тоже нужно дробить по product slices.

Целевые slices:

- `src/features/story/session` - playable scene screen, transcript, choices, debug, review inbox entry;
- `src/features/story/preparation` - scene preparation;
- `src/features/story/hub` - Story project hub and maps;
- `src/features/story/codex` - entities, relations, events and drawers;
- `src/features/story/assistants` - Story-specific AI assistant drawers/tools;
- `src/features/story/shared` - Story-only UI helpers and model utilities.

App-wide primitives остаются в `src/shared/ui`. Story-only components should not be promoted to
`src/shared` until Chat/Roleplay also need them.

## 3. Test Lanes

Full `npm test` remains the release/cross-app regression gate, but day-to-day Story work should use a
domain lane first:

```text
npm run test:story
```

Story lane includes:

- `tests/main/story`;
- `tests/main/services/story-*.test.ts`;
- `tests/app/story-*.test.ts(x)`;
- `tests/shared/story-*.test.ts`;
- Story e2e smoke separately through `npm run test:story:e2e`.

`npm run test:story` is serialized by default because split runtime-service tests share DB-heavy fixture
setup and currently time out under file-level parallelism. Runtime-only Story tests use the same safe default:

```text
npm run test:story
npm run test:story:runtime
```

The Story lane uses an explicit 10s per-test timeout for DB-heavy runtime scenarios; the default 5s timeout is
too tight for full-suite rollback/regenerate tests on a loaded local process.

Use `npm run test:story:parallel` only as a local experiment after fixture work, or use the lighter app/shared
lanes when the change is frontend/shared-only:

```text
npm run test:story:ui
npm run test:story:shared
```

`vitest related --run <files>` is allowed as an extra local narrowing tool, but it is not the primary Story
gate yet. It can over-select backend service tests and currently exposes fixture timeout sensitivity under
parallel execution.

## 4. File Size Rules For AI Development

Large files are a direct productivity cost for AI-assisted development. They burn context, hide ownership
and make safe edits harder.

Thresholds:

|     Lines | Status     | Rule                                                                                |
| --------: | ---------- | ----------------------------------------------------------------------------------- |
|   `< 600` | ok         | Preferred size for active domain files.                                             |
|  `>= 600` | warning    | Touch only with a narrow local plan.                                                |
| `>= 1200` | split-plan | New work should extract a focused module first or include a split task.             |
| `>= 2000` | critical   | Do not add meaningful behavior unless the stage is explicitly a decomposition step. |

Audit commands:

```text
npm run audit:files
npm run audit:story-files
```

## 5. Current Story Hotspots

Current audit status (2026-06-09): `npm run audit:story-files` reports only `ok` rows; there are no
Story code, test, or plan files in the warning, split-plan, or critical ranges. The historical rough/rework
plan detail now lives in companion files linked from the short index plans.

Initial audit candidates:

| File                                                                   | Approx lines | Next action                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------- | -----------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/shared/story-parameters-settings.ts`                              |          250 | Ok; compatibility entrypoint for Story parameter schemas, default genre dynamics, legacy coercion, normalization and NSFW genre detection. Re-exports vocabulary contracts.                                                                                                                                                                                                |
| `src/shared/story-parameters-vocabulary.ts`                            |          570 | Ok; owns Story parameter vocabulary values, value types, vocabulary metadata and NSFW genre list.                                                                                                                                                                                                                                                                          |
| `src/shared/story-settings.ts`                                         |          132 | Ok; compatibility entrypoint for scene and parameter contracts plus project setup, mechanics and canvas layout schemas.                                                                                                                                                                                                                                                    |
| `src/features/story/StoryParametersScreen.tsx`                         |          322 | Ok; pure option/display model and window-free screen presentation moved out, keep future edits focused on loading, React state/effects, assistant overlay wiring, proposal transitions and IPC-backed save orchestration.                                                                                                                                                  |
| `src/features/story/StoryParametersAssistantDrawer.tsx`                |          430 | Ok; pure session/prompt/message/settings helpers and drawer presentation moved out, keep future edits focused on React state, settings dialog lifecycle, stream handling and window-backed orchestration.                                                                                                                                                                  |
| `src/features/story/StoryCodexDrawer.tsx`                              |          583 | Ok; pure model helpers and draft dialog presentation moved out, keep future edits focused on React query/mutation binding, list rendering and draft state wiring.                                                                                                                                                                                                          |
| `src/features/story/StoryProjectHub.tsx`                               |          580 | Ok; hub model/prompt/parser/UI/config/runner/persistence/action/map-state/assistant/relation-delete/manual-create/template/screen-action/content/flow-renderer/canvas/canvas-interaction/overlay/binding/handler/dialog-handler-binding/navigation/derived-state/relation-handler/layer-handler-set slices extracted, keep remaining edits focused on state/orchestration. |
| `src/features/story/story-project-hub-screen-action-handlers.ts`       |          223 | Ok; owns window-free Story Hub template, relation delete, manual create and readiness audit callback binding around existing action modules.                                                                                                                                                                                                                               |
| `src/features/story/story-project-hub-canvas-interactions.ts`          |          199 | Ok; owns window-free Story Hub canvas focus, node/layer selection and node-change persistence handler factories.                                                                                                                                                                                                                                                           |
| `src/features/story/story-project-hub-derived-state.ts`                |          117 | Ok; owns window-free Story Hub setup fallback, map/layer/relation/selection/delete-target and initial-layout derived state.                                                                                                                                                                                                                                                |
| `src/features/story/story-project-hub-relation-extraction-handlers.ts` |          241 | Ok; owns window-free relation extraction create-from-draft, continue and create-selected handler construction.                                                                                                                                                                                                                                                             |
| `src/features/story/story-project-hub-layer-extraction-handler-set.ts` |          153 | Ok; owns window-free non-relation layer extraction handler-set construction, stable layer copy and source entity policy.                                                                                                                                                                                                                                                   |
| `src/features/story/StoryProjectHub.module.css`                        |            5 | Ok; wrapper-only CSS for the Story Hub container. Canvas shell and React Flow renderer styles live beside their owner modules.                                                                                                                                                                                                                                             |
| `src/features/story/story-project-hub-canvas.module.css`               |          358 | Ok; owns Story Hub canvas shell CSS: layer rail, header/meta controls, React Flow shell, edge label buttons and canvas hint.                                                                                                                                                                                                                                               |
| `src/features/story/story-project-hub-flow-renderers.module.css`       |          308 | Ok; owns Story Hub React Flow renderer CSS: group frames, node cards, handles and edge tone classes.                                                                                                                                                                                                                                                                       |
| `src/features/story/StorySceneScreen.tsx`                              |          597 | Ok; pure model, window-free header/widgets/content and injected action helpers moved out, keep future edits focused on screen state, assistant overlay wiring, proposal transitions and IPC-backed save/start/delete orchestration.                                                                                                                                        |
| `src/features/story/StorySceneAssistantDrawer.tsx`                     |          513 | Ok; pure scene assistant model helpers and drawer presentation moved out, keep future edits focused on React state, settings dialog lifecycle, persistence, stream handling and window-backed orchestration.                                                                                                                                                               |
| `src/features/story/StoryDraftAssistantDrawer.tsx`                     |          598 | Ok; pure prompt/runtime/message model, quick-action UI, message-list presentation, runtime orchestration and settings patch derivation moved out, keep future edits focused on UI state, stream handling and event handlers.                                                                                                                                               |
| `src/features/story/StoryCharacterAssistantDrawer.tsx`                 |          548 | Ok; pure assistant kind/session/prompt/message model and drawer presentation moved out, keep future edits focused on settings dialog lifecycle, provider/model loading, stream handling and window-backed orchestration.                                                                                                                                                   |
| `src/features/story/StoryCharacterScreen.tsx`                          |          564 | Ok; pure model, presentational UI and loaded screen content moved out, keep future edits focused on loading, React state, assistant overlay wiring, IPC-backed actions, proposal application and relation derivation.                                                                                                                                                      |
| `src/features/story/StoryRelationScreen.tsx`                           |          327 | Ok; pure relation model helpers and loaded content/dialog UI moved out, keep future edits focused on loading, React state, validation, IPC-backed save/delete/archive actions and status wiring.                                                                                                                                                                           |
| `src/features/story/StoryLocationScreen.tsx`                           |          497 | Ok; pure profile/proposal/attributes model and presentational UI moved out, keep future edits focused on screen state, assistant overlay wiring, proposal application and IPC-backed actions.                                                                                                                                                                              |
| `src/main/story/story-profile-field-seeds.ts`                          |           21 | Ok; compatibility barrel for kind-specific profile field seed modules.                                                                                                                                                                                                                                                                                                     |
| `src/features/story/StoryGroupScreen.tsx`                              |          462 | Ok; pure profile/proposal/attributes model and presentational UI moved out, keep future edits focused on screen state, assistant overlay wiring, proposal application and IPC-backed actions.                                                                                                                                                                              |
| `src/features/story/StoryStorylineScreen.tsx`                          |          555 | Ok; pure profile/attribute model moved out, keep future edits focused on screen state and JSX.                                                                                                                                                                                                                                                                             |
| `src/features/story/StoryProfileFieldsScreen.tsx`                      |          564 | Ok; pure kind/options/key/sort/display model moved out, keep future edits focused on loading, React state, IPC-backed create/update actions and JSX.                                                                                                                                                                                                                       |
| `src/features/story/story-character-profile-model.ts`                  |          388 | Ok; owns pure character profile/form/save helpers, active field definitions, assistant profile DTOs, labels, sorting and source-node lookup.                                                                                                                                                                                                                               |
| `src/features/story/story-character-profile-proposal-model.ts`         |          243 | Ok; owns pure character assistant patch proposal creation and proposal application helpers.                                                                                                                                                                                                                                                                                |
| `src/features/story/story-character-profile-primitives.ts`             |           89 | Ok; owns shared character profile field-key, importance and age-token primitives used by profile and proposal model helpers.                                                                                                                                                                                                                                               |
| `src/features/story/story-character-screen-model.ts`                   |          127 | Ok; compatibility barrel for character model exports plus relation rows, entity lookup/upsert, assistant chat key and error fallback helpers.                                                                                                                                                                                                                              |
| `src/features/story/story-project-hub-flow-layout-model.ts`            |          596 | Ok; owns pure React Flow layout types, group layout/min-size, saved canvas restore/serialize, edge-label geometry, persistence signals, type guards and active/selected flow node data updates.                                                                                                                                                                            |
| `src/features/story/story-project-hub-flow-viewport-model.ts`          |           57 | Ok; owns pure Story Hub flow layer focus viewport, group-node size fallback and canvas-number rounding helpers.                                                                                                                                                                                                                                                            |
| `src/features/story/story-project-hub-map-model.ts`                    |          570 | Ok; owns pure Story data to map node/edge model helpers and re-exports flow layout helpers for compatibility.                                                                                                                                                                                                                                                              |
| `src/features/story/story-project-hub-relation-prompts.ts`             |          456 | Ok; owns relation scout/validation/profile prompt builder entrypoints, examples, scout result formatting and existing-relation formatting.                                                                                                                                                                                                                                 |
| `src/features/story/story-project-hub-relation-prompt-rules.ts`        |          397 | Ok; owns relation prompt scout/validation category rules and audit matrices for character, group, location and canon relation passes.                                                                                                                                                                                                                                      |
| `src/features/story/story-relation-prompt-formatters.ts`               |          153 | Ok; owns relation prompt entity directory formatting and compact relation matrix participant rows.                                                                                                                                                                                                                                                                         |
| `src/features/story/story-relation-ai-tools.ts`                        |          562 | Ok; owns relation validate-candidates tool-call parsing, refSlug resolution, scope filtering, dedupe and candidate id creation; keeps prompt formatter compatibility re-exports.                                                                                                                                                                                           |
| `src/main/services/story-codex-service.ts`                             |          545 | Ok; IPC facade for Story Codex entities/profile-fields/events/relations; pure row-to-IPC DTO mapping lives in `src/main/story/story-codex-dtos.ts`.                                                                                                                                                                                                                        |
| `src/main/story/story-codex-dtos.ts`                                   |          130 | Ok; owns Story Codex entity-kind/entity/profile-field/event/relation DTO mapping, timestamp coercion, JSON cloning and the entity `refSlug` invariant.                                                                                                                                                                                                                     |
| `src/main/services/story-scenes-service.ts`                            |          532 | Ok; IPC facade for scene create/update/role/confirm/complete/review/apply orchestration; pure completion-review merge logic lives in `src/main/story`.                                                                                                                                                                                                                     |
| `src/main/story/story-scene-completion-review-merge.ts`                |          105 | Ok; owns pure scene completion review apply-input merging, unknown-id validation and `session-state` to `project-state` memory promotion mapping.                                                                                                                                                                                                                          |
| `tests/main/services/story-runtime-service.*.test.ts`                  |      930 max | Keep new runtime-service tests in workflow files; avoid recreating a monolith.                                                                                                                                                                                                                                                                                             |
| `tests/main/services/story-scenes-service.test.ts`                     |          832 | Warning; repository mocks and row factories moved out, keep future service scenarios workflow-focused.                                                                                                                                                                                                                                                                     |
| `tests/app/story-session-screen.test.tsx`                              |         1187 | Warning; shared session fixtures/render helpers moved out, split further only for focused workflow work.                                                                                                                                                                                                                                                                   |
| `tests/app/story-scene-preparation-screen.test.tsx`                    |         1098 | Warning; shared UI helpers moved out, split further only for focused form or actor/controller workflow work.                                                                                                                                                                                                                                                               |
| `src/features/story/StorySessionScreen.tsx`                            |          598 | Ok; header, view/dialog composition, role, debug, review inbox, transcript, composer and error helper slices extracted; keep future edits focused on React Query, stream/cache updates, mutations and window-backed orchestration.                                                                                                                                         |

Completed frontend split: pure Story Hub map/canvas model logic now lives in
`src/features/story/story-project-hub-map-model.ts`; `StoryProjectHub.tsx` keeps canvas state, IPC
orchestration and assistant/extraction flows.

Completed frontend split: Story Hub React Flow layout model now lives in
`src/features/story/story-project-hub-flow-layout-model.ts`. It owns `StoryFlow*` types, canvas size,
group layout/min-size logic, saved canvas restore/serialize helpers, edge-label geometry, layout persistence
signals and active/selected flow node data updates. Layer focus viewport calculation, group-node size fallback
and canvas-number rounding now live in `src/features/story/story-project-hub-flow-viewport-model.ts`, with
`story-project-hub-flow-layout-model.ts` re-exporting the public viewport helper for compatibility.
`story-project-hub-map-model.ts` now focuses on Story data to map nodes/edges, text helpers, default
labels/titles and compatibility re-exports.

Completed frontend split: Story Hub relation tool ids, scout pass config, preconditions, allowed-scope text,
runner prompt and tool-run truncation now live in `src/features/story/story-project-hub-relation-tools.ts`;
large relation prompt builders and extraction orchestration still live in `StoryProjectHub.tsx`.

Completed frontend split: Story Hub relation scout/validation/profile prompt builders, existing-relation
prompt formatting and the relation normalization tool name now live in
`src/features/story/story-project-hub-relation-prompts.ts`; relation prompt category rules and audit matrices
now live in `src/features/story/story-project-hub-relation-prompt-rules.ts`; relation extraction orchestration
and UI still live in `StoryProjectHub.tsx`.

Completed frontend split: Story Hub relation prompt scout/validation category rules and audit matrix
formatting now live in `src/features/story/story-project-hub-relation-prompt-rules.ts` with focused coverage in
`tests/app/story-project-hub-relation-prompt-rules.test.ts`; `story-project-hub-relation-prompts.ts` is now
456 lines and keeps public prompt builder entrypoints, examples, scout result formatting and existing-relation
formatting.

Completed frontend split: Story Hub non-relation layer prompt builders now live in layer-specific
`story-project-hub-*-prompts.ts` modules behind `story-project-hub-layer-prompts.ts`, and non-relation layer
candidate/profile response parsers now live behind `story-project-hub-layer-parsers.ts`.

Completed frontend split: Story Hub relation profile normalization parsing now lives in
`src/features/story/story-project-hub-relation-profile-parser.ts`; relation candidate parsing/resolution remains
in `story-relation-ai-tools.ts`.

Completed frontend split: Story relation prompt entity directory formatting and compact relation matrix
participant rows now live in `src/features/story/story-relation-prompt-formatters.ts`;
`story-relation-ai-tools.ts` keeps compatibility re-exports and now focuses on `relations.validate_candidates`
parsing, refSlug resolution, relation-tool scope filtering, dedupe and candidate ids.

Completed frontend split: Story Hub readiness audit system/user prompt construction and audit snapshot
formatting now live in `src/features/story/story-project-hub-readiness-audit-prompts.ts`; readiness run
orchestration now lives in `src/features/story/story-project-hub-readiness-audit-actions.ts`; the Hub still
owns the run button binding, current map relation source, React setters and result modal.

Completed frontend split: Story Hub readiness audit action orchestration now lives in
`src/features/story/story-project-hub-readiness-audit-actions.ts`. It owns the busy guard, assistant
settings/session/entity loading, audit session lookup/creation, session prompt update, low-precision runtime
application, stateless tool message send, done/error state transitions and busy reset. The module receives all
IPC/window work as injected functions and stays window-free.

Completed frontend split: Story Hub shared assistant action helpers now live in
`src/features/story/story-project-hub-assistant-actions.ts`. It owns stateless tool-message sending, assistant
session prompt updates, story layer assistant session lookup/creation and the low-precision/creative runtime
presets used by hub extraction flows. The Hub binds these helpers once through injected `window.infinity`
dependencies and keeps only the handler-level wiring.

Completed frontend split: Story Hub relation deletion action helpers now live in
`src/features/story/story-project-hub-relation-delete-actions.ts`. It owns delete request/cancel state resets,
archive confirm orchestration, map-state relation removal, success action status and error-message fallback.
The Hub still owns the dialog render state, relation target derivation and injected `storyCodex.archiveRelation`
binding.

Completed frontend split: Story Hub static content now lives in
`src/features/story/story-project-hub-content.ts`. It owns the slice-of-life template copy and the Story Hub
layer rail metadata/icons; the Hub imports this content for rendering and no longer carries template/layer
copy inline. This moved `StoryProjectHub.tsx` below the critical 2000-line threshold.

Completed test split: pure Story scene preparation model tests now live in
`tests/app/story-scene-preparation-model.test.ts`; `tests/app/story-scene-preparation-screen.test.tsx` keeps
assistant-tool and UI workflow coverage and is now below the critical 2000-line threshold.

Completed test split: Story scene assistant prompt/tool/proposal tests now live in
`tests/app/story-scene-preparation-assistant-tools.test.ts`; `tests/app/story-scene-preparation-screen.test.tsx`
keeps React UI workflow coverage and is down to the split-plan range.

Completed test split: shared Story scene preparation UI fixtures, bridge mock, render helpers and async helpers
now live in `tests/app/story-scene-preparation-test-utils.tsx`; `tests/app/story-scene-preparation-screen.test.tsx`
is now in the warning range and ready for focused workflow-only splits when needed.

Completed test split: shared Story session screen data fixtures, subjective proposal fixtures, trace/context
fixtures and `renderStory` now live in `tests/app/story-session-screen-test-utils.tsx`;
`tests/app/story-session-screen.test.tsx` is now in the warning range and keeps bridge setup plus UI workflow
coverage.

Completed test split: Story session subjective proposal debug parser coverage now lives in
`tests/app/story-session-subjective-proposals-model.test.ts`. It owns sanitized subjective proposal debug
payloads, lifecycle allowlist rejection, quality payload/private field rejection, forbidden private/raw field
guards and malformed/legacy metadata coverage; `tests/app/story-session-model.test.ts` keeps the remaining
session state, completion review, choices, mechanics, character-agent, agentic and length-signal model coverage
and is below the warning threshold.

Completed frontend split: Story Session screen header, view composition, dialog composition and screen error
fallback helpers now live in `src/features/story/session/StorySessionHeader.tsx`,
`src/features/story/session/StorySessionScreenView.tsx`, `src/features/story/session/StorySessionDialogs.tsx`
and `src/features/story/session/story-session-screen-errors.ts` with focused coverage in
`tests/app/story-session-header.test.tsx`, `tests/app/story-session-screen-view.test.tsx` and
`tests/app/story-session-screen-errors.test.ts`; `StorySessionScreen.tsx` keeps React Query loading/mutations,
stream/cache updates, dialog state, role draft state, completion review orchestration, subjective proposal
review orchestration and all `window.infinity` bindings.

Completed test split: Story scenes service repository mocks, message/memory/session row factories and
completion review fixtures now live in `tests/main/services/story-scenes-service-test-utils.ts`;
`tests/main/services/story-scenes-service.test.ts` is now in the warning range and keeps service behavior
scenarios.

Completed frontend split: Story Character profile/form/save helpers now live in
`src/features/story/story-character-profile-model.ts`, assistant patch proposal helpers now live in
`src/features/story/story-character-profile-proposal-model.ts`, and shared field-key/importance/age-token
primitives now live in `src/features/story/story-character-profile-primitives.ts` with focused coverage in
`tests/app/story-character-profile-model.test.ts`. `src/features/story/story-character-screen-model.ts` is a
compatibility barrel that also owns relation rows, entity lookup/upsert, assistant chat key and error fallback
helpers; `StoryCharacterScreen.tsx` keeps loading, React state, handlers and JSX.

Completed frontend split: Story Character presentational UI now lives in
`src/features/story/story-character-screen-ui.tsx` with focused coverage in
`tests/app/story-character-screen-ui.test.tsx`; `StoryCharacterScreen.tsx` keeps loading, React state,
assistant overlay wiring, IPC-backed save/delete actions and form orchestration.

Completed frontend split: Story Character loaded screen content now lives in
`src/features/story/story-character-screen-ui.tsx` as `StoryCharacterScreenContent` with callback-focused
coverage in `tests/app/story-character-screen-ui.test.tsx`; `StoryCharacterScreen.tsx` is now below the
warning threshold and keeps loading, React state, assistant overlay wiring, IPC-backed save/delete actions,
proposal application and relation-row derivation.

Completed frontend split: shared Story profile proposal CSS now lives in
`src/features/story/story-profile-proposal.module.css`. It owns proposal preview cards, inline proposal chips,
diff grids and responsive proposal action layout for character, group, location and scene screen UI modules;
`StoryCharacterScreen.module.css` keeps the shared screen shell, header/actions, form, sidebar, checklist and
agent-control styles and is below the warning threshold.

Completed frontend split: Story Relation pure model helpers now live in
`src/features/story/story-relation-screen-model.ts` with focused coverage in
`tests/app/story-relation-screen-model.test.ts`; `StoryRelationScreen.tsx` is now below the warning threshold
and keeps loading, React state, IPC-backed save/delete actions and JSX.

Completed frontend split: Story Relation loaded screen content and delete dialog now live in
`src/features/story/story-relation-screen-ui.tsx` with focused coverage in
`tests/app/story-relation-screen-ui.test.tsx`; `StoryRelationScreen.tsx` is now 327 lines and keeps loading,
React state, validation, IPC-backed save/delete/archive actions, status behavior and route callbacks.

Completed frontend split: Story Scene pure model helpers now live in
`src/features/story/story-scene-screen-model.ts` with focused coverage in
`tests/app/story-scene-screen-model.test.ts`; `StorySceneScreen.tsx` keeps loading, React state, IPC-backed
save/start/delete actions and JSX.

Completed frontend split: Story Scene presentational UI now lives in
`src/features/story/story-scene-screen-ui.tsx` with focused coverage in
`tests/app/story-scene-screen-ui.test.tsx`; the module owns the window-free header/actions, delete scene dialog,
reference checklist, actor controller controls, scene summary, inline proposal, proposal preview and validation
error rendering.

Completed frontend split: Story Scene screen content now lives in
`src/features/story/story-scene-screen-content.tsx` with focused coverage in
`tests/app/story-scene-screen-content.test.tsx`; `StorySceneScreen.tsx` keeps loading, React state/effects,
assistant overlay lifecycle, proposal transitions and IPC-backed save/start/delete orchestration.

Completed frontend split: Story Scene screen action helpers now live in
`src/features/story/story-scene-screen-actions.ts` with focused coverage in
`tests/app/story-scene-screen-actions.test.ts`; the module owns injected, window-free character-agent enabling
for selected scene participants while `StorySceneScreen.tsx` supplies the `window.infinity` updater.

Completed frontend split: Story Location pure model helpers now live in
`src/features/story/story-location-screen-model.ts` with focused coverage in
`tests/app/story-location-screen-model.test.ts`; `StoryLocationScreen.tsx` keeps loading, React state,
handlers and JSX and is now in the warning range.

Completed frontend split: Story Location presentational UI now lives in
`src/features/story/story-location-screen-ui.tsx` with focused coverage in
`tests/app/story-location-screen-ui.test.tsx`; `StoryLocationScreen.tsx` keeps loading, React state,
assistant overlay wiring, proposal application and IPC-backed save/delete actions and is now below the
warning threshold.

Completed frontend split: Story Group pure model helpers now live in
`src/features/story/story-group-screen-model.ts` with focused coverage in
`tests/app/story-group-screen-model.test.ts`; `StoryGroupScreen.tsx` keeps loading, React state,
handlers and JSX and is now in the warning range.

Completed frontend split: Story Group presentational UI now lives in
`src/features/story/story-group-screen-ui.tsx` with focused coverage in
`tests/app/story-group-screen-ui.test.tsx`; `StoryGroupScreen.tsx` keeps loading, React state,
assistant overlay wiring, proposal application and IPC-backed save/delete actions and is now below the
warning threshold.

Completed frontend split: Story Profile Fields pure model helpers now live in
`src/features/story/story-profile-fields-screen-model.ts` with focused coverage in
`tests/app/story-profile-fields-screen-model.test.ts`; `StoryProfileFieldsScreen.tsx` keeps loading,
React state, IPC-backed create/update actions, form handlers and JSX and is now below the warning threshold.

Completed frontend split: Story Storyline pure model helpers now live in
`src/features/story/story-storyline-screen-model.ts` with focused coverage in
`tests/app/story-storyline-screen-model.test.ts`; `StoryStorylineScreen.tsx` keeps loading, React state,
handlers and JSX and is now below the warning threshold.

Completed frontend split: Story Draft Assistant pure prompt/runtime/message helpers now live in
`src/features/story/story-draft-assistant-drawer-model.ts` with focused coverage in
`tests/app/story-draft-assistant-drawer-model.test.ts`; `StoryDraftAssistantDrawer.tsx` keeps UI state,
quick actions, model settings, stream handling and window-backed assistant orchestration.

Completed frontend split: Story Draft Assistant quick-action metadata and button grid now live in
`src/features/story/StoryDraftAssistantQuickActions.tsx` with focused coverage in
`tests/app/story-draft-assistant-quick-actions.test.tsx`; `StoryDraftAssistantDrawer.tsx` keeps the
quick-action pipeline handler, model settings, stream handling and window-backed assistant orchestration.

Completed frontend split: Story Draft Assistant message-list presentation now lives in
`src/features/story/story-draft-assistant-drawer-ui.tsx` with focused coverage in
`tests/app/story-draft-assistant-drawer-ui.test.tsx`; `StoryDraftAssistantDrawer.tsx` keeps UI state, model
settings dialog, stream handling, message sorting and window-backed assistant orchestration.

Completed frontend split: Story Draft Assistant window-backed runtime orchestration now lives in
`src/features/story/story-draft-assistant-runtime.ts` with focused coverage in
`tests/app/story-draft-assistant-runtime.test.ts`. It owns draft assistant session creation/reuse, route
resolution, discussion/patch send flows, regeneration flows, disposable worker cleanup, assistant message
replacement fallback and provider chat-model loading; `StoryDraftAssistantDrawer.tsx` keeps React UI state,
model settings handlers, stream handling, sorted-message derivation and user event handlers.

Completed frontend split: Story assistant pure model-settings patch derivation now lives in
`src/features/story/story-assistant-model-settings.ts` with focused coverage in
`tests/app/story-assistant-model-settings.test.ts`. It owns provider/model selection patches, model-pill labels
and custom sampling patches for temperature, top-p and extra settings; `StoryDraftAssistantDrawer.tsx` keeps
optimistic settings persistence, model loading, runtime-error text and dialog event binding.

Completed frontend split: Story Character Assistant pure kind/session/prompt/message helpers now live in
`src/features/story/story-character-assistant-drawer-model.ts` with focused coverage in
`tests/app/story-character-assistant-drawer-model.test.ts`; `StoryCharacterAssistantDrawer.tsx` keeps UI state,
model settings, stream handling, message rendering and window-backed assistant orchestration. Character, group
and location screen models now import the assistant profile type from the model module instead of the React
drawer.

Completed frontend split: Story Character Assistant message-list presentation now lives in
`src/features/story/story-character-assistant-drawer-ui.tsx` with focused coverage in
`tests/app/story-character-assistant-drawer-ui.test.tsx`; `StoryCharacterAssistantDrawer.tsx` keeps React state,
model settings, provider/model loading, stream handling, send/regenerate/clear orchestration and all
`window.infinity` calls.

Completed frontend split: Story Character Assistant drawer shell/header/composer presentation now lives in
`src/features/story/story-character-assistant-drawer-ui.tsx` as `StoryCharacterAssistantDrawerView`;
`StoryCharacterAssistantDrawer.tsx` is below the warning threshold and keeps settings dialog lifecycle,
settings persistence, provider/model loading, stream handling, send/regenerate/clear actions, profile proposal
callback wiring and all `window.infinity` orchestration.

Completed frontend split: Story Scene Assistant pure session/message helpers now live in
`src/features/story/story-scene-assistant-drawer-model.ts` with focused coverage in
`tests/app/story-scene-assistant-drawer-model.test.ts`; `StorySceneAssistantDrawer.tsx` is now 632 lines and
keeps React UI state, settings persistence, stream handling, scene proposal callback wiring and window-backed
assistant orchestration.

Completed frontend split: Story Scene Assistant message-list presentation now lives in
`src/features/story/story-scene-assistant-drawer-ui.tsx` with focused coverage in
`tests/app/story-scene-assistant-drawer-ui.test.tsx`; `StorySceneAssistantDrawer.tsx` is now 569 lines and
below the warning threshold while keeping header actions, composer state, settings dialog, settings
persistence, stream handling, scene proposal callback wiring and window-backed assistant orchestration.

Completed frontend split: Story Scene Assistant drawer shell/header/composer presentation now lives in
`src/features/story/story-scene-assistant-drawer-ui.tsx` as `StorySceneAssistantDrawerView`; the stateful
`StorySceneAssistantDrawer.tsx` is now 513 lines and keeps settings dialog lifecycle, settings persistence,
provider/model loading, stream handling, send/regenerate/clear actions, scene proposal callback wiring and all
`window.infinity` orchestration.

Completed frontend split: Story Hub extraction dialogs, node inspector, relation/layer sidebars, delete relation
dialog, readiness audit dialog and relation display helpers now live behind
`src/features/story/story-project-hub-ui.ts`; `StoryProjectHub.tsx` still owns state, handlers and extraction
orchestration.

Completed frontend split: Story Hub extraction dialog suite rendering now lives in
`src/features/story/story-project-hub-extraction-dialogs.tsx` behind `StoryProjectHubExtractionDialogs`, while
scope copy lives in `src/features/story/story-project-hub-extraction-dialog-model.ts`; `StoryProjectHub.tsx`
still owns extraction pipeline state, busy flags, close/continue/create callbacks and all runner/persistence
orchestration.

Completed frontend split: Story Hub extraction dialog CSS now lives in
`src/features/story/story-project-hub-extraction-dialogs.module.css`, and Story Hub node inspector,
layer/relation sidebars, delete relation dialog and readiness audit dialog CSS now lives in
`src/features/story/story-project-hub-sidebars.module.css`; at that stage `StoryProjectHub.module.css` stayed
in the warning range and kept shared canvas/template/map styling until the later canvas/flow CSS ownership
split.

Completed frontend split: Story Hub non-relation layer extraction config now lives in
`src/features/story/story-project-hub-layer-extraction-config.ts`. It owns chat/session ids, codex kind ids,
prompt/parser wiring and layer-specific status messages for characters, locations, groups, canon and
storylines; `StoryProjectHub.tsx` still owns React state, IPC calls, assistant session orchestration and
entity persistence.

Completed frontend split: Story Hub non-relation candidate discovery orchestration now lives in
`src/features/story/story-project-hub-layer-candidate-runner.ts`. It consumes the layer extraction config and
injected side effects to run the scout pass, validation pass, prompt updates and candidate parsing; the Hub
still owns draft guards, React pipeline state, source entity selection, profile review and persistence.

Completed frontend split: Story Hub non-relation candidate discovery action orchestration now lives in
`src/features/story/story-project-hub-layer-candidate-extraction-actions.ts`. It owns the shell that loads
layer assistant sessions/settings, resolves caller-provided source entities or entity loaders, calls the
non-relation candidate runner and applies finding/result/failure pipeline transitions through extraction action
helpers. The module receives all IPC/window work as injected functions; `StoryProjectHub.tsx` still owns draft
guards, initial busy/finding start, source entity policy, relation candidate tool UI wiring, profile review and
persistence.

Completed frontend split: Story Hub non-relation profile expansion orchestration now lives in
`src/features/story/story-project-hub-layer-profile-runner.ts`. It consumes the layer extraction config and
injected side effects to run profile prose generation, normalization prompt updates, low-precision structured
normalization, candidate id/name fallback preservation and empty-profile messaging; the Hub still owns selected
candidate guards, React pipeline state, profile review, entity persistence and relation extraction.

Completed frontend split: Story Hub non-relation profile expansion action orchestration now lives in
`src/features/story/story-project-hub-layer-profile-expansion-actions.ts`. It owns the shell that loads layer
assistant sessions, layer assistant settings and layer profile fields, then calls the non-relation profile
runner and applies progress/result/failure pipeline transitions through extraction action helpers. The module
receives all IPC/window work as injected functions; `StoryProjectHub.tsx` still owns selected-candidate start
gates, React setters, relation profile expansion, profile persistence, map updates and binding sites.

Completed frontend split: Story Hub relation candidate discovery orchestration now lives in
`src/features/story/story-project-hub-relation-candidate-runner.ts`. It owns relation scout passes, runner
session prompt updates, low-precision send-message calls, validation pass, relation candidate parsing and
empty-result message selection; the Hub still owns relation candidate tool UI wiring, profile expansion,
profile review and persistence.

Completed frontend split: Story Hub relation candidate discovery action orchestration now lives in
`src/features/story/story-project-hub-relation-candidate-extraction-actions.ts`. It owns relation busy/draft
guards, active-entity filtering, relation-tool preflight warnings, initial busy/finding start, loading relation
assistant sessions/settings, calling the relation candidate runner, and applying finding/result/failure
pipeline transitions through extraction action helpers. The module receives all IPC/window work as injected
functions; `StoryProjectHub.tsx` still owns the relation tool button handler, map-state source arrays, React
setters and UI action wiring.

Completed frontend split: Story Hub relation profile expansion orchestration now lives in
`src/features/story/story-project-hub-relation-profile-runner.ts`. It owns relation profile prose generation,
normalization prompt updates, creative/low-precision send-message calls, relation profile parsing with
candidate endpoint fallback preservation and empty-profile messaging; the Hub still owns selected-candidate
guards, React pipeline state, profile review and persistence.

Completed frontend split: Story Hub relation profile expansion action orchestration now lives in
`src/features/story/story-project-hub-relation-profile-expansion-actions.ts`. It owns the shell that loads
relation assistant sessions/settings, calls the relation profile runner and applies progress/result/failure
pipeline transitions through extraction action helpers. The module receives all IPC/window work as injected
functions; `StoryProjectHub.tsx` still owns selected-candidate start gates, React setters, relation
persistence, map updates and binding sites.

Completed frontend split: Story Hub non-relation selected-profile entity persistence now lives in
`src/features/story/story-project-hub-layer-profile-persistence.ts`. It owns selected profile to
`storyCodex:createEntity` input mapping for characters, locations, groups, canon and storylines, plus the
config-driven success message; `StoryProjectHub.tsx` still owns review guards, selected profile filtering,
busy flag binding, layer-specific handler wiring and relation persistence.

Completed frontend split: Story Hub non-relation selected-profile persistence action orchestration now lives in
`src/features/story/story-project-hub-layer-profile-persistence-actions.ts`. It owns the async shell that calls
the non-relation persistence mapper, prepends created entities through injected map-state dependencies, applies
success/failure pipeline and action-status transitions, and resets the busy flag in `finally`; the module
receives `storyCodex:createEntity`, map setters and React state setters as injected functions and stays
window-free. `StoryProjectHub.tsx` still owns the selected-profile start gate, layer-specific setter binding,
relation persistence, relation map updates and UI action wiring.

Completed frontend split: Story Hub relation selected-profile persistence now lives in
`src/features/story/story-project-hub-relation-profile-persistence.ts`. It owns selected relation profile to
`storyCodex:createRelation` input mapping and the relation success message; `StoryProjectHub.tsx` still owns
review guards, selected profile filtering, busy flag binding and relation UI handler wiring.

Completed frontend split: Story Hub relation selected-profile persistence action orchestration now lives in
`src/features/story/story-project-hub-relation-profile-persistence-actions.ts`. It owns the async shell that
calls the relation persistence mapper, prepends created relations through injected map-state dependencies,
applies success/failure pipeline and relation action-status transitions, and resets the busy flag in `finally`;
the module receives `storyCodex:createRelation`, map setters and React state setters as injected functions and
stays window-free. `StoryProjectHub.tsx` still owns the selected-profile start gate, relation-specific setter
binding and UI action wiring.

Completed frontend split: Story Hub extraction selection updates now live in
`src/features/story/story-project-hub-selection-model.ts`. It owns pure `selectedIds` add/remove behavior and
stage-guarded candidate/profile selection updates for layer and relation extraction pipelines. It also owns
selected candidate/profile derivation by `id` / `candidateId` while preserving pipeline item order,
empty-selection gate result construction, and pure pipeline state factories for finding, error, selecting,
expanding and review states. It also owns reusable React-setter-compatible extraction selection updater
construction and selection handler-pair construction; `StoryProjectHub.tsx` still owns localized messages,
React setters, busy flags, dialog wiring, close/continue/create actions and pipeline orchestration, while
`story-project-hub-extraction-dialog-bindings.ts` consumes the handler-pair factory for overlay dialog
callbacks.

Completed frontend split: Story Hub extraction close handler construction, create-selected profile gate
resolution, continue-flow candidate gate resolution, selected-profile persistence-start gating,
selected-profile persistence success/failure wiring, candidate-discovery draft guard/start wiring, finding
callback wiring, candidate result/failure state wiring, expansion-start state wiring, continue-flow
selected-candidate expansion-start gating, expansion progress state wiring and expansion result/failure state
wiring now live in
`src/features/story/story-project-hub-extraction-actions.ts`. It owns the React-free reset ordering for closing
extraction dialogs, the empty-selection pipeline/busy reset for selected candidates/profiles, draft-empty
warning for candidate discovery, busy-to-finding transitions before candidate discovery, runner finding
message to pipeline-state callbacks, candidate discovery result-to-warning/error/selecting transitions, the
selected-candidate gate plus busy-to-expanding transition before profile expansion, the busy-start transition
before selected-profile persistence, selected-profile persistence result-to-success/error transitions,
progress-to-pipeline updates and profile expansion result-to-review/error transitions; `StoryProjectHub.tsx`
still owns the setters, binding sites, busy flags, status message text, initial finding text, async
continue/create actions, source entity selection, pipeline lifecycle orchestration and UI wiring.

Completed frontend split: Story Hub map-load-state helpers now live in
`src/features/story/story-project-hub-map-state.ts`. It owns pure prepending of persistence-created entities and
relations, manual entity/session prepends, and relation removal while marking map state `loaded`;
`StoryProjectHub.tsx` still owns the `setMapLoadState` setter, IPC loading, manual entity/scene creation
commands, persistence invocation, selected-node/navigation side effects and UI status
wiring.

Completed frontend split: Story Hub manual entity/scene creation action orchestration now lives in
`src/features/story/story-project-hub-manual-create-actions.ts`. It owns scene creation from layer tools,
layer entity creation, default label/title usage, busy/status transitions, map-state prepends and created-node
selection/open callbacks through injected dependencies; `StoryProjectHub.tsx` keeps IPC bindings, project id,
current map state snapshots and route navigation.

Completed frontend split: Story Hub template selection screen now lives in
`src/features/story/story-project-hub-template-screen.tsx` with local CSS in
`src/features/story/story-project-hub-template-screen.module.css`; template selection callback construction now
lives in `src/features/story/story-project-hub-screen-action-handlers.ts`, while `StoryProjectHub.tsx` keeps the
IPC wrapper, project settings callback and the selected-template status badge on the canvas.

Completed frontend split: Story Hub screen action handler construction now lives in
`src/features/story/story-project-hub-screen-action-handlers.ts`. It composes injected dependencies into
callbacks for default template selection, relation delete request/cancel/confirm, manual layer/scenes creation
and readiness audit run. Existing action modules still own relation delete, manual create and readiness audit
behavior; `StoryProjectHub.tsx` keeps React state/effects/refs, current snapshots, `window.infinity` wrappers,
route actions, extraction handler-set construction, render composition and overlay wiring.

Completed frontend split: Story Hub React Flow renderers now live in
`src/features/story/story-project-hub-flow-renderers.ts`. It owns the exported `nodeTypes`/`edgeTypes` maps,
while component-only renderer implementation lives in
`src/features/story/story-project-hub-flow-renderer-components.tsx` and edge-tone class composition lives in
`src/features/story/story-project-hub-flow-renderer-classes.ts`; renderer CSS lives in
`src/features/story/story-project-hub-flow-renderers.module.css`. `StoryProjectHub.tsx` keeps canvas data
arrays, layout persistence, refs and interaction handlers.

Completed frontend split: Story Hub canvas shell now lives in
`src/features/story/story-project-hub-canvas.tsx`. It owns the layer rail, title/meta header, project/relation
tool buttons, active-layer summary, React Flow shell, edge label buttons and canvas hint. Its CSS lives in
`src/features/story/story-project-hub-canvas.module.css`. `StoryProjectHub.tsx` keeps map data derivation, flow
node/edge/label arrays, layout persistence, refs, routing callbacks and sidebar orchestration.

Completed frontend split: Story Hub canvas and React Flow renderer styles now live beside their owner modules:
`src/features/story/story-project-hub-canvas.module.css` owns canvas shell controls, React Flow shell styling,
edge label buttons and responsive canvas rules, while
`src/features/story/story-project-hub-flow-renderers.module.css` owns group frame, node card, handle and edge
tone styling. `StoryProjectHub.module.css` is now wrapper-only for `canvasHub`.

Completed frontend split: Story Hub canvas interaction handler construction now lives in
`src/features/story/story-project-hub-canvas-interactions.ts`. It owns window-free layer group focus viewport
application, node selection transitions, layer selection resets and React Flow node-change-to-layout-state
persistence decisions. `StoryProjectHub.tsx` keeps React refs/state/effects, map loading, IPC-backed canvas
layout save scheduling and render composition.

Completed frontend split: Story Hub overlay composition now lives in
`src/features/story/story-project-hub-overlays.tsx`. It owns conditional rendering for the selected-node
inspector, layer tools sidebar, relation tools sidebar, relation delete dialog, extraction dialog suite and
readiness audit dialog. `StoryProjectHub.tsx` keeps overlay state, routing callbacks, async extraction/action
handlers and all `window.infinity` bindings.

Completed frontend split: Story Hub extraction dialog binding construction now lives in
`src/features/story/story-project-hub-extraction-dialog-bindings.ts`. It owns the window-free mapping from hub
pipeline state, busy flags and reset setters into the dialog binding object consumed by
`StoryProjectHubOverlays`. It now also owns candidate/profile selection callback construction by composing the
selection model; `StoryProjectHub.tsx` keeps the actual pipeline handlers and async orchestration.

Completed frontend split: Story Hub extraction dialog handler-set binding construction now lives in
`src/features/story/story-project-hub-extraction-dialog-bindings.ts`. It owns the window-free mapping from
non-relation layer and relation extraction handler sets into dialog `onContinue`/`onCreateSelected` callbacks
while preserving close/reset and selection behavior; `StoryProjectHub.tsx` keeps React state ownership, busy
flags, pipeline setters, handler-set construction, overlay composition, render composition and window-backed
orchestration.

Completed frontend split: Story Hub extraction selection callbacks are now composed inside
`src/features/story/story-project-hub-extraction-dialog-bindings.ts`, so `StoryProjectHub.tsx` no longer builds
per-scope selection handler constants before creating overlay dialog bindings.

Completed frontend split: Story Hub non-relation extraction handler orchestration now lives in
`src/features/story/story-project-hub-layer-extraction-handlers.ts`. It owns the shared
create-from-draft/continue/create-selected callback construction for characters, locations, groups, canon and
storylines, delegates to the existing layer candidate/profile/persistence action shells, and receives all
IPC/window dependencies as injected functions. `StoryProjectHub.tsx` keeps current React state snapshots,
`window.infinity` bindings, project id, map-state setters and binding sites.

Completed frontend split: Story Hub non-relation extraction handler-set construction now lives in
`src/features/story/story-project-hub-layer-extraction-handler-set.ts`. It owns stable handler binding for
characters, locations, groups, canon and storylines, including layer configs, layer-specific Russian copy and
source entity policy: current map entities for characters/locations/groups and fresh entity loading for
canon/storylines. The module delegates each layer to `createStoryHubLayerExtractionHandlers`, stays
window-free/React-import-free and exposes only a narrow `createHandlers` test seam; `StoryProjectHub.tsx`
keeps React state ownership, `window.infinity` wrappers, current map snapshots, project id, story setup draft,
overlay binding and render composition.

Completed frontend split: Story Hub route and sidebar opening action helpers now live in
`src/features/story/story-project-hub-navigation-actions.ts`. It owns project-scoped route action construction,
the profile-fields layer guard/warning and relation/layer sidebar reset ordering. The module is
window-free/React-import-free; `StoryProjectHub.tsx` keeps React state ownership, `window.infinity`
orchestration, extraction flows, map loading/layout, relation deletion and render composition.

Completed frontend split: Story Hub derived state now lives in
`src/features/story/story-project-hub-derived-state.ts`. It owns the empty setup fallback, template-pending
boolean, story map nodes/edges, active layer fallback, layer stats, active relations, selected node, relation
delete target, map signature, canvas layout snapshot and initial layout nodes. The module is
window-free/React-import-free; `StoryProjectHub.tsx` keeps React state/effects, refs, `window.infinity`
orchestration, extraction flows, layout persistence scheduling, relation deletion actions and render
composition.

Completed frontend split: Story Hub relation extraction handler construction now lives in
`src/features/story/story-project-hub-relation-extraction-handlers.ts`. It owns relation create-from-draft,
continue selected candidates and create selected profiles handler construction, delegates to existing relation
candidate/profile/persistence action flows through injected dependencies and stays window-free/React-import-free.
`StoryProjectHub.tsx` keeps React state ownership, `window.infinity` wrappers, current map snapshots, project
id, story setup draft, overlay binding and render composition.

Future Story Hub frontend work should keep the now-ok screen as an orchestration shell and add new behavior in
the relevant action/data/UI helper, not in the screen container.

Completed backend splits: `story-runtime-service.ts` is now an IPC facade for Story runtime actions, with
send-turn setup, branching setup, choices, subjective proposal operations, narrator response, narrator
subjective extraction, context-state read path, and narrator diagnostics owned by `src/main/story`.

Completed backend split: Story scene completion review apply-input merging now lives in
`src/main/story/story-scene-completion-review-merge.ts`. It owns pure review item merge behavior, unknown-id
validation and `session-state` to `project-state` memory promotion mapping. `src/main/services/story-scenes-service.ts`
keeps IPC parsing, session/project validation, repository persistence, approved memory/event construction,
semantic event indexing and DTO mapping.

Completed backend split: Story Codex row-to-IPC DTO mapping now lives in
`src/main/story/story-codex-dtos.ts` with focused coverage in
`tests/main/story/story-codex-dtos.test.ts`. `src/main/services/story-codex-service.ts` is now 545 lines and
keeps IPC parsing, project/session/message/entity validation, repository orchestration and optional semantic
indexing.

Completed backend split: Story character profile field seed definitions now live in
`src/main/story/story-profile-field-seeds-character.ts` with focused coverage in
`tests/main/story/story-profile-field-seeds-character.test.ts`. `src/main/story/story-profile-field-seeds.ts`
keeps compatibility re-exports for character factories and still owns location, faction, canon and storyline
seed definitions.

Completed backend split: Story location profile field seed definitions now live in
`src/main/story/story-profile-field-seeds-location.ts` with focused coverage in
`tests/main/story/story-profile-field-seeds-location.test.ts`. `src/main/story/story-profile-field-seeds.ts`
keeps compatibility re-exports for location factories and is now below the warning threshold while still owning
faction, canon and storyline seed definitions.

Completed backend split: Story faction/group profile field seed definitions now live in
`src/main/story/story-profile-field-seeds-faction.ts` with focused coverage in
`tests/main/story/story-profile-field-seeds-faction.test.ts`. `src/main/story/story-profile-field-seeds.ts`
keeps compatibility re-exports for faction factories and now only owns canon and storyline seed definitions.

Completed backend split: Story canon profile field seed definitions now live in
`src/main/story/story-profile-field-seeds-canon.ts` with focused coverage in
`tests/main/story/story-profile-field-seeds-canon.test.ts`. `src/main/story/story-profile-field-seeds.ts`
keeps compatibility re-exports for canon factories and now only owns storyline seed definitions.

Completed backend split: Story storyline profile field seed definitions now live in
`src/main/story/story-profile-field-seeds-storyline.ts` with focused coverage in
`tests/main/story/story-profile-field-seeds-storyline.test.ts`. `src/main/story/story-profile-field-seeds.ts`
is now a compatibility barrel that re-exports all kind-specific seed factories.

Completed shared split: Story scene session/preparation contracts now live in
`src/shared/story-scene-settings.ts`. It owns scene phase, player role mode/defaults, soft length target,
references, actor/NPC-agent rows, preparation confirmation validation, draft preparation input normalization
and scene session settings. `src/shared/story-settings.ts` re-exports those contracts for compatibility and
now focuses on project parameters, canvas layout and project settings.

Completed shared split: Story parameter contracts now live in
`src/shared/story-parameters-settings.ts` with focused coverage in
`tests/shared/story-parameters-settings.test.ts`. It owns parameter schemas, default genre dynamics, legacy
English id coercion, lenient input parsing, default creation, normalization and NSFW genre detection.
`src/shared/story-parameters-vocabulary.ts` owns parameter vocabulary values, value types, vocabulary metadata
and the NSFW genre list; `story-parameters-settings.ts` re-exports it for compatibility.
`src/shared/story-settings.ts` re-exports parameter and scene contracts for compatibility and now focuses on
project setup, mechanics and canvas layout schemas.

Completed test split: Story Hub extraction candidate discovery lifecycle coverage now lives in
`tests/app/story-project-hub-extraction-candidate-discovery-actions.test.ts`. It owns draft-empty start guards,
finding callbacks, candidate result state wiring and candidate discovery failure coverage; the original
`tests/app/story-project-hub-extraction-actions.test.ts` keeps close, selection gate, profile persistence,
candidate expansion, progress and profile expansion result coverage and is below the warning threshold.

Completed frontend split: Story Codex Drawer pure model helpers now live in
`src/features/story/story-codex-drawer-model.ts`. It owns entity/event/relation draft factories, empty drafts,
agent-enable input construction, create/update save-input builders, event link normalization, relation strength
clamping, visibility labels and first-error selection. `StoryCodexDrawer.tsx` keeps React state, query/mutation
binding, modal/list JSX and window-backed orchestration.

Completed frontend split: Story Codex Drawer draft dialog presentation now lives in
`src/features/story/story-codex-drawer-dialogs.tsx` with focused coverage in
`tests/app/story-codex-drawer-dialogs.test.tsx`; `StoryCodexDrawer.tsx` keeps React Query loading/mutations,
draft state, save-input orchestration, list rendering and cache invalidation.

Completed frontend split: Story Parameters screen pure model helpers now live in
`src/features/story/story-parameters-screen-model.ts` with focused coverage in
`tests/app/story-parameters-screen-model.test.ts`; option metadata, grouped/filtered choices, summary/proposal
rows, project-safe normalization and save-error fallback text stay React-free.

Completed frontend split: Story Parameters screen window-free presentation now lives in
`src/features/story/story-parameters-screen-ui.tsx` with focused coverage in
`tests/app/story-parameters-screen-ui.test.tsx`; `StoryParametersScreen.tsx` keeps project loading, React
state/effects, assistant overlay lifecycle, proposal accept/reject state transitions, save orchestration and
assistant drawer wiring.

Completed frontend split: Story Parameters Assistant pure session/prompt/message/settings helpers now live in
`src/features/story/story-parameters-assistant-drawer-model.ts` with focused coverage in
`tests/app/story-parameters-assistant-drawer-model.test.ts`; `StoryParametersAssistantDrawer.tsx` is below the
warning threshold and keeps React state, settings dialog lifecycle, stream handling, message rendering,
proposal callback wiring and all `window.infinity` orchestration.

Completed frontend split: Story Parameters Assistant drawer shell/composer/message-list presentation now lives
in `src/features/story/story-parameters-assistant-drawer-ui.tsx` with focused coverage in
`tests/app/story-parameters-assistant-drawer-ui.test.tsx`; `StoryParametersAssistantDrawer.tsx` keeps React
state, settings dialog lifecycle, provider/model loading, settings persistence, stream handling, send action,
proposal callback wiring and all `window.infinity` orchestration.

## 6. Migration Policy

Do not attempt one giant folder move. Each future domain refactor should be a small stage:

1. add/adjust tests in the domain lane;
2. extract one responsibility into a new domain module;
3. keep public behavior unchanged;
4. run `npm run test:story`, `npm run typecheck`, `npm run lint`, `npm run build`;
5. commit;
6. update KB if the boundary is non-obvious.

The near-term goal is not prettier folders. The goal is isolated reasoning: a Story change should usually
fit in Story files, run Story tests and avoid unrelated Chat/Roleplay context.

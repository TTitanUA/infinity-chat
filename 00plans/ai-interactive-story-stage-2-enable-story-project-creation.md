# AI Interactive Story - Stage 2 Enable Story Project Creation

Дата: 2026-05-24

Источник: `00plans/ai-interactive-story-rough-plan.md`, section `Stage 2 - Enable Story Project Creation`.

## Цель этапа

Включить создание `interactive-story` проекта через существующий New Project wizard и backend service, сохранив chat flow рабочим.

Stage 2 должен дать первый вертикальный срез Story project creation: пользователь выбирает Story, заполняет story setup, выбирает провайдера/модель, создает проект, получает default scene/session placeholder, а settings проекта уже содержат Story-конфигурацию, которую смогут читать Stage 3+.

## Текущее состояние

- `projectTypeSchema` уже содержит `interactive-story`.
- `NewProjectScreen` показывает Story как disabled radio.
- Создание chat проекта идет через `projects:createChat`, `ProjectsService.createChat`, `createChatProjectWithDefaultSession`.
- Existing wizard уже умеет provider/model/default selection, external provider acknowledgement, memory/files toggles, title/tags/nsfw.
- Preload bridge и IPC handlers уже имеют typed pattern для `projects:createChat`.
- Product spec Stage 1 уже зафиксировал required Story setup: title, genre/template, premise, tone, player role, narration perspective, response mode, model.

## Рабочие решения

- Продолжаем на ветке `v2`.
- Stage 2 не реализует scene preparation и runtime. Default session может быть placeholder/draft scene.
- Добавляем отдельный typed endpoint `projects:createStory`, чтобы Story setup не распухал внутри chat-specific contract.
- Backend хранит Story setup под `projects.settings_json.story`.
- Default Story session создается сразу, но как draft scene/session placeholder, без принудительного старта сцены.
- Story wizard переиспользует общий provider/model flow и settings toggles.
- Первый mechanics template: `slice-of-life`, all eight default stats, editable на уровне initial values/profile где это уместно в wizard.
- TDD: сначала добавляем failing tests для contracts/service/preload/UI, затем production code.

## Задачи

- [x] Add failing IPC contract tests for `projects:createStory`.
- [x] Add failing backend/service tests for Story project creation and settings persistence.
- [x] Add failing preload/IPC handler bridge tests for `projects:createStory`.
- [x] Add failing NewProjectScreen tests for selecting Story and submitting Story setup.
- [x] Add failing ProjectSessionScreen test for routing Story sessions to a placeholder instead of chat runtime.
- [x] Add shared Story setup schemas/types and default Slice of life mechanics template.
- [x] Implement `projects:createStory` contract, service method, IPC handler, preload bridge type/method.
- [x] Enable Story selection in `NewProjectScreen`.
- [x] Add Story-specific wizard fields and confirmation summary.
- [x] Create Story project with default draft scene/session placeholder and route to it.
- [x] Render interactive-story sessions as a preparation placeholder until Stage 3 runtime exists.
- [x] Keep Chat and Roleplay behavior unchanged.
- [x] Run targeted red/green tests.
- [x] Run broader verification: typecheck and relevant test files.

## Acceptance

- Story radio option is enabled and selectable; Roleplay stays disabled.
- Creating Chat still calls `projects:createChat` with unchanged payload.
- Creating Story calls `projects:createStory`.
- `projects:createStory` validates required Story fields and model selection.
- Created project has `type: interactive-story`.
- Created project settings include `story` with genre/template, premise, tone, player role, narration, response mode, choices, mechanics template, all eight Slice of life stats, character-agent toggle, memory/files flags.
- Created Story default session exists, is active, and has session settings marking it as draft scene/Story placeholder.
- After Story creation, UI navigates to `/projects/:projectId/sessions/:sessionId`.
- Opening an `interactive-story` session route shows a Story preparation placeholder and does not initialize chat message runtime.
- Existing tests remain green.

## Критический анализ

- Full scene preparation belongs to Stage 3; Stage 2 should not add location/participants/opening situation requirements yet.
- A generic `createProject` endpoint already exists, but using it would hide Story setup validation from the typed contract and UI tests.
- The existing repository method name says `createChatProjectWithDefaultSession`, but it accepts type. We can either generalize the repository name or keep it as a transaction helper for this stage. Prefer minimal change unless names become misleading in code touched here.
- UI can become crowded if all Story fields are squeezed into existing settings step. Keep Stage 2 fields compact and postpone rich setup screens to Stage 3.
- Tests should prove the Story option is functional without requiring provider setup when provider is skipped.

## Риски и проверки

- Risk: Story settings stored as arbitrary JSON without schema defaults could break Stage 3 context assembly.
- Risk: wizard state may assume Chat is always selected.
- Risk: model validation may diverge between chat/story.
- Risk: i18n text changes can break existing UI tests.
- Verification: targeted vitest files for contracts, services, preload, IPC handlers, new project screen; then typecheck.

## Verification Notes

- RED run: `npm run test -- tests/shared/ipc-contracts.test.ts tests/main/services/backend-services.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/app/new-project-screen.test.tsx` failed as expected with 6 Story creation failures: missing `projects:createStory`, missing service/preload methods, missing IPC handler, and disabled Story radio.
- Additional RED run: `npm run test -- tests/app/project-session-runtime.test.tsx` failed as expected because interactive-story sessions still rendered the chat screen instead of a Story placeholder.
- GREEN run after implementation: same targeted test command passed, 5 files / 114 tests.
- Post-format GREEN run: same targeted test command passed again, 5 files / 114 tests.
- Story session placeholder GREEN run: `npm run test -- tests/app/project-session-runtime.test.tsx` passed, 1 file / 4 tests.
- Bridge mock safety run: `npm run test -- tests/app/command-palette.test.tsx tests/app/routing.test.tsx tests/app/shell.test.tsx` passed, 3 files / 40 tests.
- Final Stage 2 targeted run: `npm run test -- tests/shared/ipc-contracts.test.ts tests/main/services/backend-services.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts tests/app/new-project-screen.test.tsx tests/app/project-session-runtime.test.tsx tests/app/command-palette.test.tsx tests/app/routing.test.tsx tests/app/shell.test.tsx` passed, 9 files / 158 tests.
- `npm run typecheck` passed.
- `npm run lint` passed.
- Prettier check passed for the changed Stage 2 docs/source/test files.
- `git diff --check` passed.
- Browser/Electron manual check was not run in this stage; the Story wizard creation path is covered by React Testing Library component tests and typed backend/preload/IPC tests.

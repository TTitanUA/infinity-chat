# Playwright Electron E2E v1

## Назначение

Playwright Electron E2E - это smoke-слой для проверки основных пользовательских flows desktop-приложения: первый запуск, setup, health, создание Chat-проекта, чат через mock provider, загрузка файла, поиск, настройки и переключение темы.

Этот слой не заменяет Vitest unit/component tests. Он нужен как пользовательская проверка собранного Electron output и должен оставаться коротким, детерминированным и не завязанным на внешних AI-провайдеров.

## Предварительные условия

Перед запуском E2E должен быть поднят локальный backend stack:

```powershell
npm run docker:dev:up
```

Проверить состояние stack:

```powershell
npm run docker:dev:ps
```

Тесты ожидают доступные локальные сервисы:

- Postgres: `127.0.0.1:17001`;
- Qdrant health: `http://127.0.0.1:17002/healthz`;
- file-vault health: `http://127.0.0.1:17003/health`.

Playwright не поднимает Docker автоматически. Если сервисы недоступны, E2E должен падать с понятной ошибкой preflight.

## Команды

Собрать приложение и запустить весь E2E smoke:

```powershell
npm run test:e2e:build
```

Запустить E2E без повторной сборки:

```powershell
npm run test:e2e
```

Запустить один spec после сборки:

```powershell
npm run test:e2e -- tests/e2e/first-launch-chat-smoke.spec.ts
```

Запустить UX-polish spec после сборки:

```powershell
npm run test:e2e -- tests/e2e/ux-polish.spec.ts
```

Запустить packaged smoke после `npm run dist:win:dir`:

```powershell
npm run test:e2e:packaged
```

Открыть последний HTML-отчет Playwright:

```powershell
npx playwright show-report
```

## Изоляция

Каждый E2E test запускает Electron с изолированным состоянием:

- `INFINITY_E2E=1` включает только E2E runtime hooks;
- `INFINITY_USER_DATA_PATH` задает временную Electron `userData` директорию;
- `INFINITY_POSTGRES_SEARCH_PATH` задает отдельную Postgres schema для теста;
- `INFINITY_E2E_FILE_PICKER_PATHS` передает deterministic file selection вместо native file dialog.

Postgres schema создается и удаляется support-кодом теста. Renderer по-прежнему работает только через preload IPC и не получает прямой доступ к Node, Docker, Postgres, Qdrant или file-vault.

## Артефакты и отчет

Playwright artifacts складываются в:

- `test-results/playwright` - screenshots, traces и videos для падений;
- `playwright-report` - HTML report.

Эти директории не коммитятся. При разборе падения сначала смотрите terminal output, затем HTML report, trace/video/screenshot из соответствующего failed test.

## Fallback Decision

Playwright Electron остается экспериментальным smoke-слоем для v1. Если E2E становится нестабильным из-за Playwright/Electron/Windows automation, а не из-за поведения продукта, не блокируйте v1 только этим слоем.

В таком случае:

- оставить `tests/e2e/first-launch-chat-smoke.spec.ts` и `tests/e2e/ux-polish.spec.ts` как manual/local smoke;
- держать обязательную проверку на `npm run typecheck`, `npm run lint`, `npm run test` и `npm run build`;
- не удалять unit/component tests и не переносить их ответственность на E2E;
- зафиксировать причину нестабильности в stage notes или follow-up plan.

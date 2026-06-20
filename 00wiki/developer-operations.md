# Операции разработчика

## Backend stack

Запуск dev stack:

```powershell
npm run docker:dev:up
```

Проверка:

```powershell
npm run docker:dev:ps
```

Остановка:

```powershell
npm run docker:dev:down
```

Локальные сервисы:

- Postgres: `127.0.0.1:17001`;
- Qdrant: `127.0.0.1:17002`;
- file-vault: `127.0.0.1:17003`;
- pgAdmin dev-only: `127.0.0.1:17004`;
- `@infinity/server` (HTTP/SSE): `127.0.0.1:17010`, health — `http://127.0.0.1:17010/health`.

## Фронтенд (SPA)

Бэкенд в Docker поднимает только сервер; сам фронт запускается отдельно. Есть веб-версия (SPA в браузере)
и тонкий Electron-шелл, который грузит ту же SPA.

```powershell
# Браузерная SPA (Vite dev-server) -> http://localhost:17000
npm run dev:web

# Electron-шелл + renderer (electron-vite)
npm run dev
```

Перед запуском фронта подними backend stack (`npm run docker:dev:up`) — SPA/шелл ходят на сервер по HTTP.

Сборка деплоев:

```powershell
npm run build:server   # Vite SSR bundle -> packages/server/dist/index.js (entry докер-образа)
npm run build:web      # статическая SPA -> packages/web/dist
npm run build          # Electron-шелл + renderer (typecheck + electron-vite) -> out/
```

## Manual dev stack

Для ручного тестирования чувствительных сценариев используйте отдельный manual-профиль. Он не использует
обычный `userData`, Postgres database, Qdrant storage или file-vault volume.

Запуск изолированных сервисов:

```powershell
npm run docker:manual:up
```

Запуск фронта в manual-профиле:

```powershell
# Electron dev-приложение в manual-профиле
npm run dev:manual

# Браузерная SPA в manual-профиле -> http://localhost:17100 (ходит на manual-сервер 17110)
npm run dev:web:manual
```

Проверка и логи:

```powershell
npm run docker:manual:ps
npm run docker:manual:logs
```

Остановка:

```powershell
npm run docker:manual:down
```

Manual-профиль по умолчанию:

- `userData`: `%LOCALAPPDATA%\Infinity Chat Manual Dev`;
- Postgres: `127.0.0.1:17101`, database `infinity_chat_manual`;
- Qdrant: `127.0.0.1:17102`;
- file-vault: `127.0.0.1:17103`;
- `@infinity/server`: `127.0.0.1:17110`;
- web dev-server: `http://localhost:17100`.

Соглашение по портам: dev — диапазон `170xx`, dev-manual — `171xx` (зеркало `+100`).

Для локальных переопределений можно выставить env-переменные перед запуском `docker:manual:*` и
`dev:manual`: `INFINITY_USER_DATA_PATH`, `INFINITY_POSTGRES_PORT`, `INFINITY_POSTGRES_DB`,
`INFINITY_QDRANT_URL`, `INFINITY_FILE_VAULT_URL`, `INFINITY_FILE_VAULT_TOKEN`. Не коммитьте реальные
локальные значения; `.env.*` уже игнорируется git.

## Проверки перед релизом

```powershell
npm run typecheck
npm run lint
npm run test
npm run build:server
npm run build:web
npm run build
npm run test:e2e:web
npm run test:e2e:build
```

Для packaged smoke:

```powershell
npm run test:e2e:packaged
```

## Сборка Windows

Unpacked directory build:

```powershell
npm run dist:win:dir
```

Installer:

```powershell
npm run dist
```

## Backup

Перед backup закройте приложение и дождитесь idle background jobs.

```powershell
npm run backup:local:v1 -- --user-data "$env:APPDATA\Infinity Chat"
```

Backup содержит:

- `postgres.dump`;
- `file-vault.tar.gz`;
- `user-data.zip`;
- `manifest.json`.

Qdrant не входит в минимальный backup, потому что rebuildable из Postgres и file-vault.

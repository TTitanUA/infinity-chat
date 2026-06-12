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
- pgAdmin dev-only: `127.0.0.1:17004`.

## Manual dev stack

Для ручного тестирования чувствительных сценариев используйте отдельный manual-профиль. Он не использует
обычный `userData`, Postgres database, Qdrant storage или file-vault volume.

Запуск изолированных сервисов:

```powershell
npm run docker:manual:up
```

Запуск Electron dev-приложения в manual-профиле:

```powershell
npm run dev:manual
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
- Postgres: `127.0.0.1:17004`, database `infinity_chat_manual`;
- Qdrant: `127.0.0.1:17005`;
- file-vault: `127.0.0.1:17006`.

Для локальных переопределений можно выставить env-переменные перед запуском `docker:manual:*` и
`dev:manual`: `INFINITY_USER_DATA_PATH`, `INFINITY_POSTGRES_PORT`, `INFINITY_POSTGRES_DB`,
`INFINITY_QDRANT_URL`, `INFINITY_FILE_VAULT_URL`, `INFINITY_FILE_VAULT_TOKEN`. Не коммитьте реальные
локальные значения; `.env.*` уже игнорируется git.

## Проверки перед релизом

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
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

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

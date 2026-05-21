# Local v1 Backup

## Purpose

The local v1 backup captures the minimum data needed to preserve a local Infinity Chat profile:

- Postgres canonical data in `postgres.dump`.
- File-vault bytes in `file-vault.tar.gz`.
- Electron `userData` in `user-data.zip` on Windows.
- Local backup metadata in `manifest.json`.

Qdrant is intentionally excluded from the minimal backup because it is rebuildable from canonical Postgres data and file-vault contents.

## Prerequisites

Start the local development backend stack:

```powershell
npm run docker:dev:up
```

Confirm services are running:

```powershell
npm run docker:dev:ps
```

Before exporting, close the Electron app and wait for background jobs such as ingestion, indexing, and file imports to become idle. The export reads Postgres, the file-vault Docker volume, and Electron `userData` separately, so taking it during active writes can produce a mixed snapshot.

## Command

Back up the default Windows Electron profile:

```powershell
npm run backup:local:v1 -- --user-data "$env:APPDATA\Infinity Chat"
```

Back up an isolated profile:

```powershell
npm run backup:local:v1 -- --user-data "C:\Users\<you>\AppData\Roaming\Infinity Chat Local Smoke"
```

The `--user-data` value must be explicit and must point to an existing directory.

## Output

The backup output contains:

- `postgres.dump`
- `file-vault.tar.gz`
- `user-data.zip` on Windows, created by the Node backup script so hidden profile files are included
- `manifest.json`

## Manifest And Local Metadata

`manifest.json` includes machine-specific local metadata, such as the absolute `userDataPath`, the Postgres database name and user, and the Docker volume name. Do not share the manifest casually if paths, usernames, database names, or environment names are sensitive.

## Restore Notes

- Restore `postgres.dump` with `pg_restore` into the target Postgres database.
- Extract `file-vault.tar.gz` into the target file-vault Docker volume.
- Extract `user-data.zip` only while the Electron app is closed.
- Do not restore over a running app or active backend writes.

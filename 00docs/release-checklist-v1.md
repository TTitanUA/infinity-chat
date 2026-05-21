# Release Checklist v1

## Preflight Checks

- Confirm `git status --short` is clean except for known unrelated work.
- Confirm Docker Desktop is running.
- Start the local backend stack:

```powershell
npm run docker:dev:up
```

- Confirm service status:

```powershell
npm run docker:dev:ps
```

- Confirm no secrets, local backups, dumps, archives, or generated artifacts are staged.

## Verification Commands

Current ready functionality is summarized in `00docs/v1-ready-functionality.md`. v1.1 file-aware chat work is tracked separately in `00plans/v1-1-rough-implementation-plan.md`.

Run:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
npm run test:e2e:build
```

## Packaging

Create an unpacked Windows directory build:

```powershell
npm run dist:win:dir
```

Expected result: a packaged Windows app directory with an executable.

Unsigned local artifacts use `win.signAndEditExecutable: false`. This avoids `winCodeSign` symlink privilege issues for local unsigned packaging, but it also skips executable metadata, icon, and execution-level editing for those artifacts. `requestedExecutionLevel: asInvoker` remains declarative for future signed builds.

Create the installer artifact:

```powershell
npm run dist
```

Expected result: an NSIS artifact is produced locally with no publish step.

## Packaged Smoke

Run:

```powershell
npm run test:e2e:packaged
```

Expected result: packaged smoke covers setup, health, Chat project creation, message send, and relaunch persistence.

## Backup Check

Before running the export, close the Electron app and wait for background jobs such as ingestion, indexing, and file imports to become idle.

Run:

```powershell
npm run backup:local:v1 -- --user-data "$env:APPDATA\Infinity Chat"
```

The `--user-data` path must already exist and must point to a directory. For clean-machine checks, complete one packaged-app setup first or use a known isolated profile path.

Expected files:

- `postgres.dump`
- `file-vault.tar.gz`
- `user-data.zip` on Windows, including hidden profile files
- `manifest.json`

## Manual Windows Spot Check

- Launch the packaged executable.
- Complete setup.
- Create a `Chat` project.
- Send a message.
- Close and reopen the app, then confirm persistence.
- Open overlays such as health, settings, background jobs, files, and memory where applicable.
- Confirm no secrets, service tokens, connection strings, local backup contents, local paths, or manifest details leak into renderer-visible logs or UI.
- Confirm uninstall/reinstall preserves the profile data; v1 packaging sets `deleteAppDataOnUninstall: false`.

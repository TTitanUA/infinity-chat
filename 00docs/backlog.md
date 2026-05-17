# Infinity Chat Backlog

## Future Storage Options

### Custom data directory

For v1 Stage 2, keep the SQLite database in the default Electron user data directory:

```text
app.getPath('userData')/data/infinity.sqlite
```

Future idea: allow the user to choose a custom data root during setup or in advanced settings.

Potential layout:

```text
<custom-data-root>/
  infinity.sqlite
  files/
  lancedb/
  backups/
```

Notes:

- Store only a small bootstrap config in Electron `userData` if a custom data root is selected.
- Keep `userData/data` as the default for simple first launch.
- Do not use a folder named `databases` under Electron `userData`, because Electron has cleanup behavior related to the old WebSQL directory.
- Revisit this when implementing setup data-location controls, backup/export, or portable mode.

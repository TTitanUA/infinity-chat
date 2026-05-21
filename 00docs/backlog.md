# Infinity Chat Backlog

## Future Storage Options

### Custom data directory

Current post-migration storage baseline:

```text
Postgres: relational state
Qdrant: vector data
file-vault: blobs and files
```

Future idea: allow the user to choose a custom data root during setup or in advanced settings.

Potential layout:

```text
<custom-data-root>/
  postgres/
  qdrant/
  file-vault/
  files/
  backups/
```

Notes:

- Store only a small bootstrap config in Electron `userData` if a custom data root is selected.
- Keep SQLite references limited to legacy import/source data and tests that exercise that import path.
- Revisit this when implementing setup data-location controls, backup/export, or portable mode.

## Future Chat History Performance

### Bounded message window for very large sessions

Current v1 history loading is paginated: the chat screen opens with the newest `messages:listPage`
page and a small `limit`, and older messages are loaded only when the user requests them. This avoids
loading 1,000, 10,000, or 100,000 messages at startup.

Future optimization: cap the number of loaded message pages retained in renderer memory during long
manual history browsing.

Potential direction:

- Keep only a bounded window of pages around the current viewport or search/jump target.
- Evict far-away older/newer pages from React Query cache while preserving enough cursor metadata to
  reload them on demand.
- Preserve bottom-pinned behavior for the newest messages and avoid forcing a full-history fetch when
  restoring a session.
- Keep Postgres queries cursor-based and capped by the IPC/repository limits.
- Add stress tests for sessions with 1,000 / 10,000 / 100,000 stored messages to verify startup does
  not fetch all rows and renderer memory remains bounded after extensive scrolling.

## Future Embedding Runtime

### Production-quality internal embeddings

Product decision: Basic embeddings for memory, semantic search and RAG belong to the app's internal local runtime, not to the selected chat provider.

Current v1 baseline:

- File and memory pipelines use an internal local embedding runtime.
- `provider_models.supports_embeddings` and provider `model_type = 'embedding'` are provider metadata only.
- The create-project Basic flow leaves provider-backed embedding selection out of the user path.
- Qdrant remains rebuildable from Postgres/file-vault canonical data.

Open follow-up:

- Decide whether to deprecate `projects.embedding_model_id`, keep it only for Advanced provider-backed embeddings, or replace it with app-level internal embedding runtime config.
- Pick the production local runtime packaging path for Qwen3-Embedding-0.6B / BGE-M3 class models: bundled asset, downloaded asset, worker, utilityProcess, sidecar, ONNX, llama.cpp or another backend.
- If provider-backed embeddings are ever exposed, gate them behind Advanced/Expert mode and the same external-data warning model as external chat providers.

## v1.1 File-Aware Chat Follow-Up

The next active rough plan is `00plans/v1-1-rough-implementation-plan.md`.

Scope:

- safe file manifest context for inventory questions;
- canonical `referencedFileIds` in chat runtime requests;
- composer `@file` suggestions;
- explicit-file RAG constraints;
- no local path, storage key, token or vector id leaks.

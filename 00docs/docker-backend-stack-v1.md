# Docker Backend Stack v1

## Decision

Infinity Chat v1 moves heavy local services out of the Electron host process and
into Docker. The host app stays responsible for UI, typed IPC, native file
selection, and orchestration. Durable state, semantic indexes, stored file bytes,
and background processing live behind localhost-bound Docker services.

## Final Stack

- Electron host app: renderer, preload, typed IPC, native file picker, local
  orchestration.
- Postgres: canonical application database.
- Qdrant: semantic/vector memory index.
- Custom file-vault: local file byte storage behind a tiny token-protected HTTP
  service.
- Worker container: background parsing, chunking, embedding, indexing, memory
  extraction, story state extraction, and cleanup jobs.

Not included in v1:

- SQLite as canonical state.
- LanceDB.
- pgvector.
- Redis.
- MinIO.

## Port Policy

Any service exposed to the host machine must bind to `127.0.0.1` and use the
`17000-17010` range. The `7000-7010` range is rejected because the IANA service
registry assigns `7000-7009` to AFS services and `7010` to an UPS service.

The `17000-17010` range is also not completely empty: IANA assigns `17007` to
`isode-dua` and `17010` to `ncpu`; public port references also list unofficial
M17 usage on `17000`. Therefore Infinity Chat uses only this subset:

| Host port | Service | Mode | Notes |
| --- | --- | --- | --- |
| `17001` | Postgres | dev/prod | Host app can connect to canonical DB. |
| `17002` | Qdrant HTTP and dashboard | dev/prod | Dashboard is available at `/dashboard`. |
| `17003` | file-vault | dev/prod | Token-protected local file byte service. |
| `17004` | pgAdmin | dev only | Desktop mode, no pgAdmin login screen. |
| `17005` | reserved | future | Keep for a local backend API if needed. |
| `17006` | reserved | future | Keep for worker metrics or diagnostics if needed. |

Do not use `17000`, `17007`, `17010`, or any port in `7000-7010`.

Sources checked during design:

- IANA Service Name and Transport Protocol Port Number Registry:
  https://www.iana.org/assignments/service-names-port-numbers/service-names-port-numbers.xhtml
- Qdrant Web UI documentation:
  https://qdrant.tech/documentation/interfaces/web-ui/
- Docker pgAdmin guide:
  https://docs.docker.com/guides/pgadmin/
- pgAdmin master password documentation:
  https://www.pgadmin.org/docs/pgadmin4/latest/master_password.html

## Dev Compose

`docker-compose.dev.yml` runs the app dependencies with developer defaults:

- Postgres on `127.0.0.1:17001`.
- Qdrant on `127.0.0.1:17002`, including the built-in dashboard at
  `http://127.0.0.1:17002/dashboard`.
- file-vault on `127.0.0.1:17003`.
- pgAdmin on `127.0.0.1:17004`.

pgAdmin runs with:

- `PGADMIN_CONFIG_SERVER_MODE=False` to avoid the pgAdmin login screen.
- `PGADMIN_CONFIG_MASTER_PASSWORD_REQUIRED=False` to avoid the master password
  prompt.
- `PGADMIN_DEFAULT_EMAIL` and `PGADMIN_DEFAULT_PASSWORD` kept only because the
  container bootstrap validates them; users do not log in with these values in
  dev mode.
- `docker/pgadmin/servers.json` copied into the dev pgAdmin image at
  `/pgadmin4/servers.json` to register the dev Postgres server automatically.
- `docker/pgadmin/pgpass` copied into the dev pgAdmin image at `/pgpass` with
  `0600` permissions so libpq accepts it and the registered dev server can
  connect without an interactive password prompt.

The dev credentials are intentionally local-only and must not be reused for
production.

## Developer Workflow

Start the development backend stack with:

```powershell
npm run docker:dev:up
```

Check running services with `npm run docker:dev:ps`. Health checks are available
at `http://127.0.0.1:17003/health` for file-vault and
`http://127.0.0.1:17002/healthz` for Qdrant.

Open pgAdmin at `http://127.0.0.1:17004` and the Qdrant dashboard at
`http://127.0.0.1:17002/dashboard`.

Stop the development stack with:

```powershell
npm run docker:dev:down
```

## Prod Compose

`docker-compose.prod.yml` runs only runtime services:

- Postgres.
- Qdrant.
- file-vault.

It does not expose pgAdmin. Production secrets are required through environment
variables:

- `INFINITY_POSTGRES_PASSWORD`.
- `INFINITY_QDRANT_API_KEY`.
- `INFINITY_FILE_VAULT_TOKEN`.

The production compose file still binds host ports to `127.0.0.1` because the
desktop app is local and should not expose services to the LAN.

## Postgres Role

Postgres is the source of truth for:

- projects, sessions, messages;
- file metadata and ingestion state;
- background jobs and progress;
- story/RP entities;
- story events and timelines;
- story relations;
- long-term memory records;
- settings and local service secrets.

Flexible story fields use `jsonb`, but identity, ownership, lifecycle,
visibility, relationships, and deletion are relational.

## Qdrant Role

Qdrant is the semantic index for:

- file RAG chunks;
- long-term memories;
- story entities;
- story events;
- conversation summaries;
- memory deduplication and semantic retrieval.

Qdrant stores point payloads with stable IDs that point back to Postgres rows.
Postgres remains canonical; Qdrant is rebuildable.

Initial collections:

- `knowledge_chunks`
- `memories`
- `narrative_entities`
- `narrative_events`
- `conversation_context`

## File Vault Role

The custom file-vault stores file bytes in a Docker volume and exposes only a
small localhost HTTP API:

- `PUT /files/:fileId`
- `GET /files/:fileId`
- `HEAD /files/:fileId`
- `DELETE /files/:fileId`
- `GET /health`

Every non-health request requires:

```http
Authorization: Bearer <token>
```

The token is generated by the application on first setup and stored as a hidden
local setting. The same token is passed to the file-vault container.

Postgres stores file metadata. file-vault stores only bytes and returns basic
integrity data such as size and SHA-256.

## Worker Role

The worker container does not need host ports in v1. It connects to Postgres,
Qdrant, and file-vault over the Docker network.

Worker jobs are durable Postgres jobs claimed through row locking. Redis is not
part of v1 because current jobs need auditability, retries, progress, and
canonical state more than high-throughput transient queues.

## Viewer Policy

Dev profile includes viewers:

- Postgres: pgAdmin at `http://127.0.0.1:17004`.
- Qdrant: built-in dashboard at `http://127.0.0.1:17002/dashboard`.

Prod profile does not include pgAdmin. Qdrant remains exposed only on localhost
for the host app, and API-key protection is required.

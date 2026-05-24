# Chat Message Trace Design v1

## Goal

Add a dev-only trace view for assistant messages so developers can inspect how a
specific answer was generated and tune prompt/context assembly.

The trace must answer:

- what provider request was sent to the model;
- which inputs produced that request;
- how memory was retrieved and which memory was used;
- how context segments were assembled, trimmed, dropped, and counted;
- which runtime steps were executed for the answer.

The whole feature is development-only: UI, IPC access, runtime collection, and
database writes must be disabled outside development mode.

For this feature, renderer development mode is `import.meta.env.DEV`. Main
process development mode is any runtime where `process.env.NODE_ENV !==
'production'`. The table may exist in production databases after migration, but
production code must not write trace rows or return trace payloads.

## Decisions

- Use a dedicated trace table, not `app_journal_entries`, as the canonical trace
  store.
- Link every trace to the generated assistant message through
  `assistant_message_id`, and also store `project_id`, `session_id`, and
  `run_id`.
- Store a single structured graph snapshot per assistant answer in JSON.
- Keep journal events as normal operational diagnostics, but do not rely on the
  journal as the trace source.
- Delete traces when the related assistant message, session, or project is
  deleted.
- Do not store provider secrets, API keys, local filesystem paths, raw binary
  data, or unredacted external provider settings.

## Data Model

Add a Postgres migration for a dev trace table:

```sql
CREATE TABLE chat_message_traces (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  assistant_message_id text NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  run_id text NOT NULL,
  graph_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX chat_message_traces_assistant_message_id_idx
  ON chat_message_traces(assistant_message_id);

CREATE INDEX chat_message_traces_run_id_idx
  ON chat_message_traces(run_id);
```

The repository layer should expose:

- `upsertTrace(input)` for replacing a trace snapshot after an answer completes
  or fails;
- `getByAssistantMessageId(input)` for the renderer trace modal;
- `deleteByAssistantMessageId(id)` if explicit cleanup is needed before message
  deletion;
- `deleteBySessionId(id)` and `deleteByProjectId(id)` if existing project/session
  deletion paths do not already rely on database cascades.

## Trace Graph Shape

`graph_json` is a versioned object:

```ts
type ChatMessageTraceGraph = {
  version: 1;
  runId: string;
  projectId: string;
  sessionId: string;
  assistantMessageId: string;
  createdAt: string;
  nodes: ChatMessageTraceNode[];
  edges: ChatMessageTraceEdge[];
};
```

Each node contains:

- stable `id`;
- `kind`, for example `userInput`, `modelSelection`, `memoryRetrieval`,
  `fileRetrieval`, `contextAssembly`, `providerRequest`, `providerResponse`,
  `providerError`, `memoryExtraction`;
- short title;
- status: `pending`, `success`, `skipped`, or `error`;
- safe details JSON;
- optional safe payload JSON for heavier structured data.

Edges express the generation flow, for example:

`userInput -> memoryRetrieval -> contextAssembly -> providerRequest -> providerResponse`.

The provider request node should include the redacted final `messages` array that
was sent to the adapter, plus metadata describing the model, provider kind,
model source, tokenizer source, context budget, and segment origin.

Memory nodes should include retrieval settings, filters, selected ids, dropped
ids, reranker status, summary id, token estimates, and reasons. They should not
store raw memory content beyond safe previews that are already allowed in
dev-only diagnostics.

## Runtime Collection

Add a small main-process trace recorder owned by the chat runtime service. It
collects nodes during a run and persists the graph when the assistant message is
completed or marked as error.

The recorder must be inert unless the main process runs in development mode. In
production it should do no work and perform no database writes.

The recorder should capture:

- normalized user input and referenced file ids;
- selected provider/model and whether it came from session, project, or app
  default;
- memory retrieval input, selected/dropped memory refs, summary refs, reranker
  decision, and budget;
- file retrieval attempt and selected chunks;
- context assembly report and segment decisions;
- final provider request with redacted provider settings and redacted memory
  context content where needed;
- provider response content or provider error, using the same redaction policy as
  current journaling;
- memory extraction policy enqueue/skipped status after completion.

Trace collection must never break chat generation. Any trace persistence failure
should be swallowed and optionally journaled as a warning.

## IPC And Preload

Add a typed IPC endpoint:

```ts
messageTraces:get({
  assistantMessageId: string;
  sessionId: string;
}): ChatMessageTraceDto | null
```

The main handler must:

- return `null` when not in development mode;
- validate that the message belongs to the requested session;
- return only a trace linked to that assistant message;
- keep output schema strict and versioned.

Expose the endpoint through `window.infinity.messageTraces.get`.

## Renderer UI

Assistant message action rows gain a new icon-only `Trace` button immediately
before copy. The button is rendered only when `import.meta.env.DEV` is true.

Clicking the button opens a large shared modal:

- title: `Трейс ответа`;
- loading and error states;
- empty state: `Данных нет`;
- graph/step list showing node order and status;
- detail panel for the selected node with formatted JSON/details.

The first implementation can render the graph as an accessible node list with
edges shown as step relationships. It does not need a canvas or graph layout
library. The data model should still be a graph so a richer visual graph can be
added later without changing storage.

## Cleanup

Trace data must be removed together with its owning data:

- deleting an assistant message removes its trace;
- deleting messages after a rollback/regenerate removes traces for deleted
  assistant messages;
- deleting a session removes all traces in that session;
- deleting a project removes all traces in that project.

Database foreign keys with `ON DELETE CASCADE` are preferred. Service tests
should still cover the user-facing delete paths so regressions are visible even
if the cleanup is implemented by the database.

## Security And Privacy

Although the feature is dev-only, it can contain large and sensitive local
diagnostic data. Rules:

- no API keys or secrets in trace payloads;
- no raw external provider settings beyond safe model/provider ids and kinds;
- no local file paths;
- memory-derived provider responses should follow the existing redaction rule;
- renderer access is limited to one assistant message trace at a time;
- production builds do not collect, persist, expose, or render traces.

## Testing Strategy

- IPC contract test for `messageTraces:get`.
- Repository tests for insert/get and cascade cleanup.
- Runtime service tests for trace creation in development and no trace creation
  in production.
- Runtime service tests that provider request, context assembly, and memory
  retrieval nodes are present when those steps run.
- Message/session/project deletion tests that related traces disappear.
- Renderer tests that the trace button appears only in dev mode, is before copy,
  opens the modal, renders `Данных нет` when no trace exists, and renders nodes
  when trace data exists.
- Typecheck, lint, unit tests, and build remain the final verification gate for
  implementation work.

## Non-Goals

- No production trace collection.
- No canvas or force-directed visual graph in the first implementation.
- No export/import flow.
- No trace retention policy beyond deletion with owning messages, sessions, and
  projects.
- No use of trace data as model context.

## Self-Review

- The design has a single canonical store for trace data.
- Dev-only applies to UI, IPC, runtime collection, and persistence.
- Cleanup is explicit for message, session, and project deletion.
- The first UI is useful without adding a graph rendering dependency.
- Sensitive data handling is aligned with current journal redaction behavior.

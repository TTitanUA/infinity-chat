import { Buffer } from 'node:buffer';
import { DatabaseSync } from 'node:sqlite';
import type { Kysely, Transaction } from 'kysely';
import { jsonb } from '@main/db/json';
import type {
  BackgroundJobRow,
  FileRow,
  InfinityDatabase,
  JsonValue,
  MemoryCandidateRow,
  MemoryItemRow,
  MessageRow,
  ProviderModelRow,
  ProviderRow,
  ProjectRow,
  SessionRow,
  SummaryRow,
} from '@main/db/schema';

export type ImportSqliteToPostgresInput = {
  readonly sqliteDbPath: string;
  readonly postgresDb: Kysely<InfinityDatabase>;
};

export type ImportSqliteToPostgresResult = {
  readonly appSettings: number;
  readonly providers: number;
  readonly providerModels: number;
  readonly projects: number;
  readonly sessions: number;
  readonly messages: number;
  readonly files: number;
  readonly backgroundJobs: number;
  readonly memoryItems: number;
  readonly memoryEvents: number;
  readonly memoryCandidates: number;
  readonly summaries: number;
};

type ImportTransaction = Transaction<InfinityDatabase>;
const LEGACY_IMPORT_BATCH_SIZE = 500;

type LegacyTableName =
  | 'app_settings'
  | 'providers'
  | 'provider_models'
  | 'projects'
  | 'sessions'
  | 'messages'
  | 'files'
  | 'background_jobs'
  | 'memory_items'
  | 'memory_events'
  | 'memory_candidates'
  | 'summaries';

type ChunkInserter<T> = (tx: ImportTransaction, rows: readonly T[]) => Promise<number>;

type LegacyAppSetting = {
  readonly key: string;
  readonly value_json: unknown;
  readonly updated_at: string;
};

type LegacyProvider = {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly base_url: string | null;
  readonly enabled: number | boolean;
  readonly settings_json: unknown;
  readonly created_at: string;
  readonly updated_at: string;
};

type LegacyProviderModel = {
  readonly id: string;
  readonly provider_id: string;
  readonly name: string;
  readonly model_type: string;
  readonly context_window: number | null;
  readonly supports_streaming: number | boolean;
  readonly supports_vision: number | boolean;
  readonly supports_embeddings: number | boolean;
  readonly created_at: string;
  readonly updated_at: string;
};

type LegacyProject = {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly language: string;
  readonly nsfw: number | boolean;
  readonly tags_json: unknown;
  readonly provider_id: string | null;
  readonly chat_model_id: string | null;
  readonly embedding_model_id: string | null;
  readonly settings_json: unknown;
  readonly created_at: string;
  readonly updated_at: string;
  readonly last_opened_at: string | null;
};

type LegacySession = {
  readonly id: string;
  readonly project_id: string;
  readonly title: string;
  readonly status: string;
  readonly settings_json: unknown;
  readonly created_at: string;
  readonly updated_at: string;
  readonly last_message_at: string | null;
};

type LegacyMessage = {
  readonly id: string;
  readonly project_id: string;
  readonly session_id: string;
  readonly order_index: number;
  readonly role: string;
  readonly status: string;
  readonly content: string;
  readonly metadata_json: unknown;
  readonly token_count: number | null;
  readonly created_at: string;
  readonly updated_at: string;
};

type LegacyFile = {
  readonly id: string;
  readonly project_id: string;
  readonly session_id: string | null;
  readonly original_name: string;
  readonly mime_type: string;
  readonly file_path: string;
  readonly sha256: string;
  readonly size_bytes: number;
  readonly status: string;
  readonly metadata_json: unknown;
  readonly created_at: string;
  readonly updated_at: string;
};

type LegacyBackgroundJob = {
  readonly id: string;
  readonly type: string;
  readonly status: string;
  readonly scope_type: string;
  readonly project_id: string | null;
  readonly session_id: string | null;
  readonly file_id: string | null;
  readonly progress: number;
  readonly user_status: string;
  readonly details_json: unknown;
  readonly error_json: unknown | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly started_at: string | null;
  readonly finished_at: string | null;
};

type LegacyMemoryItem = {
  readonly id: string;
  readonly scope_type: string;
  readonly project_id: string | null;
  readonly session_id: string | null;
  readonly type: string;
  readonly status: string;
  readonly priority: number;
  readonly content: string;
  readonly source_type: string;
  readonly source_message_id: string | null;
  readonly source_file_id: string | null;
  readonly pinned: number | boolean;
  readonly confidence: number | null;
  readonly metadata_json: unknown;
  readonly created_at: string;
  readonly updated_at: string;
};

type LegacyMemoryEvent = {
  readonly id: string;
  readonly memory_item_id: string | null;
  readonly project_id: string | null;
  readonly session_id: string | null;
  readonly event_type: string;
  readonly payload_json: unknown;
  readonly created_at: string;
};

type LegacyMemoryCandidate = {
  readonly id: string;
  readonly scope_type: string;
  readonly project_id: string | null;
  readonly session_id: string | null;
  readonly type: string;
  readonly content: string;
  readonly confidence: number | null;
  readonly source_type: string;
  readonly source_message_id: string | null;
  readonly source_file_id: string | null;
  readonly status: string;
  readonly metadata_json: unknown;
  readonly created_at: string;
  readonly updated_at: string;
};

type LegacySummary = {
  readonly id: string;
  readonly project_id: string;
  readonly session_id: string | null;
  readonly kind: string;
  readonly status: string;
  readonly content: string;
  readonly range_start_message_id: string | null;
  readonly range_end_message_id: string | null;
  readonly metadata_json: unknown;
  readonly created_at: string;
  readonly updated_at: string;
};

function sqliteRows<T>(db: DatabaseSync, table: LegacyTableName, offset: number): T[] {
  return db
    .prepare(`SELECT * FROM ${table} ORDER BY rowid LIMIT ? OFFSET ?`)
    .all(LEGACY_IMPORT_BATCH_SIZE, offset) as T[];
}

async function importLegacyTable<T>(
  sqliteDb: DatabaseSync,
  tx: ImportTransaction,
  table: LegacyTableName,
  insertChunk: ChunkInserter<T>,
): Promise<number> {
  let offset = 0;
  let insertedCount = 0;

  while (true) {
    const rows = sqliteRows<T>(sqliteDb, table, offset);

    if (rows.length === 0) {
      return insertedCount;
    }

    insertedCount += await insertChunk(tx, rows);
    offset += rows.length;
  }
}

function observedType(value: unknown): string {
  if (value === null) {
    return 'null';
  }

  if (Buffer.isBuffer(value)) {
    return 'Buffer/blob';
  }

  if (value instanceof Uint8Array) {
    return 'Uint8Array/blob';
  }

  if (Array.isArray(value)) {
    return 'array';
  }

  return typeof value;
}

function parseLegacyJson(table: string, column: string, rowId: string, value: unknown): JsonValue {
  if (typeof value !== 'string') {
    throw new Error(
      `Invalid JSON type in legacy SQLite ${table}.${column} for ${rowId}: expected string, got ${observedType(value)}.`,
    );
  }

  try {
    return JSON.parse(value) as JsonValue;
  } catch (error) {
    throw new Error(`Invalid JSON in legacy SQLite ${table}.${column} for ${rowId}.`, {
      cause: error,
    });
  }
}

function parseNullableLegacyJson(
  table: string,
  column: string,
  rowId: string,
  value: unknown | null,
): JsonValue | null {
  if (value === null) {
    return null;
  }

  return parseLegacyJson(table, column, rowId, value);
}

function sqliteBoolean(
  table: string,
  column: string,
  rowId: string,
  value: number | boolean,
): boolean {
  if (value === true || value === 1) {
    return true;
  }

  if (value === false || value === 0) {
    return false;
  }

  throw new Error(`Invalid SQLite boolean in legacy SQLite ${table}.${column} for ${rowId}.`);
}

async function insertAppSettings(
  tx: ImportTransaction,
  rows: readonly LegacyAppSetting[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  const inserted = await tx
    .insertInto('app_settings')
    .values(
      rows.map((row) => ({
        key: row.key,
        value_json: jsonb(parseLegacyJson('app_settings', 'value_json', row.key, row.value_json)),
        updated_at: row.updated_at,
      })),
    )
    .onConflict((oc) => oc.column('key').doNothing())
    .returning('key')
    .execute();

  return inserted.length;
}

async function insertProviders(
  tx: ImportTransaction,
  rows: readonly LegacyProvider[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  const inserted = await tx
    .insertInto('providers')
    .values(
      rows.map((row) => ({
        id: row.id,
        name: row.name,
        kind: row.kind as ProviderRow['kind'],
        base_url: row.base_url,
        enabled: sqliteBoolean('providers', 'enabled', row.id, row.enabled),
        settings_json: jsonb(
          parseLegacyJson('providers', 'settings_json', row.id, row.settings_json),
        ),
        created_at: row.created_at,
        updated_at: row.updated_at,
      })),
    )
    .onConflict((oc) => oc.column('id').doNothing())
    .returning('id')
    .execute();

  return inserted.length;
}

async function insertProviderModels(
  tx: ImportTransaction,
  rows: readonly LegacyProviderModel[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  const inserted = await tx
    .insertInto('provider_models')
    .values(
      rows.map((row) => ({
        id: row.id,
        provider_id: row.provider_id,
        name: row.name,
        provider_model_id: row.name,
        display_name: row.name,
        model_type: row.model_type as ProviderModelRow['model_type'],
        context_window: row.context_window,
        supports_streaming: sqliteBoolean(
          'provider_models',
          'supports_streaming',
          row.id,
          row.supports_streaming,
        ),
        supports_vision: sqliteBoolean(
          'provider_models',
          'supports_vision',
          row.id,
          row.supports_vision,
        ),
        supports_embeddings: sqliteBoolean(
          'provider_models',
          'supports_embeddings',
          row.id,
          row.supports_embeddings,
        ),
        created_at: row.created_at,
        updated_at: row.updated_at,
      })),
    )
    .onConflict((oc) => oc.column('id').doNothing())
    .returning('id')
    .execute();

  return inserted.length;
}

async function insertProjects(
  tx: ImportTransaction,
  rows: readonly LegacyProject[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  const inserted = await tx
    .insertInto('projects')
    .values(
      rows.map((row) => ({
        id: row.id,
        type: row.type as ProjectRow['type'],
        title: row.title,
        language: row.language,
        nsfw: sqliteBoolean('projects', 'nsfw', row.id, row.nsfw),
        tags_json: jsonb(parseLegacyJson('projects', 'tags_json', row.id, row.tags_json)),
        provider_id: row.provider_id,
        chat_model_id: row.chat_model_id,
        embedding_model_id: row.embedding_model_id,
        settings_json: jsonb(
          parseLegacyJson('projects', 'settings_json', row.id, row.settings_json),
        ),
        created_at: row.created_at,
        updated_at: row.updated_at,
        last_opened_at: row.last_opened_at,
      })),
    )
    .onConflict((oc) => oc.column('id').doNothing())
    .returning('id')
    .execute();

  return inserted.length;
}

async function insertSessions(
  tx: ImportTransaction,
  rows: readonly LegacySession[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  const inserted = await tx
    .insertInto('sessions')
    .values(
      rows.map((row) => ({
        id: row.id,
        project_id: row.project_id,
        title: row.title,
        status: row.status as SessionRow['status'],
        settings_json: jsonb(
          parseLegacyJson('sessions', 'settings_json', row.id, row.settings_json),
        ),
        created_at: row.created_at,
        updated_at: row.updated_at,
        last_message_at: row.last_message_at,
      })),
    )
    .onConflict((oc) => oc.column('id').doNothing())
    .returning('id')
    .execute();

  return inserted.length;
}

async function insertMessages(
  tx: ImportTransaction,
  rows: readonly LegacyMessage[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  const inserted = await tx
    .insertInto('messages')
    .values(
      rows.map((row) => ({
        id: row.id,
        project_id: row.project_id,
        session_id: row.session_id,
        order_index: row.order_index,
        role: row.role as MessageRow['role'],
        status: row.status as MessageRow['status'],
        content: row.content,
        metadata_json: jsonb(
          parseLegacyJson('messages', 'metadata_json', row.id, row.metadata_json),
        ),
        token_count: row.token_count,
        created_at: row.created_at,
        updated_at: row.updated_at,
      })),
    )
    .onConflict((oc) => oc.column('id').doNothing())
    .returning('id')
    .execute();

  return inserted.length;
}

async function insertFiles(tx: ImportTransaction, rows: readonly LegacyFile[]): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  const inserted = await tx
    .insertInto('files')
    .values(
      rows.map((row) => ({
        id: row.id,
        project_id: row.project_id,
        session_id: row.session_id,
        original_name: row.original_name,
        mime_type: row.mime_type,
        file_path: row.file_path,
        storage_key: null,
        kind: 'unknown',
        sha256: row.sha256,
        size_bytes: row.size_bytes,
        status: row.status as FileRow['status'],
        metadata_json: jsonb(parseLegacyJson('files', 'metadata_json', row.id, row.metadata_json)),
        created_at: row.created_at,
        updated_at: row.updated_at,
      })),
    )
    .onConflict((oc) => oc.column('id').doNothing())
    .returning('id')
    .execute();

  return inserted.length;
}

async function insertBackgroundJobs(
  tx: ImportTransaction,
  rows: readonly LegacyBackgroundJob[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  const inserted = await tx
    .insertInto('background_jobs')
    .values(
      rows.map((row) => ({
        id: row.id,
        type: row.type,
        status: row.status as BackgroundJobRow['status'],
        scope_type: row.scope_type as BackgroundJobRow['scope_type'],
        project_id: row.project_id,
        session_id: row.session_id,
        file_id: row.file_id,
        progress: row.progress,
        user_status: row.user_status,
        details_json: jsonb(
          parseLegacyJson('background_jobs', 'details_json', row.id, row.details_json),
        ),
        error_json:
          row.error_json === null
            ? null
            : jsonb(
                parseNullableLegacyJson('background_jobs', 'error_json', row.id, row.error_json),
              ),
        created_at: row.created_at,
        updated_at: row.updated_at,
        started_at: row.started_at,
        finished_at: row.finished_at,
      })),
    )
    .onConflict((oc) => oc.column('id').doNothing())
    .returning('id')
    .execute();

  return inserted.length;
}

async function insertMemoryItems(
  tx: ImportTransaction,
  rows: readonly LegacyMemoryItem[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  const inserted = await tx
    .insertInto('memory_items')
    .values(
      rows.map((row) => ({
        id: row.id,
        scope_type: row.scope_type as MemoryItemRow['scope_type'],
        project_id: row.project_id,
        session_id: row.session_id,
        type: row.type as MemoryItemRow['type'],
        status: row.status as MemoryItemRow['status'],
        priority: row.priority,
        content: row.content,
        source_type: row.source_type as MemoryItemRow['source_type'],
        source_message_id: row.source_message_id,
        source_file_id: row.source_file_id,
        pinned: sqliteBoolean('memory_items', 'pinned', row.id, row.pinned),
        confidence: row.confidence,
        metadata_json: jsonb(
          parseLegacyJson('memory_items', 'metadata_json', row.id, row.metadata_json),
        ),
        created_at: row.created_at,
        updated_at: row.updated_at,
      })),
    )
    .onConflict((oc) => oc.column('id').doNothing())
    .returning('id')
    .execute();

  return inserted.length;
}

async function insertMemoryEvents(
  tx: ImportTransaction,
  rows: readonly LegacyMemoryEvent[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  const inserted = await tx
    .insertInto('memory_events')
    .values(
      rows.map((row) => ({
        id: row.id,
        memory_item_id: row.memory_item_id,
        project_id: row.project_id,
        session_id: row.session_id,
        event_type: row.event_type,
        payload_json: jsonb(
          parseLegacyJson('memory_events', 'payload_json', row.id, row.payload_json),
        ),
        created_at: row.created_at,
      })),
    )
    .onConflict((oc) => oc.column('id').doNothing())
    .returning('id')
    .execute();

  return inserted.length;
}

async function insertMemoryCandidates(
  tx: ImportTransaction,
  rows: readonly LegacyMemoryCandidate[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  const inserted = await tx
    .insertInto('memory_candidates')
    .values(
      rows.map((row) => ({
        id: row.id,
        scope_type: row.scope_type as MemoryCandidateRow['scope_type'],
        project_id: row.project_id,
        session_id: row.session_id,
        type: row.type as MemoryCandidateRow['type'],
        content: row.content,
        confidence: row.confidence,
        source_type: row.source_type as MemoryCandidateRow['source_type'],
        source_message_id: row.source_message_id,
        source_file_id: row.source_file_id,
        status: row.status as MemoryCandidateRow['status'],
        metadata_json: jsonb(
          parseLegacyJson('memory_candidates', 'metadata_json', row.id, row.metadata_json),
        ),
        created_at: row.created_at,
        updated_at: row.updated_at,
      })),
    )
    .onConflict((oc) => oc.column('id').doNothing())
    .returning('id')
    .execute();

  return inserted.length;
}

async function insertSummaries(
  tx: ImportTransaction,
  rows: readonly LegacySummary[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  const inserted = await tx
    .insertInto('summaries')
    .values(
      rows.map((row) => ({
        id: row.id,
        project_id: row.project_id,
        session_id: row.session_id,
        kind: row.kind as SummaryRow['kind'],
        status: row.status as SummaryRow['status'],
        content: row.content,
        range_start_message_id: row.range_start_message_id,
        range_end_message_id: row.range_end_message_id,
        metadata_json: jsonb(
          parseLegacyJson('summaries', 'metadata_json', row.id, row.metadata_json),
        ),
        created_at: row.created_at,
        updated_at: row.updated_at,
      })),
    )
    .onConflict((oc) => oc.column('id').doNothing())
    .returning('id')
    .execute();

  return inserted.length;
}

export async function importSqliteToPostgres(
  input: ImportSqliteToPostgresInput,
): Promise<ImportSqliteToPostgresResult> {
  const sqliteDb = new DatabaseSync(input.sqliteDbPath, {
    readOnly: true,
    enableForeignKeyConstraints: true,
  });

  try {
    return await input.postgresDb.transaction().execute(async (tx) => ({
      appSettings: await importLegacyTable(sqliteDb, tx, 'app_settings', insertAppSettings),
      providers: await importLegacyTable(sqliteDb, tx, 'providers', insertProviders),
      providerModels: await importLegacyTable(
        sqliteDb,
        tx,
        'provider_models',
        insertProviderModels,
      ),
      projects: await importLegacyTable(sqliteDb, tx, 'projects', insertProjects),
      sessions: await importLegacyTable(sqliteDb, tx, 'sessions', insertSessions),
      messages: await importLegacyTable(sqliteDb, tx, 'messages', insertMessages),
      files: await importLegacyTable(sqliteDb, tx, 'files', insertFiles),
      backgroundJobs: await importLegacyTable(
        sqliteDb,
        tx,
        'background_jobs',
        insertBackgroundJobs,
      ),
      memoryItems: await importLegacyTable(sqliteDb, tx, 'memory_items', insertMemoryItems),
      memoryEvents: await importLegacyTable(sqliteDb, tx, 'memory_events', insertMemoryEvents),
      memoryCandidates: await importLegacyTable(
        sqliteDb,
        tx,
        'memory_candidates',
        insertMemoryCandidates,
      ),
      summaries: await importLegacyTable(sqliteDb, tx, 'summaries', insertSummaries),
    }));
  } finally {
    sqliteDb.close();
  }
}

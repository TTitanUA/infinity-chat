import type { ColumnType, Insertable, Selectable, Updateable } from 'kysely';

export type TimestampColumn = ColumnType<string, string | undefined, string | undefined>;
export type NullableTimestampColumn = ColumnType<
  string | null,
  string | null | undefined,
  string | null
>;
export type JsonTextColumn = ColumnType<string, string | undefined, string>;
export type BooleanIntColumn = ColumnType<0 | 1, 0 | 1 | undefined, 0 | 1>;

export interface InfinityDatabase {
  _migrations: MigrationsTable;
  app_settings: AppSettingsTable;
  providers: ProvidersTable;
  provider_models: ProviderModelsTable;
  projects: ProjectsTable;
  sessions: SessionsTable;
  messages: MessagesTable;
  files: FilesTable;
  file_chunks: FileChunksTable;
  background_jobs: BackgroundJobsTable;
  memory_events: MemoryEventsTable;
  memory_items: MemoryItemsTable;
  memory_candidates: MemoryCandidatesTable;
  summaries: SummariesTable;
}

export interface MigrationsTable {
  id: string;
  name: string;
  checksum: string;
  applied_at: TimestampColumn;
}

export interface AppSettingsTable {
  key: string;
  value_json: JsonTextColumn;
  updated_at: TimestampColumn;
}

export interface ProvidersTable {
  id: string;
  name: string;
  kind: 'mock' | 'openai-compatible';
  base_url: string | null;
  enabled: BooleanIntColumn;
  settings_json: JsonTextColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface ProviderModelsTable {
  id: string;
  provider_id: string;
  name: string;
  model_type: 'chat' | 'embedding' | 'vision';
  context_window: number | null;
  supports_streaming: BooleanIntColumn;
  supports_vision: BooleanIntColumn;
  supports_embeddings: BooleanIntColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface ProjectsTable {
  id: string;
  type: 'chat' | 'interactive-story' | 'roleplay';
  title: string;
  language: string;
  nsfw: BooleanIntColumn;
  tags_json: JsonTextColumn;
  provider_id: string | null;
  chat_model_id: string | null;
  embedding_model_id: string | null;
  settings_json: JsonTextColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
  last_opened_at: NullableTimestampColumn;
}

export interface SessionsTable {
  id: string;
  project_id: string;
  title: string;
  status: 'active' | 'archived';
  settings_json: JsonTextColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
  last_message_at: NullableTimestampColumn;
}

export interface MessagesTable {
  id: string;
  project_id: string;
  session_id: string;
  order_index: number;
  role: 'system' | 'user' | 'assistant' | 'tool';
  status: 'pending' | 'streaming' | 'complete' | 'error';
  content: string;
  metadata_json: JsonTextColumn;
  token_count: number | null;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface FilesTable {
  id: string;
  project_id: string;
  session_id: string | null;
  original_name: string;
  mime_type: string;
  file_path: string;
  sha256: string;
  size_bytes: number;
  status: 'registered' | 'parsing' | 'chunking' | 'embedding' | 'indexed' | 'error';
  metadata_json: JsonTextColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface FileChunksTable {
  id: string;
  file_id: string;
  project_id: string;
  session_id: string | null;
  chunk_index: number;
  content: string;
  token_estimate: number;
  char_start: number;
  char_end: number;
  embedding_status: 'pending' | 'embedded' | 'error';
  vector_id: string | null;
  metadata_json: JsonTextColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface BackgroundJobsTable {
  id: string;
  type: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  scope_type: 'app' | 'project' | 'session' | 'file';
  project_id: string | null;
  session_id: string | null;
  file_id: string | null;
  progress: number;
  user_status: string;
  details_json: JsonTextColumn;
  error_json: string | null;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
  started_at: NullableTimestampColumn;
  finished_at: NullableTimestampColumn;
}

export interface MemoryItemsTable {
  id: string;
  scope_type: 'user' | 'project' | 'session' | 'file';
  project_id: string | null;
  session_id: string | null;
  type: 'fact' | 'preference' | 'rule' | 'note' | 'project-state' | 'session-state';
  status: 'active' | 'archived' | 'deleted';
  priority: number;
  content: string;
  source_type: 'manual' | 'message' | 'file' | 'summary';
  source_message_id: string | null;
  source_file_id: string | null;
  pinned: BooleanIntColumn;
  confidence: number | null;
  metadata_json: JsonTextColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface MemoryEventsTable {
  id: string;
  memory_item_id: string | null;
  project_id: string | null;
  session_id: string | null;
  event_type: string;
  payload_json: JsonTextColumn;
  created_at: TimestampColumn;
}

export interface MemoryCandidatesTable {
  id: string;
  scope_type: 'user' | 'project' | 'session' | 'file';
  project_id: string | null;
  session_id: string | null;
  type: 'fact' | 'preference' | 'rule' | 'note' | 'project-state' | 'session-state';
  content: string;
  confidence: number | null;
  source_type: 'message' | 'file' | 'summary';
  source_message_id: string | null;
  source_file_id: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'edited';
  metadata_json: JsonTextColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface SummariesTable {
  id: string;
  project_id: string;
  session_id: string | null;
  kind: 'session' | 'range' | 'project';
  status: 'active' | 'stale' | 'archived';
  content: string;
  range_start_message_id: string | null;
  range_end_message_id: string | null;
  metadata_json: JsonTextColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export type AppSettingRow = Selectable<AppSettingsTable>;
export type NewAppSettingRow = Insertable<AppSettingsTable>;
export type AppSettingUpdate = Updateable<AppSettingsTable>;
export type ProviderRow = Selectable<ProvidersTable>;
export type NewProviderRow = Insertable<ProvidersTable>;
export type ProviderUpdate = Updateable<ProvidersTable>;
export type ProviderModelRow = Selectable<ProviderModelsTable>;
export type NewProviderModelRow = Insertable<ProviderModelsTable>;
export type ProjectRow = Selectable<ProjectsTable>;
export type NewProjectRow = Insertable<ProjectsTable>;
export type ProjectUpdate = Updateable<ProjectsTable>;
export type SessionRow = Selectable<SessionsTable>;
export type NewSessionRow = Insertable<SessionsTable>;
export type SessionUpdate = Updateable<SessionsTable>;
export type MessageRow = Selectable<MessagesTable>;
export type NewMessageRow = Insertable<MessagesTable>;
export type MessageUpdate = Updateable<MessagesTable>;
export type FileRow = Selectable<FilesTable>;
export type NewFileRow = Insertable<FilesTable>;
export type FileChunkRow = Selectable<FileChunksTable>;
export type NewFileChunkRow = Insertable<FileChunksTable>;
export type BackgroundJobRow = Selectable<BackgroundJobsTable>;
export type NewBackgroundJobRow = Insertable<BackgroundJobsTable>;
export type BackgroundJobUpdate = Updateable<BackgroundJobsTable>;
export type MemoryItemRow = Selectable<MemoryItemsTable>;
export type NewMemoryItemRow = Insertable<MemoryItemsTable>;
export type MemoryEventRow = Selectable<MemoryEventsTable>;
export type NewMemoryEventRow = Insertable<MemoryEventsTable>;
export type MemoryCandidateRow = Selectable<MemoryCandidatesTable>;
export type NewMemoryCandidateRow = Insertable<MemoryCandidatesTable>;
export type SummaryRow = Selectable<SummariesTable>;
export type NewSummaryRow = Insertable<SummariesTable>;

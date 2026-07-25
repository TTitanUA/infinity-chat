import type { ColumnType, Insertable, Selectable, Updateable } from 'kysely';
import type {
  StorySubjectiveKind,
  StorySubjectiveProposalStatus,
  StorySubjectiveScope,
  StorySubjectiveSource,
} from '@shared/story-subjective';

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { readonly [key: string]: JsonValue };

export type TimestampValue = Date | string;
export type TimestampColumn = ColumnType<
  TimestampValue,
  TimestampValue | undefined,
  TimestampValue | undefined
>;
export type NullableTimestampColumn = ColumnType<
  TimestampValue | null,
  TimestampValue | null | undefined,
  TimestampValue | null
>;
export type JsonColumn = ColumnType<JsonValue, JsonValue | undefined, JsonValue>;
export type NullableJsonColumn = ColumnType<
  JsonValue | null,
  JsonValue | null | undefined,
  JsonValue | null
>;
export type BooleanColumn = ColumnType<boolean, boolean | undefined, boolean>;

export interface InfinityDatabase {
  schema_migrations: MigrationsTable;
  app_settings: AppSettingsTable;
  providers: ProvidersTable;
  provider_models: ProviderModelsTable;
  projects: ProjectsTable;
  project_ai_chat_settings: ProjectAiChatSettingsTable;
  sessions: SessionsTable;
  messages: MessagesTable;
  chat_message_traces: ChatMessageTracesTable;
  files: FilesTable;
  file_chunks: FileChunksTable;
  background_jobs: BackgroundJobsTable;
  memory_events: MemoryEventsTable;
  memory_items: MemoryItemsTable;
  memory_candidates: MemoryCandidatesTable;
  summaries: SummariesTable;
  story_entity_kinds: StoryEntityKindsTable;
  story_entities: StoryEntitiesTable;
  story_entity_profile_fields: StoryEntityProfileFieldsTable;
  story_profile_field_groups: StoryProfileFieldGroupsTable;
  story_attribute_library: StoryAttributeLibraryTable;
  story_attribute_library_groups: StoryAttributeLibraryGroupsTable;
  story_events: StoryEventsTable;
  story_event_entities: StoryEventEntitiesTable;
  story_relations: StoryRelationsTable;
  story_relation_history: StoryRelationHistoryTable;
  story_attribute_history: StoryAttributeHistoryTable;
  story_state_snapshots: StoryStateSnapshotsTable;
  story_state_deltas: StoryStateDeltasTable;
  story_entity_revisions: StoryEntityRevisionsTable;
  story_subjective_states: StorySubjectiveStatesTable;
  story_subjective_proposals: StorySubjectiveProposalsTable;
  story_subjective_preimages: StorySubjectivePreimagesTable;
  app_journal_entries: AppJournalEntriesTable;
  copilot_proposals: CopilotProposalsTable;
}

export interface MigrationsTable {
  id: string;
  name: string;
  checksum: string;
  applied_at: TimestampColumn;
}

export interface AppSettingsTable {
  key: string;
  value_json: JsonColumn;
  updated_at: TimestampColumn;
}

export interface ProvidersTable {
  id: string;
  name: string;
  kind: 'mock' | 'openai-compatible';
  base_url: string | null;
  enabled: BooleanColumn;
  settings_json: JsonColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface ProviderModelsTable {
  id: string;
  provider_id: string;
  name: string;
  provider_model_id: string;
  display_name: string;
  model_type: 'chat' | 'embedding' | 'vision' | 'reranker';
  context_window: number | null;
  tokenizer_profile_json: JsonColumn;
  settings_json: JsonColumn;
  supports_streaming: BooleanColumn;
  supports_vision: BooleanColumn;
  supports_embeddings: BooleanColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface ProjectsTable {
  id: string;
  type: 'chat' | 'interactive-story' | 'roleplay';
  title: string;
  language: string;
  nsfw: BooleanColumn;
  tags_json: JsonColumn;
  status: ColumnType<
    'active' | 'archived',
    'active' | 'archived' | undefined,
    'active' | 'archived'
  >;
  provider_id: string | null;
  chat_model_id: string | null;
  embedding_model_id: string | null;
  reranker_model_id?: string | null;
  settings_json: JsonColumn;
  // Хребет времени (Ф0): проектный монотонный счётчик завершённых сцен. Продвигается на завершении.
  story_time_clock: ColumnType<number, number | undefined, number>;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
  last_opened_at: NullableTimestampColumn;
}

export interface ProjectAiChatSettingsTable {
  id: string;
  project_id: string;
  chat_key: string;
  provider_id: string | null;
  chat_model_id: string | null;
  temperature: ColumnType<number, number | undefined, number>;
  top_p: ColumnType<number, number | undefined, number>;
  settings_json: JsonColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface SessionsTable {
  id: string;
  project_id: string;
  title: string;
  status: 'active' | 'archived';
  settings_json: JsonColumn;
  // Хребет времени (Ф0): позиция сцены в проектной хронологии (null = сцена в процессе, ещё не
  // помещена в историю) + опциональная in-world метка для показа.
  story_time_ordinal: ColumnType<number | null, number | null | undefined, number | null>;
  story_time_label: ColumnType<string | null, string | null | undefined, string | null>;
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
  metadata_json: JsonColumn;
  token_count: number | null;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface ChatMessageTracesTable {
  id: string;
  project_id: string;
  session_id: string;
  assistant_message_id: string;
  run_id: string;
  graph_json: JsonColumn;
  created_at: TimestampColumn;
}

export interface FilesTable {
  id: string;
  project_id: string;
  session_id: string | null;
  original_name: string;
  mime_type: string;
  file_path: string;
  storage_key: string | null;
  kind: 'unknown' | 'rag-text' | 'image-attachment';
  sha256: string;
  size_bytes: number;
  status: 'registered' | 'parsing' | 'chunking' | 'embedding' | 'indexed' | 'error';
  metadata_json: JsonColumn;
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
  metadata_json: JsonColumn;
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
  details_json: JsonColumn;
  error_json: NullableJsonColumn;
  priority: ColumnType<number, number | undefined, number>;
  run_after: TimestampColumn;
  attempts: ColumnType<number, number | undefined, number>;
  max_attempts: ColumnType<number, number | undefined, number>;
  locked_by: string | null;
  locked_at: NullableTimestampColumn;
  result_json: NullableJsonColumn;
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
  pinned: BooleanColumn;
  confidence: number | null;
  metadata_json: JsonColumn;
  // Модель знания памяти (Ф-M0): {all, holders[]} — кто этот факт знает. Дефолт мирознаемо; новую память
  // write-side скоупит по воспринявшим. Резолв на чтении — общий firewall (selectStoryCandidatesForSubject).
  reach_json: JsonColumn;
  // Позиция версии факта в сюжетной хронологии (= ординал сцены, Ф4b). NULL — память не из завершения.
  story_time_ordinal: ColumnType<number | null, number | null | undefined, number | null>;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface MemoryEventsTable {
  id: string;
  memory_item_id: string | null;
  project_id: string | null;
  session_id: string | null;
  event_type: string;
  payload_json: JsonColumn;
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
  metadata_json: JsonColumn;
  // Модель знания памяти (Ф-M0): кандидат несёт reach; при approve копируется в memory_items.reach_json.
  reach_json: JsonColumn;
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
  metadata_json: JsonColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface StoryEntityKindsTable {
  id: string;
  label: string;
  created_at: TimestampColumn;
}

export interface StoryEntitiesTable {
  id: string;
  project_id: string;
  kind_id:
    | 'character'
    | 'location'
    | 'faction'
    | 'item'
    | 'quest'
    | 'rule'
    | 'species'
    | 'magic-system';
  label: string;
  ref_slug: string;
  summary: string;
  // Легаси-колонка: снос entity-visibility — рантайм её больше не читает/не пишет смыслово
  // (INSERT кладёт константу, UPDATE не трогает). Колонка НЕ удалена из БД (миграций нет).
  visibility: 'private' | 'assistant-visible' | 'user-visible';
  status: 'active' | 'archived' | 'deleted';
  attributes_json: JsonColumn;
  attribute_visibility_json: JsonColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface StoryEntityProfileFieldsTable {
  id: string;
  project_id: string;
  kind_id: StoryEntitiesTable['kind_id'];
  key: string;
  label: string;
  description: string;
  field_type: 'short_text' | 'tag_list' | 'number' | 'select';
  value_format:
    | 'free_text'
    | 'sd_visual_tags'
    | 'compact_tags'
    | 'range'
    | 'number'
    | 'enum_one'
    | 'enum_many';
  storage_path: string;
  is_system: BooleanColumn;
  is_enabled: BooleanColumn;
  is_required: BooleanColumn;
  include_in_context: BooleanColumn;
  gender_scope: ColumnType<
    'all' | 'male' | 'female',
    'all' | 'male' | 'female' | undefined,
    'all' | 'male' | 'female'
  >;
  default_visibility: ColumnType<
    'public' | 'private',
    'public' | 'private' | undefined,
    'public' | 'private'
  >;
  sort_order: ColumnType<number, number | undefined, number>;
  prompt_hint: string;
  settings_json: JsonColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

// Справочник категорий (групп) полей профиля per-project + kind: правда о категориях проекта, на
// которую ссылается `story_entity_profile_fields.settings_json.group` (по key, не по FK — settings
// остаётся непрозрачным JSON). Сиды для новых проектов и опции library-редактора берут дефолты из
// `@shared/story-profile-field-groups` (STORY_DEFAULT_FIELD_GROUP_SEEDS).
export interface StoryProfileFieldGroupsTable {
  id: string;
  project_id: string;
  kind_id: StoryEntitiesTable['kind_id'];
  key: string;
  label: string;
  sort_order: ColumnType<number, number | undefined, number>;
  // Миграция 0039: дефолтные сидовые категории защищены от переименования/удаления (не от
  // пересортировки — порядок это свойство списка, а не категории).
  is_system: ColumnType<boolean, boolean | undefined, boolean>;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface StoryAttributeLibraryTable {
  id: string;
  kind_id: StoryEntitiesTable['kind_id'];
  key: string;
  label: string;
  description: string;
  field_type: StoryEntityProfileFieldsTable['field_type'];
  value_format: StoryEntityProfileFieldsTable['value_format'];
  gender_scope: ColumnType<
    'all' | 'male' | 'female',
    'all' | 'male' | 'female' | undefined,
    'all' | 'male' | 'female'
  >;
  default_visibility: ColumnType<
    'public' | 'private',
    'public' | 'private' | undefined,
    'public' | 'private'
  >;
  include_in_context: BooleanColumn;
  is_required: BooleanColumn;
  is_nsfw: BooleanColumn;
  prompt_hint: string;
  settings_json: JsonColumn;
  sort_order: ColumnType<number, number | undefined, number>;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

// Миграция 0041: глобальный (без project_id) справочник категорий атрибутов библиотеки — аналог
// StoryProfileFieldGroupsTable, но проектной привязки нет (библиотека глобальная). is_system
// защищает 4 дефолтные character-категории от переименования/удаления (симметрично проектной модели).
export interface StoryAttributeLibraryGroupsTable {
  id: string;
  kind_id: StoryEntitiesTable['kind_id'];
  key: string;
  label: string;
  sort_order: ColumnType<number, number | undefined, number>;
  is_system: ColumnType<boolean, boolean | undefined, boolean>;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

export interface StoryEventsTable {
  id: string;
  project_id: string;
  session_id: string | null;
  scene_key: string | null;
  // story_time — свободнотекстовая in-world метка; story_time_ordinal — структурная позиция события
  // (= ординал его сцены), авторитетная хронология (Ф0).
  story_time: string | null;
  story_time_ordinal: ColumnType<number | null, number | null | undefined, number | null>;
  status: 'draft' | 'canon' | 'alternate' | 'archived';
  summary: string;
  source_message_id: string | null;
  attributes_json: JsonColumn;
  // Модель знания события (0049): {all, holders[]} — кто знает, что это произошло. Дефолт мирознаемо;
  // новое событие завершения скоупится по свидетелям сцены. Резолв на чтении — buildStoryCanonContext.
  reach_json: JsonColumn;
  created_at: TimestampColumn;
}

export interface StoryEventEntitiesTable {
  event_id: string;
  entity_id: string;
  role: string;
}

export interface StoryRelationsTable {
  id: string;
  project_id: string;
  // source = holder: связь односторонняя, от лица holder'а (Ф2). target — о ком.
  source_entity_id: string;
  target_entity_id: string;
  relation_type: string;
  status: 'active' | 'archived' | 'deleted';
  // Модель знания связи (Ф2): {all, holders[]} — кто её знает. Заменил enum visibility; strength выпилен.
  reach_json: JsonColumn;
  attributes_json: JsonColumn;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

// История связи (Ф2b): снапшот состояния связи в точке, где сцена её изменила, со штампом ординала
// хребта времени. story_relations держит текущее значение; эта таблица — цепочку прошлых состояний.
export interface StoryRelationHistoryTable {
  id: string;
  project_id: string;
  relation_id: string;
  story_time_ordinal: number;
  source_session_id: string;
  source_scene_key: string;
  op: 'create' | 'update';
  relation_type: string;
  reach_json: JsonColumn;
  summary: string | null;
  created_at: TimestampColumn;
}

// История атрибута (Fix 10-real Шаг 2): снапшот значения durable-атрибута сущности в точке, где сцена
// его изменила, со штампом ординала хребта времени. story_entities.attributes_json держит текущее
// значение; эта таблица — цепочку прошлых значений. Зеркалит StoryRelationHistoryTable, но ключ
// снимка — (entity_id, attribute_key) и поля-значения обычный текст (без jsonb-reach).
export interface StoryAttributeHistoryTable {
  id: string;
  project_id: string;
  entity_id: string;
  attribute_key: string;
  story_time_ordinal: number;
  source_session_id: string;
  source_scene_key: string;
  op: 'create' | 'update';
  value: string;
  visibility: 'public' | 'private';
  note: string | null;
  created_at: TimestampColumn;
}

export interface StoryStateSnapshotsTable {
  id: string;
  project_id: string;
  session_id: string;
  source_message_id: string | null;
  revision: number;
  state_json: JsonColumn;
  created_at: TimestampColumn;
}

export interface StoryStateDeltasTable {
  id: string;
  project_id: string;
  session_id: string;
  user_message_id: string;
  assistant_message_id: string;
  base_snapshot_id: string | null;
  resulting_snapshot_id: string;
  delta_json: JsonColumn;
  created_at: TimestampColumn;
}

export interface StoryEntityRevisionsTable {
  id: string;
  project_id: string;
  source_session_id: string;
  source_scene_key: string;
  target_kind: 'entity' | 'relation' | 'subjective';
  target_id: string;
  op: 'create' | 'update';
  delta_json: JsonColumn;
  applied_at: TimestampColumn;
}

export interface StorySubjectiveStatesTable {
  id: string;
  project_id: string;
  session_id: string;
  scope: ColumnType<
    StorySubjectiveScope,
    StorySubjectiveScope | undefined,
    StorySubjectiveScope
  >;
  holder_entity_id: string;
  target_entity_id: string | null;
  target_entity_identity: ColumnType<string, never, never>;
  kind: StorySubjectiveKind;
  state_key: string;
  value_json: JsonColumn;
  confidence: number;
  evidence_json: JsonColumn;
  source_message_id: string | null;
  source: StorySubjectiveSource;
  created_at: TimestampColumn;
  updated_at: TimestampColumn;
}

// Pre-image журнал durable-субъективки (откат перегенерации): прежняя строка состояния на момент
// «Применить» предложения хода. previous_state_json NULL — состояния до применения не было
// (откат = удалить строку по identity).
export interface StorySubjectivePreimagesTable {
  id: string;
  project_id: string;
  session_id: string;
  assistant_message_id: string;
  holder_entity_id: string;
  target_entity_id: string | null;
  kind: StorySubjectiveKind;
  state_key: string;
  previous_state_json: JsonColumn | null;
  created_at: TimestampColumn;
}

export interface StorySubjectiveProposalsTable {
  id: string;
  project_id: string;
  session_id: string;
  holder_entity_id: string;
  target_entity_id: string | null;
  kind: StorySubjectiveKind;
  state_key: string;
  proposed_value_json: JsonColumn;
  confidence: number;
  evidence_json: JsonColumn;
  source_message_id: string | null;
  turn_run_id: string | null;
  user_message_id: string | null;
  assistant_message_id: string | null;
  source: StorySubjectiveSource;
  rationale: string;
  status: ColumnType<
    StorySubjectiveProposalStatus,
    StorySubjectiveProposalStatus | undefined,
    StorySubjectiveProposalStatus
  >;
  created_at: TimestampColumn;
  resolved_at: NullableTimestampColumn;
}

export interface AppJournalEntriesTable {
  id: string;
  created_at: TimestampColumn;
  level: 'trace' | 'debug' | 'info' | 'warn' | 'error';
  source:
    | 'main'
    | 'preload'
    | 'renderer'
    | 'ipc'
    | 'job'
    | 'provider'
    | 'file-vault'
    | 'qdrant'
    | 'db';
  area: string;
  event: string;
  message: string;
  project_id: string | null;
  session_id: string | null;
  file_id: string | null;
  job_id: string | null;
  provider_id: string | null;
  run_id: string | null;
  correlation_id: string | null;
  duration_ms: number | null;
  details_json: JsonColumn;
  payload_json: NullableJsonColumn;
  error_json: NullableJsonColumn;
}

// Соавтор Ф4: тред живёт как sessions (settings_json.kind = 'copilot-thread'); эта таблица —
// только типизированные предложения треда, применяемые серверными кодекс-сервисами.
export interface CopilotProposalsTable {
  id: string;
  project_id: string;
  thread_session_id: string;
  message_id: string | null;
  kind: string;
  payload_json: JsonColumn;
  status: ColumnType<
    'pending' | 'accepted' | 'rejected',
    'pending' | 'accepted' | 'rejected' | undefined,
    'pending' | 'accepted' | 'rejected'
  >;
  provenance_json: JsonColumn;
  applied_at: NullableTimestampColumn;
  error: string | null;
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
export type ProjectAiChatSettingsRow = Selectable<ProjectAiChatSettingsTable>;
export type NewProjectAiChatSettingsRow = Insertable<ProjectAiChatSettingsTable>;
export type SessionRow = Selectable<SessionsTable>;
export type NewSessionRow = Insertable<SessionsTable>;
export type SessionUpdate = Updateable<SessionsTable>;
export type MessageRow = Selectable<MessagesTable>;
export type NewMessageRow = Insertable<MessagesTable>;
export type MessageUpdate = Updateable<MessagesTable>;
export type ChatMessageTraceRow = Selectable<ChatMessageTracesTable>;
export type NewChatMessageTraceRow = Insertable<ChatMessageTracesTable>;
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
export type StoryEntityKindRow = Selectable<StoryEntityKindsTable>;
export type StoryEntityRow = Selectable<StoryEntitiesTable>;
export type NewStoryEntityRow = Insertable<StoryEntitiesTable>;
export type StoryEntityProfileFieldRow = Selectable<StoryEntityProfileFieldsTable>;
export type NewStoryEntityProfileFieldRow = Insertable<StoryEntityProfileFieldsTable>;
export type StoryEntityProfileFieldUpdate = Updateable<StoryEntityProfileFieldsTable>;
export type StoryProfileFieldGroupRow = Selectable<StoryProfileFieldGroupsTable>;
export type NewStoryProfileFieldGroupRow = Insertable<StoryProfileFieldGroupsTable>;
export type StoryAttributeLibraryRow = Selectable<StoryAttributeLibraryTable>;
export type NewStoryAttributeLibraryRow = Insertable<StoryAttributeLibraryTable>;
export type StoryAttributeLibraryUpdate = Updateable<StoryAttributeLibraryTable>;
export type StoryAttributeLibraryGroupRow = Selectable<StoryAttributeLibraryGroupsTable>;
export type NewStoryAttributeLibraryGroupRow = Insertable<StoryAttributeLibraryGroupsTable>;
export type StoryEventRow = Selectable<StoryEventsTable>;
export type NewStoryEventRow = Insertable<StoryEventsTable>;
export type StoryEventEntityRow = Selectable<StoryEventEntitiesTable>;
export type NewStoryEventEntityRow = Insertable<StoryEventEntitiesTable>;
export type StoryRelationRow = Selectable<StoryRelationsTable>;
export type NewStoryRelationRow = Insertable<StoryRelationsTable>;
export type StoryRelationHistoryRow = Selectable<StoryRelationHistoryTable>;
export type NewStoryRelationHistoryRow = Insertable<StoryRelationHistoryTable>;
export type StoryAttributeHistoryRow = Selectable<StoryAttributeHistoryTable>;
export type NewStoryAttributeHistoryRow = Insertable<StoryAttributeHistoryTable>;
export type StoryStateSnapshotRow = Selectable<StoryStateSnapshotsTable>;
export type NewStoryStateSnapshotRow = Insertable<StoryStateSnapshotsTable>;
export type StoryStateDeltaRow = Selectable<StoryStateDeltasTable>;
export type NewStoryStateDeltaRow = Insertable<StoryStateDeltasTable>;
export type StoryEntityRevisionRow = Selectable<StoryEntityRevisionsTable>;
export type NewStoryEntityRevisionRow = Insertable<StoryEntityRevisionsTable>;
export type StorySubjectiveStateRow = Selectable<StorySubjectiveStatesTable>;
export type NewStorySubjectiveStateRow = Insertable<StorySubjectiveStatesTable>;
export type StorySubjectiveProposalRow = Selectable<StorySubjectiveProposalsTable>;
export type NewStorySubjectiveProposalRow = Insertable<StorySubjectiveProposalsTable>;
export type StorySubjectivePreimageRow = Selectable<StorySubjectivePreimagesTable>;
export type AppJournalEntryRow = Selectable<AppJournalEntriesTable>;
export type NewAppJournalEntryRow = Insertable<AppJournalEntriesTable>;
export type CopilotProposalRow = Selectable<CopilotProposalsTable>;
export type NewCopilotProposalRow = Insertable<CopilotProposalsTable>;
export type CopilotProposalUpdate = Updateable<CopilotProposalsTable>;

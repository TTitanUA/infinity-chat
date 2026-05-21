import { decodeJson } from '@main/db/json';
import { redactOpenAiCompatibleSettings } from '@main/providers/openai-compatible-settings';
import type {
  BackgroundJobRow,
  FileRow,
  MemoryCandidateRow,
  MemoryEventRow,
  MemoryItemRow,
  MessageRow,
  ProjectRow,
  ProviderModelRow,
  ProviderRow,
  SessionRow,
} from '@main/db/schema';
import type { IpcResponse, JsonValue } from '@shared/ipc';

type ProjectDto = NonNullable<IpcResponse<'projects:get'>>;
type SessionDto = NonNullable<IpcResponse<'sessions:get'>>;
type JsonObject = { readonly [key: string]: JsonValue };

const internalMemoryCandidateMetadataKeys = new Set([
  'accesstoken',
  'apikey',
  'authorization',
  'extractionkey',
  'localpath',
  'normalizedcontent',
  'password',
  'providersettings',
  'qdrantpointid',
  'rawprovidersettings',
  'refreshtoken',
  'secret',
  'settings',
  'token',
]);

function decodeJsonValue(value: unknown): JsonValue {
  return decodeJson<JsonValue>(value);
}

function mapTimestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function mapNullableTimestamp(value: Date | string | null): string | null {
  return value === null ? null : mapTimestamp(value);
}

function mapDbBoolean(value: unknown): boolean {
  return value === true || value === 1;
}

function redactProviderSettings(row: ProviderRow): JsonValue {
  const value = decodeJsonValue(row.settings_json);

  if (row.kind === 'openai-compatible') {
    return redactOpenAiCompatibleSettings(value);
  }

  return value;
}

function redactMemoryCandidateMetadata(value: JsonValue): JsonValue {
  if (Array.isArray(value)) {
    return value.map(redactMemoryCandidateMetadata);
  }

  if (!isJsonObject(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !isInternalMemoryCandidateMetadataKey(key))
      .map(([key, entry]) => [key, redactMemoryCandidateMetadata(entry)]),
  ) as JsonObject;
}

function isInternalMemoryCandidateMetadataKey(key: string): boolean {
  const normalizedKey = key.replace(/[-_]/gu, '').toLocaleLowerCase('en-US');

  return (
    internalMemoryCandidateMetadataKeys.has(normalizedKey) ||
    normalizedKey.includes('apikey') ||
    normalizedKey.includes('password') ||
    normalizedKey.includes('secret') ||
    normalizedKey === 'token' ||
    normalizedKey.endsWith('token')
  );
}

function isJsonObject(value: JsonValue): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function mapProject(row: ProjectRow): ProjectDto {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    language: row.language,
    nsfw: mapDbBoolean(row.nsfw),
    tags: decodeJson<string[]>(row.tags_json),
    providerId: row.provider_id,
    chatModelId: row.chat_model_id,
    embeddingModelId: row.embedding_model_id,
    createdAt: mapTimestamp(row.created_at),
    updatedAt: mapTimestamp(row.updated_at),
    lastOpenedAt: mapNullableTimestamp(row.last_opened_at),
  };
}

export function mapSession(row: SessionRow): SessionDto {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    status: row.status,
    settings: decodeJsonValue(row.settings_json),
    createdAt: mapTimestamp(row.created_at),
    updatedAt: mapTimestamp(row.updated_at),
    lastMessageAt: mapNullableTimestamp(row.last_message_at),
  };
}

export function mapMessage(row: MessageRow): IpcResponse<'messages:append'> {
  return {
    id: row.id,
    projectId: row.project_id,
    sessionId: row.session_id,
    orderIndex: row.order_index,
    role: row.role,
    status: row.status,
    content: row.content,
    metadata: decodeJsonValue(row.metadata_json),
    tokenCount: row.token_count,
    createdAt: mapTimestamp(row.created_at),
    updatedAt: mapTimestamp(row.updated_at),
  };
}

export function mapProvider(row: ProviderRow): IpcResponse<'providers:list'>[number] {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    baseUrl: row.base_url,
    enabled: mapDbBoolean(row.enabled),
    settings: redactProviderSettings(row),
    createdAt: mapTimestamp(row.created_at),
    updatedAt: mapTimestamp(row.updated_at),
  };
}

export function mapProviderModel(
  row: ProviderModelRow,
): IpcResponse<'providers:listModels'>[number] {
  return {
    id: row.id,
    providerId: row.provider_id,
    providerModelId: row.provider_model_id,
    displayName: row.display_name,
    name: row.display_name,
    modelType: row.model_type,
    contextWindow: row.context_window,
    supportsStreaming: mapDbBoolean(row.supports_streaming),
    supportsVision: mapDbBoolean(row.supports_vision),
    supportsEmbeddings: mapDbBoolean(row.supports_embeddings),
    createdAt: mapTimestamp(row.created_at),
    updatedAt: mapTimestamp(row.updated_at),
  };
}

export function mapFile(row: FileRow): IpcResponse<'files:listProjectFiles'>[number] {
  return {
    id: row.id,
    projectId: row.project_id,
    sessionId: row.session_id,
    originalName: row.original_name,
    mimeType: row.mime_type,
    kind: row.kind,
    sha256: row.sha256,
    sizeBytes: row.size_bytes,
    status: row.status,
    metadata: decodeJsonValue(row.metadata_json),
    createdAt: mapTimestamp(row.created_at),
    updatedAt: mapTimestamp(row.updated_at),
  };
}

export function mapMemoryItem(row: MemoryItemRow): IpcResponse<'memory:listActive'>[number] {
  return {
    id: row.id,
    scopeType: row.scope_type,
    projectId: row.project_id,
    sessionId: row.session_id,
    type: row.type,
    status: row.status,
    priority: row.priority,
    content: row.content,
    sourceType: row.source_type,
    sourceMessageId: row.source_message_id,
    sourceFileId: row.source_file_id,
    pinned: mapDbBoolean(row.pinned),
    confidence: row.confidence,
    metadata: decodeJsonValue(row.metadata_json),
    createdAt: mapTimestamp(row.created_at),
    updatedAt: mapTimestamp(row.updated_at),
  };
}

export function mapMemoryCandidate(
  row: MemoryCandidateRow,
): IpcResponse<'memory:listCandidates'>[number] {
  return {
    id: row.id,
    scopeType: row.scope_type,
    projectId: row.project_id,
    sessionId: row.session_id,
    type: row.type,
    content: row.content,
    confidence: row.confidence,
    sourceType: row.source_type,
    sourceMessageId: row.source_message_id,
    sourceFileId: row.source_file_id,
    status: row.status,
    metadata: redactMemoryCandidateMetadata(decodeJsonValue(row.metadata_json)),
    createdAt: mapTimestamp(row.created_at),
    updatedAt: mapTimestamp(row.updated_at),
  };
}

export function mapMemoryEvent(row: MemoryEventRow): IpcResponse<'memory:listEvents'>[number] {
  return {
    id: row.id,
    memoryItemId: row.memory_item_id,
    projectId: row.project_id,
    sessionId: row.session_id,
    eventType: row.event_type,
    payload: decodeJsonValue(row.payload_json),
    createdAt: mapTimestamp(row.created_at),
  };
}

export function mapBackgroundJob(row: BackgroundJobRow): IpcResponse<'jobs:create'> {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    scopeType: row.scope_type,
    projectId: row.project_id,
    sessionId: row.session_id,
    fileId: row.file_id,
    progress: row.progress,
    userStatus: row.user_status,
    details: decodeJsonValue(row.details_json),
    error: row.error_json === null ? null : decodeJsonValue(row.error_json),
    createdAt: mapTimestamp(row.created_at),
    updatedAt: mapTimestamp(row.updated_at),
    startedAt: mapNullableTimestamp(row.started_at),
    finishedAt: mapNullableTimestamp(row.finished_at),
  };
}

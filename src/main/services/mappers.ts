import { decodeJson } from '@main/db/json';
import { redactOpenAiCompatibleSettings } from '@main/providers/openai-compatible-settings';
import type {
  BackgroundJobRow,
  FileRow,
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

function decodeJsonValue(value: string): JsonValue {
  return decodeJson<JsonValue>(value);
}

function redactProviderSettings(row: ProviderRow): JsonValue {
  const value = decodeJsonValue(row.settings_json);

  if (row.kind === 'openai-compatible') {
    return redactOpenAiCompatibleSettings(value);
  }

  return value;
}

export function mapProject(row: ProjectRow): ProjectDto {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    language: row.language,
    nsfw: row.nsfw === 1,
    tags: decodeJson<string[]>(row.tags_json),
    providerId: row.provider_id,
    chatModelId: row.chat_model_id,
    embeddingModelId: row.embedding_model_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastOpenedAt: row.last_opened_at,
  };
}

export function mapSession(row: SessionRow): SessionDto {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    status: row.status,
    settings: decodeJsonValue(row.settings_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastMessageAt: row.last_message_at,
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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapProvider(row: ProviderRow): IpcResponse<'providers:list'>[number] {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    baseUrl: row.base_url,
    enabled: row.enabled === 1,
    settings: redactProviderSettings(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapProviderModel(
  row: ProviderModelRow,
): IpcResponse<'providers:listModels'>[number] {
  return {
    id: row.id,
    providerId: row.provider_id,
    name: row.name,
    modelType: row.model_type,
    contextWindow: row.context_window,
    supportsStreaming: row.supports_streaming === 1,
    supportsVision: row.supports_vision === 1,
    supportsEmbeddings: row.supports_embeddings === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapFile(row: FileRow): IpcResponse<'files:listProjectFiles'>[number] {
  return {
    id: row.id,
    projectId: row.project_id,
    sessionId: row.session_id,
    originalName: row.original_name,
    mimeType: row.mime_type,
    filePath: row.file_path,
    sha256: row.sha256,
    sizeBytes: row.size_bytes,
    status: row.status,
    metadata: decodeJsonValue(row.metadata_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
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
    pinned: row.pinned === 1,
    confidence: row.confidence,
    metadata: decodeJsonValue(row.metadata_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

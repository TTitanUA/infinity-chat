import { decodeJson } from '@main/db/json';
import { redactOpenAiCompatibleSettings } from '@main/providers/openai-compatible-settings';
import type {
  BackgroundJobRow,
  FileRow,
  MemoryCandidateRow,
  MemoryEventRow,
  MemoryItemRow,
  MessageRow,
  ProjectAiChatSettingsRow,
  ProjectRow,
  ProviderModelRow,
  ProviderRow,
  SessionRow,
} from '@main/db/schema';
import { providerModelRerankerSettingsInputSchema, tokenizerProfileSchema } from '@shared/ipc';
import type { IpcResponse, JsonValue } from '@shared/ipc';
import { normalizeStoryReach } from '@shared/story-knowledge-reach';
import {
  storyProjectDraftSettingsSchema,
  storyProjectSetupDtoSchema,
} from '@shared/story-settings';

type ProjectDto = NonNullable<IpcResponse<'projects:get'>>;
type SessionDto = NonNullable<IpcResponse<'sessions:get'>>;
type JsonObject = { readonly [key: string]: JsonValue };

const publicMemoryMetadataKeys = new Set(['extractor', 'marker', 'rejectionreason', 'sourcerole']);

function decodeJsonValue(value: unknown): JsonValue {
  return decodeJson<JsonValue>(value);
}

function mapMemoryReach(reachJson: unknown): { all: boolean; holders: string[] } {
  const reach = normalizeStoryReach(decodeJsonValue(reachJson));

  return { all: reach.all, holders: [...reach.holders] };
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

function mapTokenizerProfile(
  value: unknown,
): IpcResponse<'providers:listModels'>[number]['tokenizerProfile'] {
  const parsed = tokenizerProfileSchema.safeParse(decodeJson<unknown>(value));

  return parsed.success ? parsed.data : { kind: 'estimated' };
}

function mapRerankerSettings(
  value: unknown,
): IpcResponse<'providers:listModels'>[number]['rerankerSettings'] {
  const decoded = decodeJsonValue(value);

  if (!isJsonObject(decoded) || !('reranker' in decoded)) {
    return null;
  }

  const parsed = providerModelRerankerSettingsInputSchema.safeParse(decoded.reranker);

  if (!parsed.success) {
    return null;
  }

  return {
    endpoint: parsed.data.endpoint,
    model: parsed.data.model,
    hasApiKey: parsed.data.apiKey.length > 0,
  };
}

function redactProviderSettings(row: ProviderRow): JsonValue {
  const value = decodeJsonValue(row.settings_json);

  if (row.kind === 'openai-compatible') {
    return redactOpenAiCompatibleSettings(value);
  }

  return value;
}

function redactPublicMemoryMetadata(value: JsonValue): JsonValue {
  if (!isJsonObject(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value).filter(([key, entry]) => {
      const normalizedKey = key.replace(/[-_]/gu, '').toLocaleLowerCase('en-US');

      return publicMemoryMetadataKeys.has(normalizedKey) && isPublicMetadataScalar(entry);
    }),
  ) as JsonObject;
}

function isPublicMetadataScalar(value: JsonValue): boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function isJsonObject(value: JsonValue): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function mapProject(row: ProjectRow): ProjectDto {
  const storySetup = mapStorySetup(row);

  return {
    id: row.id,
    type: row.type,
    title: row.title,
    language: row.language,
    nsfw: mapDbBoolean(row.nsfw),
    tags: decodeJson<string[]>(row.tags_json),
    status: row.status,
    providerId: row.provider_id,
    chatModelId: row.chat_model_id,
    embeddingModelId: row.embedding_model_id,
    createdAt: mapTimestamp(row.created_at),
    updatedAt: mapTimestamp(row.updated_at),
    lastOpenedAt: mapNullableTimestamp(row.last_opened_at),
    ...(storySetup === undefined ? {} : { storySetup }),
  };
}

export function mapProjectAiChatSettings(
  row: ProjectAiChatSettingsRow,
): IpcResponse<'projectAiChats:getSettings'> {
  return {
    id: row.id,
    projectId: row.project_id,
    chatKey: row.chat_key,
    providerId: row.provider_id,
    chatModelId: row.chat_model_id,
    temperature: row.temperature,
    topP: row.top_p,
    settings: decodeJsonValue(row.settings_json),
    createdAt: mapTimestamp(row.created_at),
    updatedAt: mapTimestamp(row.updated_at),
  };
}

function mapStorySetup(row: ProjectRow): ProjectDto['storySetup'] | undefined {
  if (row.type !== 'interactive-story') {
    return undefined;
  }

  const settings = decodeJsonValue(row.settings_json);
  const storySettings = isJsonObject(settings) ? (settings.story ?? null) : null;
  const parsed = storyProjectDraftSettingsSchema.safeParse(
    isJsonObject(storySettings) ? storySettings : {},
  );

  const setup = parsed.success ? parsed.data : storyProjectDraftSettingsSchema.parse({});

  return storyProjectSetupDtoSchema.parse({
    draftMarkdown: setup.draftMarkdown,
    setupPhase: setup.setupPhase,
    templateId: setup.templateId,
    ...(setup.parameters === undefined ? {} : { parameters: setup.parameters }),
    ...(setup.canvasLayout === undefined ? {} : { canvasLayout: setup.canvasLayout }),
  });
}

export function mapSession(row: SessionRow): SessionDto {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    status: row.status,
    settings: decodeJsonValue(row.settings_json),
    storyTimeOrdinal: row.story_time_ordinal,
    storyTimeLabel: row.story_time_label,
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
    tokenizerProfile: mapTokenizerProfile(row.tokenizer_profile_json),
    rerankerSettings: mapRerankerSettings(row.settings_json),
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
    metadata: redactPublicMemoryMetadata(decodeJsonValue(row.metadata_json)),
    reachJson: mapMemoryReach(row.reach_json),
    storyTimeOrdinal: row.story_time_ordinal,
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
    metadata: redactPublicMemoryMetadata(decodeJsonValue(row.metadata_json)),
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

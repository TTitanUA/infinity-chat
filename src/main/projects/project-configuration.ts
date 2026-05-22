import { decodeJson } from '@main/db/json';
import type { JsonValue, ProjectRow } from '@main/db/schema';
import type { IpcResponse } from '@shared/ipc';

const DEFAULT_MEMORY_SCOPES = ['user', 'project', 'session', 'file'] as const;
const DEFAULT_MEMORY_TYPES = [
  'fact',
  'preference',
  'rule',
  'note',
  'project-state',
  'session-state',
] as const;

export type ProjectConfiguration = IpcResponse<'projects:getConfiguration'>;
export type ProjectMemoryFilters = {
  readonly scopes: ProjectConfiguration['memory']['scopes'];
  readonly types: ProjectConfiguration['memory']['types'];
  readonly selectedMemoryIds: ProjectConfiguration['memory']['selectedMemoryIds'];
};

type ProjectSettings = {
  readonly chat?: {
    readonly memoryEnabled?: boolean;
    readonly filesEnabled?: boolean;
  };
  readonly prompts?: {
    readonly systemPrompt?: string;
  };
  readonly memory?: {
    readonly enabled?: boolean;
    readonly scopes?: readonly string[];
    readonly types?: readonly string[];
    readonly selectedMemoryIds?: readonly string[];
  };
};

export function buildProjectConfiguration(project: ProjectRow): ProjectConfiguration {
  const settings = decodeProjectSettings(project.settings_json);
  const memory = normalizeProjectMemorySettings(settings);

  return {
    projectId: project.id,
    providerId: project.provider_id,
    chatModelId: project.chat_model_id,
    embeddingModelId: project.embedding_model_id,
    rerankerModelId: project.reranker_model_id ?? null,
    prompts: {
      systemPrompt: normalizeSystemPrompt(settings.prompts?.systemPrompt),
    },
    memory,
  };
}

export function mergeProjectConfigurationSettings(
  currentSettingsJson: JsonValue,
  configuration: ProjectConfiguration,
): JsonValue {
  const currentSettings = decodeSettingsRecord(currentSettingsJson);
  const currentChat = asRecord(currentSettings.chat) ?? {};
  const currentPrompts = asRecord(currentSettings.prompts) ?? {};

  return {
    ...currentSettings,
    chat: {
      ...currentChat,
      memoryEnabled: configuration.memory.enabled,
    },
    prompts: {
      ...currentPrompts,
      systemPrompt: configuration.prompts.systemPrompt,
    },
    memory: {
      enabled: configuration.memory.enabled,
      scopes: uniqueProjectMemoryValues(configuration.memory.scopes, DEFAULT_MEMORY_SCOPES),
      types: uniqueProjectMemoryValues(configuration.memory.types, DEFAULT_MEMORY_TYPES),
      selectedMemoryIds: uniqueStrings(configuration.memory.selectedMemoryIds),
    },
    settingsVersion: 1,
  };
}

export function getProjectSystemPromptOverride(settingsJson: JsonValue): string | null {
  const settings = decodeProjectSettings(settingsJson);
  const systemPrompt = normalizeSystemPrompt(settings.prompts?.systemPrompt);

  return systemPrompt.length === 0 ? null : systemPrompt;
}

export function isProjectMemoryEnabled(settingsJson: JsonValue): boolean {
  return normalizeProjectMemorySettings(decodeProjectSettings(settingsJson)).enabled;
}

export function isProjectFilesEnabled(settingsJson: JsonValue): boolean {
  const settings = decodeProjectSettings(settingsJson);

  return settings.chat?.filesEnabled !== false;
}

export function getProjectMemoryFilters(settingsJson: JsonValue): ProjectMemoryFilters | null {
  const memory = normalizeProjectMemorySettings(decodeProjectSettings(settingsJson));

  if (
    hasSameMembers(memory.scopes, DEFAULT_MEMORY_SCOPES) &&
    hasSameMembers(memory.types, DEFAULT_MEMORY_TYPES) &&
    memory.selectedMemoryIds.length === 0
  ) {
    return null;
  }

  return {
    scopes: memory.scopes,
    types: memory.types,
    selectedMemoryIds: memory.selectedMemoryIds,
  };
}

function decodeProjectSettings(settingsJson: JsonValue): ProjectSettings {
  const decoded = decodeJson<unknown>(settingsJson);

  if (!isRecord(decoded)) {
    return {};
  }

  return decoded as ProjectSettings;
}

function decodeSettingsRecord(settingsJson: JsonValue): Record<string, JsonValue> {
  const decoded = decodeJson<unknown>(settingsJson);

  if (!isRecord(decoded)) {
    return {};
  }

  return decoded as Record<string, JsonValue>;
}

function normalizeProjectMemorySettings(
  settings: ProjectSettings,
): ProjectConfiguration['memory'] {
  const memoryEnabled =
    typeof settings.memory?.enabled === 'boolean'
      ? settings.memory.enabled
      : settings.chat?.memoryEnabled !== false;

  return {
    enabled: memoryEnabled,
    scopes: uniqueProjectMemoryValues(settings.memory?.scopes, DEFAULT_MEMORY_SCOPES),
    types: uniqueProjectMemoryValues(settings.memory?.types, DEFAULT_MEMORY_TYPES),
    selectedMemoryIds: uniqueStrings(settings.memory?.selectedMemoryIds ?? []),
  };
}

function normalizeSystemPrompt(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function uniqueProjectMemoryValues<TValue extends string>(
  values: readonly string[] | undefined,
  allowedValues: readonly TValue[],
): TValue[] {
  const allowed = new Set(allowedValues);
  const source = values === undefined ? allowedValues : values;
  const filtered = source.filter((value): value is TValue => allowed.has(value as TValue));
  const unique = Array.from(new Set(filtered));

  return unique.length === 0 ? [] : unique;
}

function uniqueStrings(values: readonly string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function hasSameMembers(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }

  const rightSet = new Set(right);

  return left.every((value) => rightSet.has(value));
}

function asRecord(value: unknown): Record<string, JsonValue> | null {
  return isRecord(value) ? (value as Record<string, JsonValue>) : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

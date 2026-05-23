import { decodeJson } from '@main/db/json';
import type { JsonValue } from '@main/db/schema';
import type { IpcRequest } from '@shared/ipc';

type JsonObject = { readonly [key: string]: JsonValue };
type SessionSettingsUpdate = NonNullable<IpcRequest<'sessions:update'>['settings']>;
type SessionSettings = {
  readonly prompts?: {
    readonly systemPrompt?: unknown;
  };
};

export function mergeSessionSettings(
  currentSettingsJson: JsonValue,
  update: SessionSettingsUpdate,
): JsonValue {
  const currentSettings = decodeSettingsRecord(currentSettingsJson);
  const currentPrompts = asRecord(currentSettings.prompts) ?? {};
  const updatedPrompts = update.prompts ?? {};

  return {
    ...currentSettings,
    prompts: {
      ...currentPrompts,
      systemPrompt: normalizeSystemPrompt(updatedPrompts.systemPrompt),
    },
  };
}

export function getSessionSystemPromptOverride(settingsJson: JsonValue): string | null {
  const settings = decodeSessionSettings(settingsJson);
  const systemPrompt = normalizeSystemPrompt(settings.prompts?.systemPrompt);

  return systemPrompt.length === 0 ? null : systemPrompt;
}

function decodeSessionSettings(settingsJson: JsonValue): SessionSettings {
  const decoded = decodeJson<unknown>(settingsJson);

  if (!isRecord(decoded)) {
    return {};
  }

  return decoded as SessionSettings;
}

function decodeSettingsRecord(settingsJson: JsonValue): Record<string, JsonValue> {
  const decoded = decodeJson<unknown>(settingsJson);

  if (!isRecord(decoded)) {
    return {};
  }

  return decoded as Record<string, JsonValue>;
}

function normalizeSystemPrompt(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asRecord(value: unknown): JsonObject | null {
  return isRecord(value) ? (value as JsonObject) : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

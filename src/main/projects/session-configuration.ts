import { decodeJson } from '@main/db/json';
import type { JsonValue } from '@main/db/schema';
import type { IpcRequest } from '@shared/ipc';
import type { StorySceneSessionSettings } from '@shared/story-settings';

type JsonObject = { readonly [key: string]: JsonValue };
type SessionSettingsUpdate = NonNullable<IpcRequest<'sessions:update'>['settings']>;
type SessionSettings = {
  readonly prompts?: {
    readonly systemPrompt?: unknown;
  };
  readonly model?: {
    readonly chatModelId?: unknown;
  };
};

export function mergeSessionSettings(
  currentSettingsJson: JsonValue,
  update: SessionSettingsUpdate,
): JsonValue {
  const currentSettings = decodeSettingsRecord(currentSettingsJson);
  const nextSettings: Record<string, JsonValue> = { ...currentSettings };

  if (update.prompts !== undefined) {
    const currentPrompts = asRecord(currentSettings.prompts) ?? {};

    nextSettings.prompts = {
      ...currentPrompts,
      systemPrompt: normalizeSystemPrompt(update.prompts.systemPrompt),
    };
  }

  if (update.model !== undefined) {
    const currentModel = asRecord(currentSettings.model) ?? {};

    nextSettings.model = {
      ...currentModel,
      chatModelId: update.model.chatModelId,
    };
  }

  return nextSettings;
}

export function mergeSessionStorySettings(
  currentSettingsJson: JsonValue,
  storySettings: StorySceneSessionSettings,
): JsonValue {
  const currentSettings = decodeSettingsRecord(currentSettingsJson);

  return {
    ...currentSettings,
    story: storySettings as JsonValue,
  };
}

export function getSessionSystemPromptOverride(settingsJson: JsonValue): string | null {
  const settings = decodeSessionSettings(settingsJson);
  const systemPrompt = normalizeSystemPrompt(settings.prompts?.systemPrompt);

  return systemPrompt.length === 0 ? null : systemPrompt;
}

export function getSessionChatModelId(settingsJson: JsonValue): string | null {
  const settings = decodeSessionSettings(settingsJson);
  const chatModelId = settings.model?.chatModelId;

  if (typeof chatModelId !== 'string') {
    return null;
  }

  const trimmedChatModelId = chatModelId.trim();

  return trimmedChatModelId.length > 0 ? trimmedChatModelId : null;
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

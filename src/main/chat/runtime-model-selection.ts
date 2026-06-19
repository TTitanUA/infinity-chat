import type { Repositories } from '@main/db/repositories';
import type { ProjectRow, ProviderModelRow, ProviderRow, SessionRow } from '@main/db/schema';
import { getSessionChatModelId } from '@main/projects/session-configuration';
import { ipcContracts } from '@shared/ipc';

const DEFAULT_MODELS_KEY = 'defaultModels';

export type RuntimeChatModelSelectionSource = 'session' | 'project' | 'app' | 'runtime';

export type RuntimeChatModelSelection = {
  readonly provider: ProviderRow;
  readonly chatModel: ProviderModelRow;
  readonly source: RuntimeChatModelSelectionSource;
};

export async function resolveRuntimeChatModel(input: {
  readonly repositories: Repositories;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly runtimeSettings?: {
    readonly providerId: string;
    readonly chatModelId: string;
  };
}): Promise<RuntimeChatModelSelection | null> {
  if (input.runtimeSettings !== undefined) {
    return getAvailableChatModelOrThrow(input.repositories, {
      providerId: input.runtimeSettings.providerId,
      chatModelId: input.runtimeSettings.chatModelId,
      source: 'runtime',
      unavailableMessage: 'Выбранная runtime-модель чата недоступна.',
    });
  }

  const sessionChatModelId = getSessionChatModelId(input.session.settings_json);

  if (sessionChatModelId !== null) {
    if (input.project.provider_id === null) {
      throw new RangeError('Для проекта не выбран провайдер.');
    }

    return getAvailableChatModelOrThrow(input.repositories, {
      providerId: input.project.provider_id,
      chatModelId: sessionChatModelId,
      source: 'session',
      unavailableMessage: 'Выбранная модель сессии недоступна.',
    });
  }

  if (input.project.provider_id !== null || input.project.chat_model_id !== null) {
    if (input.project.provider_id === null || input.project.chat_model_id === null) {
      throw new RangeError('Для проекта не выбрана модель чата.');
    }

    return getAvailableChatModelOrThrow(input.repositories, {
      providerId: input.project.provider_id,
      chatModelId: input.project.chat_model_id,
      source: 'project',
      unavailableMessage: 'Выбранная модель чата недоступна.',
    });
  }

  return resolveDefaultChatModel(input.repositories);
}

/**
 * Resolve the app-wide default chat model (set in Settings), independent of any project. Used by
 * project-less assistants such as the global attribute library. Returns null when no default is
 * configured or the configured model is no longer available.
 */
export async function resolveDefaultChatModel(
  repositories: Repositories,
): Promise<RuntimeChatModelSelection | null> {
  const stored = await repositories.appSettings.get<unknown>(DEFAULT_MODELS_KEY);

  if (stored === null) {
    return null;
  }

  const parsed = ipcContracts['models:getDefaultSelection'].output.parse(stored);

  if (parsed.providerId === null || parsed.chatModelId === null) {
    return null;
  }

  return getAvailableChatModel(repositories, {
    providerId: parsed.providerId,
    chatModelId: parsed.chatModelId,
    source: 'app',
  });
}

async function getAvailableChatModelOrThrow(
  repositories: Repositories,
  input: {
    readonly providerId: string;
    readonly chatModelId: string;
    readonly source: RuntimeChatModelSelectionSource;
    readonly unavailableMessage: string;
  },
): Promise<RuntimeChatModelSelection> {
  const selection = await getAvailableChatModel(repositories, input);

  if (selection === null) {
    throw new RangeError(input.unavailableMessage);
  }

  return selection;
}

async function getAvailableChatModel(
  repositories: Repositories,
  input: {
    readonly providerId: string;
    readonly chatModelId: string;
    readonly source: RuntimeChatModelSelectionSource;
  },
): Promise<RuntimeChatModelSelection | null> {
  const provider = await repositories.providers.getProvider(input.providerId);
  const models = await repositories.providers.listModels(provider?.id ?? '');
  const chatModel = models.find((model) => model.id === input.chatModelId);

  if (!provider || !isDbTrue(provider.enabled) || !chatModel || chatModel.model_type !== 'chat') {
    return null;
  }

  return { provider, chatModel, source: input.source };
}

function isDbTrue(value: unknown): boolean {
  return value === true || value === 1;
}

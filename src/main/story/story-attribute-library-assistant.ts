import { resolveDefaultChatModel } from '@main/chat/runtime-model-selection';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderChatMessage } from '@main/providers/types';

/**
 * Stateless one-shot assistant for the GLOBAL attribute library. The library has no project, so it
 * cannot ride the project-scoped chat runtime (sessions/messages are bound to a project row). The
 * renderer assembles the full transcript (system prompt + prior turns + new user turn) and we run a
 * single completion against the app-wide default chat model. Nothing is persisted on this side —
 * the drawer keeps the conversation in memory only.
 */

export type StoryAttributeLibraryAssistantMessage = {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
};

export type StoryAttributeLibraryAssistantInput = {
  readonly messages: readonly StoryAttributeLibraryAssistantMessage[];
};

export type StoryAttributeLibraryAssistantResult = {
  readonly content: string;
};

export type StoryAttributeLibraryAssistant = {
  readonly complete: (
    input: StoryAttributeLibraryAssistantInput,
  ) => Promise<StoryAttributeLibraryAssistantResult>;
};

export function createStoryAttributeLibraryAssistant(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
}): StoryAttributeLibraryAssistant {
  return {
    async complete(request) {
      const modelSelection = await resolveDefaultChatModel(input.repositories);

      if (modelSelection === null) {
        throw new RangeError(
          'Не выбрана модель по умолчанию. Откройте «Настройки» → «Модели» и задайте модель чата.',
        );
      }

      const { provider, chatModel } = modelSelection;
      const adapter = input.adapterRegistry.get(provider.kind);
      const providerSettings = decodeJson<JsonValue>(provider.settings_json);
      const completion = await adapter.completeChat({
        providerId: provider.id,
        model: chatModel.provider_model_id,
        messages: request.messages as readonly ProviderChatMessage[],
        settings: providerSettings,
        signal: new AbortController().signal,
      });

      return { content: completion.content };
    },
  };
}

import type { JsonValue } from '@shared/ipc';

export type ProviderKind = 'mock' | 'openai-compatible';

export type ProviderModelDescriptor = {
  readonly name: string;
  readonly modelType: 'chat' | 'embedding' | 'vision' | 'reranker';
  readonly contextWindow: number | null;
  readonly supportsStreaming: boolean;
  readonly supportsVision: boolean;
  readonly supportsEmbeddings: boolean;
};

export type ProviderRuntimeConfig = {
  readonly providerId: string;
  readonly settings: JsonValue;
};

export type ProviderChatMessage = {
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  readonly content: string;
};

export type ProviderChatStreamInput = ProviderRuntimeConfig & {
  readonly model: string;
  readonly messages: readonly ProviderChatMessage[];
  readonly signal: AbortSignal;
};

export type ProviderChatCompletionInput = ProviderRuntimeConfig & {
  readonly model: string;
  readonly messages: readonly ProviderChatMessage[];
  readonly signal: AbortSignal;
};

export type ProviderChatStreamEvent =
  | { readonly type: 'delta'; readonly delta: string }
  | { readonly type: 'completed'; readonly finishReason: string | null };

export type ProviderChatCompletionResult = {
  readonly content: string;
  readonly finishReason: string | null;
};

export type ProviderAdapter = {
  readonly kind: ProviderKind;
  readonly listModels: (
    config: ProviderRuntimeConfig,
  ) => Promise<readonly ProviderModelDescriptor[]>;
  readonly completeChat: (
    input: ProviderChatCompletionInput,
  ) => Promise<ProviderChatCompletionResult>;
  readonly streamChat: (input: ProviderChatStreamInput) => AsyncIterable<ProviderChatStreamEvent>;
};

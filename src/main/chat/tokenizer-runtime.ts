import type { ProviderChatMessage } from '@main/providers/types';
import { estimateTextTokens } from './context-budget';

export type TokenizerProfile =
  | { readonly kind: 'estimated' }
  | {
      readonly kind: 'hf';
      readonly tokenizerId: string;
      readonly revision?: string;
      readonly localOnly: boolean;
      readonly trustRemoteCode: boolean;
      readonly chatTemplate: 'auto' | 'contentOnlyFallback';
    };

export type TokenCountSource = 'exact' | 'estimatedFallback' | 'unavailable';

export type TokenizerMetadata = {
  readonly id: string;
  readonly family: string;
  readonly version: number | string;
};

export type TokenCountResult = {
  readonly tokens: number;
  readonly source: TokenCountSource;
  readonly profile: TokenizerProfile;
  readonly tokenizer: TokenizerMetadata;
};

export type CountTextInput = {
  readonly text: string;
  readonly profile?: TokenizerProfile;
};

export type CountMessagesInput = {
  readonly messages: readonly ProviderChatMessage[];
  readonly profile?: TokenizerProfile;
};

export type TokenizerRuntime = {
  readonly countText: (input: CountTextInput) => Promise<TokenCountResult>;
  readonly countMessages: (input: CountMessagesInput) => Promise<TokenCountResult>;
};

export function createEstimatedTokenizerRuntime(): TokenizerRuntime {
  const profile = { kind: 'estimated' } as const;

  return {
    async countText(input) {
      return {
        tokens: estimateTextTokens(input.text),
        source: 'estimatedFallback',
        profile,
        tokenizer: {
          id: 'estimateTextTokens',
          family: 'rough-char-div-4',
          version: 1,
        },
      };
    },
    async countMessages(input) {
      return {
        tokens: input.messages.reduce(
          (sum, message) => sum + estimateTextTokens(message.content) + 1,
          0,
        ),
        source: 'estimatedFallback',
        profile,
        tokenizer: {
          id: 'estimateMessageTokens',
          family: 'rough-char-div-4-plus-role-overhead',
          version: 1,
        },
      };
    },
  };
}

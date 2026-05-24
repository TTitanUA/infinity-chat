import type { ProviderChatMessage } from '@main/providers/types';
import { estimateMessageTokens, estimateTextTokens } from './context-budget';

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

type HfTokenizer = {
  readonly encode: (text: string) => Promise<readonly unknown[]> | readonly unknown[];
  readonly apply_chat_template?: (
    messages: readonly ProviderChatMessage[],
    options: HfChatTemplateOptions,
  ) => Promise<unknown> | unknown;
};

type HfChatTemplateOptions = {
  readonly tokenize: true;
  readonly return_tensor: false;
  readonly return_dict: false;
};

type HfTokenizerLoader = (
  profile: Extract<TokenizerProfile, { readonly kind: 'hf' }>,
) => Promise<HfTokenizer>;

type HfTokenizerModule = {
  readonly AutoTokenizer: {
    readonly from_pretrained: (
      tokenizerId: string,
      options: Record<string, unknown>,
    ) => Promise<HfTokenizer>;
  };
};

type TokenizerRuntimeOptions = {
  readonly hfTokenizerLoader?: HfTokenizerLoader;
};

const HUGGING_FACE_TOKENIZER_METADATA = {
  family: 'huggingface',
  version: '@huggingface/transformers',
} as const;

const HUGGING_FACE_CHAT_TEMPLATE_TOKENIZER_METADATA = {
  family: 'huggingface-chat-template',
  version: '@huggingface/transformers',
} as const;

const CHAT_TEMPLATE_OPTIONS = {
  tokenize: true,
  return_tensor: false,
  return_dict: false,
} as const satisfies HfChatTemplateOptions;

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
        tokens: input.messages.reduce((sum, message) => sum + estimateMessageTokens(message), 0),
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

export function createTokenizerRuntime(options: TokenizerRuntimeOptions = {}): TokenizerRuntime {
  const estimatedRuntime = createEstimatedTokenizerRuntime();
  const loadTokenizer = options.hfTokenizerLoader ?? loadDefaultHfTokenizer;
  const tokenizerPromises = new Map<string, Promise<HfTokenizer>>();

  const getHfTokenizer = (
    profile: Extract<TokenizerProfile, { readonly kind: 'hf' }>,
  ): Promise<HfTokenizer> => {
    const cacheKey = hfTokenizerCacheKey(profile);
    let tokenizerPromise = tokenizerPromises.get(cacheKey);

    if (tokenizerPromise === undefined) {
      tokenizerPromise = loadTokenizer(profile);
      tokenizerPromises.set(cacheKey, tokenizerPromise);
      tokenizerPromise.catch(() => {
        if (tokenizerPromises.get(cacheKey) === tokenizerPromise) {
          tokenizerPromises.delete(cacheKey);
        }
      });
    }

    return tokenizerPromise;
  };

  const exactResult = (
    profile: Extract<TokenizerProfile, { readonly kind: 'hf' }>,
    tokens: number,
    tokenizer: TokenizerMetadata = {
      id: profile.tokenizerId,
      ...HUGGING_FACE_TOKENIZER_METADATA,
    },
  ): TokenCountResult => ({
    tokens,
    source: 'exact',
    profile,
    tokenizer,
  });

  return {
    async countText(input) {
      const profile = input.profile;

      if (profile === undefined || profile.kind === 'estimated') {
        return estimatedRuntime.countText(input);
      }

      try {
        const tokenizer = await getHfTokenizer(profile);
        const tokens = await tokenizer.encode(input.text);

        return exactResult(profile, tokens.length);
      } catch {
        return countTextEstimatedFallback(estimatedRuntime, profile, input.text);
      }
    },
    async countMessages(input) {
      const profile = input.profile;

      if (profile === undefined || profile.kind === 'estimated') {
        return estimatedRuntime.countMessages(input);
      }

      try {
        const tokenizer = await getHfTokenizer(profile);

        if (tokenizer.apply_chat_template === undefined) {
          return countMessagesEstimatedFallback(estimatedRuntime, profile, input.messages);
        }

        const templateOutput = await tokenizer.apply_chat_template(
          input.messages,
          CHAT_TEMPLATE_OPTIONS,
        );

        if (typeof templateOutput === 'string') {
          const tokens = await tokenizer.encode(templateOutput);

          return exactResult(profile, tokens.length, {
            id: profile.tokenizerId,
            ...HUGGING_FACE_CHAT_TEMPLATE_TOKENIZER_METADATA,
          });
        }

        if (isTokenIdArray(templateOutput)) {
          return exactResult(profile, templateOutput.length, {
            id: profile.tokenizerId,
            ...HUGGING_FACE_CHAT_TEMPLATE_TOKENIZER_METADATA,
          });
        }

        return countMessagesEstimatedFallback(estimatedRuntime, profile, input.messages);
      } catch {
        return countMessagesEstimatedFallback(estimatedRuntime, profile, input.messages);
      }
    },
  };
}

function hfTokenizerCacheKey(profile: Extract<TokenizerProfile, { readonly kind: 'hf' }>): string {
  return JSON.stringify([
    profile.tokenizerId,
    profile.revision ?? null,
    profile.localOnly,
    profile.trustRemoteCode,
  ]);
}

async function countTextEstimatedFallback(
  estimatedRuntime: TokenizerRuntime,
  profile: Extract<TokenizerProfile, { readonly kind: 'hf' }>,
  text: string,
): Promise<TokenCountResult> {
  const result = await estimatedRuntime.countText({ text });

  return { ...result, profile };
}

async function countMessagesEstimatedFallback(
  estimatedRuntime: TokenizerRuntime,
  profile: Extract<TokenizerProfile, { readonly kind: 'hf' }>,
  messages: readonly ProviderChatMessage[],
): Promise<TokenCountResult> {
  const result = await estimatedRuntime.countMessages({ messages });

  return { ...result, profile };
}

function isTokenIdArray(value: unknown): value is readonly number[] {
  return (
    Array.isArray(value) &&
    value.every((tokenId) => Number.isInteger(tokenId) && tokenId >= 0)
  );
}

async function loadDefaultHfTokenizer(
  profile: Extract<TokenizerProfile, { readonly kind: 'hf' }>,
): Promise<HfTokenizer> {
  const { AutoTokenizer } = (await import('@huggingface/transformers')) as unknown as HfTokenizerModule;

  return AutoTokenizer.from_pretrained(profile.tokenizerId, {
    ...(profile.revision === undefined ? {} : { revision: profile.revision }),
    local_files_only: profile.localOnly,
    trust_remote_code: profile.trustRemoteCode,
  });
}

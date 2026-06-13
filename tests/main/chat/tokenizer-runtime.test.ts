import { describe, expect, it } from 'vitest';
import {
  createEstimatedTokenizerRuntime,
  createTokenizerRuntime,
} from '@main/chat/tokenizer-runtime';

describe('tokenizer runtime', () => {
  it('counts text through the estimated fallback runtime with source metadata', async () => {
    const runtime = createEstimatedTokenizerRuntime();

    await expect(runtime.countText({ text: 'Привет мир' })).resolves.toEqual({
      tokens: 3,
      source: 'estimatedFallback',
      profile: { kind: 'estimated' },
      tokenizer: {
        id: 'estimateTextTokens',
        family: 'rough-char-div-4',
        version: 1,
      },
    });
  });

  it('counts chat messages with role overhead through the estimated fallback runtime', async () => {
    const runtime = createEstimatedTokenizerRuntime();

    await expect(
      runtime.countMessages({
        messages: [
          { role: 'system', content: 'Ты полезный ассистент.' },
          { role: 'user', content: 'Ответь кратко.' },
        ],
      }),
    ).resolves.toEqual({
      tokens: 18,
      source: 'estimatedFallback',
      profile: { kind: 'estimated' },
      tokenizer: {
        id: 'estimateMessageTokens',
        family: 'rough-char-div-4-plus-role-overhead',
        version: 1,
      },
    });
  });

  it('counts text exactly through a Hugging Face tokenizer loader', async () => {
    const profile = {
      kind: 'hf',
      tokenizerId: 'test/exact-tokenizer',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto',
    } as const;
    const runtime = createTokenizerRuntime({
      hfTokenizerLoader: async () => ({
        encode: (text: string) => text.split(' '),
      }),
    });

    const result = await runtime.countText({ text: 'one two three', profile });

    expect(result).toEqual({
      tokens: 3,
      source: 'exact',
      profile,
      tokenizer: {
        id: 'test/exact-tokenizer',
        family: 'huggingface',
        version: '@huggingface/transformers',
      },
    });
    expect(result.profile).toBe(profile);
  });

  it('falls back to estimated text counting when a Hugging Face tokenizer fails to load', async () => {
    const profile = {
      kind: 'hf',
      tokenizerId: 'test/missing-tokenizer',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto',
    } as const;
    const runtime = createTokenizerRuntime({
      hfTokenizerLoader: async () => {
        throw new Error('load failed');
      },
    });

    await expect(
      runtime.countText({
        text: 'abcd',
        profile,
      }),
    ).resolves.toMatchObject({
      tokens: 1,
      source: 'estimatedFallback',
      profile,
      tokenizer: {
        id: 'estimateTextTokens',
        family: 'rough-char-div-4',
        version: 1,
      },
    });
  });

  it('caches Hugging Face tokenizer loading by tokenizer id and revision', async () => {
    let loadCount = 0;
    const profile = {
      kind: 'hf',
      tokenizerId: 'test/cached-tokenizer',
      revision: 'abc123',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto',
    } as const;
    const runtime = createTokenizerRuntime({
      hfTokenizerLoader: async () => {
        loadCount += 1;

        return {
          encode: (text: string) => text.split(''),
        };
      },
    });

    await runtime.countText({ text: 'abc', profile });
    await runtime.countText({ text: 'defg', profile });

    expect(loadCount).toBe(1);
  });

  it('retries loading a Hugging Face tokenizer after a failed load', async () => {
    let loadCount = 0;
    const profile = {
      kind: 'hf',
      tokenizerId: 'test/retry-tokenizer',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto',
    } as const;
    const runtime = createTokenizerRuntime({
      hfTokenizerLoader: async () => {
        loadCount += 1;

        if (loadCount === 1) {
          throw new Error('transient load failure');
        }

        return {
          encode: (text: string) => text.split(''),
        };
      },
    });

    await expect(runtime.countText({ text: 'abcd', profile })).resolves.toMatchObject({
      tokens: 1,
      source: 'estimatedFallback',
      profile,
    });
    await expect(runtime.countText({ text: 'abcd', profile })).resolves.toMatchObject({
      tokens: 4,
      source: 'exact',
      profile,
    });
    expect(loadCount).toBe(2);
  });

  it('uses different Hugging Face tokenizer cache entries for load-affecting options', async () => {
    let loadCount = 0;
    const runtime = createTokenizerRuntime({
      hfTokenizerLoader: async () => {
        loadCount += 1;

        return {
          encode: (text: string) => text.split(''),
        };
      },
    });

    await runtime.countText({
      text: 'a',
      profile: {
        kind: 'hf',
        tokenizerId: 'test/cache-options-tokenizer',
        revision: 'abc123',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    });
    await runtime.countText({
      text: 'b',
      profile: {
        kind: 'hf',
        tokenizerId: 'test/cache-options-tokenizer',
        revision: 'abc123',
        localOnly: false,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    });
    await runtime.countText({
      text: 'c',
      profile: {
        kind: 'hf',
        tokenizerId: 'test/cache-options-tokenizer',
        revision: 'abc123',
        localOnly: true,
        trustRemoteCode: true,
        chatTemplate: 'auto',
      },
    });

    expect(loadCount).toBe(3);
  });

  it('counts chat messages exactly when a Hugging Face tokenizer returns chat template tokens', async () => {
    const profile = {
      kind: 'hf',
      tokenizerId: 'test/chat-token-array-tokenizer',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto',
    } as const;
    const runtime = createTokenizerRuntime({
      hfTokenizerLoader: async () => ({
        encode: () => [1],
        apply_chat_template: () => [101, 102, 103, 104],
      }),
    });

    await expect(
      runtime.countMessages({
        messages: [{ role: 'user', content: 'Hello there' }],
        profile,
      }),
    ).resolves.toEqual({
      tokens: 4,
      source: 'exact',
      profile,
      tokenizer: {
        id: 'test/chat-token-array-tokenizer',
        family: 'huggingface-chat-template',
        version: '@huggingface/transformers',
      },
    });
  });

  it('requests plain chat template token arrays from Hugging Face tokenizers', async () => {
    let receivedOptions: unknown;
    const runtime = createTokenizerRuntime({
      hfTokenizerLoader: async () => ({
        encode: () => [1],
        apply_chat_template: (_messages, options) => {
          receivedOptions = options;

          return [101, 102];
        },
      }),
    });

    await runtime.countMessages({
      messages: [{ role: 'user', content: 'Hello there' }],
      profile: {
        kind: 'hf',
        tokenizerId: 'test/chat-template-options-tokenizer',
        localOnly: true,
        trustRemoteCode: false,
        chatTemplate: 'auto',
      },
    });

    expect(receivedOptions).toMatchObject({
      tokenize: true,
      return_tensor: false,
      return_dict: false,
    });
  });

  it('counts encoded chat template text when a Hugging Face tokenizer returns a string template', async () => {
    const profile = {
      kind: 'hf',
      tokenizerId: 'test/chat-string-tokenizer',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto',
    } as const;
    const runtime = createTokenizerRuntime({
      hfTokenizerLoader: async () => ({
        encode: (text: string) => text.split('|'),
        apply_chat_template: () => 'system|user|assistant',
      }),
    });

    await expect(
      runtime.countMessages({
        messages: [{ role: 'user', content: 'Hello there' }],
        profile,
      }),
    ).resolves.toMatchObject({
      tokens: 3,
      source: 'exact',
      profile,
      tokenizer: {
        id: 'test/chat-string-tokenizer',
        family: 'huggingface-chat-template',
        version: '@huggingface/transformers',
      },
    });
  });

  it('falls back to estimated message counting when a Hugging Face tokenizer has no chat template', async () => {
    const profile = {
      kind: 'hf',
      tokenizerId: 'test/no-chat-template-tokenizer',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto',
    } as const;
    const runtime = createTokenizerRuntime({
      hfTokenizerLoader: async () => ({
        encode: (text: string) => text.split(' '),
      }),
    });

    await expect(
      runtime.countMessages({
        messages: [{ role: 'user', content: 'abcd' }],
        profile,
      }),
    ).resolves.toMatchObject({
      tokens: 5,
      source: 'estimatedFallback',
      profile,
      tokenizer: {
        id: 'estimateMessageTokens',
        family: 'rough-char-div-4-plus-role-overhead',
        version: 1,
      },
    });
  });

  it('falls back to estimated message counting for invalid chat template return objects', async () => {
    const profile = {
      kind: 'hf',
      tokenizerId: 'test/invalid-chat-template-tokenizer',
      localOnly: true,
      trustRemoteCode: false,
      chatTemplate: 'auto',
    } as const;
    const runtime = createTokenizerRuntime({
      hfTokenizerLoader: async () => ({
        encode: () => [1],
        apply_chat_template: () => ({ input_ids: [101, 102] }),
      }),
    });

    await expect(
      runtime.countMessages({
        messages: [{ role: 'user', content: 'abcd' }],
        profile,
      }),
    ).resolves.toMatchObject({
      tokens: 5,
      source: 'estimatedFallback',
      profile,
      tokenizer: {
        id: 'estimateMessageTokens',
        family: 'rough-char-div-4-plus-role-overhead',
        version: 1,
      },
    });
  });
});

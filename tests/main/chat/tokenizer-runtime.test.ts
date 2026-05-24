import { describe, expect, it } from 'vitest';
import { createEstimatedTokenizerRuntime } from '@main/chat/tokenizer-runtime';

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
      tokens: 12,
      source: 'estimatedFallback',
      profile: { kind: 'estimated' },
      tokenizer: {
        id: 'estimateMessageTokens',
        family: 'rough-char-div-4-plus-role-overhead',
        version: 1,
      },
    });
  });
});

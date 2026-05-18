import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  findDefaultModels,
  getEnabledProviders,
  parseTagsInput,
  validateProjectTitle,
} from '@features/projects/new-project-wizard-model';

const baseProvider = {
  baseUrl: 'https://example.test/v1',
  createdAt: '2026-05-01T08:00:00.000Z',
  enabled: true,
  id: 'provider-1',
  kind: 'openai-compatible',
  name: 'Provider One',
  settings: {},
  updatedAt: '2026-05-01T08:00:00.000Z',
} satisfies IpcResponse<'providers:list'>[number];

const baseModel = {
  contextWindow: 128000,
  createdAt: '2026-05-01T08:00:00.000Z',
  id: 'chat-1',
  modelType: 'chat',
  name: 'Chat One',
  providerId: 'provider-1',
  supportsEmbeddings: false,
  supportsStreaming: true,
  supportsVision: false,
  updatedAt: '2026-05-01T08:00:00.000Z',
} satisfies IpcResponse<'providers:listModels'>[number];

function provider(
  overrides: Partial<IpcResponse<'providers:list'>[number]> = {},
): IpcResponse<'providers:list'>[number] {
  return {
    ...baseProvider,
    ...overrides,
  };
}

function model(
  overrides: Partial<IpcResponse<'providers:listModels'>[number]> = {},
): IpcResponse<'providers:listModels'>[number] {
  return {
    ...baseModel,
    ...overrides,
  };
}

describe('parseTagsInput', () => {
  it('splits comma-separated tags, trims whitespace, removes empties, and de-dupes in order', () => {
    expect(parseTagsInput(' memory, local-first, memory, , lore ,local-first ')).toEqual([
      'memory',
      'local-first',
      'lore',
    ]);
  });
});

describe('validateProjectTitle', () => {
  it('requires a non-blank title', () => {
    expect(validateProjectTitle('')).toBe('required');
    expect(validateProjectTitle('   ')).toBe('required');
  });

  it('accepts a title with non-whitespace content', () => {
    expect(validateProjectTitle('Personal Assistant')).toBeNull();
  });
});

describe('getEnabledProviders', () => {
  it('returns only enabled providers without changing their order', () => {
    const providers: readonly IpcResponse<'providers:list'>[number][] = [
      provider({ enabled: false, id: 'disabled' }),
      provider({ enabled: true, id: 'enabled-1' }),
      provider({ enabled: true, id: 'enabled-2' }),
    ];

    expect(getEnabledProviders(providers).map(({ id }) => id)).toEqual(['enabled-1', 'enabled-2']);
  });
});

describe('findDefaultModels', () => {
  it('returns the first chat model id and the first embedding-capable model id', () => {
    const models: readonly IpcResponse<'providers:listModels'>[number][] = [
      model({ id: 'vision-1', modelType: 'vision', supportsEmbeddings: false }),
      model({ id: 'chat-1', modelType: 'chat', supportsEmbeddings: false }),
      model({ id: 'chat-embeddings', modelType: 'chat', supportsEmbeddings: true }),
      model({ id: 'embedding-1', modelType: 'embedding', supportsEmbeddings: false }),
    ];

    expect(findDefaultModels(models)).toEqual({
      chatModelId: 'chat-1',
      embeddingModelId: 'chat-embeddings',
    });
  });

  it('falls back to an embedding model type when no earlier model advertises embedding support', () => {
    const models: readonly IpcResponse<'providers:listModels'>[number][] = [
      model({ id: 'chat-1', modelType: 'chat', supportsEmbeddings: false }),
      model({ id: 'embedding-1', modelType: 'embedding', supportsEmbeddings: false }),
    ];

    expect(findDefaultModels(models)).toEqual({
      chatModelId: 'chat-1',
      embeddingModelId: 'embedding-1',
    });
  });

  it('returns null defaults when matching models are unavailable', () => {
    const models: readonly IpcResponse<'providers:listModels'>[number][] = [
      model({ id: 'vision-1', modelType: 'vision', supportsEmbeddings: false }),
    ];

    expect(findDefaultModels(models)).toEqual({
      chatModelId: null,
      embeddingModelId: null,
    });
  });
});

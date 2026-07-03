import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  buildSimpleStartPrompt,
  buildSimpleStartTitle,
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
  it('returns only the first chat model id for project creation', () => {
    const models: readonly IpcResponse<'providers:listModels'>[number][] = [
      model({ id: 'vision-1', modelType: 'vision', supportsEmbeddings: false }),
      model({ id: 'chat-1', modelType: 'chat', supportsEmbeddings: false }),
      model({ id: 'chat-embeddings', modelType: 'chat', supportsEmbeddings: true }),
      model({ id: 'embedding-1', modelType: 'embedding', supportsEmbeddings: false }),
    ];

    expect(findDefaultModels(models)).toEqual({
      chatModelId: 'chat-1',
    });
  });

  it('returns null when a chat model is unavailable', () => {
    const models: readonly IpcResponse<'providers:listModels'>[number][] = [
      model({ id: 'embedding-1', modelType: 'embedding', supportsEmbeddings: true }),
    ];

    expect(findDefaultModels(models)).toEqual({
      chatModelId: null,
    });
  });
});

describe('buildSimpleStartTitle (Ф8)', () => {
  it('returns a fallback title for an empty idea', () => {
    expect(buildSimpleStartTitle('')).toBe('Новая история');
    expect(buildSimpleStartTitle('   ')).toBe('Новая история');
  });

  it('returns the trimmed idea unchanged when it fits within the limit', () => {
    expect(buildSimpleStartTitle('  Уютная таверна на перекрёстке миров  ')).toBe(
      'Уютная таверна на перекрёстке миров',
    );
  });

  it('cuts at the word boundary and appends an ellipsis when the idea exceeds the limit', () => {
    const idea =
      'Уютная таверна в маленьком городе, где еда чуть-чуть волшебная, а хозяйка — отставная авантюристка';

    const title = buildSimpleStartTitle(idea);

    expect(title.endsWith('…')).toBe(true);
    expect(title.length).toBeLessThanOrEqual(51);
    // Обрезано по границе слова — многоточие не приклеено к разорванному слову.
    expect(title).not.toContain('  ');
    expect(idea.startsWith(title.slice(0, -1))).toBe(true);
  });

  it('hard-cuts at the limit when the idea has no spaces within it', () => {
    const idea = 'а'.repeat(80);

    const title = buildSimpleStartTitle(idea);

    expect(title).toBe(`${'а'.repeat(50)}…`);
  });
});

describe('buildSimpleStartPrompt (Ф8)', () => {
  it('wraps the trimmed idea in the draft-expansion instruction', () => {
    expect(buildSimpleStartPrompt('  Таверна на перекрёстке миров  ')).toBe(
      'Разверни идею в черновик истории на 4–6 абзацев: Таверна на перекрёстке миров',
    );
  });
});

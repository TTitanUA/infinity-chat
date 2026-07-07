// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { ProjectRow, StoryEntityRow, StoryRelationRow } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { runRelationsSuggestOperation } from '@main/story/copilot-operations/relations-suggest';
import { CopilotOperationError } from '@main/story/copilot-operations/types';
import type { CopilotOperationContext, CopilotOperationResult } from '@main/story/copilot-operations/types';
import type { CopilotProjectSnapshot } from '@main/story/copilot-project-snapshot';
import type { StoryStageCall } from '@main/story/story-stage-model-selection';

function adapterReturning(...contents: string[]): ProviderAdapter {
  const queue = [...contents];
  const completeChat = vi.fn(
    async (): Promise<ProviderChatCompletionResult> => ({ content: queue.shift() ?? '{}', finishReason: 'stop' }),
  );

  return { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never;
}

function entityRow(id: string, label: string): StoryEntityRow {
  return {
    id,
    project_id: 'project-1',
    kind_id: 'character',
    label,
    ref_slug: id,
    summary: '',
    visibility: 'private',
    status: 'active',
    attributes_json: { name: label },
    attribute_visibility_json: {},
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
  } as StoryEntityRow;
}

function createContext(input: {
  readonly adapter: ProviderAdapter;
  readonly targetEntityId?: string | null;
  readonly directory?: CopilotProjectSnapshot['entityDirectory'];
  // Кроудаут-режим: entityDirectory (промпт) — capped, fullEntityDirectory — полный пул для резолва.
  readonly fullEntityDirectory?: CopilotProjectSnapshot['entityDirectory'];
  readonly existingRelations?: readonly StoryRelationRow[];
}): CopilotOperationContext {
  const directory =
    input.directory ??
    ([
      { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
      { id: 'entity-boris', refSlug: 'boris', label: 'Борис', name: 'Борис', kindId: 'character', importance: 4, summary: '' },
    ] as CopilotProjectSnapshot['entityDirectory']);
  const allEntities = input.fullEntityDirectory ?? directory;
  const repositories = {
    storyCodex: {
      listEntities: vi.fn(async () => allEntities.map((entry) => entityRow(entry.id, entry.label))),
      listRelations: vi.fn(async () => input.existingRelations ?? []),
    },
  } as unknown as Repositories;

  return {
    call: { adapter: input.adapter, providerId: 'p', model: 'm', settings: {} } as StoryStageCall,
    repositories,
    project: { id: 'project-1', settings_json: {} } as unknown as ProjectRow,
    snapshot: {
      storySettingsBlock: '',
      entityDirectory: directory,
      ...(input.fullEntityDirectory === undefined ? {} : { fullEntityDirectory: input.fullEntityDirectory }),
      entityDirectoryTruncated: false,
      checklist: [],
      threadDigest: [],
    } as unknown as CopilotProjectSnapshot,
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: 'Заполни связи.',
    userMessage: 'Заполни связи.',
    ...(input.targetEntityId === null ? {} : { targetEntityId: input.targetEntityId ?? 'entity-anna' }),
  };
}

function asMulti(result: CopilotOperationResult): { readonly targetEntityId?: string }[] {
  const main = result.payload as { targetEntityId?: string };
  const extra = (result.extraProposals ?? []).map((entry) => entry.payload as { targetEntityId?: string });

  return [main, ...extra];
}

describe('runRelationsSuggestOperation (#4)', () => {
  it('suggests relations of the open entity from world data and carries the summary', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        relations: [{ sourceName: 'Анна', targetName: 'Борис', relationType: 'союзник', summary: 'Давние союзники.' }],
      }),
    );

    const result = await runRelationsSuggestOperation(createContext({ adapter }));

    expect(result.kind).toBe('relation.create');
    expect(result.payload).toMatchObject({
      sourceEntityId: 'entity-anna',
      targetEntityId: 'entity-boris',
      relationType: 'союзник',
      summary: 'Давние союзники.',
    });
  });

  it('drops suggested relations that do not involve the open entity', async () => {
    const directory = [
      { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
      { id: 'entity-boris', refSlug: 'boris', label: 'Борис', name: 'Борис', kindId: 'character', importance: 4, summary: '' },
      { id: 'entity-max', refSlug: 'max', label: 'Макс', name: 'Макс', kindId: 'character', importance: 3, summary: '' },
    ] as CopilotProjectSnapshot['entityDirectory'];
    const adapter = adapterReturning(
      JSON.stringify({
        relations: [
          { sourceName: 'Анна', targetName: 'Борис', relationType: 'союзник' },
          { sourceName: 'Борис', targetName: 'Макс', relationType: 'враг' }, // не касается Анны
        ],
      }),
    );

    const result = await runRelationsSuggestOperation(createContext({ adapter, directory }));
    const relations = asMulti(result);

    expect(relations).toHaveLength(1);
    expect(result.payload).toMatchObject({ sourceEntityId: 'entity-anna', targetEntityId: 'entity-boris' });
  });

  it('throws when there are no other entities to relate to', async () => {
    const directory = [
      { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
    ] as CopilotProjectSnapshot['entityDirectory'];

    await expect(
      runRelationsSuggestOperation(createContext({ adapter: adapterReturning(), directory })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });

  it('throws when no entity is targeted', async () => {
    await expect(
      runRelationsSuggestOperation(createContext({ adapter: adapterReturning(), targetEntityId: null })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });

  it('resolves the focus entity from fullEntityDirectory when crowded out of the capped entityDirectory', async () => {
    // entityDirectory (промпт) — 40 наполнителей БЕЗ Анны; Анна и Борис — только в fullEntityDirectory
    // (фокус вытеснен importance-капом на большом проекте).
    const fillers = Array.from({ length: 40 }, (_, index) => ({
      id: `filler-${index}`,
      refSlug: `filler-${index}`,
      label: `Наполнитель ${index}`,
      name: `Наполнитель ${index}`,
      kindId: 'character',
      importance: 10,
      summary: '',
    })) as CopilotProjectSnapshot['entityDirectory'];
    const anna = { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 0, summary: '' };
    const boris = { id: 'entity-boris', refSlug: 'boris', label: 'Борис', name: 'Борис', kindId: 'character', importance: 0, summary: '' };
    const fullEntityDirectory = [...fillers, anna, boris] as CopilotProjectSnapshot['entityDirectory'];

    const adapter = adapterReturning(
      JSON.stringify({
        relations: [{ sourceName: 'Анна', targetName: 'Борис', relationType: 'союзник', summary: 'Давние союзники.' }],
      }),
    );

    const result = await runRelationsSuggestOperation(
      createContext({ adapter, directory: fillers, fullEntityDirectory, targetEntityId: 'entity-anna' }),
    );

    expect(result.kind).toBe('relation.create');
    expect(result.payload).toMatchObject({ sourceEntityId: 'entity-anna', targetEntityId: 'entity-boris' });
  });
});

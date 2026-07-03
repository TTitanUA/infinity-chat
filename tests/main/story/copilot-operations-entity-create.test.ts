// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { Repositories } from '@main/db/repositories';
import type { ProjectRow, StoryEntityProfileFieldRow } from '@main/db/schema';
import { runEntityCreateOperation } from '@main/story/copilot-operations/entity-create';
import type { CopilotOperationContext } from '@main/story/copilot-operations/types';
import type { CopilotProjectSnapshot } from '@main/story/copilot-project-snapshot';
import type { StoryStageCall } from '@main/story/story-stage-model-selection';

function adapterReturning(...contents: string[]): { adapter: ProviderAdapter; completeChat: ReturnType<typeof vi.fn> } {
  const queue = [...contents];
  const completeChat = vi.fn(
    async (): Promise<ProviderChatCompletionResult> => ({
      content: queue.shift() ?? '{}',
      finishReason: 'stop',
    }),
  );

  return {
    adapter: { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never,
    completeChat,
  };
}

function stageCall(adapter: ProviderAdapter): StoryStageCall {
  return { adapter, providerId: 'provider-1', model: 'model-1', settings: {} };
}

function profileField(overrides: Partial<StoryEntityProfileFieldRow> = {}): StoryEntityProfileFieldRow {
  return {
    id: 'field-role',
    project_id: 'project-1',
    kind_id: 'character',
    key: 'role',
    label: 'Роль',
    description: '',
    field_type: 'text',
    value_format: 'string',
    storage_path: 'role',
    is_system: false,
    is_enabled: true,
    is_required: false,
    include_in_context: true,
    gender_scope: 'all',
    default_visibility: 'public',
    sort_order: 0,
    prompt_hint: '',
    settings_json: {},
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
    ...overrides,
  } as StoryEntityProfileFieldRow;
}

function snapshot(overrides: Partial<CopilotProjectSnapshot> = {}): CopilotProjectSnapshot {
  return {
    storySettingsBlock: 'Параметры не заданы.',
    entityDirectory: [
      { id: 'entity-anna', refSlug: 'anna', label: 'Анна', kindId: 'character', importance: 5, summary: '' },
    ],
    entityDirectoryTruncated: false,
    checklist: [],
    threadDigest: [],
    ...overrides,
  };
}

function createContext(input: {
  readonly adapter: ProviderAdapter;
  readonly snapshot?: CopilotProjectSnapshot;
  readonly kindId?: CopilotOperationContext['kindId'];
}): CopilotOperationContext {
  const repositories = {
    storyProfileFields: { listFields: async () => [profileField()] },
  } as unknown as Repositories;

  return {
    call: stageCall(input.adapter),
    repositories,
    project: { id: 'project-1' } as ProjectRow,
    snapshot: input.snapshot ?? snapshot(),
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: 'Создай соседку Анны по имени Ольга.',
    ...(input.kindId === undefined ? {} : { kindId: input.kindId }),
  };
}

describe('runEntityCreateOperation', () => {
  it('runs both stages (card, then relations) and produces a valid payload', async () => {
    const { adapter, completeChat } = adapterReturning(
      JSON.stringify({ name: 'Ольга', summary: 'Новая соседка.', attributes: { role: 'соседка' } }),
      JSON.stringify({ relations: [{ targetEntityId: 'entity-anna', relationType: 'соседка' }] }),
    );

    const result = await runEntityCreateOperation(createContext({ adapter, kindId: 'character' }));

    expect(completeChat).toHaveBeenCalledTimes(2);
    expect(result.kind).toBe('entity.create');
    expect(result.payload).toMatchObject({
      kindId: 'character',
      name: 'Ольга',
      summary: 'Новая соседка.',
      attributes: { role: 'соседка' },
      relations: [{ targetEntityId: 'entity-anna', relationType: 'соседка' }],
    });
    expect(result.summaryText).toContain('Ольга');
    expect(result.summaryText).toContain('связи');
  });

  it('drops relations with an unresolvable targetEntityId', async () => {
    const { adapter } = adapterReturning(
      JSON.stringify({ name: 'Ольга', attributes: {} }),
      JSON.stringify({
        relations: [
          { targetEntityId: 'entity-anna', relationType: 'соседка' },
          { targetEntityId: 'кто-то несуществующий', relationType: 'знакомая' },
        ],
      }),
    );

    const result = await runEntityCreateOperation(createContext({ adapter }));

    expect((result.payload as { relations?: unknown[] }).relations).toEqual([
      { targetEntityId: 'entity-anna', relationType: 'соседка' },
    ]);
  });

  it('removes attributes.name from the sanitized card draft (name stays top-level)', async () => {
    const { adapter } = adapterReturning(
      JSON.stringify({ name: 'Ольга', attributes: { name: 'дубликат-имени', role: 'соседка' } }),
      JSON.stringify({ relations: [] }),
    );

    const result = await runEntityCreateOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ name: 'Ольга', attributes: { role: 'соседка' } });
    expect((result.payload as { attributes: Record<string, string> }).attributes).not.toHaveProperty('name');
  });

  it('skips the relations stage entirely when the directory is empty', async () => {
    const { adapter, completeChat } = adapterReturning(
      JSON.stringify({ name: 'Ольга', attributes: {} }),
    );

    const result = await runEntityCreateOperation(
      createContext({ adapter, snapshot: snapshot({ entityDirectory: [] }) }),
    );

    expect(completeChat).toHaveBeenCalledTimes(1);
    expect(result.payload).not.toHaveProperty('relations');
  });

  it('defaults kindId to character when the dispatcher did not provide one', async () => {
    const { adapter } = adapterReturning(JSON.stringify({ name: 'Ольга', attributes: {} }), JSON.stringify({ relations: [] }));

    const result = await runEntityCreateOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ kindId: 'character' });
  });
});

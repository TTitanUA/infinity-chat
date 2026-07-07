// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { Repositories } from '@main/db/repositories';
import type { ProjectRow, StoryEntityProfileFieldRow, StoryEntityRow } from '@main/db/schema';
import { CopilotOperationError } from '@main/story/copilot-operations/types';
import { runEntityPatchOperation } from '@main/story/copilot-operations/entity-patch';
import type { CopilotOperationContext } from '@main/story/copilot-operations/types';
import type { CopilotProjectSnapshot } from '@main/story/copilot-project-snapshot';
import type { StoryStageCall } from '@main/story/story-stage-model-selection';

function adapterReturning(...contents: string[]): ProviderAdapter {
  const queue = [...contents];
  const completeChat = vi.fn(
    async (): Promise<ProviderChatCompletionResult> => ({
      content: queue.shift() ?? '{}',
      finishReason: 'stop',
    }),
  );

  return { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never;
}

function stageCall(adapter: ProviderAdapter): StoryStageCall {
  return { adapter, providerId: 'provider-1', model: 'model-1', settings: {} };
}

function entity(overrides: Partial<StoryEntityRow> = {}): StoryEntityRow {
  return {
    id: 'entity-anna',
    project_id: 'project-1',
    kind_id: 'character',
    label: 'Анна',
    ref_slug: 'anna',
    summary: 'Соседка.',
    // Легаси-поле БД (снос entity-visibility): StoryEntityRow ещё требует колонку (миграций нет),
    // но рантайм больше не читает это значение (модель больше не видит его в промпте — см. тест
    // «silently drops a legacy "visibility" key» ниже).
    visibility: 'user-visible',
    status: 'active',
    attributes_json: { description: 'Внимательная девушка.' },
    attribute_visibility_json: {},
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
    ...overrides,
  } as StoryEntityRow;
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
      { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
    ],
    entityDirectoryTruncated: false,
    checklist: [],
    threadDigest: [],
    ...overrides,
  };
}

function createContext(input: {
  readonly adapter: ProviderAdapter;
  readonly entities?: readonly StoryEntityRow[];
  readonly profileFields?: readonly StoryEntityProfileFieldRow[];
  readonly targetEntityId?: string;
  readonly snapshot?: CopilotProjectSnapshot;
}): CopilotOperationContext {
  const repositories = {
    storyCodex: { listEntities: async () => [...(input.entities ?? [entity()])] },
    storyProfileFields: { listFields: async () => [...(input.profileFields ?? [profileField()])] },
  } as unknown as Repositories;

  return {
    call: stageCall(input.adapter),
    repositories,
    project: { id: 'project-1' } as ProjectRow,
    snapshot: input.snapshot ?? snapshot(),
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: 'Заполни роль и характер Анны.',
    ...(input.targetEntityId === undefined ? {} : { targetEntityId: input.targetEntityId }),
  };
}

describe('runEntityPatchOperation', () => {
  it('produces a valid payload from attributes and field visibility (happy path)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        attributes: { role: 'соседка', description: 'Внимательная и осторожная.' },
        fieldVisibility: { role: 'private' },
      }),
    );

    const result = await runEntityPatchOperation(
      createContext({ adapter, targetEntityId: 'entity-anna' }),
    );

    expect(result.kind).toBe('entity.patch');
    expect(result.payload).toMatchObject({
      entityId: 'entity-anna',
      attributes: { role: 'соседка', description: 'Внимательная и осторожная.' },
      attributeVisibility: { role: 'private' },
    });
    expect(result.summaryText).toContain('Анна');
  });

  it('silently drops a legacy "visibility" key if the local model still returns it (entity-visibility снесена)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        attributes: { role: 'соседка' },
        // Локальная модель иногда всё ещё держит старый ключ в контексте генерации — санитайзер
        // должен молча его отбросить ДО Zod .strict(), а не упасть валидацией.
        visibility: 'private',
      }),
    );

    const result = await runEntityPatchOperation(
      createContext({ adapter, targetEntityId: 'entity-anna' }),
    );

    expect(result.payload).toMatchObject({ entityId: 'entity-anna', attributes: { role: 'соседка' } });
    expect(result.payload).not.toHaveProperty('visibility');
  });

  it('drops unknown attribute keys not present among profile fields or {name, description}', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ attributes: { role: 'соседка', invented_key: 'мусор' } }),
    );

    const result = await runEntityPatchOperation(
      createContext({ adapter, targetEntityId: 'entity-anna' }),
    );

    expect(result.payload).toMatchObject({ attributes: { role: 'соседка' } });
    expect((result.payload as { attributes?: Record<string, string> }).attributes).not.toHaveProperty(
      'invented_key',
    );
  });

  it('throws CopilotOperationError when the model proposes no changes at all', async () => {
    const adapter = adapterReturning(JSON.stringify({ attributes: {} }));

    await expect(
      runEntityPatchOperation(createContext({ adapter, targetEntityId: 'entity-anna' })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });

  it('resolves targetEntityId given as a refSlug', async () => {
    const adapter = adapterReturning(JSON.stringify({ attributes: { role: 'соседка' } }));

    const result = await runEntityPatchOperation(createContext({ adapter, targetEntityId: 'anna' }));

    expect(result.payload).toMatchObject({ entityId: 'entity-anna' });
  });

  it('resolves targetEntityId given as a label (case-insensitive)', async () => {
    const adapter = adapterReturning(JSON.stringify({ attributes: { role: 'соседка' } }));

    const result = await runEntityPatchOperation(createContext({ adapter, targetEntityId: 'АННА' }));

    expect(result.payload).toMatchObject({ entityId: 'entity-anna' });
  });

  it('throws CopilotOperationError when no targetEntityId is provided', async () => {
    const adapter = adapterReturning(JSON.stringify({ attributes: { role: 'соседка' } }));

    await expect(runEntityPatchOperation(createContext({ adapter }))).rejects.toBeInstanceOf(
      CopilotOperationError,
    );
  });

  it('throws CopilotOperationError when the target cannot be resolved in the directory', async () => {
    const adapter = adapterReturning(JSON.stringify({ attributes: { role: 'соседка' } }));

    await expect(
      runEntityPatchOperation(createContext({ adapter, targetEntityId: 'кто-то ещё' })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });

  it('resolves the target from fullEntityDirectory when it is crowded out of the capped entityDirectory', async () => {
    const adapter = adapterReturning(JSON.stringify({ attributes: { role: 'соседка' } }));

    // entityDirectory (промпт) содержит только капового «наполнителя» — сама Анна вытеснена
    // importance-капом на большом проекте, но остаётся в fullEntityDirectory.
    const crowdedSnapshot = snapshot({
      entityDirectory: [
        { id: 'filler', refSlug: 'filler', label: 'Наполнитель', name: 'Наполнитель', kindId: 'character', importance: 99, summary: '' },
      ],
      fullEntityDirectory: [
        { id: 'filler', refSlug: 'filler', label: 'Наполнитель', name: 'Наполнитель', kindId: 'character', importance: 99, summary: '' },
        { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 0, summary: '' },
      ],
    });

    const result = await runEntityPatchOperation(
      createContext({ adapter, targetEntityId: 'entity-anna', snapshot: crowdedSnapshot }),
    );

    expect(result.payload).toMatchObject({ entityId: 'entity-anna' });
  });
});

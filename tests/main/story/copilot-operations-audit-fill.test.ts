// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { Repositories } from '@main/db/repositories';
import type { ProjectRow, StoryEntityProfileFieldRow, StoryEntityRow } from '@main/db/schema';
import type { StoryReadinessChecklistItem } from '@main/story/story-readiness-checklist';
import { runAuditFillOperation } from '@main/story/copilot-operations/audit-fill';
import { CopilotOperationError } from '@main/story/copilot-operations/types';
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
    visibility: 'user-visible',
    status: 'active',
    attributes_json: {},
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

function missingFieldsItem(overrides: Partial<StoryReadinessChecklistItem> = {}): StoryReadinessChecklistItem {
  return {
    id: 'entity-missing-fields:entity-anna',
    kind: 'entity-missing-fields',
    title: 'У «Анна» не заполнены ключевые поля',
    description: 'Пусто: роль, характер.',
    target: { type: 'entity', id: 'entity-anna' },
    ...overrides,
  };
}

function snapshot(overrides: Partial<CopilotProjectSnapshot> = {}): CopilotProjectSnapshot {
  return {
    storySettingsBlock: 'Параметры не заданы.',
    entityDirectory: [
      { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
    ],
    entityDirectoryTruncated: false,
    checklist: [missingFieldsItem()],
    threadDigest: [],
    ...overrides,
  };
}

function createContext(input: {
  readonly adapter: ProviderAdapter;
  readonly snapshot?: CopilotProjectSnapshot;
  readonly targetEntityId?: string;
}): CopilotOperationContext {
  const repositories = {
    storyCodex: { listEntities: async () => [entity()] },
    storyProfileFields: { listFields: async () => [profileField()] },
  } as unknown as Repositories;

  return {
    call: stageCall(input.adapter),
    repositories,
    project: { id: 'project-1' } as ProjectRow,
    snapshot: input.snapshot ?? snapshot(),
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: 'Заполни, что сможешь.',
    ...(input.targetEntityId === undefined ? {} : { targetEntityId: input.targetEntityId }),
  };
}

describe('runAuditFillOperation', () => {
  it('fills an entity-missing-fields item as an entity.patch payload', async () => {
    const adapter = adapterReturning(JSON.stringify({ attributes: { role: 'соседка', description: 'Внимательная.' } }));

    const result = await runAuditFillOperation(createContext({ adapter }));

    expect(result.kind).toBe('entity.patch');
    expect(result.payload).toMatchObject({
      entityId: 'entity-anna',
      attributes: { role: 'соседка', description: 'Внимательная.' },
    });
    expect(result.summaryText).toContain('Анна');
  });

  it('filters checklist candidates by targetEntityId when the dispatcher provided one', async () => {
    const adapter = adapterReturning(JSON.stringify({ attributes: { role: 'соседка' } }));
    const otherEntityItem = missingFieldsItem({
      id: 'entity-missing-fields:entity-other',
      target: { type: 'entity', id: 'entity-other' },
    });

    const result = await runAuditFillOperation(
      createContext({
        adapter,
        targetEntityId: 'anna',
        snapshot: snapshot({ checklist: [otherEntityItem, missingFieldsItem()] }),
      }),
    );

    expect(result.payload).toMatchObject({ entityId: 'entity-anna' });
  });

  it('throws CopilotOperationError when the checklist has no fillable gaps', async () => {
    const adapter = adapterReturning(JSON.stringify({ attributes: {} }));

    await expect(
      runAuditFillOperation(createContext({ adapter, snapshot: snapshot({ checklist: [] }) })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });

  it('throws CopilotOperationError when targetEntityId filters out every candidate', async () => {
    const adapter = adapterReturning(JSON.stringify({ attributes: { role: 'соседка' } }));

    await expect(
      runAuditFillOperation(createContext({ adapter, targetEntityId: 'кто-то ещё' })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });

  it('resolves targetEntityId from fullEntityDirectory when the entity is crowded out of the capped entityDirectory', async () => {
    const adapter = adapterReturning(JSON.stringify({ attributes: { role: 'соседка' } }));

    // entityDirectory (промпт) содержит только «наполнителя» — сама Анна вытеснена importance-капом
    // на большом проекте, но остаётся в fullEntityDirectory.
    const crowdedSnapshot = snapshot({
      entityDirectory: [
        { id: 'filler', refSlug: 'filler', label: 'Наполнитель', name: 'Наполнитель', kindId: 'character', importance: 99, summary: '' },
      ],
      fullEntityDirectory: [
        { id: 'filler', refSlug: 'filler', label: 'Наполнитель', name: 'Наполнитель', kindId: 'character', importance: 99, summary: '' },
        { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 0, summary: '' },
      ],
    });

    const result = await runAuditFillOperation(
      createContext({ adapter, targetEntityId: 'anna', snapshot: crowdedSnapshot }),
    );

    expect(result.payload).toMatchObject({ entityId: 'entity-anna' });
  });
});

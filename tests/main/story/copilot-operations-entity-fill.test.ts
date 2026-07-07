// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { ProjectRow, StoryEntityProfileFieldRow, StoryEntityRow } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { runEntityFillFromDraftOperation } from '@main/story/copilot-operations/entity-fill-from-draft';
import { runEntityFillAgentFromDraftOperation } from '@main/story/copilot-operations/entity-fill-agent-from-draft';
import { runEntityFillAgentOperation } from '@main/story/copilot-operations/entity-fill-agent';
import { runEntityFieldsPreviewOperation } from '@main/story/copilot-operations/entity-fields-preview';
import { CopilotOperationError } from '@main/story/copilot-operations/types';
import type { CopilotOperationContext } from '@main/story/copilot-operations/types';
import type { CopilotProjectSnapshot } from '@main/story/copilot-project-snapshot';
import type { StoryStageCall } from '@main/story/story-stage-model-selection';

function adapterReturning(...contents: string[]): ProviderAdapter {
  const queue = [...contents];
  const completeChat = vi.fn(
    async (): Promise<ProviderChatCompletionResult> => ({ content: queue.shift() ?? '{}', finishReason: 'stop' }),
  );

  return { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never;
}

function stageCall(adapter: ProviderAdapter): StoryStageCall {
  return { adapter, providerId: 'provider-1', model: 'model-1', settings: {} };
}

function profileField(overrides: Partial<StoryEntityProfileFieldRow>): StoryEntityProfileFieldRow {
  return {
    id: `field-${overrides.key}`,
    project_id: 'project-1',
    kind_id: 'character',
    key: 'role',
    label: 'Роль',
    description: 'Роль в истории.',
    field_type: 'short_text',
    value_format: 'free_text',
    storage_path: `attributes.${overrides.key}`,
    is_system: false,
    is_enabled: true,
    is_required: false,
    include_in_context: true,
    gender_scope: 'all',
    default_visibility: 'public',
    sort_order: 10,
    prompt_hint: '',
    settings_json: {},
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
    ...overrides,
  } as StoryEntityProfileFieldRow;
}

const FIELDS: StoryEntityProfileFieldRow[] = [
  profileField({ key: 'role', label: 'Роль', description: 'Роль в истории.' }),
  profileField({ key: 'personality', label: 'Характер', description: 'Черты характера.', sort_order: 20 }),
  profileField({ key: 'fears', label: 'Страхи', description: 'Чего боится.', sort_order: 30 }),
];

function entityRow(overrides: Partial<StoryEntityRow> = {}): StoryEntityRow {
  return {
    id: 'entity-gramm',
    project_id: 'project-1',
    kind_id: 'character',
    label: 'Грамм',
    ref_slug: 'gramm',
    summary: 'Бог гномов.',
    visibility: 'private',
    status: 'active',
    attributes_json: { name: 'Грамм' },
    attribute_visibility_json: {},
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
    ...overrides,
  } as StoryEntityRow;
}

function createContext(input: {
  readonly adapter: ProviderAdapter;
  readonly entity?: StoryEntityRow;
  readonly draftMarkdown?: string;
  readonly instruction?: string;
  readonly targetEntityId?: string | null;
}): CopilotOperationContext {
  const entity = input.entity ?? entityRow();
  const repositories = {
    storyProfileFields: { listFields: vi.fn(async () => FIELDS) },
    storyCodex: { listEntities: vi.fn(async () => [entity]) },
  } as unknown as Repositories;
  const snapshot: CopilotProjectSnapshot = {
    storySettingsBlock: '',
    entityDirectory: [
      { id: entity.id, refSlug: entity.ref_slug, label: entity.label, name: 'Грамм', kindId: 'character', importance: 3, summary: '' },
    ],
    entityDirectoryTruncated: false,
    checklist: [],
    threadDigest: [],
  } as unknown as CopilotProjectSnapshot;
  const project = {
    id: 'project-1',
    settings_json: {
      story: {
        setupPhase: 'drafting',
        draftMarkdown: input.draftMarkdown ?? 'Грамм — бог гномов, покровитель кузни и рун. Суровый, замкнутый.',
      },
    },
  } as unknown as ProjectRow;

  return {
    call: stageCall(input.adapter),
    repositories,
    project,
    snapshot,
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: input.instruction ?? 'Заполни поля из черновика.',
    userMessage: input.instruction ?? 'Заполни поля из черновика.',
    ...(input.targetEntityId === null ? {} : { targetEntityId: input.targetEntityId ?? entity.id }),
  };
}

describe('runEntityFieldsPreviewOperation (#1)', () => {
  it('returns a reply listing fillable fields with filled/empty status and no proposal', async () => {
    const entity = entityRow({ attributes_json: { name: 'Грамм', role: 'бог гномов' } });
    const result = await runEntityFieldsPreviewOperation(createContext({ adapter: adapterReturning(), entity }));

    expect(result).not.toHaveProperty('payload');
    const reply = (result as { reply: string }).reply;
    expect(reply).toContain('Роль');
    expect(reply).toContain('Характер');
    expect(reply).toContain('✓ заполнено'); // role заполнена
    expect(reply).toContain('· пусто'); // personality/fears пусты
  });

  it('throws when no entity is targeted', async () => {
    await expect(
      runEntityFieldsPreviewOperation(createContext({ adapter: adapterReturning(), targetEntityId: null })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });
});

describe('runEntityFillFromDraftOperation (#2)', () => {
  it('fills only the empty fields from the draft and returns an entity.patch payload', async () => {
    // Одно пустое поле уже заполнено (role) — его не трогаем; fill возвращает данные на все поля.
    const entity = entityRow({ attributes_json: { name: 'Грамм', role: 'бог гномов' } });
    const adapter = adapterReturning(
      JSON.stringify({ attributes: { role: 'НЕ ТРОГАЙ', personality: 'суровый; замкнутый', fears: 'забвение' } }),
    );

    const result = await runEntityFillFromDraftOperation(createContext({ adapter, entity }));

    expect(result.kind).toBe('entity.patch');
    const payload = result.payload as { entityId: string; attributes: Record<string, string> };
    expect(payload.entityId).toBe('entity-gramm');
    // role уже был заполнен → в патч не попал; заполнены только пустые.
    expect(payload.attributes).not.toHaveProperty('role');
    expect(payload.attributes).toMatchObject({ personality: 'суровый; замкнутый', fears: 'забвение' });
  });

  it('throws when all fields are already filled', async () => {
    const entity = entityRow({
      attributes_json: { name: 'Грамм', role: 'бог', personality: 'суровый', fears: 'забвение' },
    });

    await expect(
      runEntityFillFromDraftOperation(createContext({ adapter: adapterReturning(), entity })),
    ).rejects.toThrow(/уже заполнены/u);
  });

  it('throws on an empty draft', async () => {
    await expect(
      runEntityFillFromDraftOperation(createContext({ adapter: adapterReturning(), draftMarkdown: '' })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });
});

describe('runEntityFillAgentFromDraftOperation (#7)', () => {
  it('fills the agent section (goals/boundaries) from the draft into an entity.patch', async () => {
    const entity = entityRow({ label: 'Грамм', attributes_json: { name: 'Грамм' } });
    const adapter = adapterReturning(
      JSON.stringify({
        goals: ['хранить первую руну', 'обучать кузнецов'],
        boundaries: ['не раскрывать тайну руны'],
        initiative: 'med',
        voice: 'terse',
      }),
    );

    const result = await runEntityFillAgentFromDraftOperation(createContext({ adapter, entity }));

    expect(result.kind).toBe('entity.patch');
    const payload = result.payload as { entityId: string; agent: Record<string, unknown> };
    expect(payload.entityId).toBe('entity-gramm');
    expect(payload.agent).toMatchObject({
      goals: ['хранить первую руну', 'обучать кузнецов'],
      boundaries: ['не раскрывать тайну руны'],
      initiative: 'med',
      voice: 'terse',
    });
    expect(payload).not.toHaveProperty('attributes');
  });

  it('throws when the model returns no agent settings', async () => {
    const adapter = adapterReturning(JSON.stringify({ goals: [], boundaries: [] }));

    await expect(runEntityFillAgentFromDraftOperation(createContext({ adapter }))).rejects.toThrow(
      /настройки агента/u,
    );
  });

  it('throws on an empty draft', async () => {
    await expect(
      runEntityFillAgentFromDraftOperation(createContext({ adapter: adapterReturning(), draftMarkdown: '' })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });
});

describe('runEntityFillAgentOperation (#8 — из мира, строго agent-only)', () => {
  it('fills only the agent section from world data (no attributes) into an entity.patch', async () => {
    // Черновик неважен — источник МИР (карточка + recall). Даже с пустым черновиком операция работает.
    const entity = entityRow({ label: 'Грамм', summary: 'Суровый бог-кузнец гномов, хранитель рун.' });
    const adapter = adapterReturning(
      JSON.stringify({
        goals: ['хранить первую руну', 'ковать оружие достойным'],
        boundaries: ['не отдавать руну недостойным'],
        initiative: 'high',
        voice: 'terse',
      }),
    );

    const result = await runEntityFillAgentOperation(createContext({ adapter, entity, draftMarkdown: '' }));

    expect(result.kind).toBe('entity.patch');
    const payload = result.payload as { entityId: string; agent: Record<string, unknown> };
    expect(payload.entityId).toBe('entity-gramm');
    expect(payload.agent).toMatchObject({
      goals: ['хранить первую руну', 'ковать оружие достойным'],
      boundaries: ['не отдавать руну недостойным'],
      initiative: 'high',
      voice: 'terse',
    });
    // Строго agent-only: никаких атрибутов/полей в патче.
    expect(payload).not.toHaveProperty('attributes');
  });

  it('throws when the world yields no agent settings', async () => {
    const adapter = adapterReturning(JSON.stringify({ goals: [], boundaries: [] }));

    await expect(runEntityFillAgentOperation(createContext({ adapter }))).rejects.toThrow(
      /настройки агента/u,
    );
  });

  it('throws when no entity is targeted', async () => {
    await expect(
      runEntityFillAgentOperation(createContext({ adapter: adapterReturning(), targetEntityId: null })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });
});

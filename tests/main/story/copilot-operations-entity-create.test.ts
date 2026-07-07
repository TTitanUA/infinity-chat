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
  readonly snapshot?: CopilotProjectSnapshot;
  readonly kindId?: CopilotOperationContext['kindId'];
  readonly fieldKeys?: readonly string[];
}): CopilotOperationContext {
  const repositories = {
    storyProfileFields: {
      listFields: async () =>
        (input.fieldKeys ?? ['role']).map((key) => profileField({ key, id: `field-${key}` })),
    },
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
  // Связи из entity.create вынесены в отдельную операцию relations.extract (решение автора
  // 2026-07-07): операция теперь одностадийная (только карточка) и НИКОГДА не тянет связи в payload.
  it('runs a single card stage and never bundles relations into the payload', async () => {
    const { adapter, completeChat } = adapterReturning(
      JSON.stringify({ name: 'Ольга', summary: 'Новая соседка.', attributes: { role: 'соседка' } }),
    );

    const result = await runEntityCreateOperation(createContext({ adapter, kindId: 'character' }));

    expect(completeChat).toHaveBeenCalledTimes(1);
    expect(result.kind).toBe('entity.create');
    expect(result.payload).toMatchObject({
      kindId: 'character',
      name: 'Ольга',
      summary: 'Новая соседка.',
      attributes: { role: 'соседка' },
    });
    expect(result.payload).not.toHaveProperty('relations');
    expect(result.summaryText).toContain('Ольга');
    expect(result.summaryText).not.toContain('связи');
  });

  // Даже при непустой директории проекта вторая (связевая) стадия больше не вызывается — ровно один
  // вызов модели, никаких связей в payload.
  it('does not call the model a second time for relations even when the directory is non-empty', async () => {
    const { adapter, completeChat } = adapterReturning(
      JSON.stringify({ name: 'Ольга', attributes: { role: 'соседка' } }),
    );

    const result = await runEntityCreateOperation(createContext({ adapter, kindId: 'character' }));

    expect(completeChat).toHaveBeenCalledTimes(1);
    expect(result.payload).not.toHaveProperty('relations');
  });

  it('removes attributes.name from the sanitized card draft (name stays top-level)', async () => {
    const { adapter } = adapterReturning(
      JSON.stringify({ name: 'Ольга', attributes: { name: 'дубликат-имени', role: 'соседка' } }),
    );

    const result = await runEntityCreateOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ name: 'Ольга', attributes: { role: 'соседка' } });
    expect((result.payload as { attributes: Record<string, string> }).attributes).not.toHaveProperty('name');
  });

  it('defaults kindId to character when the dispatcher did not provide one', async () => {
    const { adapter } = adapterReturning(JSON.stringify({ name: 'Ольга', attributes: {} }));

    const result = await runEntityCreateOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ kindId: 'character' });
  });

  // Политика извлечённых атрибутов (2026-07-05): алиас перекладывает вольный ключ в существующее
  // поле ДО allowlist (раньше goal с данными молча выбрасывался), несовпавшее без алиаса режется
  // как прежде, и всё выжившее помечается private в payload.attributeVisibility.
  it('remaps an alias key into an existing field before the allowlist and marks attributes private', async () => {
    const { adapter } = adapterReturning(
      JSON.stringify({
        name: 'Ольга',
        attributes: { goal: 'вернуть лавку', role: 'соседка', invented_key: 'мимо полей' },
      }),
    );

    const result = await runEntityCreateOperation(
      createContext({ adapter, fieldKeys: ['role', 'goals'] }),
    );

    expect(result.payload).toMatchObject({
      attributes: { goals: 'вернуть лавку', role: 'соседка' },
      attributeVisibility: { goals: 'private', role: 'private' },
    });
    expect((result.payload as { attributes: Record<string, string> }).attributes).not.toHaveProperty(
      'invented_key',
    );
  });

  // Поле label хранится в entity.label — присланный моделью attributes.label поднимается в
  // верхнеуровневый лейбл (если модель не заняла его сама), а не виснет мёртвым ключом.
  it('lifts attributes.label into the top-level label unless the model already set one', async () => {
    const { adapter } = adapterReturning(
      JSON.stringify({ name: 'Ольга', attributes: { label: 'соседка снизу', role: 'соседка' } }),
    );

    const result = await runEntityCreateOperation(
      createContext({ adapter, fieldKeys: ['role', 'label'] }),
    );

    expect(result.payload).toMatchObject({
      label: 'соседка снизу',
      attributes: { role: 'соседка' },
    });
    expect((result.payload as { attributes: Record<string, string> }).attributes).not.toHaveProperty(
      'label',
    );
  });

  it('prefers the top-level label over attributes.label', async () => {
    const { adapter } = adapterReturning(
      JSON.stringify({
        name: 'Ольга',
        label: 'Ольга с пятого',
        attributes: { label: 'соседка снизу', role: 'соседка' },
      }),
    );

    const result = await runEntityCreateOperation(
      createContext({ adapter, fieldKeys: ['role', 'label'] }),
    );

    expect(result.payload).toMatchObject({ label: 'Ольга с пятого', attributes: { role: 'соседка' } });
  });

  it('omits attributeVisibility when the sanitized card has no attributes', async () => {
    const { adapter } = adapterReturning(JSON.stringify({ name: 'Ольга', attributes: {} }));

    const result = await runEntityCreateOperation(createContext({ adapter }));

    expect(result.payload).not.toHaveProperty('attributeVisibility');
  });
});

// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { ProjectRow, SessionRow } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { runScenePatchOperation } from '@main/story/copilot-operations/scene-patch';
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

function snapshot(overrides: Partial<CopilotProjectSnapshot> = {}): CopilotProjectSnapshot {
  return {
    storySettingsBlock: 'Параметры не заданы.',
    entityDirectory: [
      { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
      { id: 'entity-max', refSlug: 'max', label: 'Макс', name: 'Макс', kindId: 'character', importance: 3, summary: '' },
      { id: 'entity-tavern', refSlug: 'tavern', label: 'Таверна', name: 'Таверна', kindId: 'location', importance: 1, summary: '' },
    ],
    entityDirectoryTruncated: false,
    sceneDirectory: [{ id: 'scene-1', title: 'Разговор в таверне', phase: 'draft' }],
    checklist: [],
    threadDigest: [],
    ...overrides,
  };
}

function sceneSessionRow(overrides: Partial<SessionRow> & { readonly sceneSetup?: unknown } = {}): SessionRow {
  const { sceneSetup, ...sessionOverrides } = overrides;

  return {
    id: 'scene-1',
    project_id: 'project-1',
    title: 'Разговор в таверне',
    status: 'active',
    settings_json: {
      story: {
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
        ...(sceneSetup === undefined ? {} : { sceneSetup }),
      },
    },
    story_time_ordinal: null,
    story_time_label: null,
    created_at: '2026-07-01T00:00:00.000Z',
    updated_at: '2026-07-01T00:00:00.000Z',
    last_message_at: null,
    ...sessionOverrides,
  } as SessionRow;
}

function createRepositories(input: { readonly sessions?: Map<string, SessionRow> } = {}): Repositories {
  const sessions = input.sessions ?? new Map([['scene-1', sceneSessionRow()]]);

  return {
    sessions: { getSession: vi.fn(async (id: string) => sessions.get(id) ?? null) },
  } as unknown as Repositories;
}

function createContext(input: {
  readonly adapter: ProviderAdapter;
  readonly snapshot?: CopilotProjectSnapshot;
  readonly repositories?: Repositories;
  readonly targetEntityId?: string;
  readonly instruction?: string;
}): CopilotOperationContext {
  return {
    call: stageCall(input.adapter),
    repositories: input.repositories ?? createRepositories(),
    project: { id: 'project-1' } as ProjectRow,
    snapshot: input.snapshot ?? snapshot(),
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: input.instruction ?? 'Добавь Макса в сцену и задай его цель.',
    ...(input.targetEntityId === undefined ? {} : { targetEntityId: input.targetEntityId }),
  };
}

describe('runScenePatchOperation', () => {
  it('produces a valid scene.patch proposal with a partial patch and one actor (happy path)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        participantRefs: ['Анна', 'Макс'],
        openingSituation: 'Анна и Макс садятся за стол, между ними повисает тишина.',
        actors: [{ entityRef: 'Макс', goals: ['узнать правду о письме'], conditions: ['встревожен'] }],
      }),
    );

    const result = await runScenePatchOperation(createContext({ adapter, targetEntityId: 'scene-1' }));

    expect(result.kind).toBe('scene.patch');
    expect(result.payload).toMatchObject({
      sceneSessionId: 'scene-1',
      participantEntityIds: ['entity-anna', 'entity-max'],
      openingSituation: 'Анна и Макс садятся за стол, между ними повисает тишина.',
      actors: [
        { entityId: 'entity-max', goals: ['узнать правду о письме'], conditions: ['встревожен'] },
      ],
    });
    expect(result.summaryText).toContain('Разговор в таверне');
  });

  it('resolves a participant present in the full codex but capped out of the prompt directory', async () => {
    // Тот же баг, что и в scene-propose: refSlug валиден, но сущность вытеснена из capped
    // entityDirectory — резолв обязан идти по полному кодексу (resolveScenePatchDraft).
    const liora = {
      id: 'entity-liora',
      refSlug: 'CH_LIORA_VALT_1',
      label: 'Протагонист',
      name: 'Лиора Вальт',
      kindId: 'character',
      importance: 0,
      summary: '',
    };
    const adapter = adapterReturning(JSON.stringify({ participantRefs: ['CH_LIORA_VALT_1'] }));

    const result = await runScenePatchOperation(
      createContext({
        adapter,
        targetEntityId: 'scene-1',
        snapshot: snapshot({
          fullEntityDirectory: [
            { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
            liora,
          ],
        }),
      }),
    );

    expect(result.payload).toMatchObject({ participantEntityIds: ['entity-liora'] });
  });

  it('resolves the target scene by title when the dispatcher passes a name, not an id', async () => {
    const adapter = adapterReturning(JSON.stringify({ title: 'Новое название' }));

    const result = await runScenePatchOperation(
      createContext({ adapter, targetEntityId: 'Разговор в таверне' }),
    );

    expect(result.payload).toMatchObject({ sceneSessionId: 'scene-1' });
  });

  it('picks the sole draft scene when the dispatcher gives no target ref', async () => {
    const adapter = adapterReturning(JSON.stringify({ title: 'Новое название' }));

    const result = await runScenePatchOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ sceneSessionId: 'scene-1' });
  });

  it('throws CopilotOperationError when there is no ref and more than one draft scene exists', async () => {
    const adapter = adapterReturning(JSON.stringify({ title: 'Новое название' }));
    const multiDraftSnapshot = snapshot({
      sceneDirectory: [
        { id: 'scene-1', title: 'Разговор в таверне', phase: 'draft' },
        { id: 'scene-2', title: 'Встреча на площади', phase: 'draft' },
      ],
    });

    await expect(
      runScenePatchOperation(createContext({ adapter, snapshot: multiDraftSnapshot })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });

  it('throws CopilotOperationError when the target scene ref cannot be resolved', async () => {
    const adapter = adapterReturning(JSON.stringify({ title: 'Новое название' }));

    await expect(
      runScenePatchOperation(createContext({ adapter, targetEntityId: 'несуществующая сцена' })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });

  it('resolves a participant referenced by name and drops one that cannot be resolved', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ participantRefs: ['Анна', 'кто-то несуществующий'] }),
    );

    const result = await runScenePatchOperation(createContext({ adapter, targetEntityId: 'scene-1' }));

    expect(result.payload).toMatchObject({ participantEntityIds: ['entity-anna'] });
  });

  it('throws CopilotOperationError when the model proposes an empty patch', async () => {
    const adapter = adapterReturning(JSON.stringify({}));

    await expect(
      runScenePatchOperation(createContext({ adapter, targetEntityId: 'scene-1' })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
  });

  it('drops an actor whose entityRef cannot be resolved, without failing the whole patch', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        title: 'Новое название',
        actors: [{ entityRef: 'кто-то несуществующий', goals: ['цель'] }],
      }),
    );

    const result = await runScenePatchOperation(createContext({ adapter, targetEntityId: 'scene-1' }));

    expect(result.payload).toMatchObject({ title: 'Новое название' });
    expect(result.payload).not.toHaveProperty('actors');
  });

  // Live-гейт Ф7a: точка с запятой между парами объекта чинится препроцессором до парсинга.
  it('repairs semicolon-separated JSON pairs from the first attempt', async () => {
    const adapter = adapterReturning('{"title":"Новое название";"location":"Новое место"}');

    const result = await runScenePatchOperation(createContext({ adapter, targetEntityId: 'scene-1' }));

    expect(result.payload).toMatchObject({ title: 'Новое название', location: 'Новое место' });
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  // Мусор НЕ маскируется в «валидное пусто» — стадия ретраит и падает ошибкой парсинга (не путать
  // с валидным {} от модели, который приводит к отдельной доменной ошибке «нет изменений»).
  it('retries on unparsable non-JSON responses and fails after exhausting attempts', async () => {
    const adapter = adapterReturning('это не json', 'снова не json', 'опять мимо');

    await expect(
      runScenePatchOperation(createContext({ adapter, targetEntityId: 'scene-1' })),
    ).rejects.toBeInstanceOf(CopilotOperationError);
    expect((adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls.length).toBe(3);
  });
});

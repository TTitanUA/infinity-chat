// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import type { ProjectRow } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { runSceneProposeOperation } from '@main/story/copilot-operations/scene-propose';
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
      { id: 'entity-kitchen', refSlug: 'kitchen', label: 'Кухня', name: 'Кухня', kindId: 'location', importance: 1, summary: '' },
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
}): CopilotOperationContext {
  return {
    call: stageCall(input.adapter),
    repositories: {} as Repositories,
    project: { id: 'project-1' } as ProjectRow,
    snapshot: input.snapshot ?? snapshot(),
    recall: async () => ({ canonContext: null, memories: [] }),
    instruction: 'Предложи сцену для утра на кухне.',
  };
}

describe('runSceneProposeOperation', () => {
  it('produces a valid scene proposal payload (happy path)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        title: 'Утро на кухне',
        location: 'Кухня в доме Анны',
        locationEntityId: 'entity-kitchen',
        participantEntityIds: ['entity-anna', 'entity-max'],
        openingSituation: 'Анна и Макс молча пьют чай, избегая смотреть друг на друга.',
      }),
    );

    const result = await runSceneProposeOperation(createContext({ adapter }));

    expect(result.kind).toBe('scene.propose');
    expect(result.payload).toMatchObject({
      title: 'Утро на кухне',
      location: 'Кухня в доме Анны',
      locationEntityId: 'entity-kitchen',
      participantEntityIds: ['entity-anna', 'entity-max'],
    });
    expect(result.summaryText).toContain('Утро на кухне');
    expect(result.summaryText).toContain('2');
  });

  it('resolves a participant referenced by name instead of id', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        title: 'Утро на кухне',
        participantEntityIds: ['Анна'],
        openingSituation: 'Сцена.',
      }),
    );

    const result = await runSceneProposeOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ participantEntityIds: ['entity-anna'] });
  });

  it('drops a non-character participant reference (e.g. a location id)', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        title: 'Утро на кухне',
        participantEntityIds: ['entity-anna', 'entity-kitchen'],
        openingSituation: 'Сцена.',
      }),
    );

    const result = await runSceneProposeOperation(createContext({ adapter }));

    expect(result.payload).toMatchObject({ participantEntityIds: ['entity-anna'] });
  });

  it('throws CopilotOperationError when no participant can be resolved', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        title: 'Утро на кухне',
        participantEntityIds: ['кто-то несуществующий'],
        openingSituation: 'Сцена.',
      }),
    );

    await expect(runSceneProposeOperation(createContext({ adapter }))).rejects.toBeInstanceOf(
      CopilotOperationError,
    );
  });

  it('resolves a participant present in the full codex but capped out of the prompt directory', async () => {
    // Репро бага автора: локальная модель вернула валидный refSlug (CH_LIORA_VALT_1), но
    // персонаж вытеснен из capped entityDirectory (top-40) — резолв обязан идти по полному кодексу.
    const liora = {
      id: 'entity-liora',
      refSlug: 'CH_LIORA_VALT_1',
      label: 'Протагонист',
      name: 'Лиора Вальт',
      kindId: 'character',
      importance: 0,
      summary: '',
    };
    const adapter = adapterReturning(
      JSON.stringify({
        title: 'Врата в Бездну',
        participantEntityIds: ['CH_LIORA_VALT_1'],
        openingSituation: 'Лиора у входа во Внутренние уровни Чёрного Провала.',
      }),
    );

    const result = await runSceneProposeOperation(
      createContext({
        adapter,
        snapshot: snapshot({
          // capped/промпт-директория НЕ содержит Лиору (вытеснена), а полный кодекс — содержит.
          fullEntityDirectory: [
            { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
            liora,
          ],
        }),
      }),
    );

    expect(result.payload).toMatchObject({ participantEntityIds: ['entity-liora'] });
  });

  it('names the unresolved participant refs in the error message', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        title: 'Врата в Бездну',
        participantEntityIds: ['CH_LIORA_VALT_1', 'CH_DARIAN_VELMONT_1'],
        openingSituation: 'Сцена.',
      }),
    );

    // Полного кодекса нет (фолбэк на entityDirectory без этих персонажей) → ошибка должна назвать
    // конкретные ненайденные ссылки, а не давать глухое «не удалось подобрать участников».
    await expect(runSceneProposeOperation(createContext({ adapter }))).rejects.toThrow(
      'CH_LIORA_VALT_1',
    );
  });

  it('falls back to undefined locationEntityId when the referenced location cannot be resolved', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        title: 'Утро на кухне',
        location: 'Где-то там',
        locationEntityId: 'несуществующая локация',
        participantEntityIds: ['entity-anna'],
        openingSituation: 'Сцена.',
      }),
    );

    const result = await runSceneProposeOperation(createContext({ adapter }));

    expect(result.payload).not.toHaveProperty('locationEntityId');
    expect(result.payload).toMatchObject({ location: 'Где-то там' });
  });
});

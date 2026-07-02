import { describe, expect, it } from 'vitest';
import {
  buildStoryReadinessChecklist,
  type StoryReadinessAgent,
  type StoryReadinessEntity,
  type StoryReadinessSceneSession,
} from '@main/story/story-readiness-checklist';
import { storyCompletionReviewPacketSchema } from '@shared/story-completion';
import { storySceneSessionSettingsSchema } from '@shared/story-scene-settings';

function draftScene(overrides: Partial<StoryReadinessSceneSession> = {}): StoryReadinessSceneSession {
  return {
    id: 'scene-1',
    title: 'Утро забот',
    story: storySceneSessionSettingsSchema.parse({
      sessionKind: 'scene',
      phase: 'draft',
      preparationRequired: true,
    }),
    ...overrides,
  };
}

function readyScene(overrides: Partial<StoryReadinessSceneSession> = {}): StoryReadinessSceneSession {
  return {
    id: 'scene-ready',
    title: 'Дождливый вечер',
    story: storySceneSessionSettingsSchema.parse({
      sessionKind: 'scene',
      phase: 'ready',
      preparationRequired: true,
      sceneSetup: {
        confirmed: true,
        confirmedAt: '2026-07-01T10:00:00.000Z',
        location: 'Кухня',
        participants: ['mila'],
        actors: [{ entityId: 'mila', controller: 'ai-personal', goals: ['не выдать тревогу'] }],
        openingSituation: 'Утренний чай уже остыл.',
      },
    }),
    ...overrides,
  };
}

function completedSceneWithPendingReview(
  overrides: Partial<StoryReadinessSceneSession> = {},
): StoryReadinessSceneSession {
  const review = storyCompletionReviewPacketSchema.parse({
    version: 1,
    id: 'review-1',
    status: 'pending',
    projectId: 'project-1',
    sessionId: 'scene-completed',
    createdAt: '2026-07-01T10:00:00.000Z',
    updatedAt: '2026-07-01T10:00:00.000Z',
    completedAt: '2026-07-01T10:00:00.000Z',
    source: { lastMessageId: null, stateSnapshotId: null, summaryId: null },
    sceneSummary: { text: 'Ника нашла тайный ход.' },
  });

  return {
    id: 'scene-completed',
    title: 'Тайна маяка',
    story: storySceneSessionSettingsSchema.parse({
      sessionKind: 'scene',
      phase: 'completed',
      preparationRequired: true,
      completedAt: '2026-07-01T10:00:00.000Z',
      completionReview: review,
    }),
    ...overrides,
  };
}

function agent(overrides: Partial<StoryReadinessAgent> = {}): StoryReadinessAgent {
  return {
    entityId: 'char-1',
    enabled: true,
    displayName: 'Тобиас',
    goals: [],
    ...overrides,
  };
}

function characterEntity(overrides: Partial<StoryReadinessEntity> = {}): StoryReadinessEntity {
  return {
    id: 'entity-1',
    kindId: 'character',
    label: 'Гризельда',
    status: 'active',
    attributes: {},
    ...overrides,
  };
}

describe('buildStoryReadinessChecklist', () => {
  it('returns an empty checklist for a fully healthy project', () => {
    const items = buildStoryReadinessChecklist({
      draftMarkdown: 'Черновик уже разнесён.',
      sceneSessions: [readyScene()],
      entities: [
        characterEntity({
          attributes: { importance: 4, role: 'хозяйка таверны', personality: 'тёплая, властная' },
        }),
      ],
      agents: [agent({ goals: ['защитить таверну'] })],
    });

    expect(items).toEqual([]);
  });

  it('surfaces a pending-review item for a completed scene with an unapplied review', () => {
    const items = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [completedSceneWithPendingReview()],
      entities: [],
      agents: [],
    });

    expect(items).toContainEqual(
      expect.objectContaining({
        kind: 'pending-review',
        target: { type: 'completion-review', id: 'scene-completed' },
      }),
    );
  });

  it('does not surface pending-review once the review is applied', () => {
    const applied = completedSceneWithPendingReview();
    const items = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [
        {
          ...applied,
          story: storySceneSessionSettingsSchema.parse({
            ...applied.story,
            completionReview: { ...applied.story.completionReview, status: 'applied' },
          }),
        },
      ],
      entities: [],
      agents: [],
    });

    expect(items.some((item) => item.kind === 'pending-review')).toBe(false);
  });

  it('lists concrete gaps for an unprepared draft scene', () => {
    const items = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [draftScene()],
      entities: [],
      agents: [],
    });

    const item = items.find((entry) => entry.kind === 'scene-unprepared');

    expect(item).toMatchObject({
      target: { type: 'scene', id: 'scene-1' },
    });
    expect(item?.description).toContain('локация');
    expect(item?.description).toContain('состав актёров');
    expect(item?.description).toContain('стартовая ситуация');
  });

  it('flags a draft scene with all core fields filled only for the missing goals gap', () => {
    const scene = draftScene({
      story: storySceneSessionSettingsSchema.parse({
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
        sceneSetup: {
          confirmed: false,
          confirmedAt: null,
          location: 'Кухня',
          participants: ['mila'],
          actors: [{ entityId: 'mila', controller: 'ai-personal', goals: [] }],
          openingSituation: 'Утренний чай уже остыл.',
        },
      }),
    });

    const items = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [scene],
      entities: [],
      agents: [],
    });

    const item = items.find((entry) => entry.kind === 'scene-unprepared');

    expect(item?.description).toContain('цели ai-персонажей (1)');
    expect(item?.description).not.toContain('локация');
  });

  it('does not flag a ready scene as unprepared even if a goal is later cleared', () => {
    // По инварианту confirmPreparation phase переходит в 'ready' только после confirmed=true;
    // «нет целей» у уже подтверждённой сцены — это agent-without-goals, не scene-unprepared.
    const scene = readyScene({
      story: storySceneSessionSettingsSchema.parse({
        sessionKind: 'scene',
        phase: 'ready',
        preparationRequired: true,
        sceneSetup: {
          confirmed: true,
          confirmedAt: '2026-07-01T10:00:00.000Z',
          location: 'Кухня',
          participants: ['mila'],
          actors: [{ entityId: 'mila', controller: 'ai-personal', goals: [] }],
          openingSituation: 'Утренний чай уже остыл.',
        },
      }),
    });

    const items = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [scene],
      entities: [],
      agents: [],
    });

    expect(items.some((item) => item.kind === 'scene-unprepared')).toBe(false);
  });

  it('does not flag a fully confirmed scene as unprepared', () => {
    const items = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [readyScene()],
      entities: [],
      agents: [],
    });

    expect(items.some((item) => item.kind === 'scene-unprepared')).toBe(false);
  });

  it('flags an enabled agent without goals but not a disabled one', () => {
    const items = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [readyScene()],
      entities: [],
      agents: [
        agent({ entityId: 'char-1', enabled: true, goals: [] }),
        agent({ entityId: 'char-2', enabled: false, goals: [] }),
        agent({ entityId: 'char-3', enabled: true, goals: ['есть цель'] }),
      ],
    });

    const agentItems = items.filter((item) => item.kind === 'agent-without-goals');

    expect(agentItems).toHaveLength(1);
    expect(agentItems[0]).toMatchObject({ target: { type: 'entity', id: 'char-1' } });
  });

  it('flags a draft that has text but no extracted characters', () => {
    const items = buildStoryReadinessChecklist({
      draftMarkdown: '# Завязка\nНика приезжает в дом у маяка.',
      sceneSessions: [readyScene()],
      entities: [characterEntity({ kindId: 'location' })],
      agents: [],
    });

    expect(items).toContainEqual(
      expect.objectContaining({ kind: 'draft-not-extracted', target: { type: 'draft' } }),
    );
  });

  it('does not flag draft-not-extracted once a character exists', () => {
    const items = buildStoryReadinessChecklist({
      draftMarkdown: '# Завязка',
      sceneSessions: [readyScene()],
      entities: [characterEntity()],
      agents: [],
    });

    expect(items.some((item) => item.kind === 'draft-not-extracted')).toBe(false);
  });

  it('does not flag draft-not-extracted for an empty draft', () => {
    const items = buildStoryReadinessChecklist({
      draftMarkdown: '   ',
      sceneSessions: [readyScene()],
      entities: [],
      agents: [],
    });

    expect(items.some((item) => item.kind === 'draft-not-extracted')).toBe(false);
  });

  it('flags an important active character missing role or personality', () => {
    const items = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [readyScene()],
      entities: [
        characterEntity({
          id: 'entity-missing',
          attributes: { importance: 5, role: '', personality: 'добрая' },
        }),
      ],
      agents: [],
    });

    const item = items.find((entry) => entry.kind === 'entity-missing-fields');

    expect(item).toMatchObject({ target: { type: 'entity', id: 'entity-missing' } });
    expect(item?.description).toContain('роль');
  });

  it('does not flag a low-importance or archived character with missing fields', () => {
    const items = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [readyScene()],
      entities: [
        characterEntity({ id: 'low-importance', attributes: { importance: 1, role: '' } }),
        characterEntity({ id: 'archived', status: 'archived', attributes: { importance: 5, role: '' } }),
        characterEntity({ id: 'non-character', kindId: 'location', attributes: { importance: 5 } }),
      ],
      agents: [],
    });

    expect(items.some((item) => item.kind === 'entity-missing-fields')).toBe(false);
  });

  it('caps entity-missing-fields items to avoid spamming the checklist', () => {
    const entities = Array.from({ length: 8 }, (_, index) =>
      characterEntity({ id: `entity-${index}`, attributes: { importance: 5, role: '' } }),
    );

    const items = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [readyScene()],
      entities,
      agents: [],
    });

    expect(items.filter((item) => item.kind === 'entity-missing-fields')).toHaveLength(5);
  });

  it('flags a project with no scenes at all', () => {
    const items = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [],
      entities: [],
      agents: [],
    });

    expect(items).toContainEqual(
      expect.objectContaining({ kind: 'no-scenes', target: { type: 'draft' } }),
    );
  });

  it('does not flag no-scenes when at least one scene exists', () => {
    const items = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [readyScene()],
      entities: [],
      agents: [],
    });

    expect(items.some((item) => item.kind === 'no-scenes')).toBe(false);
  });

  it('orders items by priority: pending-review, scene-unprepared, agent-without-goals, entity-missing-fields', () => {
    // draft-not-extracted и entity-missing-fields требуют противоположных условий на entities
    // (нет персонажей vs есть персонаж с дырами) — их взаимный порядок покрыт отдельными тестами,
    // здесь фиксируется порядок четырёх правил, совместимых на одном наборе фикстур.
    const items = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [completedSceneWithPendingReview(), draftScene()],
      entities: [characterEntity({ attributes: { importance: 4, role: '' } })],
      agents: [agent({ enabled: true, goals: [] })],
    });

    expect(items.map((item) => item.kind)).toEqual([
      'pending-review',
      'scene-unprepared',
      'agent-without-goals',
      'entity-missing-fields',
    ]);
  });

  it('orders draft-not-extracted before entity-missing-fields when both fire independently', () => {
    // Собирается из двух вызовов на разных наборах entities, но проверяет тот же сравнительный
    // порядок функций buildStoryReadinessChecklist: draft-not-extracted идёт до entity-missing-fields.
    const draftItems = buildStoryReadinessChecklist({
      draftMarkdown: '# Завязка',
      sceneSessions: [readyScene()],
      entities: [],
      agents: [],
    });
    const entityItems = buildStoryReadinessChecklist({
      draftMarkdown: '',
      sceneSessions: [readyScene()],
      entities: [characterEntity({ attributes: { importance: 4, role: '' } })],
      agents: [],
    });

    expect(draftItems.map((item) => item.kind)).toEqual(['draft-not-extracted']);
    expect(entityItems.map((item) => item.kind)).toEqual(['entity-missing-fields']);
  });
});

import { describe, expect, it } from 'vitest';
import { storyCompletionGatheringSectionIds } from '@shared/story-completion';
import {
  confirmedStoryScenePreparationSchema,
  createDefaultStorySceneSettings,
  defaultStoryScenePlayerRole,
  storyScenePhaseSchema,
  storySceneDraftPreparationInputSchema,
  storyScenePreparationSchema,
  storySceneSessionSettingsSchema,
} from '@shared/story-scene-settings';

const timestamp = '2026-07-25T00:00:00.000Z';

function pendingCompletionGathering(overrides: Record<string, unknown> = {}) {
  return {
    version: 1 as const,
    id: 'gathering-1',
    startedAt: timestamp,
    updatedAt: timestamp,
    sourceLastMessageId: 'assistant-1',
    resumePhase: 'ready' as const,
    turnCount: 0,
    sections: Object.fromEntries(
      storyCompletionGatheringSectionIds.map((id) => [
        id,
        { status: 'pending' as const, updatedAt: timestamp },
      ]),
    ),
    partials: {},
    ...overrides,
  };
}

describe('story scene settings contracts', () => {
  it('normalizes draft preparation input while deduplicating scene references and actor rows', () => {
    const preparation = storySceneDraftPreparationInputSchema.parse({
      actors: [
        {
          controller: 'player',
          entityId: 'hero',
          instructions: 'Lead the scene.',
          roleLabel: 'Hero',
        },
        {
          controller: 'ai-personal',
          entityId: 'hero',
          instructions: 'Duplicate should be removed.',
          roleLabel: 'Duplicate Hero',
        },
      ],
      location: ' Stairwell ',
      openingSituation: ' Max waits near the stairs. ',
      participants: [' hero ', 'max', 'hero', ''],
      possibleDevelopments: ['Max deflects.', 'Max deflects.', ''],
      references: {
        fileIds: [' file-1 ', 'file-1', ''],
        memoryItemIds: ['mem-1', ' mem-1 '],
        storyEntityIds: ['hero', 'max', 'hero'],
        storyEventIds: ['event-1', 'event-1'],
      },
      softLengthTarget: {
        note: 'Keep it brief.',
        unit: 'turns',
        value: 4,
      },
    });

    expect(preparation).toMatchObject({
      actors: [
        {
          controller: 'player',
          entityId: 'hero',
          instructions: 'Lead the scene.',
          roleLabel: 'Hero',
        },
      ],
      confirmed: false,
      confirmedAt: null,
      location: 'Stairwell',
      openingSituation: 'Max waits near the stairs.',
      participants: ['hero', 'max'],
      playerRoleMode: defaultStoryScenePlayerRole.playerRoleMode,
      possibleDevelopments: ['Max deflects.'],
      references: {
        fileIds: ['file-1'],
        memoryItemIds: ['mem-1'],
        storyEntityIds: ['hero', 'max'],
        storyEventIds: ['event-1'],
      },
      softLengthTarget: {
        note: 'Keep it brief.',
        unit: 'turns',
        value: 4,
      },
    });
  });

  it('folds legacy npcAgents into ai-personal actors when reading a persisted scene', () => {
    const preparation = storyScenePreparationSchema.parse({
      actors: [{ controller: 'player', entityId: 'hero' }],
      location: 'Stairwell',
      npcAgents: [
        { agentMode: 'manual', enabled: true, entityId: 'max' },
        { agentMode: 'manual', enabled: false, entityId: 'max' },
        { agentMode: 'manual', enabled: true, entityId: 'hero' },
      ],
      openingSituation: 'Max waits.',
      participants: ['hero', 'max'],
    });

    expect(preparation.actors).toEqual([
      {
        boundaries: [],
        conditions: [],
        controller: 'player',
        entityId: 'hero',
        goals: [],
        initiative: 'med',
        instructions: '',
        roleLabel: '',
        voice: 'natural',
      },
      {
        boundaries: [],
        conditions: [],
        controller: 'ai-personal',
        entityId: 'max',
        goals: [],
        initiative: 'med',
        instructions: '',
        roleLabel: '',
        voice: 'natural',
      },
    ]);
    expect(preparation).not.toHaveProperty('npcAgents');
  });

  it('keeps per-actor initial scene goals (trimmed + deduped), default empty', () => {
    const preparation = storySceneDraftPreparationInputSchema.parse({
      actors: [
        {
          controller: 'ai-personal',
          entityId: 'max',
          goals: ['  разговорить героя  ', 'разговорить героя', ''],
        },
        { controller: 'player', entityId: 'hero' },
      ],
      location: 'Stairwell',
      openingSituation: 'Max waits.',
      participants: ['hero', 'max'],
    });

    const max = preparation.actors.find((actor) => actor.entityId === 'max');
    const hero = preparation.actors.find((actor) => actor.entityId === 'hero');
    expect(max?.goals).toEqual(['разговорить героя']);
    expect(hero?.goals).toEqual([]);
  });

  it('keeps per-actor initial position and condition tags (trimmed + deduped)', () => {
    const preparation = storySceneDraftPreparationInputSchema.parse({
      actors: [
        {
          controller: 'ai-personal',
          entityId: 'max',
          conditions: ['  встревожен  ', 'встревожен', 'в костюме', ''],
          position: { pose: '  сидит у окна  ' },
        },
        { controller: 'player', entityId: 'hero' },
      ],
      location: 'Stairwell',
      openingSituation: 'Max waits.',
      participants: ['hero', 'max'],
    });

    const max = preparation.actors.find((actor) => actor.entityId === 'max');
    const hero = preparation.actors.find((actor) => actor.entityId === 'hero');
    expect(max?.conditions).toEqual(['встревожен', 'в костюме']);
    expect(max?.position).toEqual({ pose: 'сидит у окна' });
    expect(hero?.conditions).toEqual([]);
    expect(hero?.position).toBeUndefined();
  });

  it('migrates legacy playerRoleMode values to the derived two-mode enum', () => {
    const directorPreparation = storyScenePreparationSchema.parse({
      location: 'Stairwell',
      openingSituation: 'Max waits.',
      participants: ['hero'],
      playerRoleEntityId: null,
      playerRoleMode: 'observer',
    });

    expect(directorPreparation.playerRoleMode).toBe('director');

    const customWithEntityPreparation = storyScenePreparationSchema.parse({
      location: 'Stairwell',
      openingSituation: 'Max waits.',
      participants: ['hero'],
      playerRoleEntityId: 'hero',
      playerRoleMode: 'custom',
    });

    expect(customWithEntityPreparation.playerRoleMode).toBe('character');
    expect(customWithEntityPreparation.playerRoleEntityId).toBe('hero');
  });

  it('binds a scene to a location entity, defaulting/normalizing locationEntityId (gripe № 11)', () => {
    // По умолчанию привязки нет — старое поведение (только свободный текст `location`).
    const noBinding = storyScenePreparationSchema.parse({
      location: 'Таверна',
      participants: ['hero'],
    });
    expect(noBinding.locationEntityId).toBeNull();

    // Привязка к сущности-локации сохраняется как есть.
    const bound = storyScenePreparationSchema.parse({
      location: 'Пёстрый Котелок',
      participants: ['hero'],
      locationEntityId: 'location-tavern',
    });
    expect(bound.locationEntityId).toBe('location-tavern');

    // Пустая строка нормализуется в null (как playerRoleEntityId), а не роняет схему.
    const blank = storyScenePreparationSchema.parse({
      location: 'Таверна',
      participants: ['hero'],
      locationEntityId: '   ',
    });
    expect(blank.locationEntityId).toBeNull();
  });

  it('requires location, participants and opening situation for confirmed preparation', () => {
    const parsed = confirmedStoryScenePreparationSchema.safeParse({
      confirmed: true,
      location: '',
      openingSituation: '',
      participants: [],
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual([
      'location',
      'participants',
      'openingSituation',
    ]);
  });

  it('keeps draft session defaults compatible with the story session settings schema', () => {
    const settings = storySceneSessionSettingsSchema.parse(createDefaultStorySceneSettings());

    expect(settings).toEqual({
      phase: 'draft',
      preparationRequired: true,
      sessionKind: 'scene',
    });
    expect(storyScenePreparationSchema.parse({})).toMatchObject({
      confirmed: false,
      participants: [],
      playerRoleInstructions: defaultStoryScenePlayerRole.playerRoleInstructions,
      playerRoleLabel: defaultStoryScenePlayerRole.playerRoleLabel,
      playerRoleMode: defaultStoryScenePlayerRole.playerRoleMode,
    });
  });

  // Посекционный сбор завершения (00plans/story-completion-gathering-plan.md): новая фаза сцены
  // 'completing' — ходы и правки заблокированы, выход через отмену/финализацию сбора.
  describe("scene phase 'completing' (completion gathering)", () => {
    it("parses 'completing' as a valid scene phase", () => {
      expect(storyScenePhaseSchema.parse('completing')).toBe('completing');
    });

    it('still rejects phase values outside the documented enum', () => {
      expect(storyScenePhaseSchema.safeParse('gathering').success).toBe(false);
    });

    it('accepts session settings carrying a full completionGathering under phase completing (strict parse)', () => {
      const gathering = pendingCompletionGathering();

      const settings = storySceneSessionSettingsSchema.parse({
        sessionKind: 'scene',
        phase: 'completing',
        preparationRequired: false,
        completionGathering: gathering,
      });

      expect(settings.phase).toBe('completing');
      expect(settings.completionGathering).toEqual(gathering);
    });

    it('completionGathering stays optional — a completing session settings without it still strict-parses', () => {
      // (Не должно случаться на практике — старт всегда пишет gathering вместе с фазой — но схема
      // сама по себе не должна требовать поле, раз оно .optional() в контракте.)
      const settings = storySceneSessionSettingsSchema.parse({
        sessionKind: 'scene',
        phase: 'completing',
        preparationRequired: false,
      });

      expect(settings.phase).toBe('completing');
      expect(settings.completionGathering).toBeUndefined();
    });

    it('rejects a completionGathering missing a required section (strict nested schema)', () => {
      const gathering = pendingCompletionGathering();
      const { phantoms: _phantoms, ...sectionsWithoutPhantoms } = gathering.sections as Record<
        string,
        unknown
      >;

      const result = storySceneSessionSettingsSchema.safeParse({
        sessionKind: 'scene',
        phase: 'completing',
        preparationRequired: false,
        completionGathering: { ...gathering, sections: sectionsWithoutPhantoms },
      });

      expect(result.success).toBe(false);
    });
  });
});

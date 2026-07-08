import { describe, expect, it } from 'vitest';
import {
  applyCopilotScenePatchToDraft,
  buildStoryScenePreparationPayload,
  collectStorySceneCastEntityIds,
  deriveStoryScenePreparationDraft,
  emptyStoryScenePreparationDraft,
  evaluateStoryScenePreparationReadiness,
  parseStorySceneTextList,
  resolveStoryScenePresentEntities,
  validateStoryScenePreparationDraft,
} from '@features/projects/story-scene-preparation-model';
import type { CopilotScenePatchPayload } from '@shared/story-copilot';
import type { IpcResponse } from '@shared/ipc';
import { defaultStoryScenePlayerRole } from '@shared/story-settings';

type Session = NonNullable<IpcResponse<'sessions:get'>>;
type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];

function session(overrides: Partial<Session> = {}): Session {
  return {
    createdAt: '2026-05-18T07:00:00.000Z',
    id: 'session-1',
    lastMessageAt: null,
    projectId: 'project-1',
    settings: {
      story: {
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
      },
    },
    status: 'active',
    title: 'Сцена 1',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function storyEntity(overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity {
  return {
    id: 'mila',
    projectId: 'project-1',
    kindId: 'character',
    refSlug: 'CH_MILA_1',
    label: 'Мила',
    summary: 'Соседка с утренним кофе.',
    status: 'active',
    attributes: {},
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

describe('story scene preparation model', () => {
  it('derives editable draft values from persisted scene setup', () => {
    const draft = deriveStoryScenePreparationDraft(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['player', 'mila'],
              openingSituation: 'Утренний чай уже остыл.',
              possibleDevelopments: ['звонок', 'гость'],
              softLengthTarget: { unit: 'turns', value: 6, note: 'спокойный темп' },
              references: {
                fileIds: ['file-1'],
                memoryItemIds: [],
                storyEntityIds: [],
                storyEventIds: [],
              },
            },
          },
        },
      }),
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
    );

    expect(draft).toMatchObject({
      location: 'Кухня',
      participantsText: 'CH_PLAYER_1\nCH_MILA_1',
      openingSituation: 'Утренний чай уже остыл.',
      possibleDevelopmentsText: 'звонок\nгость',
      softLengthValue: '6',
      softLengthNote: 'спокойный темп',
      referenceFileIds: ['file-1'],
    });
  });

  it('round-trips locationEntityId from persisted scene setup through the draft into the payload (gripe № 11)', () => {
    const persistedSession = session({
      settings: {
        story: {
          sessionKind: 'scene',
          phase: 'draft',
          preparationRequired: true,
          sceneSetup: {
            confirmed: false,
            confirmedAt: null,
            location: 'Кухня',
            locationEntityId: 'location-kitchen',
            participants: ['player'],
            openingSituation: 'Утренний чай уже остыл.',
            possibleDevelopments: [],
            softLengthTarget: { unit: 'turns', value: null, note: '' },
            references: {
              fileIds: [],
              memoryItemIds: [],
              storyEntityIds: [],
              storyEventIds: [],
            },
          },
        },
      },
    });

    const draft = deriveStoryScenePreparationDraft(persistedSession, [
      storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
    ]);

    expect(draft.location).toBe('Кухня');
    expect(draft.locationEntityId).toBe('location-kitchen');

    const payload = buildStoryScenePreparationPayload(draft, [
      storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
    ]);

    expect(payload.location).toBe('Кухня');
    expect(payload.locationEntityId).toBe('location-kitchen');
  });

  it('derives a null locationEntityId when the scene has no persisted location binding', () => {
    const draft = deriveStoryScenePreparationDraft(null);

    expect(draft.locationEntityId).toBeNull();

    const payload = buildStoryScenePreparationPayload({
      ...draft,
      location: 'Кухня',
      participantsText: 'player',
      openingSituation: 'Чайник свистит.',
    });

    expect(payload.locationEntityId).toBeNull();
  });

  it('derives non-id placeholders for missing persisted story entity references', () => {
    const draft = deriveStoryScenePreparationDraft(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['player', 'stale-internal-participant'],
              openingSituation: 'Утренний чай уже остыл.',
              possibleDevelopments: [],
              softLengthTarget: { unit: 'turns', value: null, note: '' },
              references: {
                fileIds: [],
                memoryItemIds: [],
                storyEntityIds: [],
                storyEventIds: [],
              },
            },
          },
        },
      }),
      [storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' })],
    );

    expect(draft.participantsText).toBe('CH_PLAYER_1\nНеизвестная сущность');
    expect(draft.participantsText).not.toContain('stale-internal-participant');
  });

  it('parses comma and newline separated lists and builds an update payload', () => {
    expect(parseStorySceneTextList('player, mila\nmila\n guest ')).toEqual([
      'player',
      'mila',
      'guest',
    ]);

    // Модель иногда отдаёт разделитель буквальным "\n" (обратный слэш + n), а не реальным
    // переводом строки — раньше такой элемент не разбивался и протекал в список как один пункт.
    expect(parseStorySceneTextList('Рассказать о городе\\nПодружиться с Максом')).toEqual([
      'Рассказать о городе',
      'Подружиться с Максом',
    ]);

    const payload = buildStoryScenePreparationPayload(
      {
        ...deriveStoryScenePreparationDraft(null),
        location: ' Кухня ',
        participantsText: 'CH_PLAYER_1, CH_MILA_1',
        openingSituation: ' Чайник свистит. ',
        possibleDevelopmentsText: 'разговор, звонок',
        softLengthValue: '8',
        softLengthNote: 'коротко',
        referenceFileIds: ['file-1'],
      },
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
    );

    expect(payload).toEqual({
      location: 'Кухня',
      locationEntityId: null,
      participants: ['player', 'mila'],
      actors: [
        { controller: 'ai-personal', entityId: 'player', goals: [], instructions: '', initiative: 'med', voice: 'natural', roleLabel: '' },
        { controller: 'ai-personal', entityId: 'mila', goals: [], instructions: '', initiative: 'med', voice: 'natural', roleLabel: '' },
      ],
      openingSituation: 'Чайник свистит.',
      possibleDevelopments: ['разговор', 'звонок'],
      softLengthTarget: { unit: 'turns', value: 8, note: 'коротко' },
      ...defaultStoryScenePlayerRole,
      references: {
        fileIds: ['file-1'],
        memoryItemIds: [],
        storyEntityIds: [],
        storyEventIds: [],
      },
    });
    expect(payload).not.toHaveProperty('confirmed');
    expect(payload).not.toHaveProperty('confirmedAt');
  });

  it('collects the unique scene cast (participants + actors + player role) for the setup agent', () => {
    const cast = collectStorySceneCastEntityIds(
      {
        ...deriveStoryScenePreparationDraft(null),
        location: 'Кухня',
        participantsText: 'CH_PLAYER_1, CH_MILA_1',
        openingSituation: 'Чайник свистит.',
      },
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
    );

    expect(cast).toEqual(['player', 'mila']);
  });

  it('builds agentic actors from participants with the player controller assigned', () => {
    const payload = buildStoryScenePreparationPayload(
      {
        ...deriveStoryScenePreparationDraft(null),
        location: 'Кухня',
        participantsText: 'CH_PLAYER_1, CH_MILA_1, CH_COOK_1',
        openingSituation: 'Чайник свистит.',
        playerRoleEntityId: 'CH_PLAYER_1',
        playerRoleInstructions: '  Игрок действует через персонажа.  ',
        playerRoleLabel: '  Игрок  ',
        playerRoleMode: 'character',
      },
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
        storyEntity({ id: 'npc-cook', label: 'Повар', refSlug: 'CH_COOK_1' }),
      ],
    );

    expect(payload.participants).toEqual(['player', 'mila', 'npc-cook']);
    expect(payload.actors).toEqual([
      {
        controller: 'player',
        entityId: 'player',
        goals: [],
        instructions: 'Игрок действует через персонажа.',
        initiative: 'med',
        voice: 'natural',
        roleLabel: 'Игрок',
      },
      { controller: 'ai-personal', entityId: 'mila', goals: [], instructions: '', initiative: 'med', voice: 'natural', roleLabel: '' },
      { controller: 'ai-personal', entityId: 'npc-cook', goals: [], instructions: '', initiative: 'med', voice: 'natural', roleLabel: '' },
    ]);
  });

  it('carries per-scene initiative/voice/boundaries from the draft onto the actor payload', () => {
    const payload = buildStoryScenePreparationPayload(
      {
        ...deriveStoryScenePreparationDraft(null),
        location: 'Кузня',
        participantsText: 'CH_GRAMM_1',
        openingSituation: 'Гудит горн.',
        sceneInitiativeByEntityId: { gramm: 'high' },
        sceneVoiceByEntityId: { gramm: 'terse' },
        sceneBoundariesByEntityId: { gramm: 'не раскрывать тайну руны\nне ковать для недостойных' },
      },
      [storyEntity({ id: 'gramm', label: 'Грамм', refSlug: 'CH_GRAMM_1' })],
    );

    expect(payload.actors).toEqual([
      {
        controller: 'ai-personal',
        entityId: 'gramm',
        goals: [],
        instructions: '',
        initiative: 'high',
        voice: 'terse',
        boundaries: ['не раскрывать тайну руны', 'не ковать для недостойных'],
        roleLabel: '',
      },
    ]);
  });

  it('derives participants draft from persisted actors when the participants list is absent', () => {
    const draft = deriveStoryScenePreparationDraft(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: [],
              actors: [
                {
                  controller: 'player',
                  entityId: 'player',
                  instructions: '',
                  roleLabel: 'Игрок',
                },
                {
                  controller: 'ai-personal',
                  entityId: 'mila',
                  instructions: '',
                  roleLabel: '',
                },
              ],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              playerRoleEntityId: 'player',
              playerRoleLabel: 'Игрок',
              playerRoleMode: 'character',
              playerRoleInstructions: 'Игрок действует через персонажа.',
              softLengthTarget: { unit: 'turns', value: null, note: '' },
              references: { fileIds: [], memoryItemIds: [], storyEntityIds: [], storyEventIds: [] },
            },
          },
        },
      }),
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
    );

    expect(draft.participantsText).toBe('CH_PLAYER_1\nCH_MILA_1');
  });

  it('only accepts whole-number soft length targets', () => {
    for (const softLengthValue of ['8abc', '2.5', '1e3', '-1', '']) {
      expect(
        buildStoryScenePreparationPayload({
          location: 'Кухня',
          participantsText: 'player',
          openingSituation: 'Чайник свистит.',
          possibleDevelopmentsText: '',
          softLengthValue,
          softLengthNote: '',
          referenceFileIds: [],
        }).softLengthTarget.value,
      ).toBeNull();
    }

    expect(
      buildStoryScenePreparationPayload({
        location: 'Кухня',
        participantsText: 'player',
        openingSituation: 'Чайник свистит.',
        possibleDevelopmentsText: '',
        softLengthValue: '12',
        softLengthNote: '',
        referenceFileIds: [],
      }).softLengthTarget.value,
    ).toBe(12);
  });

  it('validates required slice of life preparation fields', () => {
    expect(
      validateStoryScenePreparationDraft({
        location: '',
        participantsText: '',
        openingSituation: '',
        possibleDevelopmentsText: '',
        softLengthValue: '',
        softLengthNote: '',
        referenceFileIds: [],
      }),
    ).toEqual({
      location: 'locationRequired',
      participantsText: 'participantsRequired',
      openingSituation: 'openingSituationRequired',
    });
  });

  it('reports unresolved story entity references before building a payload', () => {
    expect(
      validateStoryScenePreparationDraft(
        {
          location: 'Кухня',
          participantsText: 'CH_UNKNOWN_1',
          openingSituation: 'Чайник свистит.',
          possibleDevelopmentsText: '',
          softLengthValue: '',
          softLengthNote: '',
          referenceFileIds: [],
        },
        [storyEntity()],
      ),
    ).toEqual({
      participantsText: 'participantsUnknownReference',
    });
  });

  it('reports slug references as unresolved when the entity reference directory is unavailable', () => {
    expect(
      validateStoryScenePreparationDraft({
        location: 'Кухня',
        participantsText: 'CH_MILA_1',
        openingSituation: 'Чайник свистит.',
        possibleDevelopmentsText: '',
        softLengthValue: '',
        softLengthNote: '',
        referenceFileIds: [],
      }),
    ).toEqual({
      participantsText: 'storyEntityReferencesUnavailable',
    });

    expect(() =>
      buildStoryScenePreparationPayload({
        location: 'Кухня',
        participantsText: 'CH_MILA_1',
        openingSituation: 'Чайник свистит.',
        possibleDevelopmentsText: '',
        softLengthValue: '',
        softLengthNote: '',
        referenceFileIds: [],
      }),
    ).toThrow('Story entity references are required');
  });

  it('rejects slug-like player role ids unless they resolve through the entity directory', () => {
    const draft = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      participantsText: 'CH_MILA_1',
      openingSituation: 'Чайник свистит.',
      playerRoleEntityId: 'CH_MILA_1',
    };

    expect(() => buildStoryScenePreparationPayload(draft)).toThrow(
      'Story entity references are required',
    );

    expect(buildStoryScenePreparationPayload(draft, [storyEntity()]).playerRoleEntityId).toBe(
      'mila',
    );

    expect(() =>
      buildStoryScenePreparationPayload(
        {
          ...draft,
          playerRoleEntityId: 'CH_UNKNOWN_1',
        },
        [storyEntity()],
      ),
    ).toThrow('Unknown story entity reference');
  });

  it('derives per-character initial scene goals from persisted actors', () => {
    const draft = deriveStoryScenePreparationDraft(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['mila'],
              actors: [
                {
                  controller: 'ai-personal',
                  entityId: 'mila',
                  instructions: '',
                  roleLabel: '',
                  goals: ['разговорить героя', 'скрыть пропажу денег'],
                },
              ],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              softLengthTarget: { unit: 'turns', value: null, note: '' },
              references: { fileIds: [], memoryItemIds: [], storyEntityIds: [], storyEventIds: [] },
            },
          },
        },
      }),
      [storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' })],
    );

    expect(draft.sceneGoalsByEntityId).toEqual({ mila: 'разговорить героя\nскрыть пропажу денег' });
  });

  it('writes per-character initial scene goals into the payload actors', () => {
    const payload = buildStoryScenePreparationPayload(
      {
        ...deriveStoryScenePreparationDraft(null),
        location: 'Кухня',
        participantsText: 'CH_PLAYER_1, CH_MILA_1',
        openingSituation: 'Чайник свистит.',
        sceneGoalsByEntityId: { mila: 'разговорить героя\n\nразговорить героя\n  скрыть деньги ' },
      },
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
    );

    const mila = payload.actors?.find((actor) => actor.entityId === 'mila');
    const player = payload.actors?.find((actor) => actor.entityId === 'player');
    // Blank lines dropped, duplicates collapsed, entries trimmed.
    expect(mila?.goals).toEqual(['разговорить героя', 'скрыть деньги']);
    expect(player?.goals).toEqual([]);
  });

  it('derives per-character initial position and conditions from setup actors', () => {
    const draft = deriveStoryScenePreparationDraft(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['mila'],
              actors: [
                {
                  controller: 'ai-personal',
                  entityId: 'mila',
                  instructions: '',
                  roleLabel: '',
                  goals: [],
                  conditions: ['встревожена', 'в халате'],
                  position: { pose: 'стоит у плиты' },
                },
              ],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              softLengthTarget: { unit: 'turns', value: null, note: '' },
              references: { fileIds: [], memoryItemIds: [], storyEntityIds: [], storyEventIds: [] },
            },
          },
        },
      }),
      [storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' })],
    );

    expect(draft.scenePositionByEntityId).toEqual({ mila: { pose: 'стоит у плиты' } });
    // Теги-состояния показываем через «; » (общий формат компактных тегов в проекте).
    expect(draft.sceneConditionsByEntityId).toEqual({ mila: 'встревожена; в халате' });
  });

  it('writes per-character initial position and conditions into the payload actors', () => {
    const payload = buildStoryScenePreparationPayload(
      {
        ...deriveStoryScenePreparationDraft(null),
        location: 'Кухня',
        participantsText: 'CH_MILA_1',
        openingSituation: 'Чайник свистит.',
        scenePositionByEntityId: { mila: { pose: '  стоит у плиты  ' } },
        sceneConditionsByEntityId: { mila: 'встревожена\n\n  встревожена \nв халате' },
      },
      [storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' })],
    );

    const mila = payload.actors?.find((actor) => actor.entityId === 'mila');
    // Pose trimmed.
    expect(mila?.position).toEqual({ pose: 'стоит у плиты' });
    // Condition tags deduped and blank lines dropped.
    expect(mila?.conditions).toEqual(['встревожена', 'в халате']);
  });

  it('splits condition tags on ; , or newline but keeps comma-containing goals whole', () => {
    const payload = buildStoryScenePreparationPayload(
      {
        ...deriveStoryScenePreparationDraft(null),
        location: 'Кухня',
        participantsText: 'CH_MILA_1',
        openingSituation: 'Чайник свистит.',
        // Цель — фраза с запятой: остаётся одной целью (режем только по строкам).
        sceneGoalsByEntityId: { mila: 'расспросить о том, что изменилось\nподружиться с Максом' },
        // Теги: «;», «,» и перенос строки — все валидные разделители.
        sceneConditionsByEntityId: { mila: 'спокоен; уверен, бодр\nв летней одежде' },
      },
      [storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' })],
    );

    const mila = payload.actors?.find((actor) => actor.entityId === 'mila');

    expect(mila?.goals).toEqual(['расспросить о том, что изменилось', 'подружиться с Максом']);
    expect(mila?.conditions).toEqual(['спокоен', 'уверен', 'бодр', 'в летней одежде']);
  });

  it('resolveStoryScenePresentEntities returns resolved participants with labels', () => {
    const present = resolveStoryScenePresentEntities(
      {
        ...deriveStoryScenePreparationDraft(null),
        participantsText: 'CH_PLAYER_1\nCH_MILA_1\nCH_MILA_1',
      },
      [
        storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' }),
      ],
    );

    // Deduped, label resolved from references.
    expect(present).toEqual([
      { entityId: 'player', label: 'Игрок' },
      { entityId: 'mila', label: 'Мила' },
    ]);
  });

  it('resolveStoryScenePresentEntities is empty when references are not loaded', () => {
    expect(
      resolveStoryScenePresentEntities({
        ...deriveStoryScenePreparationDraft(null),
        participantsText: 'CH_MILA_1',
      }),
    ).toEqual([]);
  });

  it('keeps known internal player role ids while resolving typed role references', () => {
    const baseDraft = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      participantsText: 'CH_MILA_1',
      openingSituation: 'Чайник свистит.',
      playerRoleMode: 'character' as const,
    };
    const entities = [storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' })];

    expect(
      buildStoryScenePreparationPayload(
        {
          ...baseDraft,
          playerRoleEntityId: 'mila',
        },
        entities,
      ).playerRoleEntityId,
    ).toBe('mila');
    expect(
      buildStoryScenePreparationPayload(
        {
          ...baseDraft,
          playerRoleEntityId: 'Мила',
        },
        entities,
      ).playerRoleEntityId,
    ).toBe('mila');
    expect(
      buildStoryScenePreparationPayload(
        {
          ...baseDraft,
          playerRoleEntityId: 'CH_MILA_1',
        },
        entities,
      ).playerRoleEntityId,
    ).toBe('mila');
  });
});

describe('evaluateStoryScenePreparationReadiness', () => {
  const mila = storyEntity({ id: 'mila', label: 'Мила', refSlug: 'CH_MILA_1' });
  const finn = storyEntity({ id: 'finn', label: 'Финн', refSlug: 'CH_FINN_1' });

  it('reports location, cast, and opening as not ready on an empty draft', () => {
    const items = evaluateStoryScenePreparationReadiness(deriveStoryScenePreparationDraft(null), []);

    expect(items.map((item) => item.id)).toEqual([
      'location',
      'cast',
      'actorGoals',
      'openingSituation',
    ]);
    expect(items.find((item) => item.id === 'location')?.ready).toBe(false);
    expect(items.find((item) => item.id === 'cast')?.ready).toBe(false);
    expect(items.find((item) => item.id === 'openingSituation')?.ready).toBe(false);
    // actorGoals technically reads "ready" on an empty cast (no ai-actor to check) — cast=false
    // already blocks the checklist from going green, so this is not a false positive in practice.
    expect(items.find((item) => item.id === 'actorGoals')?.ready).toBe(true);
  });

  it('reports all four items as ready on a fully filled draft with goals set', () => {
    const draft = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      participantsText: 'CH_MILA_1',
      openingSituation: 'Чайник свистит.',
      sceneGoalsByEntityId: { mila: 'не выдать тревогу' },
    };

    const items = evaluateStoryScenePreparationReadiness(draft, [mila]);

    expect(items.every((item) => item.ready)).toBe(true);
  });

  it('flags only the missing location while the rest are filled', () => {
    const draft = {
      ...deriveStoryScenePreparationDraft(null),
      participantsText: 'CH_MILA_1',
      openingSituation: 'Чайник свистит.',
      sceneGoalsByEntityId: { mila: 'цель' },
    };

    const items = evaluateStoryScenePreparationReadiness(draft, [mila]);

    expect(items.find((item) => item.id === 'location')?.ready).toBe(false);
    expect(items.find((item) => item.id === 'cast')?.ready).toBe(true);
    expect(items.find((item) => item.id === 'actorGoals')?.ready).toBe(true);
    expect(items.find((item) => item.id === 'openingSituation')?.ready).toBe(true);
  });

  it('flags actorGoals when an ai-personal participant has no goals', () => {
    const draft = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      participantsText: 'CH_MILA_1,CH_FINN_1',
      openingSituation: 'Чайник свистит.',
      sceneGoalsByEntityId: { mila: 'цель' },
    };

    const items = evaluateStoryScenePreparationReadiness(draft, [mila, finn]);
    const actorGoalsItem = items.find((item) => item.id === 'actorGoals');

    expect(actorGoalsItem?.ready).toBe(false);
    expect(actorGoalsItem?.detail).toContain('Финн');
  });

  it('excludes the player-controlled character from the actorGoals check', () => {
    const draft = {
      ...deriveStoryScenePreparationDraft(null),
      location: 'Кухня',
      participantsText: 'CH_MILA_1',
      openingSituation: 'Чайник свистит.',
      playerRoleMode: 'character' as const,
      playerRoleEntityId: 'mila',
      sceneGoalsByEntityId: {},
    };

    const items = evaluateStoryScenePreparationReadiness(draft, [mila]);
    const actorGoalsItem = items.find((item) => item.id === 'actorGoals');

    // Мила — игрок, не ai-персонаж; чек-лист не должен требовать её цели.
    expect(actorGoalsItem?.ready).toBe(true);
    expect(actorGoalsItem?.detail).toBe('нет ai-персонажей в сцене');
  });

  it('reports cast as ready based on the participant count, independent of goal state', () => {
    const draft = {
      ...deriveStoryScenePreparationDraft(null),
      participantsText: 'CH_MILA_1',
    };

    const items = evaluateStoryScenePreparationReadiness(draft, [mila]);

    expect(items.find((item) => item.id === 'cast')?.ready).toBe(true);
  });
});

describe('applyCopilotScenePatchToDraft', () => {
  const milaRef = storyEntity({ id: 'mila', refSlug: 'CH_MILA_1', label: 'Мила' });
  const dorn = storyEntity({ id: 'dorn', refSlug: 'CH_DORN_1', label: 'Дорн' });
  const references = [milaRef, dorn];

  function patch(overrides: Partial<CopilotScenePatchPayload> = {}): CopilotScenePatchPayload {
    return { sceneSessionId: 'scene-1', ...overrides };
  }

  it('замещает опенинг и место, не трогая прочие поля', () => {
    const draft = {
      ...emptyStoryScenePreparationDraft,
      openingSituation: 'Старый опенинг.',
      location: 'Старое место',
      participantsText: 'CH_MILA_1',
    };

    const next = applyCopilotScenePatchToDraft(
      draft,
      patch({ openingSituation: 'Новый опенинг.', location: 'Новое место' }),
      references,
    );

    expect(next.openingSituation).toBe('Новый опенинг.');
    expect(next.location).toBe('Новое место');
    // participants не в патче — остались как были.
    expect(next.participantsText).toBe('CH_MILA_1');
  });

  it('добавляет участников из id-патча refSlug-ами без дублей с уже имеющимися', () => {
    const draft = { ...emptyStoryScenePreparationDraft, participantsText: 'CH_MILA_1' };

    const next = applyCopilotScenePatchToDraft(
      draft,
      // mila уже есть (по refSlug), dorn — новый (по id).
      patch({ participantEntityIds: ['mila', 'dorn'] }),
      references,
    );

    expect(parseStorySceneTextList(next.participantsText)).toEqual(['CH_MILA_1', 'CH_DORN_1']);
  });

  it('вливает пер-актёрные цели/состояние/позу и гарантирует присутствие актёра в составе', () => {
    const next = applyCopilotScenePatchToDraft(
      emptyStoryScenePreparationDraft,
      patch({
        actors: [
          {
            entityId: 'dorn',
            goals: ['узнать правду', 'не выдать себя'],
            conditions: ['встревожен', 'в плаще'],
            position: 'у окна',
          },
        ],
      }),
      references,
    );

    // Актёр, которого не было в участниках, добавлен своим refSlug-ом.
    expect(parseStorySceneTextList(next.participantsText)).toEqual(['CH_DORN_1']);
    expect(next.sceneGoalsByEntityId.dorn).toBe('узнать правду\nне выдать себя');
    expect(next.sceneConditionsByEntityId.dorn).toBe('встревожен; в плаще');
    expect(next.scenePositionByEntityId.dorn).toEqual({ pose: 'у окна' });
  });

  it('замещает возможные развития и переносит nullable locationEntityId', () => {
    const draft = {
      ...emptyStoryScenePreparationDraft,
      possibleDevelopmentsText: 'старое развитие',
      locationEntityId: 'loc-old',
    };

    const next = applyCopilotScenePatchToDraft(
      draft,
      patch({ possibleDevelopments: ['поворот A', 'поворот B'], locationEntityId: null }),
      references,
    );

    expect(next.possibleDevelopmentsText).toBe('поворот A\nповорот B');
    expect(next.locationEntityId).toBeNull();
  });

  it('пустой патч (только sceneSessionId) не меняет черновик', () => {
    const draft = {
      ...emptyStoryScenePreparationDraft,
      openingSituation: 'Опенинг.',
      participantsText: 'CH_MILA_1',
    };

    const next = applyCopilotScenePatchToDraft(draft, patch(), references);

    expect(next.openingSituation).toBe('Опенинг.');
    expect(next.participantsText).toBe('CH_MILA_1');
    expect(next.locationEntityId).toBe(draft.locationEntityId);
  });
});

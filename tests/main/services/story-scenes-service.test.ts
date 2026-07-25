// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createStoryScenesService } from '@main/services/story-scenes-service';
import type { MemorySemanticIndexer } from '@main/memory/memory-semantic-indexer';
import { storyTurnKey, type StoryTurnRegistry } from '@main/story/story-turn-cancellation';
import { defaultStoryScenePlayerRole } from '@shared/story-settings';
import {
  completedSceneSessionRow,
  completingSceneSessionRow,
  completionGatheringFixture,
  completionReviewPacket,
  createRepositoriesMock,
  preparedSceneSetup,
  projectRow,
  readySceneSessionRow,
  sceneSessionRow,
  sceneWithPreparedSetup,
  sessionRow,
  storyEntityRow,
  timestamp,
} from './story-scenes-service-test-utils';

type CapturedGmScene = {
  readonly location?: string;
  readonly present?: readonly string[];
  readonly concealedPresent?: readonly string[];
  readonly beats?: ReadonlyArray<{ readonly turnIndex?: number }>;
  readonly sceneChanges?: readonly unknown[];
};

function lastGmEditScene(applyGmStateEdit: { mock: { calls: unknown[][] } }): CapturedGmScene {
  const arg = applyGmStateEdit.mock.calls.at(-1)?.[0] as { delta: { scene: CapturedGmScene } } | undefined;

  if (arg === undefined) {
    throw new Error('applyGmStateEdit was not called.');
  }

  return arg.delta.scene;
}

function sceneSnapshotRow(scene: Record<string, unknown>) {
  return {
    id: 'snapshot-stage-1',
    project_id: 'story-project-1',
    session_id: 'scene-1',
    source_message_id: 'assistant-1',
    revision: 4,
    state_json: {
      version: 1,
      stats: [],
      flags: {},
      scene: {
        location: 'Кухня',
        participants: ['hero'],
        timeBlock: null,
        toneTags: [],
        objective: null,
        beats: [
          { id: 'b1', text: 'Раз', turnIndex: 0 },
          { id: 'b2', text: 'Два', turnIndex: 1 },
        ],
        ...scene,
      },
    },
    created_at: timestamp,
  };
}

describe('story scenes service', () => {
  it('creates a draft story scene session with default title and settings', async () => {
    const { repositories, sessions } = createRepositoriesMock();
    const service = createStoryScenesService(repositories);

    const result = await service.create({ projectId: 'story-project-1' });

    expect(sessions.createSession).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      title: 'Сцена',
      settings: {
        story: {
          sessionKind: 'scene',
          phase: 'draft',
          preparationRequired: true,
        },
      },
    });
    expect(result).toMatchObject({
      id: 'scene-created',
      projectId: 'story-project-1',
      title: 'Сцена',
      settings: {
        story: {
          sessionKind: 'scene',
          phase: 'draft',
          preparationRequired: true,
        },
      },
    });
  });

  it('persists scene direction tone and tempo on a playing scene', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'playing',
            preparationRequired: false,
            readyAt: timestamp,
            sceneSetup: preparedSceneSetup(),
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.updateSceneDirection({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      tempo: 'fast',
      toneTags: ['тёплый', 'тёплый', 'напряжённый'],
      notes: 'Держи подтекст.',
      maxReactors: 5,
    });

    expect(sessions.updateSession).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      settings: {
        story: {
          sceneSetup: {
            sceneDirection: {
              tempo: 'fast',
              toneTags: ['тёплый', 'напряжённый'],
              notes: 'Держи подтекст.',
              maxReactors: 5,
            },
          },
        },
      },
    });
  });

  it('rejects scene direction changes on a completed scene', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: completedSceneSessionRow(completionReviewPacket()),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.updateSceneDirection({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        tempo: 'fast',
        toneTags: [],
        notes: '',
      }),
    ).rejects.toThrow('Тон и темп нельзя менять в завершенной сцене.');
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('persists initiative and voice tuning for the targeted actor without touching others', async () => {
    const session = readySceneSessionRow({
      settings_json: {
        story: {
          sessionKind: 'scene',
          phase: 'playing',
          preparationRequired: false,
          readyAt: timestamp,
          sceneSetup: {
            ...preparedSceneSetup(),
            actors: [
              {
                entityId: 'character-bob',
                controller: 'ai-personal',
                initiative: 'med',
                voice: 'natural',
              },
              {
                entityId: 'character-anna',
                controller: 'ai-personal',
                initiative: 'low',
                voice: 'terse',
              },
            ],
          },
        },
      },
    });
    const { repositories, sessions } = createRepositoriesMock({ session });
    const service = createStoryScenesService(repositories);

    const result = await service.updateSceneActorTuning({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      entityId: 'character-bob',
      initiative: 'high',
      voice: 'verbose',
    });

    expect(sessions.updateSession).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      settings: {
        story: {
          sceneSetup: {
            actors: [
              { entityId: 'character-bob', initiative: 'high', voice: 'verbose' },
              { entityId: 'character-anna', initiative: 'low', voice: 'terse' },
            ],
          },
        },
      },
    });
  });

  it('rejects actor tuning changes on a completed scene', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: completedSceneSessionRow(completionReviewPacket()),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.updateSceneActorTuning({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        entityId: 'hero',
        initiative: 'high',
        voice: 'verbose',
      }),
    ).rejects.toThrow('Инициативу и голос нельзя менять в завершенной сцене.');
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('rejects actor tuning for a character not in the scene cast', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: readySceneSessionRow(),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.updateSceneActorTuning({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        entityId: 'character-ghost',
        initiative: 'high',
        voice: 'verbose',
      }),
    ).rejects.toThrow('Персонаж не участвует в сцене.');
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  // Смена роли в живой сцене обязана согласовать controllers актёров: рантайм определяет НПС по
  // ним (readStoryAgenticActors), а не по playerRole*-полям — иначе взятый персонаж остаётся
  // ai-personal и продолжает играть сам себя (баг «панель роли не работает после старта режиссёром»).
  it('updatePlayerRole flips the chosen character to player controller and keeps its tuning', async () => {
    const session = readySceneSessionRow({
      settings_json: {
        story: {
          sessionKind: 'scene',
          phase: 'playing',
          preparationRequired: false,
          readyAt: timestamp,
          sceneSetup: {
            ...preparedSceneSetup(),
            participants: ['character-bob', 'character-anna'],
            actors: [
              {
                entityId: 'character-bob',
                controller: 'ai-personal',
                goals: ['Найти катер'],
                initiative: 'high',
                voice: 'terse',
              },
              { entityId: 'character-anna', controller: 'ai-personal' },
            ],
          },
        },
      },
    });
    const { repositories, sessions } = createRepositoriesMock({ session });
    const service = createStoryScenesService(repositories);

    const result = await service.updatePlayerRole({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      playerRoleMode: 'character',
      playerRoleEntityId: 'character-bob',
      playerRoleLabel: 'Боб',
      playerRoleInstructions: 'Играю за Боба.',
    });

    expect(sessions.updateSession).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      settings: {
        story: {
          sceneSetup: {
            playerRoleMode: 'character',
            playerRoleEntityId: 'character-bob',
            actors: [
              {
                entityId: 'character-bob',
                controller: 'player',
                roleLabel: 'Боб',
                instructions: 'Играю за Боба.',
                // Персональные ручки актёра переезжают вместе с ним, а не сбрасываются.
                goals: ['Найти катер'],
                initiative: 'high',
                voice: 'terse',
              },
              { entityId: 'character-anna', controller: 'ai-personal' },
            ],
          },
        },
      },
    });
  });

  it('updatePlayerRole returns the former player character to the ai cast when switching to director', async () => {
    const session = readySceneSessionRow({
      settings_json: {
        story: {
          sessionKind: 'scene',
          phase: 'playing',
          preparationRequired: false,
          readyAt: timestamp,
          sceneSetup: {
            ...preparedSceneSetup(),
            participants: ['character-bob', 'character-anna'],
            playerRoleMode: 'character',
            playerRoleEntityId: 'character-bob',
            playerRoleLabel: 'Боб',
            actors: [
              {
                entityId: 'character-bob',
                controller: 'player',
                roleLabel: 'Боб',
                instructions: 'Играю за Боба.',
                goals: ['Найти катер'],
              },
              { entityId: 'character-anna', controller: 'ai-personal' },
            ],
          },
        },
      },
    });
    const { repositories } = createRepositoriesMock({ session });
    const service = createStoryScenesService(repositories);

    const result = await service.updatePlayerRole({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      playerRoleMode: 'director',
      playerRoleEntityId: null,
      playerRoleLabel: 'Режиссер',
      playerRoleInstructions: '',
    });

    expect(result).toMatchObject({
      settings: {
        story: {
          sceneSetup: {
            playerRoleMode: 'director',
            playerRoleEntityId: null,
            actors: [
              {
                entityId: 'character-bob',
                controller: 'ai-personal',
                roleLabel: '',
                instructions: '',
                goals: ['Найти катер'],
              },
              { entityId: 'character-anna', controller: 'ai-personal' },
            ],
          },
        },
      },
    });
  });

  it('updatePlayerRole appends a player actor for a participant without an actor row (headless scenes)', async () => {
    const session = readySceneSessionRow({
      settings_json: {
        story: {
          sessionKind: 'scene',
          phase: 'playing',
          preparationRequired: false,
          readyAt: timestamp,
          sceneSetup: {
            ...preparedSceneSetup(),
            participants: ['character-bob'],
            actors: [],
          },
        },
      },
    });
    const { repositories } = createRepositoriesMock({ session });
    const service = createStoryScenesService(repositories);

    const result = await service.updatePlayerRole({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      playerRoleMode: 'character',
      playerRoleEntityId: 'character-bob',
      playerRoleLabel: 'Боб',
      playerRoleInstructions: 'Играю за Боба.',
    });

    expect(result).toMatchObject({
      settings: {
        story: {
          sceneSetup: {
            actors: [
              {
                entityId: 'character-bob',
                controller: 'player',
                roleLabel: 'Боб',
                instructions: 'Играю за Боба.',
              },
            ],
          },
        },
      },
    });
  });

  it('updatePlayerRole rejects a character that is not a scene participant', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'playing',
            preparationRequired: false,
            readyAt: timestamp,
            sceneSetup: { ...preparedSceneSetup(), participants: ['character-anna'] },
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.updatePlayerRole({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        playerRoleMode: 'character',
        playerRoleEntityId: 'character-ghost',
        playerRoleLabel: 'Призрак',
        playerRoleInstructions: '',
      }),
    ).rejects.toThrow('Персонаж роли игрока должен быть участником сцены.');
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('rejects scene creation when preparation references another project file', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      fileProjectId: 'other-project',
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.create({
        projectId: 'story-project-1',
        preparation: {
          location: 'Кухня',
          participants: ['hero'],
          openingSituation: 'Чайник свистит.',
          references: {
            fileIds: ['file-1'],
            memoryItemIds: [],
            storyEntityIds: [],
            storyEventIds: [],
          },
        },
      }),
    ).rejects.toThrow(RangeError);
    expect(sessions.createSession).not.toHaveBeenCalled();
  });

  it('rejects scene creation when preparation references another project memory item', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      memoryProjectId: 'other-project',
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.create({
        projectId: 'story-project-1',
        preparation: {
          location: 'Кухня',
          participants: ['hero'],
          openingSituation: 'Чайник свистит.',
          references: {
            fileIds: [],
            memoryItemIds: ['memory-1'],
            storyEntityIds: [],
            storyEventIds: [],
          },
        },
      }),
    ).rejects.toThrow(RangeError);
    expect(sessions.createSession).not.toHaveBeenCalled();
  });

  it.each(['archived', 'deleted'] as const)(
    'rejects scene creation when preparation references a same-project %s memory item',
    async (memoryStatus) => {
      const { repositories, sessions } = createRepositoriesMock({
        memoryStatus,
      });
      const service = createStoryScenesService(repositories);

      await expect(
        service.create({
          projectId: 'story-project-1',
          preparation: {
            location: 'Кухня',
            participants: ['hero'],
            openingSituation: 'Чайник свистит.',
            references: {
              fileIds: [],
              memoryItemIds: ['memory-1'],
              storyEntityIds: [],
              storyEventIds: [],
            },
          },
        }),
      ).rejects.toThrow(RangeError);
      expect(sessions.createSession).not.toHaveBeenCalled();
    },
  );

  it('fails closed for story entity and event references during scene creation', async () => {
    const { repositories, sessions } = createRepositoriesMock();
    const service = createStoryScenesService(repositories);

    await expect(
      service.create({
        projectId: 'story-project-1',
        preparation: {
          location: 'Кухня',
          participants: ['hero'],
          openingSituation: 'Чайник свистит.',
          references: {
            fileIds: [],
            memoryItemIds: [],
            storyEntityIds: ['entity-1'],
            storyEventIds: ['event-1'],
          },
        },
      }),
    ).rejects.toThrow(RangeError);
    expect(sessions.createSession).not.toHaveBeenCalled();
  });

  it('updates preparation while preserving non-story session settings', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: sessionRow({
        settings_json: {
          prompts: { systemPrompt: 'Keep me' },
          model: { chatModelId: 'model-1' },
          custom: { keep: true },
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.updatePreparation({
      sessionId: 'scene-1',
      preparation: {
        location: ' Кухня ',
        participants: ['hero', 'npc-1'],
        openingSituation: ' Чайник свистит. ',
      },
    });

    expect(sessions.updateSession).toHaveBeenCalledWith({
      id: 'scene-1',
      settings: {
        prompts: { systemPrompt: 'Keep me' },
        model: { chatModelId: 'model-1' },
        custom: { keep: true },
        story: {
          sessionKind: 'scene',
          phase: 'draft',
          preparationRequired: true,
          sceneSetup: {
            confirmed: false,
            confirmedAt: null,
            location: 'Кухня',
            locationEntityId: null,
            participants: ['hero', 'npc-1'],
            actors: [],
            openingSituation: 'Чайник свистит.',
            possibleDevelopments: [],
            sceneDirection: {
              tempo: 'auto',
              toneTags: [],
              notes: '',
              maxReactors: 3,
            },
            softLengthTarget: {
              unit: 'turns',
              value: null,
              note: '',
            },
            ...defaultStoryScenePlayerRole,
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
    expect(result.settings).toMatchObject({
      prompts: { systemPrompt: 'Keep me' },
      story: {
        phase: 'draft',
        sceneSetup: { location: 'Кухня' },
      },
    });
  });

  it('rejects preparation updates for interactive-story sessions that are not story scenes', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: sessionRow({
        settings_json: {
          prompts: { systemPrompt: 'ordinary session' },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.updatePreparation({
        sessionId: 'scene-1',
        preparation: {
          location: 'Кухня',
          participants: ['hero'],
          openingSituation: 'Чайник свистит.',
        },
      }),
    ).rejects.toThrow(RangeError);
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('rejects renderer-controlled confirmation lifecycle fields before service persistence', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: sceneSessionRow(),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.updatePreparation({
        sessionId: 'scene-1',
        preparation: {
          confirmed: true,
          confirmedAt: '2026-05-24T10:00:00.000Z',
          location: 'Кухня',
          participants: ['hero'],
          openingSituation: 'Чайник свистит.',
        },
      }),
    ).rejects.toThrow();
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('validates file and memory preparation references belong to the scene project', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: sceneSessionRow(),
      fileProjectId: 'other-project',
      memoryProjectId: 'story-project-1',
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.updatePreparation({
        sessionId: 'scene-1',
        preparation: {
          location: 'Кухня',
          participants: ['hero'],
          openingSituation: 'Чайник свистит.',
          references: {
            fileIds: ['file-1'],
            memoryItemIds: ['memory-1'],
            storyEntityIds: [],
            storyEventIds: [],
          },
        },
      }),
    ).rejects.toThrow(RangeError);
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('rejects preparation updates when memory references belong to another project', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: sceneSessionRow(),
      memoryProjectId: 'other-project',
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.updatePreparation({
        sessionId: 'scene-1',
        preparation: {
          location: 'Кухня',
          participants: ['hero'],
          openingSituation: 'Чайник свистит.',
          references: {
            fileIds: [],
            memoryItemIds: ['memory-1'],
            storyEntityIds: [],
            storyEventIds: [],
          },
        },
      }),
    ).rejects.toThrow(RangeError);
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('fails closed for story entity and event preparation references in this stage', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: sceneSessionRow(),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.updatePreparation({
        sessionId: 'scene-1',
        preparation: {
          location: 'Кухня',
          participants: ['hero'],
          openingSituation: 'Чайник свистит.',
          references: {
            fileIds: [],
            memoryItemIds: [],
            storyEntityIds: ['entity-1'],
            storyEventIds: ['event-1'],
          },
        },
      }),
    ).rejects.toThrow(RangeError);
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('confirms complete preparation and marks the scene ready', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: sessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['hero'],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              softLengthTarget: {
                unit: 'turns',
                value: null,
                note: '',
              },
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
    });
    const service = createStoryScenesService(repositories);

    const result = await service.confirmPreparation({ sessionId: 'scene-1' });
    const updateInput = sessions.updateSession.mock.calls[0]?.[0];

    expect(updateInput).toMatchObject({
      id: 'scene-1',
      settings: {
        story: {
          sessionKind: 'scene',
          phase: 'ready',
          preparationRequired: false,
          sceneSetup: {
            confirmed: true,
            confirmedAt: expect.any(String),
            location: 'Кухня',
          },
          readyAt: expect.any(String),
        },
      },
    });
    expect(result.settings).toMatchObject({
      story: {
        phase: 'ready',
        preparationRequired: false,
        sceneSetup: {
          confirmed: true,
          confirmedAt: expect.any(String),
        },
        readyAt: expect.any(String),
      },
    });
  });

  it('resets generated scene data and reopens preparation editing', async () => {
    const { repositories, messages, storySceneReset, storyEntityRevisions } = createRepositoriesMock(
      {
        // Незавершённая играемая сцена: reset разрешён только для draft|ready|playing (фазовые
        // гейты отклоняют completing/completed).
        session: sessionRow({
          title: 'Поезд',
          last_message_at: timestamp,
          settings_json: {
            custom: { keep: true },
            story: {
              sessionKind: 'scene',
              phase: 'playing',
              preparationRequired: false,
              readyAt: timestamp,
              sceneSetup: preparedSceneSetup(),
            },
          },
        }),
      },
    );
    const service = createStoryScenesService(repositories);

    const result = await service.resetGenerated({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    // Откат durable-вклада переехал ВНУТРЬ транзакции resetGeneratedData (по source_session_id);
    // отдельный revertScene по scene key из сервиса больше не зовётся.
    expect(storyEntityRevisions.revertScene).not.toHaveBeenCalled();

    // Настройки пересобираются колбэком ПОД локом транзакции (авторитетные фазовые гейты).
    expect(storySceneReset.resetGeneratedData).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      buildSettings: expect.any(Function),
    });
    expect(messages.withSessionMessageOrderLock).not.toHaveBeenCalled();
    expect(result.lastMessageAt).toBeNull();
    expect(result.settings).toMatchObject({
      custom: { keep: true },
      story: {
        phase: 'draft',
        preparationRequired: true,
        sceneSetup: {
          ...preparedSceneSetup(),
          actors: [],
          ...defaultStoryScenePlayerRole,
          sceneDirection: {
            tempo: 'auto',
            toneTags: [],
            notes: '',
            maxReactors: 3,
          },
          confirmed: false,
          confirmedAt: null,
        },
      },
    });
    expect(result.settings.story).not.toHaveProperty('readyAt');
    expect(result.settings.story).not.toHaveProperty('completedAt');
    expect(result.settings.story).not.toHaveProperty('completionReview');
  });

  it('reverts a scene durable contribution by stable session id, not by title', async () => {
    const { repositories, storyEntityRevisions } = createRepositoriesMock({
      session: sessionRow({ title: 'Поезд' }),
    });
    const service = createStoryScenesService(repositories);

    await service.revertScene({ projectId: 'story-project-1', sessionId: 'scene-1' });

    // Ключ отката — source_session_id: заголовок неуникален (дефолт «Сцена») и свободно
    // переименовывается, откат по нему промахивался и задевал одноимённые сцены.
    expect(storyEntityRevisions.revertScene).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      sourceSessionId: 'scene-1',
    });
  });

  it('rejects confirmation for interactive-story sessions that are not story scenes', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: sessionRow({
        settings_json: {
          story: {
            sessionKind: 'summary',
            phase: 'draft',
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    await expect(service.confirmPreparation({ sessionId: 'scene-1' })).rejects.toThrow(RangeError);
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('rejects non-story projects', async () => {
    const { repositories } = createRepositoriesMock({
      project: projectRow({ type: 'chat' }),
    });
    const service = createStoryScenesService(repositories);

    await expect(service.create({ projectId: 'chat-project-1' })).rejects.toThrow(RangeError);
  });

  it('rejects confirmation when preparation is incomplete', async () => {
    const { repositories } = createRepositoriesMock({
      session: sessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: '',
              participants: [],
              openingSituation: '',
              possibleDevelopments: [],
              softLengthTarget: {
                unit: 'turns',
                value: null,
                note: '',
              },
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
    });
    const service = createStoryScenesService(repositories);

    await expect(service.confirmPreparation({ sessionId: 'scene-1' })).rejects.toThrow();
  });

  it('rejects confirmation when existing preparation references another project file', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      fileProjectId: 'other-project',
      session: sessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'draft',
            preparationRequired: true,
            sceneSetup: {
              confirmed: false,
              confirmedAt: null,
              location: 'Кухня',
              participants: ['hero'],
              openingSituation: 'Чайник свистит.',
              possibleDevelopments: [],
              softLengthTarget: {
                unit: 'turns',
                value: null,
                note: '',
              },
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
    });
    const service = createStoryScenesService(repositories);

    await expect(service.confirmPreparation({ sessionId: 'scene-1' })).rejects.toThrow(RangeError);
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('rejects confirmation when existing preparation references another project memory item', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      memoryProjectId: 'other-project',
      session: sceneWithPreparedSetup({
        references: {
          fileIds: [],
          memoryItemIds: ['memory-1'],
          storyEntityIds: [],
          storyEventIds: [],
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    await expect(service.confirmPreparation({ sessionId: 'scene-1' })).rejects.toThrow(RangeError);
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('fails closed for story entity and event references during confirmation', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: sceneWithPreparedSetup({
        references: {
          fileIds: [],
          memoryItemIds: [],
          storyEntityIds: ['entity-1'],
          storyEventIds: ['event-1'],
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    await expect(service.confirmPreparation({ sessionId: 'scene-1' })).rejects.toThrow(RangeError);
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('exposes present cast and perception log in the live scene-state DTO', async () => {
    const { repositories, storyState } = createRepositoriesMock({ session: readySceneSessionRow() });
    storyState.getCurrentSnapshot.mockResolvedValue({
      id: 'snapshot-live-1',
      project_id: 'story-project-1',
      session_id: 'scene-1',
      source_message_id: null,
      revision: 3,
      state_json: {
        version: 1,
        stats: [],
        flags: {},
        scene: {
          location: 'Кухня',
          participants: ['hero', 'character-anna'],
          timeBlock: null,
          toneTags: [],
          objective: null,
          present: ['character-anna', 'hero'],
          concealedPresent: ['character-anna'],
          perceptionLog: {
            'character-anna': [{ turnIndex: 2, text: 'Видел записку.', pinned: true }],
          },
        },
      },
      created_at: timestamp,
    });
    const service = createStoryScenesService(repositories);

    const result = await service.getLiveSceneState({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.snapshotId).toBe('snapshot-live-1');
    expect(result.present).toEqual(['character-anna', 'hero']);
    expect(result.concealedPresent).toEqual(['character-anna']);
    expect(result.perceptionLog).toEqual({
      'character-anna': [{ turnIndex: 2, text: 'Видел записку.', pinned: true }],
    });
  });

  it('falls back present to participants for a legacy snapshot without a live present set', async () => {
    // Пульт сцены должен открываться, показывая РЕАЛЬНЫЙ состав (как его видит рантайм), а не пусто —
    // иначе персонаж выглядит «вне сцены», хотя продолжает действовать (баг тумблера присутствия).
    const { repositories, storyState } = createRepositoriesMock({ session: readySceneSessionRow() });
    storyState.getCurrentSnapshot.mockResolvedValue({
      id: 'snapshot-legacy-1',
      project_id: 'story-project-1',
      session_id: 'scene-1',
      source_message_id: null,
      revision: 1,
      state_json: {
        version: 1,
        stats: [],
        flags: {},
        scene: {
          location: 'Кухня',
          participants: ['hero', 'character-anna'],
          timeBlock: null,
          toneTags: [],
          objective: null,
        },
      },
      created_at: timestamp,
    });
    const service = createStoryScenesService(repositories);

    const result = await service.getLiveSceneState({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.present).toEqual(['hero', 'character-anna']);
  });

  it('changeSceneLocation writes a location delta with a turn-stamped beat and change-log entry', async () => {
    const { repositories, storyState } = createRepositoriesMock({ session: readySceneSessionRow() });
    storyState.getCurrentSnapshot.mockResolvedValue(sceneSnapshotRow({}));
    const service = createStoryScenesService(repositories);

    await service.changeSceneLocation({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      location: 'Лесная поляна',
    });

    const scene = lastGmEditScene(storyState.applyGmStateEdit);
    expect(scene.location).toBe('Лесная поляна');
    // turnIndex = beats.length (2) — единая шкала с остальными стейт-стампами.
    expect(scene.beats?.[0]?.turnIndex).toBe(2);
    expect(scene.sceneChanges).toEqual([
      { turnIndex: 2, kind: 'location-changed', detail: 'Локация: Лесная поляна' },
    ]);
  });

  it('addSceneCharacter adds an ai-personal actor, marks present and logs the change', async () => {
    const { repositories, storyState, sessions } = createRepositoriesMock({
      session: readySceneSessionRow(),
      storyEntities: [storyEntityRow({ id: 'character-bob', label: 'Боб', kind_id: 'character' })],
    });
    storyState.getCurrentSnapshot.mockResolvedValue(sceneSnapshotRow({ present: ['hero'] }));
    const service = createStoryScenesService(repositories);

    await service.addSceneCharacter({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      entityId: 'character-bob',
    });

    // Каст сцены (actors) обновлён в настройках сессии: персонаж стал ai-personal актёром.
    const settings = sessions.updateSession.mock.calls.at(-1)?.[0]?.settings as
      | { story: { sceneSetup: { actors: ReadonlyArray<{ entityId: string; controller: string }> } } }
      | undefined;
    expect(
      settings?.story.sceneSetup.actors.some(
        (actor) => actor.entityId === 'character-bob' && actor.controller === 'ai-personal',
      ),
    ).toBe(true);

    const scene = lastGmEditScene(storyState.applyGmStateEdit);
    expect(scene.present).toContain('character-bob');
    expect(scene.sceneChanges).toEqual([
      {
        turnIndex: 2,
        kind: 'character-added',
        detail: 'Добавлен персонаж: Боб',
        entityId: 'character-bob',
      },
    ]);
  });

  it('addSceneCharacter rejects a character already in the scene cast', async () => {
    const session = readySceneSessionRow({
      settings_json: {
        story: {
          sessionKind: 'scene',
          phase: 'ready',
          preparationRequired: false,
          readyAt: timestamp,
          sceneSetup: {
            ...preparedSceneSetup(),
            actors: [{ entityId: 'character-bob', controller: 'ai-personal' }],
          },
        },
      },
    });
    const { repositories } = createRepositoriesMock({
      session,
      storyEntities: [storyEntityRow({ id: 'character-bob', label: 'Боб', kind_id: 'character' })],
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.addSceneCharacter({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        entityId: 'character-bob',
      }),
    ).rejects.toThrow('уже в сцене');
  });

  it('maps present and perceptionReplace into the GM state-edit delta', async () => {
    const { repositories, storyState } = createRepositoriesMock({ session: readySceneSessionRow() });
    storyState.getCurrentSnapshot.mockResolvedValue({
      id: 'snapshot-gm-1',
      project_id: 'story-project-1',
      session_id: 'scene-1',
      source_message_id: null,
      revision: 4,
      state_json: {
        version: 1,
        stats: [],
        flags: {},
        scene: {
          location: 'Кухня',
          participants: ['hero'],
          timeBlock: null,
          toneTags: [],
          objective: null,
        },
      },
      created_at: timestamp,
    });
    const service = createStoryScenesService(repositories);

    await service.applyGmStateEdit({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      present: ['character-anna'],
      perceptionReplace: {
        'character-anna': [{ turnIndex: 2, text: 'Видел записку.', pinned: true }],
      },
    });

    expect(storyState.applyGmStateEdit).toHaveBeenCalledTimes(1);
    expect(storyState.applyGmStateEdit).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        delta: expect.objectContaining({
          scene: expect.objectContaining({
            present: ['character-anna'],
            perceptionReplace: {
              'character-anna': [{ turnIndex: 2, text: 'Видел записку.', pinned: true }],
            },
          }),
        }),
      }),
    );
  });

  it('maps concealedPresent into the GM state-edit delta (пульт: тумблер скрытости)', async () => {
    const { repositories, storyState } = createRepositoriesMock({ session: readySceneSessionRow() });
    storyState.getCurrentSnapshot.mockResolvedValue(sceneSnapshotRow({}));
    const service = createStoryScenesService(repositories);

    await service.applyGmStateEdit({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      concealedPresent: ['character-anna'],
    });

    const scene = lastGmEditScene(storyState.applyGmStateEdit);
    expect(scene.concealedPresent).toEqual(['character-anna']);
  });

  // Посекционный сбор завершения (00plans/story-completion-gathering-plan.md): пока сбор идёт
  // (phase 'completing'), правки сцены заморожены — выход только через отмену/финализацию сбора на
  // экране завершения. assertStorySceneNotCompleting гейтит эти пять хендлеров ДО их обычных
  // проверок (например completed-фазовых сообщений), так что при completing бросается именно
  // общее сообщение про заморозку, а не completed-специфичное.
  describe("scene phase 'completing' freezes scene edits", () => {
    const FROZEN_MESSAGE = 'Идёт сбор итогов сцены — правки заморожены до финализации или отмены сбора.';

    it('changeSceneLocation rejects while completion gathering is running', async () => {
      const { repositories, sessions, storyState } = createRepositoriesMock({
        session: completingSceneSessionRow(completionGatheringFixture()),
      });
      const service = createStoryScenesService(repositories);

      await expect(
        service.changeSceneLocation({
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          location: 'Лесная поляна',
        }),
      ).rejects.toThrow(FROZEN_MESSAGE);
      expect(sessions.updateSession).not.toHaveBeenCalled();
      expect(storyState.applyGmStateEdit).not.toHaveBeenCalled();
    });

    it('addSceneCharacter rejects while completion gathering is running', async () => {
      const { repositories, sessions, storyState } = createRepositoriesMock({
        session: completingSceneSessionRow(completionGatheringFixture()),
        storyEntities: [storyEntityRow({ id: 'character-bob', label: 'Боб', kind_id: 'character' })],
      });
      const service = createStoryScenesService(repositories);

      await expect(
        service.addSceneCharacter({
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          entityId: 'character-bob',
        }),
      ).rejects.toThrow(FROZEN_MESSAGE);
      expect(sessions.updateSession).not.toHaveBeenCalled();
      expect(storyState.applyGmStateEdit).not.toHaveBeenCalled();
    });

    it('updatePlayerRole rejects while completion gathering is running', async () => {
      const { repositories, sessions } = createRepositoriesMock({
        session: completingSceneSessionRow(completionGatheringFixture()),
      });
      const service = createStoryScenesService(repositories);

      await expect(
        service.updatePlayerRole({
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          playerRoleMode: 'character',
          playerRoleEntityId: 'hero',
          playerRoleLabel: 'Герой',
          playerRoleInstructions: '',
        }),
      ).rejects.toThrow(FROZEN_MESSAGE);
      expect(sessions.updateSession).not.toHaveBeenCalled();
    });

    it('updateSceneDirection rejects while completion gathering is running', async () => {
      const { repositories, sessions } = createRepositoriesMock({
        session: completingSceneSessionRow(completionGatheringFixture()),
      });
      const service = createStoryScenesService(repositories);

      await expect(
        service.updateSceneDirection({
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          tempo: 'fast',
          toneTags: [],
          notes: '',
        }),
      ).rejects.toThrow(FROZEN_MESSAGE);
      expect(sessions.updateSession).not.toHaveBeenCalled();
    });

    it('updateSceneActorTuning rejects while completion gathering is running', async () => {
      const { repositories, sessions } = createRepositoriesMock({
        session: completingSceneSessionRow(completionGatheringFixture()),
      });
      const service = createStoryScenesService(repositories);

      await expect(
        service.updateSceneActorTuning({
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          entityId: 'hero',
          initiative: 'high',
          voice: 'verbose',
        }),
      ).rejects.toThrow(FROZEN_MESSAGE);
      expect(sessions.updateSession).not.toHaveBeenCalled();
    });
  });

  // Редизайн resetGenerated (00plans/story-scene-reset-redesign-plan.md): фазовые гейты
  // (незавершённые draft|ready|playing разрешены, completing/completed отклонены), авторитетный
  // повтор гейтов ПОД локом в buildSettings-колбэке, исполнение внутри общего реестра ходов и
  // пост-транзакционная best-effort чистка векторов удалённой сессионной памяти.
  describe('resetGenerated: фазовые гейты, реестр ходов и пост-транзакция', () => {
    const resetRequest = { projectId: 'story-project-1', sessionId: 'scene-1' } as const;
    const emptyRevert = {
      removedRevisions: 0,
      archivedEntities: 0,
      archivedRelations: 0,
      deletedSubjectiveStates: 0,
      restoredTargets: 0,
      skippedDiverged: 0,
    };

    it('rejects resetGenerated on a completed scene before starting the reset transaction', async () => {
      const { repositories, storySceneReset } = createRepositoriesMock({
        session: completedSceneSessionRow(completionReviewPacket()),
      });
      const service = createStoryScenesService(repositories);

      await expect(service.resetGenerated(resetRequest)).rejects.toThrow(
        'Завершённую сцену нельзя очистить: её итоги уже применены к проекту.',
      );
      expect(storySceneReset.resetGeneratedData).not.toHaveBeenCalled();
    });

    it('rejects resetGenerated while completion gathering is running', async () => {
      const { repositories, storySceneReset } = createRepositoriesMock({
        session: completingSceneSessionRow(completionGatheringFixture()),
      });
      const service = createStoryScenesService(repositories);

      await expect(service.resetGenerated(resetRequest)).rejects.toThrow(
        'Идёт сбор итогов — завершите или отмените его на экране завершения.',
      );
      expect(storySceneReset.resetGeneratedData).not.toHaveBeenCalled();
    });

    it('resets a ready scene back to draft with confirmation cleared', async () => {
      const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
      const service = createStoryScenesService(repositories);

      const result = await service.resetGenerated(resetRequest);

      expect(result.settings).toMatchObject({
        story: {
          phase: 'draft',
          preparationRequired: true,
          sceneSetup: { confirmed: false, confirmedAt: null },
        },
      });
    });

    // Идемпотентность: повторный reset уже draft-сцены (в т.ч. без sceneSetup) проходит без ошибок.
    it('passes on an already draft scene: repeated reset is idempotent', async () => {
      const { repositories, storySceneReset } = createRepositoriesMock({
        session: sceneSessionRow(),
      });
      const service = createStoryScenesService(repositories);

      const result = await service.resetGenerated(resetRequest);

      expect(storySceneReset.resetGeneratedData).toHaveBeenCalledTimes(1);
      expect(result.settings).toMatchObject({
        story: { phase: 'draft', preparationRequired: true },
      });
    });

    // Авторитетный гейт ПОД локом: транзакция читает настройки forUpdate'ом и зовёт
    // buildSettings-колбэк — он обязан повторить фазовые гейты, чтобы конкурентная смена фазы
    // между ранней проверкой сервиса и локом не проскочила.
    it('re-throws the phase gates inside the buildSettings callback (authoritative check under the lock)', async () => {
      const { repositories, storySceneReset } = createRepositoriesMock({
        session: readySceneSessionRow(),
      });
      const service = createStoryScenesService(repositories);

      await service.resetGenerated(resetRequest);

      const resetInput = storySceneReset.resetGeneratedData.mock.calls[0]?.[0];

      if (resetInput === undefined) {
        throw new Error('resetGeneratedData was not called.');
      }

      expect(() =>
        resetInput.buildSettings(completedSceneSessionRow(completionReviewPacket()).settings_json),
      ).toThrow('Завершённую сцену нельзя очистить: её итоги уже применены к проекту.');
      expect(() =>
        resetInput.buildSettings(
          completingSceneSessionRow(completionGatheringFixture()).settings_json,
        ),
      ).toThrow('Идёт сбор итогов — завершите или отмените его на экране завершения.');
      // Настройки, переставшие быть сценой истории (конкурентная подмена), тоже отвергаются.
      expect(() => resetInput.buildSettings({})).toThrow('Сессия не является сценой истории.');
    });

    it('executes the reset inside the shared turn registry under the story turn key', async () => {
      // Фейк-реестр со шпионом: run обязан быть вызван с ключом хода сцены, а сам откат —
      // выполниться внутри переданной run'у функции (активный ход обрывается и джойнится там же).
      const run = vi.fn((key: string, fn: (signal: AbortSignal) => Promise<unknown>) =>
        fn(new AbortController().signal),
      );
      const turnRegistry = { run, cancel: vi.fn(() => false) } as unknown as StoryTurnRegistry;
      const { repositories, storySceneReset } = createRepositoriesMock({
        session: readySceneSessionRow(),
      });
      const service = createStoryScenesService(repositories, { turnRegistry });

      await service.resetGenerated(resetRequest);

      expect(run).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledWith(
        storyTurnKey('story-project-1', 'scene-1'),
        expect.any(Function),
      );
      // Репозиторный откат дёрнут ровно внутри run — функция реестра исполнена.
      expect(storySceneReset.resetGeneratedData).toHaveBeenCalledTimes(1);
    });

    it('deletes semantic vectors for each removed session memory item after the transaction', async () => {
      const deleteItem = vi.fn().mockResolvedValue(undefined);
      const memorySemanticIndexer: MemorySemanticIndexer = {
        upsertItem: vi.fn().mockResolvedValue(undefined),
        deleteItem,
      };
      const { repositories, storySceneReset } = createRepositoriesMock({
        session: readySceneSessionRow(),
      });

      storySceneReset.resetGeneratedData.mockResolvedValueOnce({
        session: sessionRow({
          settings_json: {
            story: { sessionKind: 'scene', phase: 'draft', preparationRequired: true },
          },
        }),
        deletedMemoryItemIds: ['memory-a', 'memory-b'],
        revert: emptyRevert,
      });

      const service = createStoryScenesService(repositories, { memorySemanticIndexer });

      await service.resetGenerated(resetRequest);

      expect(deleteItem.mock.calls).toEqual([['memory-a'], ['memory-b']]);
    });

    it('does not fail the reset when memory vector cleanup throws', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      try {
        const deleteItem = vi
          .fn()
          .mockRejectedValueOnce(new Error('Qdrant недоступен.'))
          .mockResolvedValue(undefined);
        const memorySemanticIndexer: MemorySemanticIndexer = {
          upsertItem: vi.fn().mockResolvedValue(undefined),
          deleteItem,
        };
        const { repositories, storySceneReset } = createRepositoriesMock({
          session: readySceneSessionRow(),
        });

        storySceneReset.resetGeneratedData.mockResolvedValueOnce({
          session: sessionRow({
            settings_json: {
              story: { sessionKind: 'scene', phase: 'draft', preparationRequired: true },
            },
          }),
          deletedMemoryItemIds: ['memory-a', 'memory-b'],
          revert: emptyRevert,
        });

        const service = createStoryScenesService(repositories, { memorySemanticIndexer });

        // Чистка векторов — best-effort: сбой индексера не откатывает уже применённый reset.
        const result = await service.resetGenerated(resetRequest);

        expect(result.settings).toMatchObject({ story: { phase: 'draft' } });
        // Ошибка по первому id не прерывает цикл — второй тоже был попыткой удаления.
        expect(deleteItem).toHaveBeenCalledTimes(2);
        expect(warn).toHaveBeenCalled();
      } finally {
        warn.mockRestore();
      }
    });
  });
});

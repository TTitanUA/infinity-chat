// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createStoryScenesService } from '@main/services/story-scenes-service';
import { defaultStoryScenePlayerRole } from '@shared/story-settings';
import {
  completedSceneSessionRow,
  completionReviewPacket,
  createRepositoriesMock,
  preparedSceneSetup,
  projectRow,
  readySceneSessionRow,
  sceneSessionRow,
  sceneWithPreparedSetup,
  sessionRow,
  timestamp,
} from './story-scenes-service-test-utils';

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
            participants: ['hero', 'npc-1'],
            actors: [],
            openingSituation: 'Чайник свистит.',
            possibleDevelopments: [],
            sceneDirection: {
              tempo: 'auto',
              toneTags: [],
              notes: '',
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
        session: sessionRow({
          title: 'Поезд',
          last_message_at: timestamp,
          settings_json: {
            custom: { keep: true },
            story: {
              sessionKind: 'scene',
              phase: 'completed',
              preparationRequired: false,
              readyAt: timestamp,
              completedAt: timestamp,
              completionReview: completionReviewPacket(),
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

    // Очистка откатывает долговечный вклад сцены в проект по scene key (= заголовок сессии).
    expect(storyEntityRevisions.revertScene).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      sourceSceneKey: 'Поезд',
    });

    expect(storySceneReset.resetGeneratedData).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      settings: {
        custom: { keep: true },
        story: {
          sessionKind: 'scene',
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
            },
            confirmed: false,
            confirmedAt: null,
          },
        },
      },
    });
    expect(messages.withSessionMessageOrderLock).not.toHaveBeenCalled();
    expect(result.lastMessageAt).toBeNull();
    expect(result.settings).toMatchObject({
      custom: { keep: true },
      story: {
        phase: 'draft',
        preparationRequired: true,
        sceneSetup: {
          confirmed: false,
          confirmedAt: null,
          location: 'Кухня',
        },
      },
    });
    expect(result.settings.story).not.toHaveProperty('readyAt');
    expect(result.settings.story).not.toHaveProperty('completedAt');
    expect(result.settings.story).not.toHaveProperty('completionReview');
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
          present: ['character-anna'],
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
    expect(result.present).toEqual(['character-anna']);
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
});

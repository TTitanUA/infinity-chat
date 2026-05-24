// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { Repositories } from '@main/db/repositories';
import type { ProjectRow, SessionRow } from '@main/db/schema';
import { createStoryScenesService } from '@main/services/story-scenes-service';

const timestamp = '2026-05-24T10:00:00.000Z';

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
            npcAgents: [],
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
              npcAgents: [],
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
              npcAgents: [],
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
              npcAgents: [],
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
});

function createRepositoriesMock(
  input: {
    readonly project?: ProjectRow | null;
    readonly session?: SessionRow | null;
    readonly fileProjectId?: string;
    readonly memoryProjectId?: string;
    readonly memoryStatus?: 'active' | 'archived' | 'deleted';
  } = {},
) {
  const project = input.project === undefined ? projectRow() : input.project;
  const session = input.session === undefined ? sessionRow() : input.session;
  const projects = {
    getProject: vi.fn().mockResolvedValue(project),
  };
  const files = {
    getFile: vi.fn(async (id: string) => ({
      id,
      project_id: input.fileProjectId ?? 'story-project-1',
    })),
  };
  const memory = {
    getMemoryItem: vi.fn(async (id: string) => ({
      id,
      project_id: input.memoryProjectId ?? 'story-project-1',
      status: input.memoryStatus ?? 'active',
    })),
  };
  const sessions = {
    createSession: vi.fn(async (createInput) =>
      sessionRow({
        id: 'scene-created',
        project_id: createInput.projectId,
        title: createInput.title,
        settings_json: createInput.settings,
      }),
    ),
    getSession: vi.fn().mockResolvedValue(session),
    updateSession: vi.fn(async (updateInput) =>
      sessionRow({
        id: updateInput.id,
        project_id: session?.project_id ?? 'story-project-1',
        settings_json: updateInput.settings,
      }),
    ),
  };

  return {
    projects,
    files,
    memory,
    sessions,
    repositories: {
      files,
      memory,
      projects,
      sessions,
    } as unknown as Repositories,
  };
}

function sceneSessionRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return sessionRow({
    settings_json: {
      story: {
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
      },
    },
    ...overrides,
  });
}

function sceneWithPreparedSetup(
  setupOverrides: Partial<{
    readonly references: {
      readonly fileIds: readonly string[];
      readonly memoryItemIds: readonly string[];
      readonly storyEntityIds: readonly string[];
      readonly storyEventIds: readonly string[];
    };
  }> = {},
): SessionRow {
  return sessionRow({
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
          npcAgents: [],
          openingSituation: 'Чайник свистит.',
          possibleDevelopments: [],
          softLengthTarget: {
            unit: 'turns',
            value: null,
            note: '',
          },
          references: setupOverrides.references ?? {
            fileIds: [],
            memoryItemIds: [],
            storyEntityIds: [],
            storyEventIds: [],
          },
        },
      },
    },
  });
}

function projectRow(overrides: Partial<ProjectRow> = {}): ProjectRow {
  return {
    id: 'story-project-1',
    type: 'interactive-story',
    title: 'Тихий город',
    language: 'ru',
    nsfw: false,
    tags_json: [],
    status: 'active',
    provider_id: null,
    chat_model_id: null,
    embedding_model_id: null,
    reranker_model_id: null,
    settings_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    last_opened_at: null,
    ...overrides,
  };
}

function sessionRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    id: 'scene-1',
    project_id: 'story-project-1',
    title: 'Завтрак',
    status: 'active',
    settings_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    last_message_at: null,
    ...overrides,
  };
}

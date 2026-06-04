// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { Repositories } from '@main/db/repositories';
import type { MemoryCandidateRow, MessageRow, ProjectRow, SessionRow } from '@main/db/schema';
import { createStoryScenesService } from '@main/services/story-scenes-service';
import { defaultStoryScenePlayerRole } from '@shared/story-settings';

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
            actors: [],
            npcAgents: [],
            openingSituation: 'Чайник свистит.',
            possibleDevelopments: [],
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

  it('completes a ready scene with a pending review packet and preserved settings', async () => {
    const { repositories, sessions, messages } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          prompts: { systemPrompt: 'Keep me' },
          story: {
            sessionKind: 'scene',
            phase: 'ready',
            preparationRequired: false,
            readyAt: timestamp,
            sceneSetup: preparedSceneSetup(),
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    const updateInput = sessions.updateSession.mock.calls.at(-1)?.[0];

    expect(messages.hasActiveMessagesForSession).toHaveBeenCalledWith('scene-1');
    expect(updateInput).toMatchObject({
      id: 'scene-1',
      settings: {
        prompts: { systemPrompt: 'Keep me' },
        story: {
          sessionKind: 'scene',
          phase: 'completed',
          preparationRequired: false,
          completedAt: expect.any(String),
          completionReview: {
            status: 'pending',
            projectId: 'story-project-1',
            sessionId: 'scene-1',
            sceneSummary: {
              text: expect.stringContaining('Анна ставит чашку на стол.'),
              decision: 'approved',
            },
          },
        },
      },
    });
    expect(result.review).toMatchObject({
      status: 'pending',
      source: {
        lastMessageId: 'assistant-1',
        stateSnapshotId: 'snapshot-1',
      },
      memoryPromotions: [expect.objectContaining({ sourceMemoryItemId: 'memory-session-1' })],
      canonEvents: [expect.objectContaining({ sourceEventId: 'event-session-1' })],
    });
  });

  it('completion review includes only current scene session-scoped memory candidates', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      memoryCandidates: [
        memoryCandidateRow({
          id: 'candidate-session-1',
          scope_type: 'session',
          session_id: 'scene-1',
          content: 'Анна спрятала синюю чашку у фонтана.',
        }),
        memoryCandidateRow({
          id: 'candidate-project-1',
          scope_type: 'project',
          session_id: 'scene-1',
          content: 'Project-scoped candidate should stay out of scene review.',
        }),
        memoryCandidateRow({
          id: 'candidate-other-scene',
          scope_type: 'session',
          session_id: 'scene-2',
          content: 'Other scene candidate should stay out of scene review.',
        }),
        memoryCandidateRow({
          id: 'candidate-project-global',
          scope_type: 'project',
          session_id: null,
          content: 'Global project candidate should stay out of scene review.',
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    const promotedCandidateIds = result.review.memoryPromotions.map(
      (promotion) => promotion.sourceCandidateId,
    );

    expect(promotedCandidateIds).toContain('candidate-session-1');
    expect(promotedCandidateIds).not.toContain('candidate-project-1');
    expect(promotedCandidateIds).not.toContain('candidate-other-scene');
    expect(promotedCandidateIds).not.toContain('candidate-project-global');
  });

  it('completion review excludes stale memory candidates whose source message is gone', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      memoryCandidates: [
        memoryCandidateRow({
          id: 'candidate-current-source',
          scope_type: 'session',
          session_id: 'scene-1',
          source_message_id: 'assistant-1',
          content: 'Анна спрятала синюю чашку у фонтана.',
        }),
        memoryCandidateRow({
          id: 'candidate-deleted-source',
          scope_type: 'session',
          session_id: 'scene-1',
          source_message_id: null,
          content: 'Rollback orphan should stay out of scene review.',
        }),
        memoryCandidateRow({
          id: 'candidate-missing-source',
          scope_type: 'session',
          session_id: 'scene-1',
          source_message_id: 'assistant-deleted',
          content: 'Missing source should stay out of scene review.',
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    const promotedCandidateIds = result.review.memoryPromotions.map(
      (promotion) => promotion.sourceCandidateId,
    );

    expect(promotedCandidateIds).toContain('candidate-current-source');
    expect(promotedCandidateIds).not.toContain('candidate-deleted-source');
    expect(promotedCandidateIds).not.toContain('candidate-missing-source');
  });

  it('rejects scene completion while messages are pending or streaming', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      hasActiveMessages: true,
      session: readySceneSessionRow(),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.complete({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      }),
    ).rejects.toThrow(RangeError);
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('rejects scene completion when the latest player action has no narrator answer', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: readySceneSessionRow(),
      recentMessages: [
        messageRow({
          id: 'user-1',
          role: 'user',
          content: 'Я задаю Анне вопрос.',
          order_index: 0,
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.complete({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      }),
    ).rejects.toThrow('Дождитесь ответа нарратора');
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('applies approved completion review items to project memory and canon only', async () => {
    const review = completionReviewPacket();
    const { repositories, storyCompletion, projects } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const storyCanonSemanticIndexer = {
      upsertEntity: vi.fn(async () => undefined),
      upsertEvent: vi.fn(async () => undefined),
      deleteEntity: vi.fn(async () => undefined),
      deleteEvent: vi.fn(async () => undefined),
    };
    const service = createStoryScenesService(repositories, { storyCanonSemanticIndexer });

    const result = await service.applyCompletionReview({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      sceneSummary: {
        text: 'Анна и герой договорились поговорить позже.',
        decision: 'approved',
      },
      memoryPromotions: [
        {
          id: 'memory-proposal-1',
          decision: 'approved',
          content: 'Анна доверяет герою чуть больше.',
          type: 'project-state',
          priority: 2,
          pinned: true,
        },
      ],
      canonEvents: [{ id: 'canon-proposal-1', decision: 'rejected' }],
      patchNotes: [
        {
          id: 'patch-note-1',
          decision: 'approved',
          summary: 'Лор: записка была написана заранее.',
        },
      ],
    });

    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        memoryPromotions: [
          expect.objectContaining({
            content: 'Анна доверяет герою чуть больше.',
            type: 'project-state',
            pinned: true,
          }),
        ],
        storyEvents: [
          expect.objectContaining({
            attributes: expect.objectContaining({ kind: 'scene-summary' }),
          }),
          expect.objectContaining({
            attributes: expect.objectContaining({ kind: 'canon-patch-note' }),
          }),
        ],
      }),
    );
    expect(result.review).toMatchObject({
      status: 'applied',
      applied: {
        memoryItemIds: [expect.any(String)],
        storyEventIds: [expect.any(String), expect.any(String)],
      },
    });
    expect(result.promotedMemory).toEqual([
      expect.objectContaining({
        id: expect.any(String),
        scopeType: 'project',
        sessionId: null,
      }),
    ]);
    expect(result.approvedCanonEvents).toHaveLength(2);
    expect(storyCanonSemanticIndexer.upsertEvent).toHaveBeenCalledTimes(2);
    expect(storyCanonSemanticIndexer.upsertEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'canon',
        summary: 'Анна и герой договорились поговорить позже.',
      }),
    );
    expect(projects.withProjectIndexingLock).toHaveBeenCalledWith(
      'story-project-1',
      expect.any(Function),
    );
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
    readonly hasActiveMessages?: boolean;
    readonly project?: ProjectRow | null;
    readonly session?: SessionRow | null;
    readonly fileProjectId?: string;
    readonly memoryProjectId?: string;
    readonly memoryStatus?: 'active' | 'archived' | 'deleted';
    readonly memoryCandidates?: readonly MemoryCandidateRow[];
    readonly recentMessages?: MessageRow[];
  } = {},
) {
  const project = input.project === undefined ? projectRow() : input.project;
  const session = input.session === undefined ? sessionRow() : input.session;
  const projects = {
    getProject: vi.fn().mockResolvedValue(project),
    withProjectIndexingLock: vi.fn(async (_projectId: string, operation: () => Promise<unknown>) =>
      operation(),
    ),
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
    listActiveMemory: vi.fn(async () => [
      {
        id: 'memory-session-1',
        scope_type: 'session',
        project_id: 'story-project-1',
        session_id: 'scene-1',
        type: 'session-state',
        status: 'active',
        priority: 1,
        content: 'Анна чуть больше доверяет герою.',
        source_type: 'manual',
        source_message_id: null,
        source_file_id: null,
        pinned: false,
        confidence: 0.8,
        metadata_json: {},
        created_at: timestamp,
        updated_at: timestamp,
      },
    ]),
    listCandidates: vi.fn(async () => input.memoryCandidates ?? []),
  };
  const messages = {
    withSessionMessageOrderLock: vi.fn(
      async (_sessionId: string, operation: () => Promise<unknown>) => operation(),
    ),
    hasActiveMessagesForSession: vi.fn(async () => input.hasActiveMessages ?? false),
    listRecentMessages: vi.fn(async () => input.recentMessages ?? defaultRecentMessages()),
    getMessage: vi.fn(async (id: string) => {
      const messages = input.recentMessages ?? defaultRecentMessages();

      return messages.find((message) => message.id === id) ?? null;
    }),
  };
  const storyState = {
    getCurrentSnapshot: vi.fn(async () => ({
      id: 'snapshot-1',
      project_id: 'story-project-1',
      session_id: 'scene-1',
      source_message_id: 'assistant-1',
      revision: 1,
      state_json: {},
      created_at: timestamp,
    })),
  };
  const storyCodex = {
    listEvents: vi.fn(async () => [
      {
        id: 'event-session-1',
        project_id: 'story-project-1',
        session_id: 'scene-1',
        scene_key: 'Утро на кухне',
        story_time: 'утро',
        status: 'draft',
        summary: 'Анна оставила герою записку.',
        source_message_id: 'assistant-1',
        attributes_json: {},
        created_at: timestamp,
        entity_links: [],
      },
    ]),
  };
  const storyCompletion = {
    applyCompletionReview: vi.fn(
      async (applyInput: {
        readonly projectId: string;
        readonly sessionId: string;
        readonly settings: unknown;
        readonly memoryPromotions: readonly { readonly id?: string }[];
        readonly storyEvents: readonly { readonly id?: string }[];
      }) => ({
        session: sessionRow({
          id: applyInput.sessionId,
          project_id: applyInput.projectId,
          settings_json: applyInput.settings,
        }),
        memoryItems: [
          {
            id: applyInput.memoryPromotions[0]?.id ?? 'memory-created-1',
            scope_type: 'project',
            project_id: applyInput.projectId,
            session_id: null,
            type: 'project-state',
            status: 'active',
            priority: 2,
            content: 'Анна доверяет герою чуть больше.',
            source_type: 'summary',
            source_message_id: null,
            source_file_id: null,
            pinned: true,
            confidence: 0.8,
            metadata_json: {},
            created_at: timestamp,
            updated_at: timestamp,
          },
        ],
        storyEvents: [
          {
            id: applyInput.storyEvents[0]?.id ?? 'event-created-1',
            project_id: applyInput.projectId,
            session_id: null,
            scene_key: null,
            story_time: null,
            status: 'canon',
            summary: 'Анна и герой договорились поговорить позже.',
            source_message_id: null,
            attributes_json: { kind: 'scene-summary' },
            created_at: timestamp,
            entity_links: [],
          },
          {
            id: applyInput.storyEvents[1]?.id ?? 'event-created-2',
            project_id: applyInput.projectId,
            session_id: null,
            scene_key: null,
            story_time: null,
            status: 'canon',
            summary: 'Лор: записка была написана заранее.',
            source_message_id: null,
            attributes_json: { kind: 'canon-patch-note' },
            created_at: timestamp,
            entity_links: [],
          },
        ],
      }),
    ),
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
    messages,
    sessions,
    storyCodex,
    storyCompletion,
    storyState,
    repositories: {
      files,
      memory,
      messages,
      projects,
      sessions,
      storyCodex,
      storyCompletion,
      storyState,
    } as unknown as Repositories,
  };
}

function defaultRecentMessages(): MessageRow[] {
  return [
    messageRow({
      id: 'user-1',
      role: 'user',
      content: 'Я захожу на кухню.',
      order_index: 0,
    }),
    messageRow({
      id: 'assistant-1',
      role: 'assistant',
      content: 'Анна ставит чашку на стол.',
      order_index: 1,
    }),
  ];
}

function messageRow(overrides: Partial<MessageRow> = {}): MessageRow {
  return {
    id: 'message-1',
    project_id: 'story-project-1',
    session_id: 'scene-1',
    order_index: 0,
    role: 'assistant',
    status: 'complete',
    content: 'Анна ставит чашку на стол.',
    metadata_json: {},
    token_count: null,
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

function memoryCandidateRow(overrides: Partial<MemoryCandidateRow> = {}): MemoryCandidateRow {
  return {
    id: 'candidate-1',
    scope_type: 'session',
    project_id: 'story-project-1',
    session_id: 'scene-1',
    type: 'session-state',
    content: 'Анна спрятала синюю чашку у фонтана.',
    confidence: 0.8,
    source_type: 'message',
    source_message_id: 'assistant-1',
    source_file_id: null,
    status: 'pending',
    metadata_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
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

function readySceneSessionRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return sessionRow({
    settings_json: {
      story: {
        sessionKind: 'scene',
        phase: 'ready',
        preparationRequired: false,
        readyAt: timestamp,
        sceneSetup: preparedSceneSetup(),
      },
    },
    ...overrides,
  });
}

function preparedSceneSetup() {
  return {
    confirmed: true,
    confirmedAt: timestamp,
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
  };
}

function completionReviewPacket() {
  return {
    version: 1,
    id: 'review-1',
    status: 'pending',
    projectId: 'story-project-1',
    sessionId: 'scene-1',
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: timestamp,
    source: {
      lastMessageId: 'assistant-1',
      stateSnapshotId: 'snapshot-1',
      summaryId: null,
    },
    sceneSummary: {
      text: 'Анна и герой договорились поговорить позже.',
      decision: 'approved',
    },
    memoryPromotions: [
      {
        id: 'memory-proposal-1',
        source: 'session-memory',
        sourceMemoryItemId: 'memory-session-1',
        content: 'Анна доверяет герою чуть больше.',
        type: 'project-state',
        priority: 1,
        pinned: false,
        confidence: 0.8,
        decision: 'approved',
      },
    ],
    canonEvents: [
      {
        id: 'canon-proposal-1',
        sourceEventId: 'event-session-1',
        summary: 'Анна оставила герою записку.',
        storyTime: 'утро',
        sceneKey: 'Утро на кухне',
        entityLinks: [],
        decision: 'approved',
      },
    ],
    patchNotes: [
      {
        id: 'patch-note-1',
        summary: 'Лор: записка была написана заранее.',
        decision: 'rejected',
      },
    ],
    applied: {
      memoryItemIds: [],
      storyEventIds: [],
    },
  };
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

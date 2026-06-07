// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createStoryScenesService } from '@main/services/story-scenes-service';
import { defaultStoryScenePlayerRole } from '@shared/story-settings';
import {
  completionReviewPacket,
  createRepositoriesMock,
  memoryCandidateRow,
  messageRow,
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

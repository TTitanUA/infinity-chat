import { decodeJson } from '@main/db/json';
import { createId } from '@main/db/ids';
import type { ProjectRow, SessionRow, StoryEventEntityRow, TimestampValue } from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { mergeSessionStorySettings } from '@main/projects/session-configuration';
import { buildStorySceneCompletionReview } from '@main/story/story-scene-completion';
import type { StoryCanonSemanticIndexer } from '@main/story/story-canon-semantic-indexer';
import { ipcContracts, type IpcRequest, type IpcResponse, type JsonValue } from '@shared/ipc';
import {
  storyCompletionReviewPacketSchema,
  type StoryCompletionMemoryPromotion,
  type StoryCompletionReviewApplyInput,
  type StoryCompletionReviewPacket,
} from '@shared/story-completion';
import {
  confirmedStoryScenePreparationSchema,
  createDefaultStorySceneSettings,
  storyScenePreparationSchema,
  storySceneSessionSettingsSchema,
  type StoryScenePreparation,
  type StorySceneSessionSettings,
} from '@shared/story-settings';
import { mapMemoryItem, mapSession } from './mappers';
import type { StoryCodexEventWithLinks } from '@main/db/repositories';

export type StoryScenesService = {
  create(input: IpcRequest<'storyScenes:create'>): Promise<IpcResponse<'storyScenes:create'>>;
  updatePreparation(
    input: IpcRequest<'storyScenes:updatePreparation'>,
  ): Promise<IpcResponse<'storyScenes:updatePreparation'>>;
  updatePlayerRole(
    input: IpcRequest<'storyScenes:updatePlayerRole'>,
  ): Promise<IpcResponse<'storyScenes:updatePlayerRole'>>;
  confirmPreparation(
    input: IpcRequest<'storyScenes:confirmPreparation'>,
  ): Promise<IpcResponse<'storyScenes:confirmPreparation'>>;
  complete(input: IpcRequest<'storyScenes:complete'>): Promise<IpcResponse<'storyScenes:complete'>>;
  getCompletionReview(
    input: IpcRequest<'storyScenes:getCompletionReview'>,
  ): Promise<IpcResponse<'storyScenes:getCompletionReview'>>;
  applyCompletionReview(
    input: IpcRequest<'storyScenes:applyCompletionReview'>,
  ): Promise<IpcResponse<'storyScenes:applyCompletionReview'>>;
};

export type StoryScenesServiceDependencies = {
  readonly storyCanonSemanticIndexer?: StoryCanonSemanticIndexer;
};

export function createStoryScenesService(
  repositories: Repositories,
  dependencies: StoryScenesServiceDependencies = {},
): StoryScenesService {
  return {
    async create(input) {
      const parsed = ipcContracts['storyScenes:create'].input.parse(input);
      const project = await loadStoryProject(repositories, parsed.projectId);
      const storySettings = createSceneSettings(parsed.preparation);

      if (parsed.preparation !== undefined) {
        await validatePreparationReferences(repositories, project.id, parsed.preparation);
      }

      return mapSession(
        await repositories.sessions.createSession({
          projectId: project.id,
          title: parsed.title,
          settings: {
            story: storySettings,
          },
        }),
      );
    },

    async updatePreparation(input) {
      const parsed = ipcContracts['storyScenes:updatePreparation'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      const project = await loadStoryProject(repositories, session.project_id);

      requireStorySceneSession(session);
      await validatePreparationReferences(repositories, project.id, parsed.preparation);

      const storySettings = storySceneSessionSettingsSchema.parse({
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
        sceneSetup: parsed.preparation,
      });

      return mapSession(
        await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, storySettings),
        }),
      );
    },

    async updatePlayerRole(input) {
      const parsed = ipcContracts['storyScenes:updatePlayerRole'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      await requireStoryProjectScope(repositories, parsed.projectId, session);
      const storySettings = requireStorySceneSession(session);

      if (storySettings.phase === 'completed') {
        throw new RangeError('Роль игрока нельзя менять в завершенной сцене.');
      }

      const sceneSetup = storyScenePreparationSchema.parse(storySettings.sceneSetup ?? {});
      const nextStorySettings = storySceneSessionSettingsSchema.parse({
        ...storySettings,
        sceneSetup: {
          ...sceneSetup,
          playerRoleEntityId: parsed.playerRoleEntityId,
          playerRoleInstructions: parsed.playerRoleInstructions,
          playerRoleLabel: parsed.playerRoleLabel,
          playerRoleMode: parsed.playerRoleMode,
        },
      });

      return mapSession(
        await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        }),
      );
    },

    async confirmPreparation(input) {
      const parsed = ipcContracts['storyScenes:confirmPreparation'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);

      const project = await loadStoryProject(repositories, session.project_id);
      requireStorySceneSession(session);

      const preparation = confirmedStoryScenePreparationSchema.parse(
        readExistingSceneSetup(session),
      );
      await validatePreparationReferences(repositories, project.id, preparation);

      const confirmedAt = new Date().toISOString();
      const storySettings = storySceneSessionSettingsSchema.parse({
        sessionKind: 'scene',
        phase: 'ready',
        preparationRequired: false,
        sceneSetup: {
          ...preparation,
          confirmed: true,
          confirmedAt,
        },
        readyAt: confirmedAt,
      });

      return mapSession(
        await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, storySettings),
        }),
      );
    },

    async complete(input) {
      const parsed = ipcContracts['storyScenes:complete'].input.parse(input);

      return repositories.messages.withSessionMessageOrderLock(parsed.sessionId, async () => {
        const session = await loadSession(repositories, parsed.sessionId);
        await requireStoryProjectScope(repositories, parsed.projectId, session);
        const storySettings = requireStorySceneSession(session);

        if (storySettings.phase === 'completed') {
          const review = readCompletionReview(storySettings);

          if (review !== null) {
            return {
              session: mapSession(session),
              review,
            };
          }

          throw new RangeError('Сцена уже завершена.');
        }

        if (storySettings.phase !== 'ready' && storySettings.phase !== 'playing') {
          throw new RangeError('Сцену можно завершить только после подготовки.');
        }

        if (storySettings.preparationRequired || storySettings.sceneSetup?.confirmed !== true) {
          throw new RangeError('Сцену можно завершить только после подтверждения подготовки.');
        }

        if (await repositories.messages.hasActiveMessagesForSession(session.id)) {
          throw new RangeError('Нельзя завершить сцену, пока ход еще генерируется.');
        }

        const recentMessages = await repositories.messages.listRecentMessages(session.id, 100);
        const latestTurnMessage = [...recentMessages]
          .reverse()
          .find((message) => message.status === 'complete' && isStoryTurnRole(message.role));

        if (latestTurnMessage?.role === 'user') {
          throw new RangeError('Дождитесь ответа нарратора перед завершением сцены.');
        }

        const completedAt = new Date().toISOString();
        const review = storyCompletionReviewPacketSchema.parse(
          await buildStorySceneCompletionReview(repositories, {
            projectId: parsed.projectId,
            sessionId: session.id,
            sessionTitle: session.title,
            storySettings,
            completedAt,
          }),
        );
        const nextStorySettings = storySceneSessionSettingsSchema.parse({
          ...storySettings,
          phase: 'completed',
          completedAt,
          completionReview: review,
        });
        const updatedSession = await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        });

        return {
          session: mapSession(updatedSession),
          review,
        };
      });
    },

    async getCompletionReview(input) {
      const parsed = ipcContracts['storyScenes:getCompletionReview'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      await requireStoryProjectScope(repositories, parsed.projectId, session);
      const storySettings = requireStorySceneSession(session);

      return readCompletionReview(storySettings);
    },

    async applyCompletionReview(input) {
      const parsed = ipcContracts['storyScenes:applyCompletionReview'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      await requireStoryProjectScope(repositories, parsed.projectId, session);
      const storySettings = requireStorySceneSession(session);

      if (storySettings.phase !== 'completed') {
        throw new RangeError('Сначала завершите сцену.');
      }

      const review = readCompletionReview(storySettings);

      if (review === null || review.id !== parsed.reviewId || review.status !== 'pending') {
        throw new RangeError('Пакет завершения сцены недоступен.');
      }

      const mergedReview = mergeCompletionReview(review, parsed);
      const memoryPromotions = mergedReview.memoryPromotions
        .filter((item) => item.decision === 'approved')
        .map((item) => ({
          id: createId(),
          type: projectMemoryType(item.type),
          content: item.content,
          priority: item.priority,
          pinned: item.pinned,
          confidence: item.confidence ?? null,
          metadata: {
            marker: 'story-scene-completion',
            sourceReviewId: review.id,
            sourceSessionId: session.id,
            sourceCandidateId: item.sourceCandidateId ?? null,
            sourceMemoryItemId: item.sourceMemoryItemId ?? null,
          },
        }));
      const storyEvents = [
        ...(mergedReview.sceneSummary.decision === 'approved'
          ? [
              {
                id: createId(),
                summary: mergedReview.sceneSummary.text,
                sceneKey: session.title,
                attributes: {
                  kind: 'scene-summary',
                  sourceReviewId: review.id,
                  sourceSessionId: session.id,
                },
              },
            ]
          : []),
        ...mergedReview.canonEvents
          .filter((item) => item.decision === 'approved')
          .map((item) => ({
            id: createId(),
            summary: item.summary,
            sceneKey: item.sceneKey ?? session.title,
            storyTime: item.storyTime ?? null,
            attributes: {
              kind: 'promoted-scene-event',
              sourceReviewId: review.id,
              sourceSessionId: session.id,
              sourceEventId: item.sourceEventId ?? null,
            },
            entityLinks: item.entityLinks,
          })),
        ...mergedReview.patchNotes
          .filter((item) => item.decision === 'approved')
          .map((item) => ({
            id: createId(),
            summary: item.summary,
            sceneKey: session.title,
            attributes: {
              kind: 'canon-patch-note',
              sourceReviewId: review.id,
              sourceSessionId: session.id,
            },
          })),
      ];
      const appliedAt = new Date().toISOString();
      const appliedReview = storyCompletionReviewPacketSchema.parse({
        ...mergedReview,
        status: 'applied',
        updatedAt: appliedAt,
        appliedAt,
        applied: {
          memoryItemIds: memoryPromotions.map((item) => item.id),
          storyEventIds: storyEvents.map((event) => event.id),
        },
      });
      const nextStorySettings = storySceneSessionSettingsSchema.parse({
        ...storySettings,
        completionReview: appliedReview,
      });
      const persisted = await repositories.storyCompletion.applyCompletionReview({
        projectId: parsed.projectId,
        sessionId: session.id,
        reviewId: review.id,
        settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        memoryPromotions,
        storyEvents,
      });

      await upsertStoryEventsSafely(
        repositories,
        dependencies.storyCanonSemanticIndexer,
        parsed.projectId,
        persisted.storyEvents,
      );

      return {
        session: mapSession(persisted.session),
        review: appliedReview,
        promotedMemory: persisted.memoryItems.map(mapMemoryItem),
        approvedCanonEvents: persisted.storyEvents.map(mapEvent),
      };
    },
  };
}

function createSceneSettings(preparation?: StoryScenePreparation): StorySceneSessionSettings {
  return storySceneSessionSettingsSchema.parse({
    ...createDefaultStorySceneSettings(),
    ...(preparation === undefined ? {} : { sceneSetup: preparation }),
  });
}

async function loadSession(repositories: Repositories, sessionId: string): Promise<SessionRow> {
  const session = await repositories.sessions.getSession(sessionId);

  if (!session) {
    throw new RangeError('Сессия недоступна.');
  }

  return session;
}

async function loadStoryProject(
  repositories: Repositories,
  projectId: string,
): Promise<ProjectRow> {
  const project = await repositories.projects.getProject(projectId);

  if (!project) {
    throw new RangeError('Проект недоступен.');
  }

  if (project.type !== 'interactive-story') {
    throw new RangeError('Проект не является интерактивной историей.');
  }

  return project;
}

async function requireStoryProjectScope(
  repositories: Repositories,
  projectId: string,
  session: SessionRow,
): Promise<ProjectRow> {
  if (session.project_id !== projectId) {
    throw new RangeError('Сессия недоступна для выбранного проекта.');
  }

  return loadStoryProject(repositories, projectId);
}

function readExistingSceneSetup(session: SessionRow): unknown {
  const settings = decodeJson<unknown>(session.settings_json);

  if (!isRecord(settings) || !isRecord(settings.story)) {
    return undefined;
  }

  return settings.story.sceneSetup;
}

function requireStorySceneSession(session: SessionRow): StorySceneSessionSettings {
  const settings = decodeJson<unknown>(session.settings_json);

  if (!isRecord(settings) || !isRecord(settings.story)) {
    throw new RangeError('Сессия не является сценой истории.');
  }

  const parsed = storySceneSessionSettingsSchema.safeParse(settings.story);

  if (!parsed.success) {
    throw new RangeError('Сессия не является сценой истории.');
  }

  return parsed.data;
}

function readCompletionReview(
  storySettings: StorySceneSessionSettings,
): StoryCompletionReviewPacket | null {
  if (storySettings.completionReview === undefined) {
    return null;
  }

  return storyCompletionReviewPacketSchema.parse(storySettings.completionReview);
}

function mergeCompletionReview(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): StoryCompletionReviewPacket {
  const memoryUpdates = new Map(input.memoryPromotions.map((item) => [item.id, item]));
  const canonUpdates = new Map(input.canonEvents.map((item) => [item.id, item]));
  const patchUpdates = new Map(input.patchNotes.map((item) => [item.id, item]));
  assertKnownIds(
    [...memoryUpdates.keys()],
    new Set(review.memoryPromotions.map((item) => item.id)),
    'memory promotion',
  );
  assertKnownIds(
    [...canonUpdates.keys()],
    new Set(review.canonEvents.map((item) => item.id)),
    'canon event',
  );
  assertKnownIds(
    [...patchUpdates.keys()],
    new Set(review.patchNotes.map((item) => item.id)),
    'patch note',
  );

  return storyCompletionReviewPacketSchema.parse({
    ...review,
    sceneSummary:
      input.sceneSummary === undefined
        ? review.sceneSummary
        : {
            ...review.sceneSummary,
            ...input.sceneSummary,
          },
    memoryPromotions: review.memoryPromotions.map((item) => {
      const update = memoryUpdates.get(item.id);

      if (update === undefined) {
        return item;
      }

      return {
        ...item,
        decision: update.decision,
        ...(update.content === undefined ? {} : { content: update.content }),
        ...(update.type === undefined ? {} : { type: update.type }),
        ...(update.priority === undefined ? {} : { priority: update.priority }),
        ...(update.pinned === undefined ? {} : { pinned: update.pinned }),
      };
    }),
    canonEvents: review.canonEvents.map((item) => {
      const update = canonUpdates.get(item.id);

      if (update === undefined) {
        return item;
      }

      return {
        ...item,
        decision: update.decision,
        ...(update.summary === undefined ? {} : { summary: update.summary }),
        ...(update.storyTime === undefined ? {} : { storyTime: update.storyTime }),
        ...(update.sceneKey === undefined ? {} : { sceneKey: update.sceneKey }),
        ...(update.entityLinks === undefined ? {} : { entityLinks: update.entityLinks }),
      };
    }),
    patchNotes: review.patchNotes.map((item) => {
      const update = patchUpdates.get(item.id);

      if (update === undefined) {
        return item;
      }

      return {
        ...item,
        decision: update.decision,
        ...(update.summary === undefined ? {} : { summary: update.summary }),
      };
    }),
  });
}

function assertKnownIds(
  ids: readonly string[],
  knownIds: ReadonlySet<string>,
  label: string,
): void {
  const missingId = ids.find((id) => !knownIds.has(id));

  if (missingId !== undefined) {
    throw new RangeError(`Unknown completion ${label}: ${missingId}.`);
  }
}

function projectMemoryType(
  type: StoryCompletionMemoryPromotion['type'],
): Exclude<StoryCompletionMemoryPromotion['type'], 'session-state'> | 'project-state' {
  return type === 'session-state' ? 'project-state' : type;
}

function isStoryTurnRole(role: string): role is 'user' | 'assistant' {
  return role === 'user' || role === 'assistant';
}

async function validatePreparationReferences(
  repositories: Repositories,
  projectId: string,
  preparation: StoryScenePreparation,
): Promise<void> {
  const { references } = preparation;

  if (references.storyEntityIds.length > 0 || references.storyEventIds.length > 0) {
    throw new RangeError('Story entity and event references are not supported yet.');
  }

  for (const fileId of references.fileIds) {
    const file = await repositories.files.getFile(fileId);

    if (!file || file.project_id !== projectId) {
      throw new RangeError('Файл сцены недоступен.');
    }
  }

  for (const memoryItemId of references.memoryItemIds) {
    const memoryItem = await repositories.memory.getMemoryItem(memoryItemId);

    if (!memoryItem || memoryItem.project_id !== projectId || memoryItem.status !== 'active') {
      throw new RangeError('Запись памяти сцены недоступна.');
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapEvent(row: StoryCodexEventWithLinks): IpcResponse<'storyCodex:listEvents'>[number] {
  return {
    id: row.id,
    projectId: row.project_id,
    sessionId: row.session_id,
    sceneKey: row.scene_key,
    storyTime: row.story_time,
    status: row.status,
    summary: row.summary,
    sourceMessageId: row.source_message_id,
    attributes: decodeJson<JsonValue>(row.attributes_json),
    entityLinks: row.entity_links.map(mapEventLink),
    createdAt: timestampToIso(row.created_at),
  };
}

function mapEventLink(
  row: StoryEventEntityRow,
): IpcResponse<'storyCodex:listEvents'>[number]['entityLinks'][number] {
  return {
    eventId: row.event_id,
    entityId: row.entity_id,
    role: row.role,
  };
}

async function upsertStoryEventsSafely(
  repositories: Repositories,
  indexer: StoryCanonSemanticIndexer | undefined,
  projectId: string,
  events: readonly StoryCodexEventWithLinks[],
): Promise<void> {
  if (indexer === undefined || events.length === 0) {
    return;
  }

  try {
    await repositories.projects.withProjectIndexingLock(projectId, async () => {
      for (const event of events) {
        await indexer.upsertEvent(event);
      }
    });
  } catch (error) {
    console.warn('Story completion semantic event indexing failed.', error);
  }
}

function timestampToIso(value: TimestampValue): string {
  if (value instanceof Date) {
    return value.toISOString();
  }

  return new Date(value).toISOString();
}

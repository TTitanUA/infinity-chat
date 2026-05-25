import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type {
  StoryEntityKindRow,
  StoryEntityRow,
  StoryEventEntityRow,
  StoryRelationRow,
  TimestampValue,
} from '@main/db/schema';
import { ipcContracts, type IpcRequest, type IpcResponse, type JsonValue } from '@shared/ipc';
import { storyEntityKindIdSchema } from '@shared/story-codex';
import type { StoryCodexEventWithLinks } from '@main/db/repositories';

export type StoryCodexService = {
  listEntityKinds(): Promise<IpcResponse<'storyCodex:listEntityKinds'>>;
  listEntities(
    input: IpcRequest<'storyCodex:listEntities'>,
  ): Promise<IpcResponse<'storyCodex:listEntities'>>;
  createEntity(
    input: IpcRequest<'storyCodex:createEntity'>,
  ): Promise<IpcResponse<'storyCodex:createEntity'>>;
  updateEntity(
    input: IpcRequest<'storyCodex:updateEntity'>,
  ): Promise<IpcResponse<'storyCodex:updateEntity'>>;
  archiveEntity(
    input: IpcRequest<'storyCodex:archiveEntity'>,
  ): Promise<IpcResponse<'storyCodex:archiveEntity'>>;
  listEvents(
    input: IpcRequest<'storyCodex:listEvents'>,
  ): Promise<IpcResponse<'storyCodex:listEvents'>>;
  createEvent(
    input: IpcRequest<'storyCodex:createEvent'>,
  ): Promise<IpcResponse<'storyCodex:createEvent'>>;
  updateEvent(
    input: IpcRequest<'storyCodex:updateEvent'>,
  ): Promise<IpcResponse<'storyCodex:updateEvent'>>;
  archiveEvent(
    input: IpcRequest<'storyCodex:archiveEvent'>,
  ): Promise<IpcResponse<'storyCodex:archiveEvent'>>;
  listRelations(
    input: IpcRequest<'storyCodex:listRelations'>,
  ): Promise<IpcResponse<'storyCodex:listRelations'>>;
  createRelation(
    input: IpcRequest<'storyCodex:createRelation'>,
  ): Promise<IpcResponse<'storyCodex:createRelation'>>;
  updateRelation(
    input: IpcRequest<'storyCodex:updateRelation'>,
  ): Promise<IpcResponse<'storyCodex:updateRelation'>>;
  archiveRelation(
    input: IpcRequest<'storyCodex:archiveRelation'>,
  ): Promise<IpcResponse<'storyCodex:archiveRelation'>>;
};

export function createStoryCodexService(repositories: Repositories): StoryCodexService {
  return {
    async listEntityKinds() {
      ipcContracts['storyCodex:listEntityKinds'].input.parse(undefined);

      return (await repositories.storyCodex.listEntityKinds()).map(mapEntityKind);
    },

    async listEntities(input) {
      const parsed = ipcContracts['storyCodex:listEntities'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return (
        await repositories.storyCodex.listEntities({
          projectId: parsed.projectId,
          ...(parsed.kindId === undefined ? {} : { kindId: parsed.kindId }),
          includeArchived: parsed.includeArchived,
        })
      ).map(mapEntity);
    },

    async createEntity(input) {
      const parsed = ipcContracts['storyCodex:createEntity'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return mapEntity(
        await repositories.storyCodex.createEntity({
          projectId: parsed.projectId,
          kindId: parsed.kindId,
          name: parsed.name,
          summary: parsed.summary,
          visibility: parsed.visibility,
          attributes: parsed.attributes,
        }),
      );
    },

    async updateEntity(input) {
      const parsed = ipcContracts['storyCodex:updateEntity'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return mapEntity(
        await repositories.storyCodex.updateEntity({
          projectId: parsed.projectId,
          id: parsed.id,
          ...(parsed.name === undefined ? {} : { name: parsed.name }),
          ...(parsed.summary === undefined ? {} : { summary: parsed.summary }),
          ...(parsed.visibility === undefined ? {} : { visibility: parsed.visibility }),
          ...(parsed.status === undefined ? {} : { status: parsed.status }),
          ...(parsed.attributes === undefined ? {} : { attributes: parsed.attributes }),
        }),
      );
    },

    async archiveEntity(input) {
      const parsed = ipcContracts['storyCodex:archiveEntity'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return mapEntity(await repositories.storyCodex.archiveEntity(parsed));
    },

    async listEvents(input) {
      const parsed = ipcContracts['storyCodex:listEvents'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      if (parsed.sessionId !== undefined && parsed.sessionId !== null) {
        await requireSessionBelongsToProject(repositories, parsed.projectId, parsed.sessionId);
      }

      return (
        await repositories.storyCodex.listEvents({
          projectId: parsed.projectId,
          ...(parsed.sessionId === undefined ? {} : { sessionId: parsed.sessionId }),
          includeArchived: parsed.includeArchived,
        })
      ).map(mapEvent);
    },

    async createEvent(input) {
      const parsed = ipcContracts['storyCodex:createEvent'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);
      if (parsed.sessionId !== undefined && parsed.sessionId !== null) {
        await requireSessionBelongsToProject(repositories, parsed.projectId, parsed.sessionId);
      }
      if (parsed.sourceMessageId !== undefined && parsed.sourceMessageId !== null) {
        await requireMessageBelongsToProject(
          repositories,
          parsed.projectId,
          parsed.sourceMessageId,
        );
      }
      await requireActiveEntities(
        repositories,
        parsed.projectId,
        parsed.entityLinks.map((link) => link.entityId),
      );

      return mapEvent(
        await repositories.storyCodex.createEvent({
          projectId: parsed.projectId,
          ...(parsed.sessionId === undefined ? {} : { sessionId: parsed.sessionId }),
          ...(parsed.sceneKey === undefined ? {} : { sceneKey: parsed.sceneKey }),
          ...(parsed.storyTime === undefined ? {} : { storyTime: parsed.storyTime }),
          status: parsed.status,
          summary: parsed.summary,
          ...(parsed.sourceMessageId === undefined
            ? {}
            : { sourceMessageId: parsed.sourceMessageId }),
          attributes: parsed.attributes,
          entityLinks: parsed.entityLinks,
        }),
      );
    },

    async updateEvent(input) {
      const parsed = ipcContracts['storyCodex:updateEvent'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      if (parsed.sessionId !== undefined && parsed.sessionId !== null) {
        await requireSessionBelongsToProject(repositories, parsed.projectId, parsed.sessionId);
      }
      if (parsed.sourceMessageId !== undefined && parsed.sourceMessageId !== null) {
        await requireMessageBelongsToProject(
          repositories,
          parsed.projectId,
          parsed.sourceMessageId,
        );
      }
      if (parsed.entityLinks !== undefined) {
        await requireActiveEntities(
          repositories,
          parsed.projectId,
          parsed.entityLinks.map((link) => link.entityId),
        );
      }

      return mapEvent(
        await repositories.storyCodex.updateEvent({
          projectId: parsed.projectId,
          id: parsed.id,
          ...(parsed.sessionId === undefined ? {} : { sessionId: parsed.sessionId }),
          ...(parsed.sceneKey === undefined ? {} : { sceneKey: parsed.sceneKey }),
          ...(parsed.storyTime === undefined ? {} : { storyTime: parsed.storyTime }),
          ...(parsed.status === undefined ? {} : { status: parsed.status }),
          ...(parsed.summary === undefined ? {} : { summary: parsed.summary }),
          ...(parsed.sourceMessageId === undefined
            ? {}
            : { sourceMessageId: parsed.sourceMessageId }),
          ...(parsed.attributes === undefined ? {} : { attributes: parsed.attributes }),
          ...(parsed.entityLinks === undefined ? {} : { entityLinks: parsed.entityLinks }),
        }),
      );
    },

    async archiveEvent(input) {
      const parsed = ipcContracts['storyCodex:archiveEvent'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return mapEvent(await repositories.storyCodex.archiveEvent(parsed));
    },

    async listRelations(input) {
      const parsed = ipcContracts['storyCodex:listRelations'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return (
        await repositories.storyCodex.listRelations({
          projectId: parsed.projectId,
          includeArchived: parsed.includeArchived,
        })
      ).map(mapRelation);
    },

    async createRelation(input) {
      const parsed = ipcContracts['storyCodex:createRelation'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);
      await requireActiveEntities(repositories, parsed.projectId, [
        parsed.sourceEntityId,
        parsed.targetEntityId,
      ]);

      return mapRelation(
        await repositories.storyCodex.createRelation({
          projectId: parsed.projectId,
          sourceEntityId: parsed.sourceEntityId,
          targetEntityId: parsed.targetEntityId,
          relationType: parsed.relationType,
          strength: parsed.strength,
          visibility: parsed.visibility,
          attributes: parsed.attributes,
        }),
      );
    },

    async updateRelation(input) {
      const parsed = ipcContracts['storyCodex:updateRelation'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return mapRelation(
        await repositories.storyCodex.updateRelation({
          projectId: parsed.projectId,
          id: parsed.id,
          ...(parsed.relationType === undefined ? {} : { relationType: parsed.relationType }),
          ...(parsed.strength === undefined ? {} : { strength: parsed.strength }),
          ...(parsed.visibility === undefined ? {} : { visibility: parsed.visibility }),
          ...(parsed.status === undefined ? {} : { status: parsed.status }),
          ...(parsed.attributes === undefined ? {} : { attributes: parsed.attributes }),
        }),
      );
    },

    async archiveRelation(input) {
      const parsed = ipcContracts['storyCodex:archiveRelation'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return mapRelation(await repositories.storyCodex.archiveRelation(parsed));
    },
  };
}

async function requireStoryProject(repositories: Repositories, projectId: string): Promise<void> {
  const project = await repositories.projects.getProject(projectId);

  if (!project) {
    throw new RangeError('Проект недоступен.');
  }

  if (project.type !== 'interactive-story') {
    throw new RangeError('Проект не является интерактивной историей.');
  }
}

async function requireSessionBelongsToProject(
  repositories: Repositories,
  projectId: string,
  sessionId: string,
): Promise<void> {
  const session = await repositories.sessions.getSession(sessionId);

  if (session === null || session.project_id !== projectId) {
    throw new RangeError(`Сессия недоступна: ${sessionId}.`);
  }
}

async function requireMessageBelongsToProject(
  repositories: Repositories,
  projectId: string,
  messageId: string,
): Promise<void> {
  const message = await repositories.messages.getMessage(messageId);

  if (message === null || message.project_id !== projectId) {
    throw new RangeError(`Сообщение недоступно: ${messageId}.`);
  }
}

async function requireActiveEntities(
  repositories: Repositories,
  projectId: string,
  entityIds: readonly string[],
): Promise<void> {
  const uniqueIds = [...new Set(entityIds)];

  if (uniqueIds.length === 0) {
    return;
  }

  const entities = await repositories.storyCodex.listEntities({
    projectId,
    includeArchived: true,
  });
  const activeEntityIds = new Set(
    entities.filter((entity) => entity.status === 'active').map((entity) => entity.id),
  );
  const missingId = uniqueIds.find((entityId) => !activeEntityIds.has(entityId));

  if (missingId !== undefined) {
    throw new RangeError(`Сущность недоступна: ${missingId}.`);
  }
}

function mapEntityKind(row: StoryEntityKindRow): IpcResponse<'storyCodex:listEntityKinds'>[number] {
  return {
    id: storyEntityKindIdSchema.parse(row.id),
    label: row.label,
    createdAt: timestampToIso(row.created_at),
  };
}

function mapEntity(row: StoryEntityRow): IpcResponse<'storyCodex:listEntities'>[number] {
  return {
    id: row.id,
    projectId: row.project_id,
    kindId: row.kind_id,
    name: row.name,
    summary: row.summary,
    visibility: row.visibility,
    status: row.status,
    attributes: decodeJson<JsonValue>(row.attributes_json),
    createdAt: timestampToIso(row.created_at),
    updatedAt: timestampToIso(row.updated_at),
  };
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

function mapRelation(row: StoryRelationRow): IpcResponse<'storyCodex:listRelations'>[number] {
  return {
    id: row.id,
    projectId: row.project_id,
    sourceEntityId: row.source_entity_id,
    targetEntityId: row.target_entity_id,
    relationType: row.relation_type,
    strength: row.strength,
    status: row.status,
    visibility: row.visibility,
    attributes: decodeJson<JsonValue>(row.attributes_json),
    createdAt: timestampToIso(row.created_at),
    updatedAt: timestampToIso(row.updated_at),
  };
}

function timestampToIso(value: TimestampValue): string {
  if (value instanceof Date) {
    return value.toISOString();
  }

  return new Date(value).toISOString();
}

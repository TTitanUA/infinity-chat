import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type {
  JsonValue as DatabaseJsonValue,
  StoryEntityKindRow,
  StoryEntityProfileFieldRow,
  StoryEntityRow,
  StoryEventEntityRow,
  StoryRelationRow,
  TimestampValue,
} from '@main/db/schema';
import { ipcContracts, type IpcRequest, type IpcResponse, type JsonValue } from '@shared/ipc';
import { storyEntityKindIdSchema } from '@shared/story-codex';
import type { StoryCodexEventWithLinks } from '@main/db/repositories';
import type { StoryCanonSemanticIndexer } from '@main/story/story-canon-semantic-indexer';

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
  listProfileFields(
    input: IpcRequest<'storyCodex:listProfileFields'>,
  ): Promise<IpcResponse<'storyCodex:listProfileFields'>>;
  createProfileField(
    input: IpcRequest<'storyCodex:createProfileField'>,
  ): Promise<IpcResponse<'storyCodex:createProfileField'>>;
  updateProfileField(
    input: IpcRequest<'storyCodex:updateProfileField'>,
  ): Promise<IpcResponse<'storyCodex:updateProfileField'>>;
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

export type StoryCodexServiceDependencies = {
  readonly storyCanonSemanticIndexer?: StoryCanonSemanticIndexer;
};

export function createStoryCodexService(
  repositories: Repositories,
  dependencies: StoryCodexServiceDependencies = {},
): StoryCodexService {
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

      const entity = await repositories.storyCodex.createEntity({
        projectId: parsed.projectId,
        kindId: parsed.kindId,
        label: parsed.label,
        summary: parsed.summary,
        visibility: parsed.visibility,
        attributes: parsed.attributes,
      });

      await upsertStoryEntitySafely(repositories, dependencies.storyCanonSemanticIndexer, entity);

      return mapEntity(entity);
    },

    async updateEntity(input) {
      const parsed = ipcContracts['storyCodex:updateEntity'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const entity = await repositories.storyCodex.updateEntity({
        projectId: parsed.projectId,
        id: parsed.id,
        ...(parsed.label === undefined ? {} : { label: parsed.label }),
        ...(parsed.summary === undefined ? {} : { summary: parsed.summary }),
        ...(parsed.visibility === undefined ? {} : { visibility: parsed.visibility }),
        ...(parsed.status === undefined ? {} : { status: parsed.status }),
        ...(parsed.attributes === undefined ? {} : { attributes: parsed.attributes }),
      });

      await upsertStoryEntitySafely(repositories, dependencies.storyCanonSemanticIndexer, entity);

      return mapEntity(entity);
    },

    async listProfileFields(input) {
      const parsed = ipcContracts['storyCodex:listProfileFields'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return (
        await repositories.storyProfileFields.listFields({
          projectId: parsed.projectId,
          kindId: parsed.kindId,
          includeDisabled: parsed.includeDisabled,
        })
      ).map(mapProfileField);
    },

    async createProfileField(input) {
      const parsed = ipcContracts['storyCodex:createProfileField'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);
      const existingFields = await repositories.storyProfileFields.listFields({
        projectId: parsed.projectId,
        kindId: parsed.kindId,
        includeDisabled: true,
      });

      if (existingFields.some((field) => field.key === parsed.key)) {
        throw new RangeError('Поле профиля с таким ключом уже существует.');
      }

      const sortOrder =
        parsed.sortOrder ??
        Math.max(0, ...existingFields.map((field) => field.sort_order)) + 10;
      const [createdField] = await repositories.storyProfileFields.upsertFields({
        projectId: parsed.projectId,
        fields: [
          {
            aiEditable: parsed.aiEditable,
            description: parsed.description,
            fieldType: parsed.fieldType,
            includeInContext: parsed.includeInContext,
            isEnabled: parsed.isEnabled,
            isRequired: parsed.isRequired,
            isSystem: false,
            key: parsed.key,
            kindId: parsed.kindId,
            label: parsed.label,
            promptHint: parsed.promptHint,
            settings: toDatabaseJsonValue(parsed.settings),
            sortOrder,
            storagePath: `attributes.${parsed.key}`,
            valueFormat: parsed.valueFormat,
          },
        ],
      });

      if (!createdField) {
        throw new Error('Не удалось создать поле профиля.');
      }

      return mapProfileField(createdField);
    },

    async updateProfileField(input) {
      const parsed = ipcContracts['storyCodex:updateProfileField'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);
      const existing = await repositories.storyProfileFields.getField({
        projectId: parsed.projectId,
        fieldId: parsed.fieldId,
      });

      if (!existing) {
        throw new RangeError('Поле профиля недоступно.');
      }

      if (existing.is_system && parsed.isEnabled === false) {
        throw new RangeError('Системное поле профиля нельзя отключить.');
      }

      return mapProfileField(
        await repositories.storyProfileFields.updateField({
          projectId: parsed.projectId,
          fieldId: parsed.fieldId,
          ...(parsed.label === undefined ? {} : { label: parsed.label }),
          ...(parsed.description === undefined ? {} : { description: parsed.description }),
          ...(parsed.isEnabled === undefined ? {} : { isEnabled: parsed.isEnabled }),
          ...(parsed.isRequired === undefined ? {} : { isRequired: parsed.isRequired }),
          ...(parsed.aiEditable === undefined ? {} : { aiEditable: parsed.aiEditable }),
          ...(parsed.includeInContext === undefined
            ? {}
            : { includeInContext: parsed.includeInContext }),
          ...(parsed.sortOrder === undefined ? {} : { sortOrder: parsed.sortOrder }),
          ...(parsed.promptHint === undefined ? {} : { promptHint: parsed.promptHint }),
          ...(parsed.settings === undefined
            ? {}
            : { settings: toDatabaseJsonValue(parsed.settings) }),
        }),
      );
    },

    async archiveEntity(input) {
      const parsed = ipcContracts['storyCodex:archiveEntity'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const entity = await repositories.storyCodex.archiveEntity(parsed);

      await deleteStoryEntitySafely(
        repositories,
        dependencies.storyCanonSemanticIndexer,
        entity.project_id,
        entity.id,
      );

      return mapEntity(entity);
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

      const event = await repositories.storyCodex.createEvent({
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
      });

      await upsertStoryEventSafely(repositories, dependencies.storyCanonSemanticIndexer, event);

      return mapEvent(event);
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

      const event = await repositories.storyCodex.updateEvent({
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
      });

      await upsertStoryEventSafely(repositories, dependencies.storyCanonSemanticIndexer, event);

      return mapEvent(event);
    },

    async archiveEvent(input) {
      const parsed = ipcContracts['storyCodex:archiveEvent'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const event = await repositories.storyCodex.archiveEvent(parsed);

      await deleteStoryEventSafely(
        repositories,
        dependencies.storyCanonSemanticIndexer,
        event.project_id,
        event.id,
      );

      return mapEvent(event);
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

async function upsertStoryEntitySafely(
  repositories: Repositories,
  indexer: StoryCanonSemanticIndexer | undefined,
  entity: StoryEntityRow,
): Promise<void> {
  if (indexer === undefined) {
    return;
  }

  try {
    await repositories.projects.withProjectIndexingLock(entity.project_id, () =>
      indexer.upsertEntity(entity),
    );
  } catch (error) {
    console.warn('Story entity semantic indexing failed.', error);
  }
}

async function upsertStoryEventSafely(
  repositories: Repositories,
  indexer: StoryCanonSemanticIndexer | undefined,
  event: StoryCodexEventWithLinks,
): Promise<void> {
  if (indexer === undefined) {
    return;
  }

  try {
    await repositories.projects.withProjectIndexingLock(event.project_id, () =>
      indexer.upsertEvent(event),
    );
  } catch (error) {
    console.warn('Story event semantic indexing failed.', error);
  }
}

async function deleteStoryEntitySafely(
  repositories: Repositories,
  indexer: StoryCanonSemanticIndexer | undefined,
  projectId: string,
  entityId: string,
): Promise<void> {
  if (indexer === undefined) {
    return;
  }

  try {
    await repositories.projects.withProjectIndexingLock(projectId, () =>
      indexer.deleteEntity(entityId),
    );
  } catch (error) {
    console.warn('Story entity semantic deletion failed.', error);
  }
}

async function deleteStoryEventSafely(
  repositories: Repositories,
  indexer: StoryCanonSemanticIndexer | undefined,
  projectId: string,
  eventId: string,
): Promise<void> {
  if (indexer === undefined) {
    return;
  }

  try {
    await repositories.projects.withProjectIndexingLock(projectId, () =>
      indexer.deleteEvent(eventId),
    );
  } catch (error) {
    console.warn('Story event semantic deletion failed.', error);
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
  if (row.ref_slug === null || row.ref_slug.trim().length === 0) {
    throw new RangeError(`Story entity is missing ref_slug: ${row.id}.`);
  }

  return {
    id: row.id,
    projectId: row.project_id,
    kindId: row.kind_id,
    refSlug: row.ref_slug,
    label: row.label,
    summary: row.summary,
    visibility: row.visibility,
    status: row.status,
    attributes: decodeJson<JsonValue>(row.attributes_json),
    createdAt: timestampToIso(row.created_at),
    updatedAt: timestampToIso(row.updated_at),
  };
}

function mapProfileField(
  row: StoryEntityProfileFieldRow,
): IpcResponse<'storyCodex:listProfileFields'>[number] {
  return {
    id: row.id,
    projectId: row.project_id,
    kindId: storyEntityKindIdSchema.parse(row.kind_id),
    key: row.key,
    label: row.label,
    description: row.description,
    fieldType: row.field_type,
    valueFormat: row.value_format,
    storagePath: row.storage_path,
    isSystem: row.is_system,
    isEnabled: row.is_enabled,
    isRequired: row.is_required,
    aiEditable: row.ai_editable,
    includeInContext: row.include_in_context,
    sortOrder: row.sort_order,
    promptHint: row.prompt_hint,
    settings: decodeJson<JsonValue>(row.settings_json),
    createdAt: timestampToIso(row.created_at),
    updatedAt: timestampToIso(row.updated_at),
  };
}

function toDatabaseJsonValue(value: JsonValue): DatabaseJsonValue {
  return JSON.parse(JSON.stringify(value)) as DatabaseJsonValue;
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

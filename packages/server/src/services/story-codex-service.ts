import type { Repositories, StoryCodexEventWithLinks } from '@main/db/repositories';
import { createId, nowIso } from '@main/db/ids';
import type { StoryEntityRow, StorySubjectiveStateRow } from '@main/db/schema';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import { storySubjectiveValueSchema, type StorySubjectiveValue } from '@shared/story-subjective';
import type { StoryCanonSemanticIndexer } from '@main/story/story-canon-semantic-indexer';
import {
  buildStoryRevealBeliefValue,
  storyRevealStateKey,
} from '@main/story/story-gm-reveal';
import {
  STORY_AUTHORED_SENTIMENT_STATE_KEY,
  buildStoryAuthoredSentimentValue,
  resolveStorySentimentPolarityFromBand,
} from '@main/story/story-authored-perspective';
import type { StoryProfileFieldGenderScope } from '@shared/story-profile-fields';
import {
  mapStoryCodexEntity,
  mapStoryCodexEntityKind,
  mapStoryCodexEvent,
  mapStoryCodexProfileField,
  mapStoryCodexProfileFieldGroup,
  mapStoryCodexRelation,
  mapStoryRelationHistoryEntry,
  mapStorySubjectiveStateDto,
  toStoryCodexDatabaseJsonValue,
} from '@main/story/story-codex-dtos';

// Ф6: стабильный ключ авторского free-text убеждения holder→target (без привязки к атрибуту).
// Атрибут-привязанное убеждение использует ключ GM-раскрытия (`reveal:<attr>`) и дедупится с ним.
const STORY_AUTHORED_BELIEF_STATE_KEY = 'authored-belief';

// Маркер ручной правки карточки перспективы на вики (updateEntityPerspective) — добавляется в
// evidence, если последняя запись ещё не он (не плодит дубли подряд при повторных правках).
const STORY_PERSPECTIVE_MANUAL_EDIT_EVIDENCE = 'Изменено автором';

// currentThought/drive — session-scoped volatile psyche (resolveStorySubjectiveScope), не
// перспектива и не проходит по вики; правка/удаление по id их не касается (симметричный отказ и в
// updateEntityPerspective, и в deleteEntityPerspective).
const STORY_VOLATILE_SUBJECTIVE_KINDS: ReadonlySet<string> = new Set([
  'currentThought',
  'drive',
]);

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
  listEntityPerspectives(
    input: IpcRequest<'storyCodex:listEntityPerspectives'>,
  ): Promise<IpcResponse<'storyCodex:listEntityPerspectives'>>;
  revealAttribute(
    input: IpcRequest<'storyCodex:revealAttribute'>,
  ): Promise<IpcResponse<'storyCodex:revealAttribute'>>;
  authorRelationPerspective(
    input: IpcRequest<'storyCodex:authorRelationPerspective'>,
  ): Promise<IpcResponse<'storyCodex:authorRelationPerspective'>>;
  authorCharacterBelief(
    input: IpcRequest<'storyCodex:authorCharacterBelief'>,
  ): Promise<IpcResponse<'storyCodex:authorCharacterBelief'>>;
  updateEntityPerspective(
    input: IpcRequest<'storyCodex:updateEntityPerspective'>,
  ): Promise<IpcResponse<'storyCodex:updateEntityPerspective'>>;
  deleteEntityPerspective(
    input: IpcRequest<'storyCodex:deleteEntityPerspective'>,
  ): Promise<IpcResponse<'storyCodex:deleteEntityPerspective'>>;
  listProfileFields(
    input: IpcRequest<'storyCodex:listProfileFields'>,
  ): Promise<IpcResponse<'storyCodex:listProfileFields'>>;
  createProfileField(
    input: IpcRequest<'storyCodex:createProfileField'>,
  ): Promise<IpcResponse<'storyCodex:createProfileField'>>;
  updateProfileField(
    input: IpcRequest<'storyCodex:updateProfileField'>,
  ): Promise<IpcResponse<'storyCodex:updateProfileField'>>;
  listProfileFieldGroups(
    input: IpcRequest<'storyCodex:listProfileFieldGroups'>,
  ): Promise<IpcResponse<'storyCodex:listProfileFieldGroups'>>;
  createProfileFieldGroup(
    input: IpcRequest<'storyCodex:createProfileFieldGroup'>,
  ): Promise<IpcResponse<'storyCodex:createProfileFieldGroup'>>;
  renameProfileFieldGroup(
    input: IpcRequest<'storyCodex:renameProfileFieldGroup'>,
  ): Promise<IpcResponse<'storyCodex:renameProfileFieldGroup'>>;
  deleteProfileFieldGroup(
    input: IpcRequest<'storyCodex:deleteProfileFieldGroup'>,
  ): Promise<IpcResponse<'storyCodex:deleteProfileFieldGroup'>>;
  reorderProfileFieldGroups(
    input: IpcRequest<'storyCodex:reorderProfileFieldGroups'>,
  ): Promise<IpcResponse<'storyCodex:reorderProfileFieldGroups'>>;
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
  listRelationHistory(
    input: IpcRequest<'storyCodex:listRelationHistory'>,
  ): Promise<IpcResponse<'storyCodex:listRelationHistory'>>;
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

      return (await repositories.storyCodex.listEntityKinds()).map(mapStoryCodexEntityKind);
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
      ).map(mapStoryCodexEntity);
    },

    async createEntity(input) {
      const parsed = ipcContracts['storyCodex:createEntity'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const entity = await repositories.storyCodex.createEntity({
        projectId: parsed.projectId,
        kindId: parsed.kindId,
        label: parsed.label,
        summary: parsed.summary,
        attributes: parsed.attributes,
        attributeVisibility: parsed.attributeVisibility,
      });

      await upsertStoryEntitySafely(repositories, dependencies.storyCanonSemanticIndexer, entity);

      return mapStoryCodexEntity(entity);
    },

    async updateEntity(input) {
      const parsed = ipcContracts['storyCodex:updateEntity'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const entity = await repositories.storyCodex.updateEntity({
        projectId: parsed.projectId,
        id: parsed.id,
        ...(parsed.label === undefined ? {} : { label: parsed.label }),
        ...(parsed.summary === undefined ? {} : { summary: parsed.summary }),
        ...(parsed.status === undefined ? {} : { status: parsed.status }),
        ...(parsed.attributes === undefined ? {} : { attributes: parsed.attributes }),
        ...(parsed.attributeVisibility === undefined
          ? {}
          : { attributeVisibility: parsed.attributeVisibility }),
      });

      await upsertStoryEntitySafely(repositories, dependencies.storyCanonSemanticIndexer, entity);

      return mapStoryCodexEntity(entity);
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
      ).map(mapStoryCodexProfileField);
    },

    async createProfileField(input) {
      const parsed = ipcContracts['storyCodex:createProfileField'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);
      requireCharacterProfileFieldGenderScope(parsed.kindId, parsed.genderScope);
      const existingFields = await repositories.storyProfileFields.listFields({
        projectId: parsed.projectId,
        kindId: parsed.kindId,
        includeDisabled: true,
      });

      if (existingFields.some((field) => field.key === parsed.key)) {
        throw new RangeError('Поле профиля с таким ключом уже существует.');
      }

      const sortOrder =
        parsed.sortOrder ?? Math.max(0, ...existingFields.map((field) => field.sort_order)) + 10;
      const [createdField] = await repositories.storyProfileFields.upsertFields({
        projectId: parsed.projectId,
        fields: [
          {
            description: parsed.description,
            fieldType: parsed.fieldType,
            genderScope: parsed.genderScope,
            // Видимость из редактора/библиотеки: без этого поле молча падало в дефолт 'public'
            // (репозиторий `?? 'public'`), и приватные атрибуты (напр. true_personality) текли всем.
            defaultVisibility: parsed.defaultVisibility,
            includeInContext: parsed.includeInContext,
            isEnabled: parsed.isEnabled,
            isRequired: parsed.isRequired,
            isSystem: false,
            key: parsed.key,
            kindId: parsed.kindId,
            label: parsed.label,
            promptHint: parsed.promptHint,
            settings: toStoryCodexDatabaseJsonValue(parsed.settings),
            sortOrder,
            storagePath: `attributes.${parsed.key}`,
            valueFormat: parsed.valueFormat,
          },
        ],
      });

      if (!createdField) {
        throw new Error('Не удалось создать поле профиля.');
      }

      return mapStoryCodexProfileField(createdField);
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

      if (
        existing.is_system &&
        (parsed.fieldType !== undefined ||
          parsed.valueFormat !== undefined ||
          parsed.genderScope !== undefined)
      ) {
        throw new RangeError(
          'Системному полю профиля нельзя менять тип, формат или гендерную область.',
        );
      }

      if (parsed.genderScope !== undefined) {
        requireCharacterProfileFieldGenderScope(existing.kind_id, parsed.genderScope);
      }

      return mapStoryCodexProfileField(
        await repositories.storyProfileFields.updateField({
          projectId: parsed.projectId,
          fieldId: parsed.fieldId,
          ...(parsed.label === undefined ? {} : { label: parsed.label }),
          ...(parsed.description === undefined ? {} : { description: parsed.description }),
          ...(parsed.fieldType === undefined ? {} : { fieldType: parsed.fieldType }),
          ...(parsed.genderScope === undefined ? {} : { genderScope: parsed.genderScope }),
          ...(parsed.isEnabled === undefined ? {} : { isEnabled: parsed.isEnabled }),
          ...(parsed.isRequired === undefined ? {} : { isRequired: parsed.isRequired }),
          ...(parsed.includeInContext === undefined
            ? {}
            : { includeInContext: parsed.includeInContext }),
          ...(parsed.defaultVisibility === undefined
            ? {}
            : { defaultVisibility: parsed.defaultVisibility }),
          ...(parsed.sortOrder === undefined ? {} : { sortOrder: parsed.sortOrder }),
          ...(parsed.promptHint === undefined ? {} : { promptHint: parsed.promptHint }),
          ...(parsed.settings === undefined
            ? {}
            : { settings: toStoryCodexDatabaseJsonValue(parsed.settings) }),
          ...(parsed.valueFormat === undefined ? {} : { valueFormat: parsed.valueFormat }),
        }),
      );
    },

    async listProfileFieldGroups(input) {
      const parsed = ipcContracts['storyCodex:listProfileFieldGroups'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return (
        await repositories.storyProfileFieldGroups.listGroups({
          projectId: parsed.projectId,
          ...(parsed.kindId === undefined ? {} : { kindId: parsed.kindId }),
        })
      ).map(mapStoryCodexProfileFieldGroup);
    },

    async createProfileFieldGroup(input) {
      const parsed = ipcContracts['storyCodex:createProfileFieldGroup'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const normalizedLabel = parsed.label.trim();
      const existingGroups = await repositories.storyProfileFieldGroups.listGroups({
        projectId: parsed.projectId,
        kindId: parsed.kindId,
      });
      // Идемпотентность по лейблу (без учёта регистра/локали): повторное «создание» той же
      // категории возвращает существующую, а не плодит дубли с разными key под одним русским именем.
      const existingByLabel = existingGroups.find(
        (group) =>
          group.label.toLocaleLowerCase('ru-RU') === normalizedLabel.toLocaleLowerCase('ru-RU'),
      );

      if (existingByLabel !== undefined) {
        return mapStoryCodexProfileFieldGroup(existingByLabel);
      }

      const sortOrder =
        existingGroups.length === 0
          ? 1000
          : Math.max(...existingGroups.map((group) => group.sort_order)) + 10;
      const createdGroup = await repositories.storyProfileFieldGroups.createGroup({
        projectId: parsed.projectId,
        kindId: parsed.kindId,
        key: createStoryProfileFieldGroupKey(),
        label: normalizedLabel,
        sortOrder,
        // Категории, создаваемые пользователем через этот канал, никогда не системные — системный
        // флаг проставляется только сидам (buildDefaultStoryProfileFieldGroupSeeds).
        isSystem: false,
      });

      return mapStoryCodexProfileFieldGroup(createdGroup);
    },

    async renameProfileFieldGroup(input) {
      const parsed = ipcContracts['storyCodex:renameProfileFieldGroup'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const group = await repositories.storyProfileFieldGroups.getGroup({
        projectId: parsed.projectId,
        groupId: parsed.groupId,
      });

      if (group === null) {
        throw new RangeError('Категория не найдена.');
      }

      if (group.is_system) {
        throw new RangeError('Системную категорию нельзя переименовать.');
      }

      const normalizedLabel = parsed.label.trim();
      const siblingGroups = await repositories.storyProfileFieldGroups.listGroups({
        projectId: parsed.projectId,
        kindId: group.kind_id,
      });
      // Дубль label среди категорий того же вида (без учёта регистра/локали, исключая саму
      // переименовываемую группу) — тот же приём сравнения, что и createProfileFieldGroup.
      const duplicateByLabel = siblingGroups.find(
        (sibling) =>
          sibling.id !== group.id &&
          sibling.label.toLocaleLowerCase('ru-RU') === normalizedLabel.toLocaleLowerCase('ru-RU'),
      );

      if (duplicateByLabel !== undefined) {
        throw new RangeError('Категория с таким названием уже есть.');
      }

      const updatedGroup = await repositories.storyProfileFieldGroups.updateGroupLabel({
        projectId: parsed.projectId,
        groupId: parsed.groupId,
        label: normalizedLabel,
      });

      return mapStoryCodexProfileFieldGroup(updatedGroup);
    },

    async deleteProfileFieldGroup(input) {
      const parsed = ipcContracts['storyCodex:deleteProfileFieldGroup'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const group = await repositories.storyProfileFieldGroups.getGroup({
        projectId: parsed.projectId,
        groupId: parsed.groupId,
      });

      if (group === null) {
        throw new RangeError('Категория не найдена.');
      }

      if (group.is_system) {
        throw new RangeError('Системную категорию нельзя удалить.');
      }

      // Транзакционно: очистка settings.group у полей вида + удаление самой категории (см.
      // StoryProfileFieldGroupsRepository.deleteGroup). Поля категории штатно уезжают в вики-секцию
      // «Прочее» — тот же фолбэк, что уже существует для отсутствующей/неизвестной группы.
      const { movedFieldCount } = await repositories.storyProfileFieldGroups.deleteGroup({
        projectId: parsed.projectId,
        groupId: parsed.groupId,
      });

      return { id: parsed.groupId, movedFieldCount };
    },

    async reorderProfileFieldGroups(input) {
      const parsed = ipcContracts['storyCodex:reorderProfileFieldGroups'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const existingGroups = await repositories.storyProfileFieldGroups.listGroups({
        projectId: parsed.projectId,
        kindId: parsed.kindId,
      });
      const existingIds = new Set(existingGroups.map((group) => group.id));
      const orderedIds = new Set(parsed.orderedGroupIds);
      const sameMembership =
        existingIds.size === orderedIds.size &&
        [...existingIds].every((id) => orderedIds.has(id));

      if (!sameMembership) {
        throw new RangeError('Порядок должен включать все категории вида.');
      }

      // Пересортировка разрешена ВСЕМ категориям вида, включая системные: порядок — свойство СПИСКА
      // категорий, а не самой категории (в отличие от rename/delete). Решение зафиксировано во
      // второй итерации категорий полей профиля.
      const reorderedGroups = await repositories.storyProfileFieldGroups.setGroupOrder({
        projectId: parsed.projectId,
        kindId: parsed.kindId,
        orderedGroupIds: parsed.orderedGroupIds,
      });

      return reorderedGroups.map(mapStoryCodexProfileFieldGroup);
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

      return mapStoryCodexEntity(entity);
    },

    async listEntityPerspectives(input) {
      const parsed = ipcContracts['storyCodex:listEntityPerspectives'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return (
        await repositories.storySubjective.listEntityPerspectiveStates({
          projectId: parsed.projectId,
          entityId: parsed.entityId,
        })
      ).map(mapStorySubjectiveStateDto);
    },

    async revealAttribute(input) {
      const parsed = ipcContracts['storyCodex:revealAttribute'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);
      await requireSessionBelongsToProject(repositories, parsed.projectId, parsed.sessionId);

      const stateKey = storyRevealStateKey(parsed.attributeKey);

      // Hide: drop the planted/learned belief. Reveal writes ONLY L2 — never mutates L1 truth.
      if (parsed.op === 'hide') {
        await repositories.storySubjective.deleteState({
          projectId: parsed.projectId,
          holderEntityId: parsed.holderEntityId,
          targetEntityId: parsed.targetEntityId,
          kind: 'belief',
          stateKey,
        });

        return null;
      }

      if (parsed.value.length === 0) {
        throw new RangeError('Текст раскрытия не может быть пустым.');
      }

      const state = await repositories.storySubjective.upsertState({
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        holderEntityId: parsed.holderEntityId,
        targetEntityId: parsed.targetEntityId,
        kind: 'belief',
        stateKey,
        value: buildStoryRevealBeliefValue({
          value: parsed.value,
          attributeKey: parsed.attributeKey,
        }),
        source: 'manual',
      });

      return mapStorySubjectiveStateDto(state);
    },

    async authorRelationPerspective(input) {
      const parsed = ipcContracts['storyCodex:authorRelationPerspective'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);
      await requireActiveEntities(repositories, parsed.projectId, [
        parsed.holderEntityId,
        parsed.targetEntityId,
      ]);

      const summary = parsed.summary.trim();

      // Empty summary clears the authored baseline (the party "has no set starting attitude").
      if (summary.length === 0) {
        await repositories.storySubjective.deleteState({
          projectId: parsed.projectId,
          holderEntityId: parsed.holderEntityId,
          targetEntityId: parsed.targetEntityId,
          kind: 'sentiment',
          stateKey: STORY_AUTHORED_SENTIMENT_STATE_KEY,
        });

        return null;
      }

      // Project-scope L2 keeps a provenance session; authoring has no active session, so anchor it
      // to the project's original session (upsert refreshes it on later edits anyway).
      const sessionId = await resolveStoryAuthoringSessionId(repositories, parsed.projectId);

      const state = await repositories.storySubjective.upsertState({
        projectId: parsed.projectId,
        sessionId,
        holderEntityId: parsed.holderEntityId,
        targetEntityId: parsed.targetEntityId,
        kind: 'sentiment',
        stateKey: STORY_AUTHORED_SENTIMENT_STATE_KEY,
        value: buildStoryAuthoredSentimentValue({ summary, band: parsed.band }),
        source: 'manual',
      });

      return mapStorySubjectiveStateDto(state);
    },

    async authorCharacterBelief(input) {
      const parsed = ipcContracts['storyCodex:authorCharacterBelief'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);
      await requireActiveEntities(repositories, parsed.projectId, [
        parsed.holderEntityId,
        parsed.targetEntityId,
      ]);

      const summary = parsed.summary.trim();
      const aboutAttribute =
        parsed.aboutAttribute === null ? null : parsed.aboutAttribute.trim() || null;
      // Attribute-pinned belief shares identity with the GM reveal (kind=belief, reveal:<attr>) so
      // both authoring paths dedup onto one row; free-text belief gets one stable slot per holder→target.
      const stateKey =
        aboutAttribute === null
          ? STORY_AUTHORED_BELIEF_STATE_KEY
          : storyRevealStateKey(aboutAttribute);

      // Empty summary clears the authored belief (the character "no longer thinks that").
      if (summary.length === 0) {
        await repositories.storySubjective.deleteState({
          projectId: parsed.projectId,
          holderEntityId: parsed.holderEntityId,
          targetEntityId: parsed.targetEntityId,
          kind: 'belief',
          stateKey,
        });

        return null;
      }

      const sessionId = await resolveStoryAuthoringSessionId(repositories, parsed.projectId);
      const state = await repositories.storySubjective.upsertState({
        projectId: parsed.projectId,
        sessionId,
        holderEntityId: parsed.holderEntityId,
        targetEntityId: parsed.targetEntityId,
        kind: 'belief',
        stateKey,
        value: {
          summary,
          evidence: ['Задано ассистентом карточки персонажа'],
          confidence: parsed.confidence,
          polarity: 0,
          band: null,
          details: {},
          aboutAttribute,
        },
        source: 'manual',
      });

      return mapStorySubjectiveStateDto(state);
    },

    async updateEntityPerspective(input) {
      const parsed = ipcContracts['storyCodex:updateEntityPerspective'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const existing = await repositories.storySubjective.getStateById({
        projectId: parsed.projectId,
        stateId: parsed.stateId,
      });

      if (existing === null) {
        throw new RangeError('Перспектива не найдена.');
      }

      requireDurableSubjectiveKind(existing.kind);

      const value = buildUpdatedStoryPerspectiveValue(existing, parsed);
      const state = await repositories.storySubjective.updateStateValueById({
        projectId: parsed.projectId,
        stateId: parsed.stateId,
        value,
        source: 'manual',
      });

      return mapStorySubjectiveStateDto(state);
    },

    async deleteEntityPerspective(input) {
      const parsed = ipcContracts['storyCodex:deleteEntityPerspective'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const existing = await repositories.storySubjective.getStateById({
        projectId: parsed.projectId,
        stateId: parsed.stateId,
      });

      if (existing === null) {
        throw new RangeError('Перспектива не найдена.');
      }

      requireDurableSubjectiveKind(existing.kind);

      await repositories.storySubjective.deleteStateById({
        projectId: parsed.projectId,
        stateId: parsed.stateId,
      });

      return { id: parsed.stateId };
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
      ).map(mapStoryCodexEvent);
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

      return mapStoryCodexEvent(event);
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

      return mapStoryCodexEvent(event);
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

      return mapStoryCodexEvent(event);
    },

    async listRelations(input) {
      const parsed = ipcContracts['storyCodex:listRelations'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return (
        await repositories.storyCodex.listRelations({
          projectId: parsed.projectId,
          includeArchived: parsed.includeArchived,
        })
      ).map(mapStoryCodexRelation);
    },

    async createRelation(input) {
      const parsed = ipcContracts['storyCodex:createRelation'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);
      await requireActiveEntities(repositories, parsed.projectId, [
        parsed.sourceEntityId,
        parsed.targetEntityId,
      ]);

      return mapStoryCodexRelation(
        await repositories.storyCodex.createRelation({
          projectId: parsed.projectId,
          sourceEntityId: parsed.sourceEntityId,
          targetEntityId: parsed.targetEntityId,
          relationType: parsed.relationType,
          reachJson: parsed.reachJson,
          attributes: parsed.attributes,
        }),
      );
    },

    async updateRelation(input) {
      const parsed = ipcContracts['storyCodex:updateRelation'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return mapStoryCodexRelation(
        await repositories.storyCodex.updateRelation({
          projectId: parsed.projectId,
          id: parsed.id,
          ...(parsed.relationType === undefined ? {} : { relationType: parsed.relationType }),
          ...(parsed.reachJson === undefined ? {} : { reachJson: parsed.reachJson }),
          ...(parsed.status === undefined ? {} : { status: parsed.status }),
          ...(parsed.attributes === undefined ? {} : { attributes: parsed.attributes }),
        }),
      );
    },

    async archiveRelation(input) {
      const parsed = ipcContracts['storyCodex:archiveRelation'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return mapStoryCodexRelation(await repositories.storyCodex.archiveRelation(parsed));
    },

    async listRelationHistory(input) {
      const parsed = ipcContracts['storyCodex:listRelationHistory'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      return (
        await repositories.storyRelationHistory.listRelationHistory({
          projectId: parsed.projectId,
          relationId: parsed.relationId,
        })
      ).map(mapStoryRelationHistoryEntry);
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

/**
 * Ключ новой пользовательской категории: `g_` + normalized createId() (UUID). createId() у нас
 * всегда даёт lowercase hex + дефисы, но нормализация написана defensively (не завязана на текущую
 * реализацию createId) — под серверный regex ключа группы (`^[a-z][a-z0-9_]*$`): lowercase, любой
 * символ вне [a-z0-9_] заменяется на '_', пустой остаток (гипотетический вырожденный случай) —
 * фолбэк на timestamp, чтобы key никогда не был пустой строкой.
 */
function createStoryProfileFieldGroupKey(): string {
  const normalized = createId()
    .toLocaleLowerCase('en-US')
    .replaceAll(/[^a-z0-9_]/gu, '_');
  const body = normalized.length > 0 ? normalized : String(Date.parse(nowIso()));

  return `g_${body}`;
}

function requireCharacterProfileFieldGenderScope(
  kindId: StoryEntityRow['kind_id'],
  genderScope: StoryProfileFieldGenderScope,
): void {
  if (kindId === 'character' || genderScope === 'all') {
    return;
  }

  throw new RangeError('Гендерное разделение полей профиля доступно только для персонажей.');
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

async function resolveStoryAuthoringSessionId(
  repositories: Repositories,
  projectId: string,
): Promise<string> {
  const sessions = await repositories.sessions.listSessions(projectId);

  if (sessions.length === 0) {
    throw new RangeError('У проекта нет сессии для записи перспективы.');
  }

  // The project's original session (oldest) is the stable provenance anchor for authored L2.
  return sessions.reduce((oldest, session) =>
    session.created_at < oldest.created_at ? session : oldest,
  ).id;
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

/**
 * currentThought/drive — volatile in-scene psyche (session-scoped), не durable-перспектива с вики.
 * updateEntityPerspective/deleteEntityPerspective работают ТОЛЬКО по durable-состояниям
 * (sentiment/belief/phantom/desiredImage) — volatile отклоняется симметрично в обоих каналах.
 */
function requireDurableSubjectiveKind(kind: StorySubjectiveStateRow['kind']): void {
  if (STORY_VOLATILE_SUBJECTIVE_KINDS.has(kind)) {
    throw new RangeError('Сессионное состояние нельзя править из кодекса.');
  }
}

/**
 * Патч карточки перспективы на вики (updateEntityPerspective): summary/confidence/band всегда
 * НЕОБЯЗАТЕЛЬНЫ во входе (belief/phantom/desiredImage правят confidence, sentiment — band), поэтому
 * недостающие поля наследуются из старого value. sentiment игнорирует confidence (эта ось —
 * band/polarity, не числовая уверенность belief); band игнорируется у прочих kind. band→polarity —
 * ЕДИНОЕ правило из story-authored-perspective (не дублируем магию). aboutAttribute/details/
 * details не трогаются: правка карточки — только текст/число, привязка к атрибуту не редактируется.
 */
function buildUpdatedStoryPerspectiveValue(
  existing: StorySubjectiveStateRow,
  parsed: IpcRequest<'storyCodex:updateEntityPerspective'>,
): StorySubjectiveValue {
  const existingValue = storySubjectiveValueSchema.parse(existing.value_json);
  const isSentiment = existing.kind === 'sentiment';
  const band = isSentiment ? (parsed.band ?? existingValue.band) : existingValue.band;

  return {
    ...existingValue,
    summary: parsed.summary.trim(),
    confidence: isSentiment ? existingValue.confidence : (parsed.confidence ?? existingValue.confidence),
    band,
    polarity: isSentiment ? resolveStorySentimentPolarityFromBand(band) : existingValue.polarity,
    evidence: appendManualEditEvidence(existingValue.evidence),
  };
}

function appendManualEditEvidence(evidence: readonly string[]): string[] {
  if (evidence.at(-1) === STORY_PERSPECTIVE_MANUAL_EDIT_EVIDENCE) {
    return [...evidence];
  }

  return [...evidence, STORY_PERSPECTIVE_MANUAL_EDIT_EVIDENCE];
}

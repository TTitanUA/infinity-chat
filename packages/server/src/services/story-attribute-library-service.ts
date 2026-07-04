import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import {
  createStoryProfileFieldGroupKey,
  mapStoryAttributeLibraryGroup,
  mapStoryAttributeLibraryTemplate,
  toStoryCodexDatabaseJsonValue,
} from '@main/story/story-codex-dtos';
import type { StoryAttributeLibraryAssistant } from '@main/story/story-attribute-library-assistant';

export type StoryAttributeLibraryService = {
  listTemplates(
    input: IpcRequest<'storyLibrary:listTemplates'>,
  ): Promise<IpcResponse<'storyLibrary:listTemplates'>>;
  createTemplate(
    input: IpcRequest<'storyLibrary:createTemplate'>,
  ): Promise<IpcResponse<'storyLibrary:createTemplate'>>;
  updateTemplate(
    input: IpcRequest<'storyLibrary:updateTemplate'>,
  ): Promise<IpcResponse<'storyLibrary:updateTemplate'>>;
  deleteTemplate(
    input: IpcRequest<'storyLibrary:deleteTemplate'>,
  ): Promise<IpcResponse<'storyLibrary:deleteTemplate'>>;
  assist(input: IpcRequest<'storyLibrary:assist'>): Promise<IpcResponse<'storyLibrary:assist'>>;
  listGroups(
    input: IpcRequest<'storyLibrary:listGroups'>,
  ): Promise<IpcResponse<'storyLibrary:listGroups'>>;
  createGroup(
    input: IpcRequest<'storyLibrary:createGroup'>,
  ): Promise<IpcResponse<'storyLibrary:createGroup'>>;
  renameGroup(
    input: IpcRequest<'storyLibrary:renameGroup'>,
  ): Promise<IpcResponse<'storyLibrary:renameGroup'>>;
  deleteGroup(
    input: IpcRequest<'storyLibrary:deleteGroup'>,
  ): Promise<IpcResponse<'storyLibrary:deleteGroup'>>;
  reorderGroups(
    input: IpcRequest<'storyLibrary:reorderGroups'>,
  ): Promise<IpcResponse<'storyLibrary:reorderGroups'>>;
};

export type StoryAttributeLibraryServiceDependencies = {
  readonly assistant?: StoryAttributeLibraryAssistant;
};

export function createStoryAttributeLibraryService(
  repositories: Repositories,
  dependencies: StoryAttributeLibraryServiceDependencies = {},
): StoryAttributeLibraryService {
  return {
    async listTemplates(input) {
      const parsed = ipcContracts['storyLibrary:listTemplates'].input.parse(input);

      return (
        await repositories.storyAttributeLibrary.listTemplates({
          ...(parsed.kindId === undefined ? {} : { kindId: parsed.kindId }),
          includeNsfw: parsed.includeNsfw,
        })
      ).map(mapStoryAttributeLibraryTemplate);
    },

    async createTemplate(input) {
      const parsed = ipcContracts['storyLibrary:createTemplate'].input.parse(input);
      const existing = await repositories.storyAttributeLibrary.listTemplates({
        kindId: parsed.kindId,
        includeNsfw: true,
      });

      if (existing.some((template) => template.key === parsed.key)) {
        throw new RangeError('Шаблон атрибута с таким ключом уже существует.');
      }

      const sortOrder =
        parsed.sortOrder ?? Math.max(0, ...existing.map((template) => template.sort_order)) + 10;

      return mapStoryAttributeLibraryTemplate(
        await repositories.storyAttributeLibrary.createTemplate({
          kindId: parsed.kindId,
          key: parsed.key,
          label: parsed.label,
          description: parsed.description,
          fieldType: parsed.fieldType,
          valueFormat: parsed.valueFormat,
          genderScope: parsed.genderScope,
          defaultVisibility: parsed.defaultVisibility,
          includeInContext: parsed.includeInContext,
          isRequired: parsed.isRequired,
          isNsfw: parsed.isNsfw,
          promptHint: parsed.promptHint,
          settings: toStoryCodexDatabaseJsonValue(parsed.settings),
          sortOrder,
        }),
      );
    },

    async updateTemplate(input) {
      const parsed = ipcContracts['storyLibrary:updateTemplate'].input.parse(input);
      const existing = await repositories.storyAttributeLibrary.getTemplate({ id: parsed.id });

      if (!existing) {
        throw new RangeError('Шаблон атрибута недоступен.');
      }

      return mapStoryAttributeLibraryTemplate(
        await repositories.storyAttributeLibrary.updateTemplate({
          id: parsed.id,
          ...(parsed.label === undefined ? {} : { label: parsed.label }),
          ...(parsed.description === undefined ? {} : { description: parsed.description }),
          ...(parsed.fieldType === undefined ? {} : { fieldType: parsed.fieldType }),
          ...(parsed.valueFormat === undefined ? {} : { valueFormat: parsed.valueFormat }),
          ...(parsed.genderScope === undefined ? {} : { genderScope: parsed.genderScope }),
          ...(parsed.defaultVisibility === undefined
            ? {}
            : { defaultVisibility: parsed.defaultVisibility }),
          ...(parsed.includeInContext === undefined
            ? {}
            : { includeInContext: parsed.includeInContext }),
          ...(parsed.isRequired === undefined ? {} : { isRequired: parsed.isRequired }),
          ...(parsed.isNsfw === undefined ? {} : { isNsfw: parsed.isNsfw }),
          ...(parsed.promptHint === undefined ? {} : { promptHint: parsed.promptHint }),
          ...(parsed.settings === undefined
            ? {}
            : { settings: toStoryCodexDatabaseJsonValue(parsed.settings) }),
          ...(parsed.sortOrder === undefined ? {} : { sortOrder: parsed.sortOrder }),
        }),
      );
    },

    async deleteTemplate(input) {
      const parsed = ipcContracts['storyLibrary:deleteTemplate'].input.parse(input);
      const existing = await repositories.storyAttributeLibrary.getTemplate({ id: parsed.id });

      if (!existing) {
        throw new RangeError('Шаблон атрибута недоступен.');
      }

      await repositories.storyAttributeLibrary.deleteTemplate({ id: parsed.id });

      return { id: parsed.id };
    },

    async assist(input) {
      const parsed = ipcContracts['storyLibrary:assist'].input.parse(input);

      if (dependencies.assistant === undefined) {
        throw new Error('Ассистент библиотеки атрибутов не подключен.');
      }

      return dependencies.assistant.complete({ messages: parsed.messages });
    },

    async listGroups(input) {
      const parsed = ipcContracts['storyLibrary:listGroups'].input.parse(input);

      return (
        await repositories.storyAttributeLibraryGroups.listGroups({
          ...(parsed.kindId === undefined ? {} : { kindId: parsed.kindId }),
        })
      ).map(mapStoryAttributeLibraryGroup);
    },

    async createGroup(input) {
      const parsed = ipcContracts['storyLibrary:createGroup'].input.parse(input);

      const normalizedLabel = parsed.label.trim();
      const existingGroups = await repositories.storyAttributeLibraryGroups.listGroups({
        kindId: parsed.kindId,
      });
      // Идемпотентность по лейблу (без учёта регистра/локали): повторное «создание» той же
      // категории возвращает существующую, а не плодит дубли с разными key под одним русским именем
      // (симметрично storyCodex.createProfileFieldGroup).
      const existingByLabel = existingGroups.find(
        (group) =>
          group.label.toLocaleLowerCase('ru-RU') === normalizedLabel.toLocaleLowerCase('ru-RU'),
      );

      if (existingByLabel !== undefined) {
        return mapStoryAttributeLibraryGroup(existingByLabel);
      }

      const sortOrder =
        existingGroups.length === 0
          ? 1000
          : Math.max(...existingGroups.map((group) => group.sort_order)) + 10;
      const createdGroup = await repositories.storyAttributeLibraryGroups.createGroup({
        kindId: parsed.kindId,
        key: createStoryProfileFieldGroupKey(),
        label: normalizedLabel,
        sortOrder,
        // Категории, создаваемые пользователем через этот канал, никогда не системные — системный
        // флаг проставляется только сидам миграции 0041.
        isSystem: false,
      });

      return mapStoryAttributeLibraryGroup(createdGroup);
    },

    async renameGroup(input) {
      const parsed = ipcContracts['storyLibrary:renameGroup'].input.parse(input);

      const group = await repositories.storyAttributeLibraryGroups.getGroup({
        groupId: parsed.groupId,
      });

      if (group === null) {
        throw new RangeError('Категория не найдена.');
      }

      if (group.is_system) {
        throw new RangeError('Системную категорию нельзя переименовать.');
      }

      const normalizedLabel = parsed.label.trim();
      const siblingGroups = await repositories.storyAttributeLibraryGroups.listGroups({
        kindId: group.kind_id,
      });
      // Дубль label среди категорий того же вида (без учёта регистра/локали, исключая саму
      // переименовываемую группу) — тот же приём сравнения, что и createGroup.
      const duplicateByLabel = siblingGroups.find(
        (sibling) =>
          sibling.id !== group.id &&
          sibling.label.toLocaleLowerCase('ru-RU') === normalizedLabel.toLocaleLowerCase('ru-RU'),
      );

      if (duplicateByLabel !== undefined) {
        throw new RangeError('Категория с таким названием уже есть.');
      }

      const updatedGroup = await repositories.storyAttributeLibraryGroups.updateGroupLabel({
        groupId: parsed.groupId,
        label: normalizedLabel,
      });

      return mapStoryAttributeLibraryGroup(updatedGroup);
    },

    async deleteGroup(input) {
      const parsed = ipcContracts['storyLibrary:deleteGroup'].input.parse(input);

      const group = await repositories.storyAttributeLibraryGroups.getGroup({
        groupId: parsed.groupId,
      });

      if (group === null) {
        throw new RangeError('Категория не найдена.');
      }

      if (group.is_system) {
        throw new RangeError('Системную категорию нельзя удалить.');
      }

      // Транзакционно: очистка settings.group у шаблонов вида + удаление самой категории (см.
      // StoryAttributeLibraryGroupsRepository.deleteGroup). Шаблоны категории штатно теряют
      // категорию — тот же фолбэк, что уже существует для отсутствующей/неизвестной группы.
      const { movedTemplateCount } = await repositories.storyAttributeLibraryGroups.deleteGroup({
        groupId: parsed.groupId,
      });

      return { id: parsed.groupId, movedTemplateCount };
    },

    async reorderGroups(input) {
      const parsed = ipcContracts['storyLibrary:reorderGroups'].input.parse(input);

      const existingGroups = await repositories.storyAttributeLibraryGroups.listGroups({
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
      // категорий, а не самой категории (в отличие от rename/delete) — симметрично проектной модели.
      const reorderedGroups = await repositories.storyAttributeLibraryGroups.setGroupOrder({
        kindId: parsed.kindId,
        orderedGroupIds: parsed.orderedGroupIds,
      });

      return reorderedGroups.map(mapStoryAttributeLibraryGroup);
    },
  };
}

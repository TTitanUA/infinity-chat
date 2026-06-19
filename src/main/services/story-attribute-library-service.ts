import type { Repositories } from '@main/db/repositories';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import {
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
  };
}

import { z } from 'zod';
import { storyEntityKindIdSchema } from './story-codex';

/**
 * Глобальный справочник категорий атрибутов БИБЛИОТЕКИ (миграция 0041, story_attribute_library_groups)
 * — аналог story-profile-field-groups.ts, но без projectId: библиотека глобальная и не привязана к
 * конкретному проекту. Категория шаблона (settings.group шаблона story_attribute_library) ссылается
 * на key этой таблицы. При добавлении шаблона в проект категория ПЕРЕНОСИТСЯ по label в проектный
 * справочник (createProfileFieldGroup идемпотентен по label) — проектная копия после переноса
 * автономна (переименование глобальной категории не синхронизируется в уже перенёсшие её проекты).
 */

export const storyAttributeLibraryGroupDtoSchema = z
  .object({
    id: z.string().trim().min(1).max(160),
    kindId: storyEntityKindIdSchema,
    key: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[a-z][a-z0-9_]*$/u),
    label: z.string().trim().min(1).max(160),
    sortOrder: z.number().int().min(0).max(100000),
    // Дефолтные сидовые категории (миграция 0041) — переименование/удаление запрещены
    // (пересортировка разрешена всем, включая системные — порядок это свойство списка, а не
    // категории; см. storyProfileFieldGroupDtoSchema для симметрии с проектной моделью).
    isSystem: z.boolean(),
    createdAt: z.string().trim().min(1),
    updatedAt: z.string().trim().min(1),
  })
  .strict();

export const listStoryAttributeLibraryGroupsInputSchema = z
  .object({
    kindId: storyEntityKindIdSchema.optional(),
  })
  .strict();

export const createStoryAttributeLibraryGroupInputSchema = z
  .object({
    kindId: storyEntityKindIdSchema,
    label: z.string().trim().min(1).max(80),
  })
  .strict();

/** Переименование категории (rename) — только label; запрещено для системных категорий (сервис). */
export const renameStoryAttributeLibraryGroupInputSchema = z
  .object({
    groupId: z.string().trim().min(1).max(160),
    label: z.string().trim().min(1).max(80),
  })
  .strict();

/** Удаление категории — шаблоны с этой категорией транзакционно теряют settings.group (сервис). */
export const deleteStoryAttributeLibraryGroupInputSchema = z
  .object({
    groupId: z.string().trim().min(1).max(160),
  })
  .strict();

/** Пересортировка категорий вида — разрешена всем категориям (в т.ч. системным). Множество
 * orderedGroupIds должно совпадать с множеством id категорий вида (проверяет сервис). */
export const reorderStoryAttributeLibraryGroupsInputSchema = z
  .object({
    kindId: storyEntityKindIdSchema,
    orderedGroupIds: z.array(z.string().trim().min(1).max(160)).min(1).max(100),
  })
  .strict();

export type StoryAttributeLibraryGroupDto = z.output<typeof storyAttributeLibraryGroupDtoSchema>;
export type ListStoryAttributeLibraryGroupsInput = z.output<
  typeof listStoryAttributeLibraryGroupsInputSchema
>;
export type CreateStoryAttributeLibraryGroupInput = z.output<
  typeof createStoryAttributeLibraryGroupInputSchema
>;
export type RenameStoryAttributeLibraryGroupInput = z.output<
  typeof renameStoryAttributeLibraryGroupInputSchema
>;
export type DeleteStoryAttributeLibraryGroupInput = z.output<
  typeof deleteStoryAttributeLibraryGroupInputSchema
>;
export type ReorderStoryAttributeLibraryGroupsInput = z.output<
  typeof reorderStoryAttributeLibraryGroupsInputSchema
>;

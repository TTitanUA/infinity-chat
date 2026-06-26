import { z } from 'zod';
import { jsonValueSchema } from './ipc/json';
import { storyAttributeVisibilitySchema, storyEntityKindIdSchema } from './story-codex';
import {
  storyProfileFieldGenderScopeSchema,
  storyProfileFieldTypeSchema,
  storyProfileFieldValueFormatSchema,
} from './story-profile-fields';

/**
 * Global, project-agnostic library of reusable attribute templates (living-world authoring tool).
 * A template carries the full shape needed to instantiate a project profile field; `isNsfw` hides
 * age-restricted templates from the picker of non-NSFW projects (the project `nsfw` flag is the
 * gate). The library itself is global — these rows have no `project_id`.
 */

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);
const isoTimestampSchema = trimmedStringSchema.min(1);
const profileFieldKeySchema = trimmedStringSchema
  .min(1)
  .max(120)
  .regex(/^[a-z][a-z0-9_]*$/u);

export const storyAttributeLibraryTemplateDtoSchema = z
  .object({
    id: storyIdSchema,
    kindId: storyEntityKindIdSchema,
    key: profileFieldKeySchema,
    label: trimmedStringSchema.min(1).max(160),
    description: trimmedStringSchema.max(2000),
    fieldType: storyProfileFieldTypeSchema,
    valueFormat: storyProfileFieldValueFormatSchema,
    genderScope: storyProfileFieldGenderScopeSchema.default('all'),
    defaultVisibility: storyAttributeVisibilitySchema.default('public'),
    includeInContext: z.boolean(),
    isRequired: z.boolean(),
    isNsfw: z.boolean(),
    promptHint: trimmedStringSchema.max(4000),
    settings: jsonValueSchema,
    sortOrder: z.number().int().min(0).max(100000),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const storyAttributeLibraryCreateSchema = z
  .object({
    kindId: storyEntityKindIdSchema.default('character'),
    key: profileFieldKeySchema,
    label: trimmedStringSchema.min(1).max(160),
    description: trimmedStringSchema.max(2000).default(''),
    fieldType: storyProfileFieldTypeSchema.default('tag_list'),
    valueFormat: storyProfileFieldValueFormatSchema.default('compact_tags'),
    genderScope: storyProfileFieldGenderScopeSchema.default('all'),
    // Privacy-by-default (Ф7): новый шаблон библиотеки приватен, пока автор явно не откроет.
    defaultVisibility: storyAttributeVisibilitySchema.default('private'),
    includeInContext: z.boolean().default(true),
    isRequired: z.boolean().default(false),
    isNsfw: z.boolean().default(false),
    promptHint: trimmedStringSchema.max(4000).default(''),
    settings: jsonValueSchema.default({}),
    sortOrder: z.number().int().min(0).max(100000).optional(),
  })
  .strict();

export const storyAttributeLibraryPatchSchema = z
  .object({
    label: trimmedStringSchema.min(1).max(160).optional(),
    description: trimmedStringSchema.max(2000).optional(),
    fieldType: storyProfileFieldTypeSchema.optional(),
    valueFormat: storyProfileFieldValueFormatSchema.optional(),
    genderScope: storyProfileFieldGenderScopeSchema.optional(),
    defaultVisibility: storyAttributeVisibilitySchema.optional(),
    includeInContext: z.boolean().optional(),
    isRequired: z.boolean().optional(),
    isNsfw: z.boolean().optional(),
    promptHint: trimmedStringSchema.max(4000).optional(),
    settings: jsonValueSchema.optional(),
    sortOrder: z.number().int().min(0).max(100000).optional(),
  })
  .strict();

export type StoryAttributeLibraryTemplateDto = z.output<
  typeof storyAttributeLibraryTemplateDtoSchema
>;
export type StoryAttributeLibraryCreate = z.output<typeof storyAttributeLibraryCreateSchema>;
export type StoryAttributeLibraryPatch = z.output<typeof storyAttributeLibraryPatchSchema>;

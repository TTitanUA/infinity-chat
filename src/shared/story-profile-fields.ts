import { z } from 'zod';
import { jsonValueSchema } from './ipc/json';
import { storyAttributeVisibilitySchema, storyEntityKindIdSchema } from './story-codex';

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);
const isoTimestampSchema = trimmedStringSchema.min(1);

export const storyProfileFieldTypeSchema = z.enum(['short_text', 'tag_list', 'number', 'select']);

export const storyProfileFieldValueFormatSchema = z.enum([
  'free_text',
  'sd_visual_tags',
  'compact_tags',
  'range',
  'number',
  'enum_one',
  'enum_many',
]);

export const storyProfileFieldGenderScopeSchema = z.enum(['all', 'male', 'female']);

export const storyProfileFieldDtoSchema = z
  .object({
    id: storyIdSchema,
    projectId: storyIdSchema,
    kindId: storyEntityKindIdSchema,
    key: trimmedStringSchema
      .min(1)
      .max(120)
      .regex(/^[a-z][a-z0-9_]*$/u),
    label: trimmedStringSchema.min(1).max(160),
    description: trimmedStringSchema.max(2000),
    fieldType: storyProfileFieldTypeSchema,
    valueFormat: storyProfileFieldValueFormatSchema,
    storagePath: trimmedStringSchema.min(1).max(240),
    isSystem: z.boolean(),
    isEnabled: z.boolean(),
    isRequired: z.boolean(),
    aiEditable: z.boolean(),
    includeInContext: z.boolean(),
    genderScope: storyProfileFieldGenderScopeSchema.default('all'),
    defaultVisibility: storyAttributeVisibilitySchema.default('public'),
    sortOrder: z.number().int().min(0).max(100000),
    promptHint: trimmedStringSchema.max(4000),
    settings: jsonValueSchema,
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const storyProfileFieldCreateSchema = z
  .object({
    kindId: storyEntityKindIdSchema,
    key: trimmedStringSchema
      .min(1)
      .max(120)
      .regex(/^[a-z][a-z0-9_]*$/u),
    label: trimmedStringSchema.min(1).max(160),
    description: trimmedStringSchema.max(2000).default(''),
    fieldType: storyProfileFieldTypeSchema.default('tag_list'),
    valueFormat: storyProfileFieldValueFormatSchema.default('compact_tags'),
    isEnabled: z.boolean().default(true),
    isRequired: z.boolean().default(false),
    aiEditable: z.boolean().default(true),
    includeInContext: z.boolean().default(true),
    genderScope: storyProfileFieldGenderScopeSchema.default('all'),
    defaultVisibility: storyAttributeVisibilitySchema.default('public'),
    sortOrder: z.number().int().min(0).max(100000).optional(),
    promptHint: trimmedStringSchema.max(4000).default(''),
    settings: jsonValueSchema.default({}),
  })
  .strict();

export const storyProfileFieldPatchSchema = z
  .object({
    label: trimmedStringSchema.min(1).max(160).optional(),
    description: trimmedStringSchema.max(2000).optional(),
    fieldType: storyProfileFieldTypeSchema.optional(),
    valueFormat: storyProfileFieldValueFormatSchema.optional(),
    isEnabled: z.boolean().optional(),
    isRequired: z.boolean().optional(),
    aiEditable: z.boolean().optional(),
    includeInContext: z.boolean().optional(),
    genderScope: storyProfileFieldGenderScopeSchema.optional(),
    defaultVisibility: storyAttributeVisibilitySchema.optional(),
    sortOrder: z.number().int().min(0).max(100000).optional(),
    promptHint: trimmedStringSchema.max(4000).optional(),
    settings: jsonValueSchema.optional(),
  })
  .strict();

export type StoryProfileFieldType = z.output<typeof storyProfileFieldTypeSchema>;
export type StoryProfileFieldValueFormat = z.output<typeof storyProfileFieldValueFormatSchema>;
export type StoryProfileFieldGenderScope = z.output<typeof storyProfileFieldGenderScopeSchema>;
export type StoryProfileFieldCreate = z.output<typeof storyProfileFieldCreateSchema>;
export type StoryProfileFieldDto = z.output<typeof storyProfileFieldDtoSchema>;
export type StoryProfileFieldPatch = z.output<typeof storyProfileFieldPatchSchema>;

export function normalizeStoryProfileGenderValue(
  value: unknown,
): StoryProfileFieldGenderScope | 'unknown' {
  if (typeof value !== 'string') {
    return 'unknown';
  }

  const normalized = value.trim().toLocaleLowerCase('ru-RU');

  if (
    ['m', 'male', 'man', 'boy', 'м', 'муж', 'мужской', 'мужчина', 'парень'].includes(normalized)
  ) {
    return 'male';
  }

  if (
    ['f', 'female', 'woman', 'girl', 'ж', 'жен', 'женский', 'женщина', 'девушка'].includes(
      normalized,
    )
  ) {
    return 'female';
  }

  return 'unknown';
}

export function isStoryProfileFieldGenderScopeApplicable(
  genderScope: StoryProfileFieldGenderScope | null | undefined,
  genderValue: unknown,
): boolean {
  const scope = genderScope ?? 'all';

  if (scope === 'all') {
    return true;
  }

  return normalizeStoryProfileGenderValue(genderValue) === scope;
}

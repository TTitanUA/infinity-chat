import { z } from 'zod';
import { jsonValueSchema } from './ipc/json';

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);
const isoTimestampSchema = trimmedStringSchema.min(1);
const optionalNullableTextSchema = trimmedStringSchema.max(500).nullable().default(null);

export const storyEntityKindIdSchema = z.enum([
  'character',
  'location',
  'faction',
  'item',
  'quest',
  'rule',
  'species',
  'magic-system',
]);
/**
 * Per-attribute visibility tier (L1 firewall).
 * `public` — visible to every present character; `private` — hidden truth that only the
 * holder sees about itself; others learn it solely through play (as an L2 belief).
 */
export const storyAttributeVisibilitySchema = z.enum(['public', 'private']);

/** Per-entity override map: attribute fieldKey → visibility tier. Falls back to the field default. */
export const storyAttributeVisibilityMapSchema = z.record(
  z.string(),
  storyAttributeVisibilitySchema,
);
export const storyEntityStatusSchema = z.enum(['active', 'archived', 'deleted']);
export const storyWritableEntityStatusSchema = z.enum(['active', 'archived']);
export const storyEventStatusSchema = z.enum(['draft', 'canon', 'alternate', 'archived']);
export const storyWritableEventStatusSchema = storyEventStatusSchema;
export const storyRelationStatusSchema = z.enum(['active', 'archived', 'deleted']);
export const storyWritableRelationStatusSchema = z.enum(['active', 'archived']);

export const storyCodexEntityKindDtoSchema = z
  .object({
    id: storyEntityKindIdSchema,
    label: trimmedStringSchema.min(1).max(120),
    createdAt: isoTimestampSchema,
  })
  .strict();

export const storyCodexEntityDtoSchema = z
  .object({
    id: storyIdSchema,
    projectId: storyIdSchema,
    kindId: storyEntityKindIdSchema,
    refSlug: storyIdSchema,
    label: trimmedStringSchema.min(1).max(300),
    name: trimmedStringSchema.min(1).max(300).optional(),
    summary: trimmedStringSchema.max(5000),
    status: storyEntityStatusSchema,
    attributes: jsonValueSchema,
    attributeVisibility: storyAttributeVisibilityMapSchema.default({}),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

export const storyCodexEventEntityLinkDtoSchema = z
  .object({
    eventId: storyIdSchema,
    entityId: storyIdSchema,
    role: trimmedStringSchema.min(1).max(120),
  })
  .strict();

// Модель знания (Ф2 связи, 0049 события): кто это знает. all=true → мирознаемое; иначе только holders.
export const storyReachSchema = z
  .object({
    all: z.boolean(),
    holders: z.array(storyIdSchema).default([]),
  })
  .strict();

export const storyCodexEventDtoSchema = z
  .object({
    id: storyIdSchema,
    projectId: storyIdSchema,
    sessionId: storyIdSchema.nullable(),
    sceneKey: optionalNullableTextSchema,
    storyTime: optionalNullableTextSchema,
    // Структурная позиция события в хронологии (= ординал его сцены), Ф0. story_time выше — in-world метка.
    storyTimeOrdinal: z.number().int().nullable().default(null),
    status: storyEventStatusSchema,
    summary: trimmedStringSchema.min(1).max(5000),
    sourceMessageId: storyIdSchema.nullable(),
    attributes: jsonValueSchema,
    // Модель знания события (0049): кто знает, что это произошло. all=true — мирознаемое; иначе о нём
    // знают только holders (свидетели сцены). Дефолт мирознаемый — data-safe для старых строк.
    reachJson: storyReachSchema.default({ all: true, holders: [] }),
    entityLinks: z.array(storyCodexEventEntityLinkDtoSchema).max(200),
    createdAt: isoTimestampSchema,
  })
  .strict();

export const storyCodexRelationDtoSchema = z
  .object({
    id: storyIdSchema,
    projectId: storyIdSchema,
    // source = holder: связь односторонняя, от лица holder'а (Ф2).
    sourceEntityId: storyIdSchema,
    targetEntityId: storyIdSchema,
    relationType: trimmedStringSchema.min(1).max(160),
    status: storyRelationStatusSchema,
    reachJson: storyReachSchema,
    attributes: jsonValueSchema,
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict();

// История связи (Ф2b): снимок состояния связи в точке хронологии, где сцена её изменила.
export const storyRelationHistoryOpSchema = z.enum(['create', 'update']);

export const storyRelationHistoryEntryDtoSchema = z
  .object({
    id: storyIdSchema,
    projectId: storyIdSchema,
    relationId: storyIdSchema,
    // Структурная позиция правки в хронологии (= ординал сцены, Ф0).
    storyTimeOrdinal: z.number().int(),
    sourceSessionId: storyIdSchema,
    sourceSceneKey: trimmedStringSchema.max(500),
    op: storyRelationHistoryOpSchema,
    relationType: trimmedStringSchema.min(1).max(160),
    reachJson: storyReachSchema,
    summary: trimmedStringSchema.max(5000).nullable().default(null),
    createdAt: isoTimestampSchema,
  })
  .strict();

// История атрибута (Fix 10-real Шаг 2): снапшот значения durable-атрибута сущности в точке
// хронологии, где сцена его изменила. Зеркалит storyRelationHistoryEntryDtoSchema, но ключ снимка —
// (entityId, attributeKey), а поля-значения обычный текст (без jsonb-reach).
export const storyAttributeHistoryEntryDtoSchema = z
  .object({
    id: storyIdSchema,
    projectId: storyIdSchema,
    entityId: storyIdSchema,
    attributeKey: trimmedStringSchema.min(1).max(160),
    // Структурная позиция правки в хронологии (= ординал сцены, Ф0).
    storyTimeOrdinal: z.number().int(),
    sourceSessionId: storyIdSchema,
    sourceSceneKey: trimmedStringSchema.max(500),
    op: storyRelationHistoryOpSchema,
    value: trimmedStringSchema.min(1).max(2000),
    visibility: storyAttributeVisibilitySchema,
    note: trimmedStringSchema.max(5000).nullable().default(null),
    createdAt: isoTimestampSchema,
  })
  .strict();

export type StoryEntityKindId = z.output<typeof storyEntityKindIdSchema>;

/**
 * Единый человекочитаемый лейбл вида сущности в ЕДИНСТВЕННОМ числе («одна сущность такого вида») —
 * для шапок карточек предложений соавтора и пикера вида в диалоге создания. Групповые заголовки TOC
 * кодекса используют СВОЙ набор во множественном числе (story-entity-wiki-model CODEX_KIND_LABELS).
 */
export const STORY_ENTITY_KIND_LABELS: Record<StoryEntityKindId, string> = {
  character: 'Персонаж',
  location: 'Локация',
  faction: 'Группа',
  item: 'Предмет',
  quest: 'Сюжетная линия',
  rule: 'Факт канона',
  species: 'Вид существ',
  'magic-system': 'Магическая система',
};

export type StoryAttributeVisibility = z.output<typeof storyAttributeVisibilitySchema>;
export type StoryAttributeVisibilityMap = z.output<typeof storyAttributeVisibilityMapSchema>;
export type StoryEntityStatus = z.output<typeof storyEntityStatusSchema>;
export type StoryEventStatus = z.output<typeof storyEventStatusSchema>;
export type StoryRelationStatus = z.output<typeof storyRelationStatusSchema>;
export type StoryCodexEntityKindDto = z.output<typeof storyCodexEntityKindDtoSchema>;
export type StoryCodexEntityDto = z.output<typeof storyCodexEntityDtoSchema>;
export type StoryCodexEventEntityLinkDto = z.output<typeof storyCodexEventEntityLinkDtoSchema>;
export type StoryCodexEventDto = z.output<typeof storyCodexEventDtoSchema>;
export type StoryCodexRelationDto = z.output<typeof storyCodexRelationDtoSchema>;
export type StoryRelationHistoryOp = z.output<typeof storyRelationHistoryOpSchema>;
export type StoryRelationHistoryEntryDto = z.output<typeof storyRelationHistoryEntryDtoSchema>;
export type StoryAttributeHistoryEntryDto = z.output<typeof storyAttributeHistoryEntryDtoSchema>;

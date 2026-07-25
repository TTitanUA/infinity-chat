import { z } from 'zod';
import {
  storyCompletionGatheringSchema,
  storyCompletionReviewPacketSchema,
} from './story-completion';

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);
const storyIdListSchema = (maxItems: number) =>
  z
    .array(trimmedStringSchema)
    .max(maxItems)
    .default([])
    .transform((values) => uniqueNonEmpty(values))
    .pipe(z.array(storyIdSchema).max(maxItems));

// 'completing' — идёт посекционный сбор итогов сцены (экран завершения): ходы и правки сцены
// заблокированы; выход — отмена сбора (→ playing) или финализация (→ completed).
export const storyScenePhaseSchema = z.enum(['draft', 'ready', 'playing', 'completing', 'completed']);
export const storyScenePlayerRoleModeSchema = z.enum(['character', 'director']);

// Оркестрационные шкалы актёра (переехали сюда с удалённой карточки персонажа-агента):
// initiative — насколько охотно НПС берёт слово, когда к нему не обратились напрямую;
// voice — многословность/длина реплик (форма генерации, не контентный канал).
export const storyInitiativeScaleValues = ['low', 'med', 'high'] as const;
export const storyInitiativeScaleSchema = z.enum(storyInitiativeScaleValues);
export type StoryInitiativeScale = z.output<typeof storyInitiativeScaleSchema>;

export const storyVoiceScaleValues = ['terse', 'natural', 'verbose'] as const;
export const storyVoiceScaleSchema = z.enum(storyVoiceScaleValues);
export type StoryVoiceScale = z.output<typeof storyVoiceScaleSchema>;

export const storySceneTempoSchema = z.enum(['auto', 'slow', 'steady', 'fast']);

// № 4/B2: «живость массовки» — верхняя граница реагирующих НПС на ход. Дефолт 3 (раньше был
// хардкод 2, из-за чего в сцене на 3+ НПС говорили только двое). Адресованные по имени переживают
// кап всегда; планировщик и так сам ограничивает число говорящих — это лишь потолок.
export const STORY_SCENE_MAX_REACTORS_DEFAULT = 3;
export const STORY_SCENE_MAX_REACTORS_MIN = 1;
export const STORY_SCENE_MAX_REACTORS_MAX = 8;

export const defaultStorySceneDirection = {
  tempo: 'auto',
  toneTags: [],
  notes: '',
  maxReactors: STORY_SCENE_MAX_REACTORS_DEFAULT,
} as const;

export const storySceneDirectionSchema = z
  .object({
    tempo: storySceneTempoSchema.default(defaultStorySceneDirection.tempo),
    toneTags: z
      .array(trimmedStringSchema.max(60))
      .max(12)
      .default([])
      .transform((values) => uniqueNonEmpty(values)),
    notes: trimmedStringSchema.max(2000).default(defaultStorySceneDirection.notes),
    maxReactors: z
      .number()
      .int()
      .min(STORY_SCENE_MAX_REACTORS_MIN)
      .max(STORY_SCENE_MAX_REACTORS_MAX)
      .default(defaultStorySceneDirection.maxReactors),
  })
  .strict()
  .default({
    tempo: defaultStorySceneDirection.tempo,
    toneTags: [],
    notes: defaultStorySceneDirection.notes,
    maxReactors: defaultStorySceneDirection.maxReactors,
  });

export const defaultStoryScenePlayerRole = {
  playerRoleEntityId: null,
  playerRoleInstructions:
    'Игрок направляет решения и внимание сцены, но не получает автоматический контроль над телом конкретного персонажа.',
  playerRoleLabel: 'Режиссер',
  playerRoleMode: 'director',
} as const;

export const storySceneSoftLengthTargetSchema = z
  .object({
    unit: z.enum(['turns', 'words']).default('turns'),
    value: z.number().int().nonnegative().nullable().default(null),
    note: trimmedStringSchema.max(1000).default(''),
  })
  .strict()
  .default({
    unit: 'turns',
    value: null,
    note: '',
  });

export const storySceneReferencesSchema = z
  .object({
    fileIds: storyIdListSchema(200),
    memoryItemIds: storyIdListSchema(200),
    storyEntityIds: storyIdListSchema(200),
    storyEventIds: storyIdListSchema(200),
  })
  .strict()
  .default({
    fileIds: [],
    memoryItemIds: [],
    storyEntityIds: [],
    storyEventIds: [],
  });

export const storySceneActorControllerSchema = z.enum(['player', 'ai-personal']);

export const storySceneActorPositionSchema = z
  .object({
    // Стартовая поза/якорь актора. Прежнее `where` (дубль локации) выпилено в Ф7.
    pose: trimmedStringSchema.min(1).max(200),
  })
  .strict();

export const storySceneActorSchema = z
  .object({
    entityId: storyIdSchema,
    controller: storySceneActorControllerSchema,
    roleLabel: trimmedStringSchema.max(240).default(''),
    instructions: trimmedStringSchema.max(2000).default(''),
    // Начальные цели персонажа на эту сцену (Ф4.3): посеваются в приватный scene.goals на старте,
    // дальше эволюционируют 9a-экстрактом. Отдельны от авторских persona.goals (стоящая база).
    goals: z
      .array(trimmedStringSchema.max(240))
      .max(10)
      .default([])
      .transform((values) => uniqueNonEmpty(values)),
    // Стартовая позиция персонажа на сцену: посевается в наблюдаемый scene.positions на старте,
    // дальше эволюционирует 9a-экстрактом. Опускается, когда автор её не задал.
    position: storySceneActorPositionSchema.optional(),
    // Стартовые теги-состояния (настроение/одежда/состояние): посеваются в наблюдаемый
    // scene.conditions (по тегу, since 0). Автор-лимит 10; рантайм режет до окна на персонажа.
    conditions: z
      .array(trimmedStringSchema.max(80))
      .max(10)
      .default([])
      .transform((values) => uniqueNonEmpty(values)),
    // Оркестрационные ручки хода — per-scene (переехали с удалённой карточки персонажа-агента).
    // initiative/voice правят фокус/длину реплики; boundaries — границы/табу именно на эту сцену
    // (стоящие границы персонажа живут в атрибуте attributes.boundaries и доезжают через профиль).
    initiative: storyInitiativeScaleSchema.default('med'),
    voice: storyVoiceScaleSchema.default('natural'),
    boundaries: z
      .array(trimmedStringSchema.max(240))
      .max(10)
      .default([])
      .transform((values) => uniqueNonEmpty(values)),
  })
  .strict();

const storyScenePreparationBaseSchema = z
  .object({
    confirmed: z.boolean().default(false),
    confirmedAt: trimmedStringSchema.nullable().default(null),
    location: trimmedStringSchema.max(500).default(''),
    // Привязка сцены к сущности-локации кодекса (gripe № 11). `location` (строка) остаётся как
    // человекочитаемый ярлык/имя места (его читают нарратор/планнер/НПС и динамическое состояние
    // сцены); `locationEntityId` — реальная связь с миром: по нему атрибуты локации доезжают в
    // контекст хода. null → старое поведение (только свободный текст). См. `playerRoleEntityId`.
    locationEntityId: storyIdSchema.nullable().default(null),
    participants: storyIdListSchema(50),
    actors: z
      .array(storySceneActorSchema)
      .max(50)
      .default([])
      .transform((actors) => uniqueStorySceneActors(actors)),
    openingSituation: trimmedStringSchema.max(5000).default(''),
    possibleDevelopments: z
      .array(trimmedStringSchema.max(1000))
      .max(20)
      .default([])
      .transform((values) => uniqueNonEmpty(values)),
    playerRoleMode: storyScenePlayerRoleModeSchema.default(
      defaultStoryScenePlayerRole.playerRoleMode,
    ),
    playerRoleEntityId: storyIdSchema
      .nullable()
      .default(defaultStoryScenePlayerRole.playerRoleEntityId),
    playerRoleLabel: trimmedStringSchema
      .max(240)
      .default(defaultStoryScenePlayerRole.playerRoleLabel),
    playerRoleInstructions: trimmedStringSchema
      .max(2000)
      .default(defaultStoryScenePlayerRole.playerRoleInstructions),
    sceneDirection: storySceneDirectionSchema,
    softLengthTarget: storySceneSoftLengthTargetSchema,
    references: storySceneReferencesSchema,
  })
  .strict();

export const confirmedStoryScenePreparationSchema = z
  .preprocess(migrateLegacyScenePreparation, storyScenePreparationBaseSchema)
  .superRefine((input, ctx) => {
    addConfirmedPreparationIssues(input, ctx);
  });

export const storyScenePreparationSchema = z
  .preprocess(migrateLegacyScenePreparation, storyScenePreparationBaseSchema)
  .superRefine((input, ctx) => {
    if (!input.confirmed) {
      return;
    }

    addConfirmedPreparationIssues(input, ctx);
  });

const storySceneDraftPreparationPayloadSchema = storyScenePreparationBaseSchema
  .omit({
    confirmed: true,
    confirmedAt: true,
  })
  .strict();
const normalizedStorySceneDraftPreparationPayloadSchema = storySceneDraftPreparationPayloadSchema
  .extend({
    confirmed: z.literal(false).default(false),
    confirmedAt: z.null().default(null),
  })
  .strict();

export const storySceneDraftPreparationInputSchema = z
  .union([
    storySceneDraftPreparationPayloadSchema,
    normalizedStorySceneDraftPreparationPayloadSchema,
  ])
  .transform((input) =>
    storyScenePreparationSchema.parse({
      ...input,
      confirmed: false,
      confirmedAt: null,
    }),
  );

export const storySceneSessionSettingsSchema = z
  .object({
    sessionKind: z.literal('scene'),
    phase: storyScenePhaseSchema.default('draft'),
    preparationRequired: z.boolean().default(true),
    sceneSetup: storyScenePreparationSchema.optional(),
    readyAt: trimmedStringSchema.optional(),
    completedAt: trimmedStringSchema.optional(),
    completionReview: storyCompletionReviewPacketSchema.optional(),
    // Посекционный сбор завершения: существует ТОЛЬКО в фазе 'completing' (старт создаёт,
    // отмена/финализация удаляют).
    completionGathering: storyCompletionGatheringSchema.optional(),
  })
  .strict();

export type StoryScenePreparation = z.output<typeof storyScenePreparationSchema>;
export type StorySceneSessionSettings = z.output<typeof storySceneSessionSettingsSchema>;
export type StorySceneActor = z.output<typeof storySceneActorSchema>;
export type StorySceneActorPosition = z.output<typeof storySceneActorPositionSchema>;
export type StorySceneActorController = z.output<typeof storySceneActorControllerSchema>;
export type StoryScenePlayerRoleMode = z.output<typeof storyScenePlayerRoleModeSchema>;
export type StorySceneDirection = z.output<typeof storySceneDirectionSchema>;
export type StorySceneTempo = z.output<typeof storySceneTempoSchema>;

export function createDefaultStorySceneSettings(): StorySceneSessionSettings {
  return {
    sessionKind: 'scene',
    phase: 'draft',
    preparationRequired: true,
  };
}

function uniqueNonEmpty(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

/**
 * Backward-compat: старые сцены хранили отдельный список `npcAgents` (дополнительные AI-персонажи).
 * Поле снято — каждый AI-персонаж теперь обычный актёр с controller `ai-personal`. При чтении
 * persisted-сцены сворачиваем legacy `npcAgents` в `actors` (по entityId, без дублей) и отбрасываем
 * само поле, чтобы strict-parse не падал на снятом ключе. Подтверждённые сцены уже держат этих
 * актёров, поэтому для них слияние — no-op.
 *
 * Также всегда пересчитываем `playerRoleMode`: режим больше не хранится как независимый выбор, а
 * выводится из `playerRoleEntityId` (заполнен → 'character', иначе → 'director'). Это нужно
 * применять к любой записи безусловно, а не только когда есть legacy `npcAgents` — иначе старые
 * персистентные сцены с `observer`/`custom` падают на новом узком enum при strict-parse.
 */
function migrateLegacyScenePreparation(input: unknown): unknown {
  if (!isRecord(input)) {
    return input;
  }

  const { npcAgents, ...rest } = input;
  const actors: unknown[] = Array.isArray(rest.actors) ? [...rest.actors] : [];

  if (Array.isArray(npcAgents)) {
    const knownEntityIds = new Set(
      actors.flatMap((actor) =>
        isRecord(actor) && typeof actor.entityId === 'string' ? [actor.entityId] : [],
      ),
    );

    for (const agent of npcAgents) {
      if (!isRecord(agent) || typeof agent.entityId !== 'string') {
        continue;
      }

      const entityId = agent.entityId.trim();

      if (entityId.length === 0 || knownEntityIds.has(entityId)) {
        continue;
      }

      knownEntityIds.add(entityId);
      actors.push({ controller: 'ai-personal', entityId });
    }
  }

  const playerRoleEntityId =
    typeof rest.playerRoleEntityId === 'string' && rest.playerRoleEntityId.trim().length > 0
      ? rest.playerRoleEntityId.trim()
      : null;
  const playerRoleMode = playerRoleEntityId === null ? 'director' : 'character';
  const locationEntityId =
    typeof rest.locationEntityId === 'string' && rest.locationEntityId.trim().length > 0
      ? rest.locationEntityId.trim()
      : null;

  return { ...rest, actors, playerRoleMode, locationEntityId };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function uniqueStorySceneActors(
  actors: readonly z.output<typeof storySceneActorSchema>[],
): z.output<typeof storySceneActorSchema>[] {
  const seen = new Set<string>();
  const uniqueActors: z.output<typeof storySceneActorSchema>[] = [];

  for (const actor of actors) {
    if (seen.has(actor.entityId)) {
      continue;
    }

    seen.add(actor.entityId);
    uniqueActors.push(actor);
  }

  return uniqueActors;
}

function addConfirmedPreparationIssues(
  input: z.output<typeof storyScenePreparationBaseSchema>,
  ctx: z.RefinementCtx,
): void {
  if (input.location.length === 0) {
    ctx.addIssue({
      code: 'custom',
      message: 'Scene location is required before confirmation.',
      path: ['location'],
    });
  }

  if (input.participants.length === 0) {
    ctx.addIssue({
      code: 'custom',
      message: 'At least one participant is required before confirmation.',
      path: ['participants'],
    });
  }

  if (input.openingSituation.length === 0) {
    ctx.addIssue({
      code: 'custom',
      message: 'Opening situation is required before confirmation.',
      path: ['openingSituation'],
    });
  }
}

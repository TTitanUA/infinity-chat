import { z } from 'zod';

import {
  storyParameterGenreValues,
  storyParameterNsfwGenreValues,
  storyParameterPaceValues,
  storyParameterToneValues,
  type StoryParameterGenreValue,
  type StoryParameterPaceValue,
  type StoryParameterToneValue,
} from './story-parameters-vocabulary';

export * from './story-parameters-vocabulary';
export const storyParameterGenreSchema = z.enum(storyParameterGenreValues);
export const storyParameterToneSchema = z.enum(storyParameterToneValues);
export const storyParameterPaceSchema = z.enum(storyParameterPaceValues);
export const storyParameterPerspectiveSchema = z.enum([
  'first-person',
  'second-person',
  'third-person-limited',
  'third-person-multiple',
]);
export const storyParameterDetailLevelSchema = z.enum(['concise', 'balanced', 'dense']);
export const storyParameterAgencyModeSchema = z.enum(['guided', 'hybrid', 'open']);
export const storyParameterRatingSchema = z.enum(['general', 'teen', 'mature']);

export const defaultStoryParameterGenreDynamics = {
  baseline: 'Повседневная интерактивная проза с человеческим конфликтом и выбранным тоном.',
  latentLayer: 'Скрытый жанровый слой может проявляться, но не доминирует без причины.',
  escalationTriggers:
    'эскалация конфликта; опасный выбор игрока; нарушение запрета; сознательное движение к тайне',
  deescalationTriggers:
    'примирение; честный разговор; отказ от мести; забота и восстановление доверия',
  upperBound: 'Жанр может темнеть до заявленной верхней границы только по последствиям решений.',
  narratorRule:
    'Не нагнетать скрытый жанр без сюжетного триггера в текущей сцене; спокойные сцены держать в базовом тоне.',
} as const;

export const storyParameterGenreDynamicsSchema = z
  .object({
    baseline: z.string().trim().max(2000).default(defaultStoryParameterGenreDynamics.baseline),
    latentLayer: z
      .string()
      .trim()
      .max(2000)
      .default(defaultStoryParameterGenreDynamics.latentLayer),
    escalationTriggers: z
      .string()
      .trim()
      .max(2000)
      .default(defaultStoryParameterGenreDynamics.escalationTriggers),
    deescalationTriggers: z
      .string()
      .trim()
      .max(2000)
      .default(defaultStoryParameterGenreDynamics.deescalationTriggers),
    upperBound: z.string().trim().max(2000).default(defaultStoryParameterGenreDynamics.upperBound),
    narratorRule: z
      .string()
      .trim()
      .max(2000)
      .default(defaultStoryParameterGenreDynamics.narratorRule),
  })
  .strict();

export const storyParametersSchema = z
  .object({
    genres: z.array(storyParameterGenreSchema).min(1).max(8).default(['Слайс-оф-лайф']),
    toneTags: z.array(storyParameterToneSchema).min(1).max(8).default(['Тёплый', 'Уютный']),
    pace: storyParameterPaceSchema.default('Размеренный'),
    perspective: storyParameterPerspectiveSchema.default('third-person-limited'),
    detailLevel: storyParameterDetailLevelSchema.default('balanced'),
    agencyMode: storyParameterAgencyModeSchema.default('hybrid'),
    rating: storyParameterRatingSchema.default('teen'),
    genreDynamics: storyParameterGenreDynamicsSchema.default(defaultStoryParameterGenreDynamics),
    notes: z.string().trim().max(5000).default(''),
  })
  .strict();

const legacyStoryParameterGenreMap = {
  'coming-of-age': 'Подростковая проза (YA)',
  'dark-fantasy': 'Тёмное фэнтези',
  'domestic-fantasy': 'Магический реализм',
  'family-drama': 'Драма',
  mystery: 'Мистика',
  'psychological-prose': 'Драма',
  romance: 'Любовный роман',
  'slice-of-life': 'Слайс-оф-лайф',
  'soft-adventure': 'Приключения',
} as const satisfies Record<string, StoryParameterGenreValue>;

const legacyStoryParameterToneMap = {
  'dark-undertone': 'Мрачный',
  cozy: 'Уютный',
  humorous: 'Юмористический',
  ironic: 'Ироничный',
  melancholic: 'Меланхоличный',
  realistic: 'Отстранённый',
  'tense-undertone': 'Тревожный',
  warm: 'Тёплый',
} as const satisfies Record<string, StoryParameterToneValue>;

const legacyStoryParameterPaceMap = {
  balanced: 'Размеренный',
  dynamic: 'Быстрый',
  slow: 'Медленный',
} as const satisfies Record<string, StoryParameterPaceValue>;

export const storyParametersInputSchema = z.unknown().transform((value, ctx) => {
  const parsed = parseStoryParametersLenient(value);

  if (parsed.success) {
    return parsed.data;
  }

  ctx.addIssue({
    code: 'custom',
    message: parsed.error.issues[0]?.message ?? 'Invalid story parameters.',
  });

  return z.NEVER;
});

export type StoryParameters = z.output<typeof storyParametersSchema>;

export function createDefaultStoryParameters(): StoryParameters {
  return storyParametersSchema.parse({});
}

export function normalizeStoryParameters(value: unknown): StoryParameters {
  const parsed = parseStoryParametersLenient(value);

  return parsed.success ? parsed.data : createDefaultStoryParameters();
}

export function isStoryParameterGenreNsfw(value: StoryParameterGenreValue): boolean {
  return (storyParameterNsfwGenreValues as readonly string[]).includes(value);
}

function parseStoryParametersLenient(
  value: unknown,
): ReturnType<typeof storyParametersSchema.safeParse> {
  const strictParsed = storyParametersSchema.safeParse(value);

  if (strictParsed.success || !isRecord(value)) {
    return strictParsed;
  }

  const defaults = createDefaultStoryParameters();
  const candidate = {
    agencyMode: value.agencyMode ?? defaults.agencyMode,
    detailLevel: value.detailLevel ?? defaults.detailLevel,
    genreDynamics: coerceStoryParameterGenreDynamics(value.genreDynamics, defaults.genreDynamics),
    genres: coerceStoryParameterList(value.genres, defaults.genres, coerceStoryParameterGenre),
    notes: value.notes ?? defaults.notes,
    pace: coerceStoryParameterValue(value.pace, defaults.pace, coerceStoryParameterPace),
    perspective: value.perspective ?? defaults.perspective,
    rating: value.rating ?? defaults.rating,
    toneTags: coerceStoryParameterList(value.toneTags, defaults.toneTags, coerceStoryParameterTone),
  };

  return storyParametersSchema.safeParse(candidate);
}

function coerceStoryParameterList<TValue extends string>(
  value: unknown,
  defaultValue: readonly TValue[],
  coerceValue: (value: string) => TValue | null,
): readonly TValue[] | unknown {
  if (value === undefined) {
    return defaultValue;
  }

  if (!Array.isArray(value)) {
    return value;
  }

  return uniqueNonEmpty(value.filter(isString).map((entry) => coerceValue(entry) ?? ''));
}

function coerceStoryParameterValue<TValue extends string>(
  value: unknown,
  defaultValue: TValue,
  coerceValue: (value: string) => TValue | null,
): TValue | unknown {
  if (value === undefined) {
    return defaultValue;
  }

  return typeof value === 'string' ? (coerceValue(value) ?? value) : value;
}

function coerceStoryParameterGenreDynamics(
  value: unknown,
  defaultValue: StoryParameters['genreDynamics'],
): unknown {
  if (value === undefined) {
    return defaultValue;
  }

  if (!isRecord(value)) {
    return value;
  }

  return {
    baseline: value.baseline ?? defaultValue.baseline,
    deescalationTriggers: value.deescalationTriggers ?? defaultValue.deescalationTriggers,
    escalationTriggers: value.escalationTriggers ?? defaultValue.escalationTriggers,
    latentLayer: value.latentLayer ?? defaultValue.latentLayer,
    narratorRule: value.narratorRule ?? defaultValue.narratorRule,
    upperBound: value.upperBound ?? defaultValue.upperBound,
  };
}

function coerceStoryParameterGenre(value: string): StoryParameterGenreValue | null {
  if ((storyParameterGenreValues as readonly string[]).includes(value)) {
    return value as StoryParameterGenreValue;
  }

  return (legacyStoryParameterGenreMap as Record<string, StoryParameterGenreValue>)[value] ?? null;
}

function coerceStoryParameterTone(value: string): StoryParameterToneValue | null {
  if ((storyParameterToneValues as readonly string[]).includes(value)) {
    return value as StoryParameterToneValue;
  }

  return (legacyStoryParameterToneMap as Record<string, StoryParameterToneValue>)[value] ?? null;
}

function coerceStoryParameterPace(value: string): StoryParameterPaceValue | null {
  if ((storyParameterPaceValues as readonly string[]).includes(value)) {
    return value as StoryParameterPaceValue;
  }

  return (legacyStoryParameterPaceMap as Record<string, StoryParameterPaceValue>)[value] ?? null;
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function uniqueNonEmpty(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

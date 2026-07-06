import { describe, expect, it } from 'vitest';
import {
  createDefaultStoryParameters,
  isStoryParameterGenreNsfw,
  normalizeStoryParameters,
  storyParameterGenreValues,
  storyParameterGenreVocabulary,
  storyParameterNsfwGenreValues,
  storyParameterPaceValues,
  storyParameterPaceVocabulary,
  storyParameterToneValues,
  storyParameterToneVocabulary,
  storyParametersInputSchema,
} from '@shared/story-parameters-settings';
import {
  storyParameterGenreVocabulary as directStoryParameterGenreVocabulary,
  storyParameterNsfwGenreValues as directStoryParameterNsfwGenreValues,
  storyParameterPaceVocabulary as directStoryParameterPaceVocabulary,
  storyParameterToneVocabulary as directStoryParameterToneVocabulary,
} from '@shared/story-parameters-vocabulary';

describe('story parameters settings contracts', () => {
  it('creates current Story parameter defaults', () => {
    expect(createDefaultStoryParameters()).toMatchObject({
      agencyMode: 'hybrid',
      detailLevel: 'balanced',
      genres: ['Слайс-оф-лайф'],
      pace: 'Размеренный',
      perspective: 'third-person-limited',
      rating: 'teen',
      toneTags: ['Тёплый', 'Уютный'],
    });
  });

  it('normalizes legacy parameter ids into current vocabulary values', () => {
    expect(
      normalizeStoryParameters({
        agencyMode: 'open',
        detailLevel: 'dense',
        genres: ['slice-of-life', 'romance', 'slice-of-life'],
        notes: ' держать тон ',
        pace: 'dynamic',
        perspective: 'first-person',
        rating: 'mature',
        toneTags: ['warm', 'cozy', 'warm'],
      }),
    ).toMatchObject({
      agencyMode: 'open',
      detailLevel: 'dense',
      genres: ['Слайс-оф-лайф', 'Любовный роман'],
      notes: 'держать тон',
      pace: 'Быстрый',
      perspective: 'first-person',
      rating: 'mature',
      toneTags: ['Тёплый', 'Уютный'],
    });
  });

  it('drops a vestigial genreDynamics block from old stored parameters without failing to parse', () => {
    const legacyStoredParameters = {
      agencyMode: 'hybrid',
      detailLevel: 'balanced',
      genreDynamics: {
        baseline: 'Повседневная интерактивная проза с человеческим конфликтом и выбранным тоном.',
        latentLayer: 'Скрытый жанровый слой может проявляться, но не доминирует без причины.',
        escalationTriggers:
          'эскалация конфликта; опасный выбор игрока; нарушение запрета; сознательное движение к тайне',
        deescalationTriggers:
          'примирение; честный разговор; отказ от мести; забота и восстановление доверия',
        upperBound:
          'Жанр может темнеть до заявленной верхней границы только по последствиям решений.',
        narratorRule:
          'Не нагнетать скрытый жанр без сюжетного триггера в текущей сцене; спокойные сцены держать в базовом тоне.',
      },
      genres: ['Слайс-оф-лайф'],
      notes: '',
      pace: 'Размеренный',
      perspective: 'third-person-limited',
      rating: 'teen',
      toneTags: ['Тёплый', 'Уютный'],
    };

    const parsed = storyParametersInputSchema.safeParse(legacyStoredParameters);

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).not.toHaveProperty('genreDynamics');
    }

    const normalized = normalizeStoryParameters(legacyStoredParameters);

    expect(normalized).not.toHaveProperty('genreDynamics');
    expect(normalized).toMatchObject({
      agencyMode: 'hybrid',
      detailLevel: 'balanced',
      genres: ['Слайс-оф-лайф'],
      pace: 'Размеренный',
      perspective: 'third-person-limited',
      rating: 'teen',
      toneTags: ['Тёплый', 'Уютный'],
    });
  });

  it('reports invalid parameter input through the input schema', () => {
    const parsed = storyParametersInputSchema.safeParse({
      genres: [],
      pace: 'not-a-pace',
      toneTags: [],
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toBeTruthy();
  });

  it('keeps NSFW genre metadata consistent with the vocabulary', () => {
    const nsfwVocabularyValues = storyParameterGenreVocabulary
      .filter((entry) => entry.nsfw === true)
      .map((entry) => entry.value);

    expect(nsfwVocabularyValues).toEqual([...storyParameterNsfwGenreValues]);
    expect(isStoryParameterGenreNsfw('Эротика')).toBe(true);
    expect(isStoryParameterGenreNsfw('Слайс-оф-лайф')).toBe(false);
  });

  it('keeps vocabulary metadata aligned with schema value tuples', () => {
    expect(storyParameterGenreVocabulary.map((entry) => entry.value)).toEqual([
      ...storyParameterGenreValues,
    ]);
    expect(storyParameterToneVocabulary.map((entry) => entry.value)).toEqual([
      ...storyParameterToneValues,
    ]);
    expect(storyParameterPaceVocabulary.map((entry) => entry.value)).toEqual([
      ...storyParameterPaceValues,
    ]);
  });

  it('keeps vocabulary available from the direct module and compatibility entrypoint', () => {
    expect(storyParameterGenreVocabulary).toBe(directStoryParameterGenreVocabulary);
    expect(storyParameterToneVocabulary).toBe(directStoryParameterToneVocabulary);
    expect(storyParameterPaceVocabulary).toBe(directStoryParameterPaceVocabulary);
    expect(storyParameterNsfwGenreValues).toBe(directStoryParameterNsfwGenreValues);
  });
});

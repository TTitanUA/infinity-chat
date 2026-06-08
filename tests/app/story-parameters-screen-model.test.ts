import { createDefaultStoryParameters, type StoryParameters } from '@shared/story-settings';
import {
  createParametersProposalRows,
  createStoryParametersSummaryRows,
  filterOptionsForProject,
  formatGenreDynamicsSummary,
  genreOptions,
  getStoryParametersErrorMessage,
  groupOptionsByCategory,
  normalizeParametersForProject,
  type ParameterOption,
} from '@features/story/story-parameters-screen-model';
import { describe, expect, it } from 'vitest';

describe('story parameters screen model', () => {
  it('filters and groups parameter options for project safety', () => {
    const safeGenreOptions = filterOptionsForProject(genreOptions, false);

    expect(genreOptions.some((option) => option.nsfw === true)).toBe(true);
    expect(safeGenreOptions.some((option) => option.nsfw === true)).toBe(false);
    expect(filterOptionsForProject(genreOptions, true)).toBe(genreOptions);

    const grouped = groupOptionsByCategory([
      { category: 'One', hint: 'First', id: 'a', label: 'A' },
      { category: 'One', hint: 'Second', id: 'b', label: 'B' },
      { hint: 'Fallback', id: 'c', label: 'C' },
    ] satisfies readonly ParameterOption<'a' | 'b' | 'c'>[]);

    expect(grouped).toEqual([
      {
        category: 'One',
        options: [
          { category: 'One', hint: 'First', id: 'a', label: 'A' },
          { category: 'One', hint: 'Second', id: 'b', label: 'B' },
        ],
      },
      {
        category: 'Общее',
        options: [{ hint: 'Fallback', id: 'c', label: 'C' }],
      },
    ]);
  });

  it('creates summary and proposal rows with screen labels', () => {
    const previous = createDefaultStoryParameters();
    const next: StoryParameters = {
      ...previous,
      agencyMode: 'open',
      detailLevel: 'dense',
      genreDynamics: {
        ...previous.genreDynamics,
        baseline: 'уютная бытовая драма',
        latentLayer: 'мистика подъезда',
      },
      genres: ['Фэнтези', 'Драма'],
      notes: 'Не перегонять историю в экшен.',
      pace: 'Быстрый',
      perspective: 'first-person',
      rating: 'mature',
      toneTags: ['Тёплый', 'Мрачный'],
    };

    expect(createStoryParametersSummaryRows(next)).toEqual(
      expect.arrayContaining([
        { label: 'Жанры', value: 'Фэнтези, Драма' },
        { label: 'Подача', value: 'Быстрый' },
        { label: 'Камера', value: 'Первое лицо' },
        { label: 'Свобода игрока', value: 'Свободно' },
        { label: 'Динамика жанра', value: 'уютная бытовая драма / мистика подъезда' },
      ]),
    );
    expect(formatGenreDynamicsSummary({ ...next.genreDynamics, baseline: '' })).toBe(
      'мистика подъезда',
    );

    const proposalRows = createParametersProposalRows(previous, next);

    expect(proposalRows).toEqual(
      expect.arrayContaining([
        { after: 'Фэнтези, Драма', before: 'Слайс-оф-лайф', label: 'Жанры' },
        { after: 'Быстрый', before: 'Размеренный', label: 'Темп' },
        { after: 'Взрослый', before: 'Подростковый', label: 'Возрастная рамка' },
        { after: 'Не перегонять историю в экшен.', before: 'Пусто', label: 'Заметки' },
      ]),
    );
    expect(createParametersProposalRows(previous, previous)).toEqual([
      { after: 'Без изменений', before: 'Без изменений', label: 'Параметры' },
    ]);
  });

  it('normalizes project parameters and save errors without React state', () => {
    const defaults = createDefaultStoryParameters();

    expect(
      normalizeParametersForProject({ ...defaults, genres: ['Фэнтези', 'Эротика'] }, false).genres,
    ).toEqual(['Фэнтези']);
    expect(
      normalizeParametersForProject({ ...defaults, genres: ['Эротика'] }, false).genres,
    ).toEqual(defaults.genres);
    expect(
      normalizeParametersForProject({ ...defaults, genres: ['Фэнтези', 'Эротика'] }, true).genres,
    ).toEqual(['Фэнтези', 'Эротика']);
    expect(getStoryParametersErrorMessage(new Error('save failed'))).toBe('save failed');
    expect(getStoryParametersErrorMessage({})).toBe('Не удалось сохранить параметры истории.');
  });
});

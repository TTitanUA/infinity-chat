import {
  createDefaultStoryParameters,
  isStoryParameterGenreNsfw,
  normalizeStoryParameters,
  storyParameterGenreVocabulary,
  storyParameterPaceVocabulary,
  storyParameterPresets,
  storyParameterToneVocabulary,
  type StoryParameterPreset,
  type StoryParameterVocabularyEntry,
  type StoryParameters,
} from '@shared/story-settings';

export type ParametersProposal = {
  readonly rows: readonly ParametersProposalRow[];
  readonly summary: string;
  readonly nextParameters: StoryParameters;
};

export type ParametersProposalRow = {
  readonly after: string;
  readonly before: string;
  readonly label: string;
};

export type ParameterOption<T extends string> = {
  readonly category?: string;
  readonly hint: string;
  readonly id: T;
  readonly label: string;
  readonly nsfw?: boolean;
};

export type GenreDynamicField = {
  readonly hint: string;
  readonly key: keyof StoryParameters['genreDynamics'];
  readonly label: string;
};

export type StoryParametersSummaryRow = {
  readonly label: string;
  readonly value: string;
};

export const genreOptions = createVocabularyOptions(storyParameterGenreVocabulary);
export const toneOptions = createVocabularyOptions(storyParameterToneVocabulary);
export const paceOptions = createVocabularyOptions(storyParameterPaceVocabulary);

export const perspectiveOptions = [
  { id: 'first-person', label: 'Первое лицо', hint: 'я-повествование' },
  { id: 'second-person', label: 'Второе лицо', hint: 'прямое обращение к игроку' },
  { id: 'third-person-limited', label: 'Третье лицо', hint: 'фокус на одном герое' },
  { id: 'third-person-multiple', label: 'Несколько фокусов', hint: 'переключение между героями' },
] satisfies readonly ParameterOption<StoryParameters['perspective']>[];

export const detailLevelOptions = [
  { id: 'concise', label: 'Коротко', hint: 'сцены без лишней плотности' },
  { id: 'balanced', label: 'Средне', hint: 'детали только там, где работают' },
  { id: 'dense', label: 'Плотно', hint: 'больше наблюдений и нюансов' },
] satisfies readonly ParameterOption<StoryParameters['detailLevel']>[];

export const agencyModeOptions = [
  { id: 'guided', label: 'Направлять', hint: 'ассистент держит маршрут' },
  { id: 'hybrid', label: 'Гибрид', hint: 'варианты плюс свободный ход' },
  { id: 'open', label: 'Свободно', hint: 'игрок чаще ведет сцену сам' },
] satisfies readonly ParameterOption<StoryParameters['agencyMode']>[];

export const ratingOptions = [
  { id: 'general', label: 'Общий', hint: 'мягкий безопасный тон' },
  { id: 'teen', label: 'Подростковый', hint: 'сложные темы без жесткости' },
  { id: 'mature', label: 'Взрослый', hint: 'тяжелее темы и последствия' },
] satisfies readonly ParameterOption<StoryParameters['rating']>[];

export const genreDynamicFields = [
  {
    key: 'baseline',
    label: 'Базовый режим',
    hint: 'Тон и жанровая оптика, в которой история стартует и держится по умолчанию.',
  },
  {
    key: 'latentLayer',
    label: 'Скрытый жанровый слой',
    hint: 'Что может проявиться позже, но не должно доминировать в спокойных сценах.',
  },
  {
    key: 'escalationTriggers',
    label: 'Пороги эскалации',
    hint: 'Решения и события, после которых история имеет право темнеть или менять жанровый вес.',
  },
  {
    key: 'deescalationTriggers',
    label: 'Пути деэскалации',
    hint: 'Выборы и события, которые возвращают историю к базовому режиму или смягчают угрозу.',
  },
  {
    key: 'upperBound',
    label: 'Верхняя граница',
    hint: 'Насколько далеко история может зайти, если игрок ведёт её в тяжёлую сторону.',
  },
  {
    key: 'narratorRule',
    label: 'Правило рассказчика',
    hint: 'Запреты и условия для прозы, чтобы модель не нагнетала тон без опоры на состояние сцены.',
  },
] satisfies readonly GenreDynamicField[];

export function createStoryParametersSummaryRows(
  parameters: StoryParameters,
): readonly StoryParametersSummaryRow[] {
  return [
    {
      label: 'Жанры',
      value: selectedLabels(genreOptions, parameters.genres).join(', '),
    },
    {
      label: 'Тон',
      value: selectedLabels(toneOptions, parameters.toneTags).join(', '),
    },
    {
      label: 'Подача',
      value: findOptionLabel(paceOptions, parameters.pace),
    },
    {
      label: 'Камера',
      value: findOptionLabel(perspectiveOptions, parameters.perspective),
    },
    {
      label: 'Плотность',
      value: findOptionLabel(detailLevelOptions, parameters.detailLevel),
    },
    {
      label: 'Свобода игрока',
      value: findOptionLabel(agencyModeOptions, parameters.agencyMode),
    },
    {
      label: 'Возрастная рамка',
      value: findOptionLabel(ratingOptions, parameters.rating),
    },
    {
      label: 'Динамика жанра',
      value: formatGenreDynamicsSummary(parameters.genreDynamics),
    },
  ];
}

export function selectedLabels<T extends string>(
  options: readonly ParameterOption<T>[],
  selectedIds: readonly T[],
): string[] {
  return selectedIds.map((id) => findOptionLabel(options, id));
}

export function findOptionLabel<T extends string>(
  options: readonly ParameterOption<T>[],
  selectedId: T,
): string {
  return options.find((option) => option.id === selectedId)?.label ?? selectedId;
}

export function formatGenreDynamicsSummary(
  genreDynamics: StoryParameters['genreDynamics'],
): string {
  const baseline = genreDynamics.baseline.trim();
  const latentLayer = genreDynamics.latentLayer.trim();

  if (baseline.length === 0) {
    return latentLayer || 'Не задана';
  }

  if (latentLayer.length === 0) {
    return baseline;
  }

  return `${baseline} / ${latentLayer}`;
}

export function createParametersProposalRows(
  previous: StoryParameters,
  next: StoryParameters,
): readonly ParametersProposalRow[] {
  const rows = [
    createParametersProposalRow(
      'Жанры',
      selectedLabels(genreOptions, previous.genres).join(', '),
      selectedLabels(genreOptions, next.genres).join(', '),
    ),
    createParametersProposalRow(
      'Тон',
      selectedLabels(toneOptions, previous.toneTags).join(', '),
      selectedLabels(toneOptions, next.toneTags).join(', '),
    ),
    createParametersProposalRow(
      'Темп',
      findOptionLabel(paceOptions, previous.pace),
      findOptionLabel(paceOptions, next.pace),
    ),
    createParametersProposalRow(
      'Камера',
      findOptionLabel(perspectiveOptions, previous.perspective),
      findOptionLabel(perspectiveOptions, next.perspective),
    ),
    createParametersProposalRow(
      'Плотность',
      findOptionLabel(detailLevelOptions, previous.detailLevel),
      findOptionLabel(detailLevelOptions, next.detailLevel),
    ),
    createParametersProposalRow(
      'Свобода игрока',
      findOptionLabel(agencyModeOptions, previous.agencyMode),
      findOptionLabel(agencyModeOptions, next.agencyMode),
    ),
    createParametersProposalRow(
      'Возрастная рамка',
      findOptionLabel(ratingOptions, previous.rating),
      findOptionLabel(ratingOptions, next.rating),
    ),
    createParametersProposalRow(
      'Жанровая динамика',
      formatGenreDynamicsSummary(previous.genreDynamics),
      formatGenreDynamicsSummary(next.genreDynamics),
    ),
    createParametersProposalRow('Заметки', previous.notes || 'Пусто', next.notes || 'Пусто'),
  ].filter((row): row is ParametersProposalRow => row !== null);

  return rows.length > 0
    ? rows
    : [
        {
          after: 'Без изменений',
          before: 'Без изменений',
          label: 'Параметры',
        },
      ];
}

export function filterOptionsForProject<T extends string>(
  options: readonly ParameterOption<T>[],
  isNsfwProject: boolean,
): readonly ParameterOption<T>[] {
  if (isNsfwProject) {
    return options;
  }

  return options.filter((option) => option.nsfw !== true);
}

export function groupOptionsByCategory<T extends string>(
  options: readonly ParameterOption<T>[],
): { readonly category: string; readonly options: readonly ParameterOption<T>[] }[] {
  const groups = new Map<string, ParameterOption<T>[]>();

  for (const option of options) {
    const category = option.category ?? 'Общее';
    const group = groups.get(category) ?? [];
    group.push(option);
    groups.set(category, group);
  }

  return [...groups.entries()].map(([category, groupOptions]) => ({
    category,
    options: groupOptions,
  }));
}

export function normalizeParametersForProject(
  parameters: unknown,
  isNsfwProject: boolean,
): StoryParameters {
  const normalizedParameters = normalizeStoryParameters(parameters);

  if (isNsfwProject) {
    return normalizedParameters;
  }

  const defaults = createDefaultStoryParameters();
  const genres = normalizedParameters.genres.filter((genre) => !isStoryParameterGenreNsfw(genre));

  return {
    ...normalizedParameters,
    genres: genres.length > 0 ? genres : defaults.genres,
  };
}

export function applyPresetToParameters(
  preset: StoryParameterPreset,
  isNsfwProject: boolean,
): StoryParameters {
  return normalizeParametersForProject(preset.parameters, isNsfwProject);
}

export function findMatchingPresetId(parameters: StoryParameters): string | null {
  return (
    storyParameterPresets.find((preset) => parametersMatchPreset(parameters, preset))?.id ?? null
  );
}

export function getStoryParametersErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return 'Не удалось сохранить параметры истории.';
}

function createParametersProposalRow(
  label: string,
  before: string,
  after: string,
): ParametersProposalRow | null {
  return before === after ? null : { after, before, label };
}

function parametersMatchPreset(parameters: StoryParameters, preset: StoryParameterPreset): boolean {
  const presetParameters = preset.parameters;

  return (
    sameStringList(parameters.genres, presetParameters.genres) &&
    sameStringList(parameters.toneTags, presetParameters.toneTags) &&
    parameters.pace === presetParameters.pace &&
    parameters.perspective === presetParameters.perspective &&
    parameters.detailLevel === presetParameters.detailLevel &&
    parameters.agencyMode === presetParameters.agencyMode &&
    parameters.rating === presetParameters.rating &&
    parameters.notes === presetParameters.notes &&
    sameGenreDynamics(parameters.genreDynamics, presetParameters.genreDynamics)
  );
}

function sameStringList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && right.every((value) => left.includes(value));
}

function sameGenreDynamics(
  left: StoryParameters['genreDynamics'],
  right: StoryParameters['genreDynamics'],
): boolean {
  return (
    left.baseline === right.baseline &&
    left.latentLayer === right.latentLayer &&
    left.escalationTriggers === right.escalationTriggers &&
    left.deescalationTriggers === right.deescalationTriggers &&
    left.upperBound === right.upperBound &&
    left.narratorRule === right.narratorRule
  );
}

function createVocabularyOptions<T extends string>(
  entries: readonly StoryParameterVocabularyEntry<T>[],
): readonly ParameterOption<T>[] {
  return entries.map((entry) => ({
    category: entry.category,
    hint: entry.description,
    id: entry.value,
    label: entry.value,
    ...(entry.nsfw === undefined ? {} : { nsfw: entry.nsfw }),
  }));
}

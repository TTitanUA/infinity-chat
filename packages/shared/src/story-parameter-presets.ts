import type { StoryParameters } from './story-parameters-settings';

export type StoryParameterPreset = {
  readonly id: string;
  readonly title: string;
  readonly tagline: string;
  readonly parameters: StoryParameters;
};

export const storyParameterPresets: readonly StoryParameterPreset[] = [
  {
    id: 'cozy-slice',
    title: 'Уютный слайс',
    tagline: 'Повседневность, тепло и маленькие события',
    parameters: {
      genres: ['Слайс-оф-лайф', 'Современная проза'],
      toneTags: ['Тёплый', 'Уютный'],
      pace: 'Размеренный',
      perspective: 'third-person-limited',
      detailLevel: 'balanced',
      agencyMode: 'hybrid',
      rating: 'teen',
      notes: '',
    },
  },
  {
    id: 'urban-fantasy',
    title: 'Городское фэнтези',
    tagline: 'Магия в изнанке современного города',
    parameters: {
      genres: ['Городское фэнтези', 'Мистика'],
      toneTags: ['Напряжённый', 'Ироничный'],
      pace: 'Нарастающий',
      perspective: 'third-person-limited',
      detailLevel: 'balanced',
      agencyMode: 'hybrid',
      rating: 'teen',
      notes: '',
    },
  },
  {
    id: 'dark-fantasy',
    title: 'Тёмное фэнтези',
    tagline: 'Жестокий мир, серые решения, высокая цена',
    parameters: {
      genres: ['Тёмное фэнтези'],
      toneTags: ['Мрачный', 'Гнетущий'],
      pace: 'Размеренный',
      perspective: 'third-person-limited',
      detailLevel: 'dense',
      agencyMode: 'hybrid',
      rating: 'mature',
      notes: '',
    },
  },
  {
    id: 'detective',
    title: 'Детектив',
    tagline: 'Улики, свидетели и честная разгадка',
    parameters: {
      genres: ['Детектив', 'Нуар'],
      toneTags: ['Саспенсный', 'Отстранённый'],
      pace: 'Нарастающий',
      perspective: 'first-person',
      detailLevel: 'balanced',
      agencyMode: 'hybrid',
      rating: 'teen',
      notes: '',
    },
  },
  {
    id: 'romance',
    title: 'Романтика',
    tagline: 'Притяжение, сомнения и сближение',
    parameters: {
      genres: ['Любовный роман', 'Драма'],
      toneTags: ['Романтичный', 'Тёплый'],
      pace: 'Размеренный',
      perspective: 'third-person-limited',
      detailLevel: 'balanced',
      agencyMode: 'hybrid',
      rating: 'teen',
      notes: '',
    },
  },
  {
    id: 'horror',
    title: 'Хоррор',
    tagline: 'Недосказанность, тревога и то, что рядом',
    parameters: {
      genres: ['Ужасы', 'Мистика'],
      toneTags: ['Зловещий', 'Тревожный'],
      pace: 'Рваный',
      perspective: 'second-person',
      detailLevel: 'dense',
      agencyMode: 'hybrid',
      rating: 'mature',
      notes: '',
    },
  },
];

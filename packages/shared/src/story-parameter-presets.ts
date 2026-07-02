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
      genreDynamics: {
        baseline: 'Тихая повседневность: дом, ремесло, соседи, маленькие радости и заботы.',
        latentLayer: 'Старые обиды и недосказанности могут всплывать, но не ломают уют без причины.',
        escalationTriggers: 'ссора с близким; вскрытая ложь; угроза привычному укладу',
        deescalationTriggers: 'совместная готовка; честный разговор; помощь без просьбы',
        upperBound: 'До лёгкой драмы: слёзы и обиды возможны, насилие и жестокость — нет.',
        narratorRule: 'Держи сцены в тепле быта; конфликт подавай через мелочи, а не катастрофы.',
      },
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
      genreDynamics: {
        baseline:
          'Современный город, в изнанке которого живёт магия; обычные дела соседствуют с тайным миром.',
        latentLayer:
          'Скрытые силы и договоры изнанки проступают намёками: странные совпадения, меченые места.',
        escalationTriggers:
          'нарушение договора изнанки; магия на виду у простых; вмешательство сильного игрока',
        deescalationTriggers:
          'уплата долга; восстановленная маскировка; перемирие со сверхъестественным',
        upperBound: 'До тёмной мистики с угрозой жизни, но без беспросветности.',
        narratorRule: 'Магию подавай дозированно и с ценой; город остаётся узнаваемым и живым.',
      },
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
      genreDynamics: {
        baseline: 'Жестокий мир после лучших времён: власть, голод и вера давят на всех.',
        latentLayer: 'Древнее зло и людская низость переплетены; чудо всегда с подвохом.',
        escalationTriggers: 'пролитая кровь; сделка с тёмной силой; предательство союзника',
        deescalationTriggers: 'редкая милость; выполненная клятва; передышка у огня',
        upperBound: 'Жестокость и смерть допустимы, но без смакования.',
        narratorRule: 'Мрак — через вес решений и цену ошибок, а не через постоянную бойню.',
      },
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
      genreDynamics: {
        baseline:
          'Расследование: улики, свидетели, ложные следы и восстановление картины преступления.',
        latentLayer: 'У каждого свидетеля свой интерес; правда собирается из противоречий.',
        escalationTriggers: 'новое преступление; исчезновение свидетеля; угроза следователю',
        deescalationTriggers: 'проверенное алиби; признание; закрытая линия следствия',
        upperBound: 'До жёсткого нуара: труп и угроза — да, пыточный натурализм — нет.',
        narratorRule: 'Не выдавай разгадку раньше улик; давай игроку честный шанс догадаться самому.',
      },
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
      genreDynamics: {
        baseline: 'История притяжения двух людей: встречи, сомнения, сближение и первые признания.',
        latentLayer: 'Старые раны и страхи близости влияют на решения героев исподволь.',
        escalationTriggers: 'ревность; недоразумение; появление соперника; страх быть отвергнутым',
        deescalationTriggers: 'искренний разговор; жест доверия; поддержка в трудный момент',
        upperBound: 'До чувственной близости без откровенных сцен; боль — эмоциональная, не физическая.',
        narratorRule: 'Романтику веди через детали и паузы; не форсируй чувства без заработанных сцен.',
      },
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
      genreDynamics: {
        baseline: 'Обыденность с трещиной: что-то рядом неправильно, и оно замечает героев.',
        latentLayer:
          'Источник ужаса не объясняется до конца; правила его проявления открываются ценой ошибок.',
        escalationTriggers: 'нарушенный запрет; взгляд в лицо неведомому; разделение группы; ночь',
        deescalationTriggers: 'свет и люди; безопасное место; соблюдённый ритуал',
        upperBound: 'До телесного ужаса и гибели героев; без садистского смакования страданий.',
        narratorRule:
          'Страх строй на недосказанности и звуке за стеной; показывай монстра как можно позже.',
      },
      notes: '',
    },
  },
];

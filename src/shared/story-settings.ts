import { z } from 'zod';
import { storyCompletionReviewPacketSchema } from './story-completion';

export const sliceOfLifeStatDefaults = [
  { id: 'physicalCondition', label: 'Physical condition', min: -3, max: 3, value: 0 },
  { id: 'mentalCondition', label: 'Mental condition', min: -3, max: 3, value: 0 },
  { id: 'mood', label: 'Mood', min: -3, max: 3, value: 0 },
  { id: 'energy', label: 'Energy', min: -3, max: 3, value: 0 },
  { id: 'stress', label: 'Stress', min: -3, max: 3, value: 0 },
  { id: 'comfort', label: 'Comfort', min: -3, max: 3, value: 0 },
  { id: 'connection', label: 'Connection', min: -3, max: 3, value: 0 },
  { id: 'routineMomentum', label: 'Routine momentum', min: -3, max: 3, value: 0 },
] as const;

export const storyGenreSchema = z.literal('slice-of-life');
export const storyTemplateIdSchema = z.literal('slice-of-life');
export const storyProjectSetupPhaseSchema = z.enum(['template-pending', 'drafting', 'configured']);
export const storyNarrationSchema = z.enum(['first-person', 'second-person', 'third-person']);
export const storyResponseModeSchema = z.enum(['choices', 'freeform', 'hybrid']);
export const storyMechanicsProfileSchema = z.enum(['off', 'light', 'custom']);

export type StoryParameterVocabularyEntry<TValue extends string = string> = {
  readonly category: string;
  readonly description: string;
  readonly nsfw?: boolean;
  readonly value: TValue;
};

export const storyParameterGenreValues = [
  'Фэнтези',
  'Научная фантастика',
  'Детектив',
  'Триллер',
  'Ужасы',
  'Мистика',
  'Исторический роман',
  'Приключения',
  'Любовный роман',
  'Драма',
  'Комедия',
  'Современная проза',
  'Подростковая проза (YA)',
  'Эпическое фэнтези',
  'Тёмное фэнтези',
  'Городское фэнтези',
  'Романтическое фэнтези',
  'Космоопера',
  'Киберпанк',
  'Стимпанк',
  'Постапокалипсис',
  'Антиутопия',
  'Магический реализм',
  'Психологический триллер',
  'Нуар',
  'ЛитРПГ',
  'Попаданцы',
  'Эротический роман',
  'Эротика',
  'Тёмная романтика',
  'Эротическое фэнтези',
  'Джен',
  'Гет',
  'Слэш',
  'Фемслэш',
  'Ангст',
  'Флафф',
  'Hurt/comfort',
  'AU',
  'Канон-дивергенция',
  'Кроссовер',
  'ПВП',
  'Омегаверс',
  'Исекай',
  'Сёнэн',
  'Сёдзё',
  'Сэйнэн',
  'Слайс-оф-лайф',
  'Гарем',
  'Сянься',
  'Уся',
] as const;

export const storyParameterToneValues = [
  'Тёплый',
  'Лёгкий',
  'Светлый',
  'Романтичный',
  'Уютный',
  'Вдохновляющий',
  'Мрачный',
  'Тревожный',
  'Зловещий',
  'Трагический',
  'Безысходный',
  'Гнетущий',
  'Напряжённый',
  'Эпический',
  'Острый',
  'Саспенсный',
  'Адреналиновый',
  'Ироничный',
  'Юмористический',
  'Саркастичный',
  'Сатирический',
  'Абсурдный',
  'Меланхоличный',
  'Ностальгический',
  'Созерцательный',
  'Лиричный',
  'Философский',
  'Интимный',
  'Отстранённый',
] as const;

export const storyParameterPaceValues = [
  'Очень медленный',
  'Медленный',
  'Созерцательный',
  'Размеренный',
  'Нарастающий',
  'Быстрый',
  'Стремительный',
  'Рваный',
] as const;

export type StoryParameterGenreValue = (typeof storyParameterGenreValues)[number];
export type StoryParameterToneValue = (typeof storyParameterToneValues)[number];
export type StoryParameterPaceValue = (typeof storyParameterPaceValues)[number];

export const storyParameterGenreVocabulary = [
  {
    value: 'Фэнтези',
    category: 'Основные жанры',
    description: 'Вымышленный мир с магией, мифическими существами и иными законами.',
  },
  {
    value: 'Научная фантастика',
    category: 'Основные жанры',
    description: 'Фантастика, опирающаяся на науку, технологии и допущения о будущем.',
  },
  {
    value: 'Детектив',
    category: 'Основные жанры',
    description: 'Сюжет вокруг расследования тайны и восстановления истины.',
  },
  {
    value: 'Триллер',
    category: 'Основные жанры',
    description: 'Напряжённый сюжет с постоянной угрозой и высоким риском.',
  },
  {
    value: 'Ужасы',
    category: 'Основные жанры',
    description: 'Повествование, цель которого - вызвать страх и ужас.',
  },
  {
    value: 'Мистика',
    category: 'Основные жанры',
    description: 'Необъяснимое вторгается в реальность, сохраняя ощущение тайны.',
  },
  {
    value: 'Исторический роман',
    category: 'Основные жанры',
    description: 'Сюжет укоренён в конкретной эпохе и её бытовой правде.',
  },
  {
    value: 'Приключения',
    category: 'Основные жанры',
    description: 'Ведущие - путь, риск, испытания и движение к цели.',
  },
  {
    value: 'Любовный роман',
    category: 'Основные жанры',
    description: 'В центре сюжета - развитие романтических отношений.',
  },
  {
    value: 'Драма',
    category: 'Основные жанры',
    description: 'Акцент на внутреннем конфликте, выборе и эмоциональных последствиях.',
  },
  {
    value: 'Комедия',
    category: 'Основные жанры',
    description: 'Ведущий эффект - смешное, неловкое или ироничное столкновение.',
  },
  {
    value: 'Современная проза',
    category: 'Основные жанры',
    description: 'Реалистическая история о настоящем без жёсткой жанровой доминанты.',
  },
  {
    value: 'Подростковая проза (YA)',
    category: 'Основные жанры',
    description: 'Истории о подростках и молодых взрослых, акцент на взрослении.',
  },
  {
    value: 'Эпическое фэнтези',
    category: 'Поджанры и направления',
    description: 'Масштабный конфликт мира, народов или эпох, множество линий.',
  },
  {
    value: 'Тёмное фэнтези',
    category: 'Поджанры и направления',
    description: 'Фэнтезийный мир подан мрачно, с жестокостью и нравственной серостью.',
  },
  {
    value: 'Городское фэнтези',
    category: 'Поджанры и направления',
    description: 'Магия существует рядом с современным городским бытом.',
  },
  {
    value: 'Романтическое фэнтези',
    category: 'Поджанры и направления',
    description: 'Фэнтези, где главный акцент на любовной линии.',
  },
  {
    value: 'Космоопера',
    category: 'Поджанры и направления',
    description: 'Крупные космические масштабы, политика и приключение.',
  },
  {
    value: 'Киберпанк',
    category: 'Поджанры и направления',
    description: 'Высокие технологии соседствуют с социальным распадом и корпорациями.',
  },
  {
    value: 'Стимпанк',
    category: 'Поджанры и направления',
    description: 'Мир на эстетике пара, механизмов и альтернативной индустриальности.',
  },
  {
    value: 'Постапокалипсис',
    category: 'Поджанры и направления',
    description: 'История после катастрофы и распада прежнего мира.',
  },
  {
    value: 'Антиутопия',
    category: 'Поджанры и направления',
    description: 'Порядок общества сам становится источником подавления и конфликта.',
  },
  {
    value: 'Магический реализм',
    category: 'Поджанры и направления',
    description: 'Чудесное вплетено в повседневность без отдельного объясняющего мира.',
  },
  {
    value: 'Психологический триллер',
    category: 'Поджанры и направления',
    description: 'Напряжение рождают психика, сомнение и ненадёжность восприятия.',
  },
  {
    value: 'Нуар',
    category: 'Поджанры и направления',
    description: 'Мрачная криминальная оптика, обречённость и сомнительные герои.',
  },
  {
    value: 'ЛитРПГ',
    category: 'Поджанры и направления',
    description: 'Мир устроен по правилам ролевой игры, часто с интерфейсом.',
  },
  {
    value: 'Попаданцы',
    category: 'Поджанры и направления',
    description: 'Герой переносится в другое время или мир и осваивается.',
  },
  {
    value: 'Эротический роман',
    category: 'Литература 18+',
    description: 'Любовная линия и сексуальные сцены одинаково важны для сюжета.',
    nsfw: true,
  },
  {
    value: 'Эротика',
    category: 'Литература 18+',
    description: 'Проза с подчёркнутой сексуальностью и откровенными сценами.',
    nsfw: true,
  },
  {
    value: 'Тёмная романтика',
    category: 'Литература 18+',
    description: 'Роман строится на опасных, табуированных или властных отношениях.',
    nsfw: true,
  },
  {
    value: 'Эротическое фэнтези',
    category: 'Литература 18+',
    description: 'Фэнтезийный мир сочетается с откровенной эротической доминантой.',
    nsfw: true,
  },
  {
    value: 'Джен',
    category: 'Фанфикшн',
    description: 'Сюжетообразующей романтической линии нет или она второстепенна.',
  },
  {
    value: 'Гет',
    category: 'Фанфикшн',
    description: 'Основная романтическая линия - разнополая пара.',
  },
  {
    value: 'Слэш',
    category: 'Фанфикшн',
    description: 'Основная романтическая или сексуальная линия - мужская пара.',
  },
  {
    value: 'Фемслэш',
    category: 'Фанфикшн',
    description: 'Основная романтическая или сексуальная линия - женская пара.',
  },
  {
    value: 'Ангст',
    category: 'Фанфикшн',
    description: 'Ведут страдание, боль и тяжёлые эмоциональные переживания.',
  },
  {
    value: 'Флафф',
    category: 'Фанфикшн',
    description: 'Главный эффект - нежность, комфорт и хорошее самочувствие читателя.',
  },
  {
    value: 'Hurt/comfort',
    category: 'Фанфикшн',
    description: 'Один страдает, другой заботится; важна связка боли и утешения.',
  },
  {
    value: 'AU',
    category: 'Фанфикшн',
    description: 'Канон радикально перенесён или переписан в другом мире.',
  },
  {
    value: 'Канон-дивергенция',
    category: 'Фанфикшн',
    description: 'Мир канона сохранён, но история сворачивает в иной вариант.',
  },
  {
    value: 'Кроссовер',
    category: 'Фанфикшн',
    description: 'Сводит в одном тексте разные каноны или вселенные.',
  },
  {
    value: 'ПВП',
    category: 'Фанфикшн',
    description: 'Откровенные сцены важнее сюжета и развития характеров.',
    nsfw: true,
  },
  {
    value: 'Омегаверс',
    category: 'Фанфикшн',
    description: 'Мир построен на иерархии альф, бет и омег.',
  },
  {
    value: 'Исекай',
    category: 'Ранобэ и лайт-новелы',
    description: 'Герой попадает, перерождается или застревает в ином мире.',
  },
  {
    value: 'Сёнэн',
    category: 'Ранобэ и лайт-новелы',
    description: 'Приключения для подростков, упор на действие и рост.',
  },
  {
    value: 'Сёдзё',
    category: 'Ранобэ и лайт-новелы',
    description: 'Романтические и жизненные сюжеты для юной аудитории.',
  },
  {
    value: 'Сэйнэн',
    category: 'Ранобэ и лайт-новелы',
    description: 'Более зрелые темы и психология для взрослой аудитории.',
  },
  {
    value: 'Слайс-оф-лайф',
    category: 'Ранобэ и лайт-новелы',
    description: 'Интерес держится на повседневности, характерах и малых событиях.',
  },
  {
    value: 'Гарем',
    category: 'Ранобэ и лайт-новелы',
    description: 'Вокруг героя собирается несколько потенциальных партнёров.',
  },
  {
    value: 'Сянься',
    category: 'Ранобэ и лайт-новелы',
    description: 'Китайское фэнтези о культивации, бессмертии и духовном возвышении.',
  },
  {
    value: 'Уся',
    category: 'Ранобэ и лайт-новелы',
    description: 'Китайская героико-боевая традиция с боевыми школами и кодексом чести.',
  },
] as const satisfies readonly StoryParameterVocabularyEntry<StoryParameterGenreValue>[];

export const storyParameterToneVocabulary = [
  {
    value: 'Тёплый',
    category: 'Светлые',
    description: 'Даже в конфликте чувствуется забота, близость и человеческое тепло.',
  },
  {
    value: 'Лёгкий',
    category: 'Светлые',
    description: 'Не давит эмоционально и читается свободно, без тяжёлого груза.',
  },
  {
    value: 'Светлый',
    category: 'Светлые',
    description: 'Мир подан с надеждой и доверием, а не с тревогой.',
  },
  {
    value: 'Романтичный',
    category: 'Светлые',
    description: 'Эмоциональный акцент на притяжении, идеализации и ожидании.',
  },
  {
    value: 'Уютный',
    category: 'Светлые',
    description: 'Ощущение безопасного пространства и мягкого повседневного комфорта.',
  },
  {
    value: 'Вдохновляющий',
    category: 'Светлые',
    description: 'Подталкивает к росту, вере и внутреннему подъёму.',
  },
  {
    value: 'Мрачный',
    category: 'Мрачные и тяжёлые',
    description: 'Мир и события поданы через тьму, угрозу и утрату надежды.',
  },
  {
    value: 'Тревожный',
    category: 'Мрачные и тяжёлые',
    description: 'Фон держит читателя в ожидании беды ещё до её прихода.',
  },
  {
    value: 'Зловещий',
    category: 'Мрачные и тяжёлые',
    description: 'Опасность ощущается почти сверхъестественной или ритуально тёмной.',
  },
  {
    value: 'Трагический',
    category: 'Мрачные и тяжёлые',
    description: 'События ведут к высокой цене, которую нельзя полностью отменить.',
  },
  {
    value: 'Безысходный',
    category: 'Мрачные и тяжёлые',
    description: 'Почти не оставляет выхода или веры в благополучный исход.',
  },
  {
    value: 'Гнетущий',
    category: 'Мрачные и тяжёлые',
    description: 'Читатель постоянно ощущает давление, страх и безнадёжность.',
  },
  {
    value: 'Напряжённый',
    category: 'Напряжённые',
    description: 'Сцены держатся на конфликте, риске и ожидании результата.',
  },
  {
    value: 'Эпический',
    category: 'Напряжённые',
    description: 'Эмоция укрупнена до масштаба судьбы мира, рода или эпохи.',
  },
  {
    value: 'Острый',
    category: 'Напряжённые',
    description: 'Реплики и сцены режут быстро и конфликтно, без расслабления.',
  },
  {
    value: 'Саспенсный',
    category: 'Напряжённые',
    description: 'Важнее ожидание события, чем само событие; много недосказанности.',
  },
  {
    value: 'Адреналиновый',
    category: 'Напряжённые',
    description: 'Быстрый темп, экшн, постоянные опасные ситуации.',
  },
  {
    value: 'Ироничный',
    category: 'Ироничные и комедийные',
    description: 'Текст держит дистанцию и подсвечивает несоответствия без злобы.',
  },
  {
    value: 'Юмористический',
    category: 'Ироничные и комедийные',
    description: 'Основная задача - рассмешить, развлечь, сгладить конфликты.',
  },
  {
    value: 'Саркастичный',
    category: 'Ироничные и комедийные',
    description: 'Ирония становится колкой и явно направлена против объекта.',
  },
  {
    value: 'Сатирический',
    category: 'Ироничные и комедийные',
    description: 'Смехом обличаются социальные пороки и глупость.',
  },
  {
    value: 'Абсурдный',
    category: 'Ироничные и комедийные',
    description: 'Эффект строится на нелепой логике мира или поведения.',
  },
  {
    value: 'Меланхоличный',
    category: 'Созерцательные и лиричные',
    description: 'Печаль мягкая и тянущаяся, без полной безысходности.',
  },
  {
    value: 'Ностальгический',
    category: 'Созерцательные и лиричные',
    description: 'Смотрит назад с теплом и утратой, а не просто грустью.',
  },
  {
    value: 'Созерцательный',
    category: 'Созерцательные и лиричные',
    description: 'Важнее наблюдение, внутренний отклик и паузы, чем действие.',
  },
  {
    value: 'Лиричный',
    category: 'Созерцательные и лиричные',
    description: 'Подача музыкальна, чувствительна и тянется к образности.',
  },
  {
    value: 'Философский',
    category: 'Созерцательные и лиричные',
    description: 'События ведут к размышлению об идеях, смысле и устройстве мира.',
  },
  {
    value: 'Интимный',
    category: 'Созерцательные и лиричные',
    description: 'Читатель чувствует близость к внутреннему миру героя без эпичности.',
  },
  {
    value: 'Отстранённый',
    category: 'Созерцательные и лиричные',
    description: 'Наблюдает холоднее и дальше, чем интимный или тёплый тон.',
  },
] as const satisfies readonly StoryParameterVocabularyEntry<StoryParameterToneValue>[];

export const storyParameterPaceVocabulary = [
  {
    value: 'Очень медленный',
    category: 'Медленные',
    description: 'Много описаний и размышлений; события происходят редко.',
  },
  {
    value: 'Медленный',
    category: 'Медленные',
    description: 'События редки, сцены разворачиваются неторопливо и с весом.',
  },
  {
    value: 'Созерцательный',
    category: 'Медленные',
    description: 'Читатель дольше живёт в наблюдении, деталях и внутренних откликах.',
  },
  {
    value: 'Размеренный',
    category: 'Сбалансированные',
    description: 'История движется спокойно и ровно, без резких скачков плотности.',
  },
  {
    value: 'Нарастающий',
    category: 'Сбалансированные',
    description: 'Сначала спокойно, затем всё ощутимее ускоряется к пику.',
  },
  {
    value: 'Быстрый',
    category: 'Быстрые',
    description: 'Сцены часто сменяются, решения и повороты приходят быстро.',
  },
  {
    value: 'Стремительный',
    category: 'Быстрые',
    description: 'Читатель почти не успевает отдышаться между событиями.',
  },
  {
    value: 'Рваный',
    category: 'Переменные',
    description: 'Темп скачет: длинные паузы резко сменяются взрывными ускорениями.',
  },
] as const satisfies readonly StoryParameterVocabularyEntry<StoryParameterPaceValue>[];

export const storyParameterNsfwGenreValues = [
  'Эротический роман',
  'Эротика',
  'Тёмная романтика',
  'Эротическое фэнтези',
  'ПВП',
] as const satisfies readonly StoryParameterGenreValue[];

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

export const storyMechanicStatSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(120),
    min: z.number().int().default(-3),
    max: z.number().int().default(3),
    value: z.number().int().default(0),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const storyMechanicsSettingsSchema = z
  .object({
    profile: storyMechanicsProfileSchema.default('light'),
    templateId: z.literal('slice-of-life').default('slice-of-life'),
    stats: z.array(storyMechanicStatSchema).default([...sliceOfLifeStatDefaults]),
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

const storyCanvasPositionSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
  })
  .strict();

const storyCanvasSizeSchema = z
  .object({
    height: z.number().finite().positive(),
    width: z.number().finite().positive(),
  })
  .strict();

const storyCanvasGroupLayoutSchema = z
  .object({
    id: z.string().trim().min(1).max(160),
    position: storyCanvasPositionSchema,
    size: storyCanvasSizeSchema.optional(),
  })
  .strict();

const storyCanvasNodeLayoutSchema = z
  .object({
    id: z.string().trim().min(1).max(240),
    position: storyCanvasPositionSchema,
  })
  .strict();

export const storyCanvasLayoutSchema = z
  .object({
    version: z.literal(1).default(1),
    groups: z.array(storyCanvasGroupLayoutSchema).max(64).default([]),
    nodes: z.array(storyCanvasNodeLayoutSchema).max(2000).default([]),
  })
  .strict();

export const storyCanvasLayoutInputSchema = storyCanvasLayoutSchema;

export const storyProjectSettingsSchema = z
  .object({
    genre: storyGenreSchema.default('slice-of-life'),
    premise: z.string().trim().min(1).max(5000),
    tone: z.string().trim().min(1).max(1000),
    playerRole: z.string().trim().min(1).max(1000),
    narration: storyNarrationSchema.default('second-person'),
    responseMode: storyResponseModeSchema.default('hybrid'),
    choicesPerTurn: z.number().int().min(0).max(6).default(3),
    showChoicesByDefault: z.boolean().default(true),
    mechanics: storyMechanicsSettingsSchema.default({
      profile: 'light',
      templateId: 'slice-of-life',
      stats: [...sliceOfLifeStatDefaults],
    }),
    characterAgentsEnabled: z.boolean().default(false),
    memoryEnabled: z.boolean().default(true),
    filesEnabled: z.boolean().default(true),
  })
  .strict();

export type StoryProjectSettings = z.output<typeof storyProjectSettingsSchema>;
export type StoryParameters = z.output<typeof storyParametersSchema>;

export const storyProjectDraftSettingsSchema = z
  .object({
    setupPhase: storyProjectSetupPhaseSchema.default('template-pending'),
    templateId: storyTemplateIdSchema.nullable().default(null),
    draftMarkdown: z.string().max(200000).default(''),
    parameters: storyParametersInputSchema.optional(),
    canvasLayout: storyCanvasLayoutSchema.optional(),
    memoryEnabled: z.boolean().default(true),
    filesEnabled: z.boolean().default(false),
  })
  .strict();

export const storyProjectSetupDtoSchema = storyProjectDraftSettingsSchema
  .pick({
    setupPhase: true,
    templateId: true,
    draftMarkdown: true,
    parameters: true,
    canvasLayout: true,
  })
  .strict();

export type StoryProjectDraftSettings = z.output<typeof storyProjectDraftSettingsSchema>;
export type StoryProjectSetupDto = z.output<typeof storyProjectSetupDtoSchema>;
export type StoryCanvasLayout = z.output<typeof storyCanvasLayoutSchema>;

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

const trimmedStringSchema = z.string().trim();
const storyIdSchema = trimmedStringSchema.min(1).max(160);
const storyIdListSchema = (maxItems: number) =>
  z
    .array(trimmedStringSchema)
    .max(maxItems)
    .default([])
    .transform((values) => uniqueNonEmpty(values))
    .pipe(z.array(storyIdSchema).max(maxItems));

export const storyScenePhaseSchema = z.enum(['draft', 'ready', 'playing', 'completed']);
export const storyScenePlayerRoleModeSchema = z.enum([
  'character',
  'custom',
  'director',
  'observer',
]);

export const defaultStoryScenePlayerRole = {
  playerRoleEntityId: null,
  playerRoleInstructions:
    'Игрок направляет решения и внимание сцены, но не получает автоматический контроль над телом конкретного персонажа.',
  playerRoleLabel: 'Наблюдатель сцены',
  playerRoleMode: 'observer',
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

export const storySceneNpcAgentSchema = z
  .object({
    entityId: storyIdSchema,
    enabled: z.boolean().default(false),
    agentMode: z.literal('manual').default('manual'),
  })
  .strict();

export const storySceneActorControllerSchema = z.enum(['player', 'ai-personal']);

export const storySceneActorSchema = z
  .object({
    entityId: storyIdSchema,
    controller: storySceneActorControllerSchema,
    roleLabel: trimmedStringSchema.max(240).default(''),
    instructions: trimmedStringSchema.max(2000).default(''),
  })
  .strict();

const storyScenePreparationBaseSchema = z
  .object({
    confirmed: z.boolean().default(false),
    confirmedAt: trimmedStringSchema.nullable().default(null),
    location: trimmedStringSchema.max(500).default(''),
    participants: storyIdListSchema(50),
    actors: z
      .array(storySceneActorSchema)
      .max(50)
      .default([])
      .transform((actors) => uniqueStorySceneActors(actors)),
    npcAgents: z
      .array(storySceneNpcAgentSchema)
      .max(50)
      .default([])
      .transform((agents) => uniqueNpcAgents(agents)),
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
    softLengthTarget: storySceneSoftLengthTargetSchema,
    references: storySceneReferencesSchema,
  })
  .strict();

export const confirmedStoryScenePreparationSchema = storyScenePreparationBaseSchema.superRefine(
  (input, ctx) => {
    addConfirmedPreparationIssues(input, ctx);
  },
);

export const storyScenePreparationSchema = storyScenePreparationBaseSchema.superRefine(
  (input, ctx) => {
    if (!input.confirmed) {
      return;
    }

    addConfirmedPreparationIssues(input, ctx);
  },
);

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
  })
  .strict();

export type StoryScenePreparation = z.output<typeof storyScenePreparationSchema>;
export type StorySceneSessionSettings = z.output<typeof storySceneSessionSettingsSchema>;
export type StorySceneActor = z.output<typeof storySceneActorSchema>;
export type StorySceneActorController = z.output<typeof storySceneActorControllerSchema>;
export type StoryScenePlayerRoleMode = z.output<typeof storyScenePlayerRoleModeSchema>;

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

function uniqueNpcAgents(
  agents: readonly z.output<typeof storySceneNpcAgentSchema>[],
): z.output<typeof storySceneNpcAgentSchema>[] {
  const seen = new Set<string>();
  const uniqueAgents: z.output<typeof storySceneNpcAgentSchema>[] = [];

  for (const agent of agents) {
    if (seen.has(agent.entityId)) {
      continue;
    }

    seen.add(agent.entityId);
    uniqueAgents.push(agent);
  }

  return uniqueAgents;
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

// Логика @-автодополнения имён персонажей в композере хода. Всё чистое и тестируемое: композер
// только хранит состояние меню и рендер, а разбор каретки/фильтр/вставку держим здесь.

export type StoryMentionQuery = {
  // Индекс символа «@» в строке (начало токена-меншена).
  readonly start: number;
  // Текст между «@» и кареткой (без самого «@»).
  readonly query: string;
};

export type StoryMentionApplication = {
  readonly value: string;
  readonly caret: number;
};

const MENTION_TRIGGER = '@';
// Имена персонажей — короткие токены; не пытаемся автодополнять бесконечно длинный «@…».
const MAX_MENTION_QUERY_LENGTH = 40;
const DEFAULT_MENTION_LIMIT = 8;

// Найти активный токен-меншен, заканчивающийся на каретке: «@» в начале слова (старт строки или
// после не-словесного символа), без пробелов между «@» и кареткой. Иначе — null.
export function detectStoryMentionQuery(value: string, caret: number): StoryMentionQuery | null {
  if (caret < 0 || caret > value.length) {
    return null;
  }

  for (let index = caret - 1; index >= 0 && caret - index <= MAX_MENTION_QUERY_LENGTH + 1; index -= 1) {
    const char = value[index]!;

    if (char === MENTION_TRIGGER) {
      const before = index === 0 ? '' : value[index - 1]!;

      // «@» должен начинать слово: старт строки или предыдущий символ — не буква/цифра/_.
      if (before !== '' && !/[^\p{L}\p{N}_]/u.test(before)) {
        return null;
      }

      return { start: index, query: value.slice(index + 1, caret) };
    }

    // Токен-меншен не содержит пробелов/переводов строки.
    if (/\s/u.test(char)) {
      return null;
    }
  }

  return null;
}

// Отфильтровать имена под запрос: сперва совпадения по началу, затем по вхождению; дедуп по
// регистру, пустой запрос отдаёт начало списка. Порядок входного списка сохраняется внутри групп.
export function filterStoryMentionNames(
  names: readonly string[],
  query: string,
  limit: number = DEFAULT_MENTION_LIMIT,
): readonly string[] {
  const normalizedQuery = query.trim().toLocaleLowerCase('ru');
  const seen = new Set<string>();
  const unique: string[] = [];

  for (const rawName of names) {
    const name = rawName.trim();

    if (name.length === 0) {
      continue;
    }

    const key = name.toLocaleLowerCase('ru');

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    unique.push(name);
  }

  if (normalizedQuery.length === 0) {
    return unique.slice(0, limit);
  }

  const startsWith: string[] = [];
  const includes: string[] = [];

  for (const name of unique) {
    const lower = name.toLocaleLowerCase('ru');

    if (lower.startsWith(normalizedQuery)) {
      startsWith.push(name);
    } else if (lower.includes(normalizedQuery)) {
      includes.push(name);
    }
  }

  return [...startsWith, ...includes].slice(0, limit);
}

// Заменить токен «@query» на выбранное имя плюс хвостовой пробел; вернуть новое значение и позицию
// каретки сразу после вставки.
export function applyStoryMention(
  value: string,
  start: number,
  caret: number,
  name: string,
): StoryMentionApplication {
  const before = value.slice(0, start);
  const after = value.slice(caret);
  // Хвостовой пробел добавляем только если справа его ещё нет — чтобы не плодить двойной пробел
  // при вставке имени в середину строки.
  const needsTrailingSpace = after.length === 0 || !/^\s/u.test(after);
  const insertion = needsTrailingSpace ? `${name.trim()} ` : name.trim();

  return {
    value: `${before}${insertion}${after}`,
    caret: before.length + insertion.length,
  };
}

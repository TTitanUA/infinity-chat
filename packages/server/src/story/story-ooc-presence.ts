import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import type { StoryMechanicsStateDelta } from '@shared/story-state';
import { extractStoryJsonObject, toStoryStageTrace, type StoryStageTrace } from './story-llm-json';

/**
 * OOC-интерпретатор присутствия (жалоба #B — см. `00plans/story-scene-quality-audit-2026-06-21.md`).
 *
 * Раньше `(OOC: …)` был ТОЛЬКО мягким текстом в контексте: директива «мы ушли вдвоём, остались одни»
 * не меняла механику — `present` оставался прежним, активны все present-НПС, писатель честно
 * отрисовывал реплики всех. Локалка к тому же легко игнорирует одну строку среди сотни.
 *
 * Этот модуль даёт OOC механический канал: перед выбором реагирующих НПС мы интерпретируем
 * директиву присутствия лёгким LLM-проходом (вызывается ТОЛЬКО когда OOC непуст) и мутируем
 * `present`/`location` сцены на этот ход. Результат также персистится в снапшот, поэтому изоляция
 * держится между ходами, пока другой OOC её не изменит.
 *
 * Best-effort на границе LLM: парсинг прощающий, при любом сбое возвращаем null (хода это не ломает —
 * поведение откатывается к старому «OOC только текстом»). Игрок из сцены не убирается никогда.
 */

export const STORY_OOC_PRESENCE_MAX_ATTEMPTS = 2;

export type StoryOocPresenceRosterEntry = {
  readonly entityId: string;
  // Все имена/алиасы, по которым модель может назвать персонажа (имя + роль-label).
  readonly names: readonly string[];
  // Игрок (протагонист) присутствует всегда — его нельзя убрать из сцены.
  readonly isPlayer: boolean;
};

// Переопределение присутствия на ход. present — новый состав (entityId), location — новая локация
// или null (без изменений), concealed — новый набор скрытых (entityId) или null (директива
// скрытость не трогала). null целиком = OOC не про состав сцены / директивы присутствия нет.
export type StoryOocPresenceOverride = {
  readonly present: string[];
  readonly location: string | null;
  readonly concealed: string[] | null;
};

export type StoryOocPresenceDraft = {
  // Имена тех, кто, по мнению модели, ОСТАЁТСЯ в сцене после директивы. undefined — поле опущено.
  readonly present: readonly string[] | undefined;
  readonly location: string | null;
  // Имена тех, кто после директивы находится в сцене СКРЫТНО (прячется/подслушивает). undefined —
  // поле опущено (скрытость не трогаем); пустой массив — явное «скрытых больше нет».
  readonly concealed: readonly string[] | undefined;
};

export type InterpretStoryOocPresenceInput = {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly signal?: AbortSignal;
  readonly oocDirective: string;
  // Текущее место сцены (для контекста модели). Пусто — «неизвестно».
  readonly location?: string;
  // Кто СЕЙЧАС в сцене (entityId, в порядке показа). Базовый состав, который директива урезает.
  readonly present: readonly string[];
  // Кто СЕЙЧАС скрыт в сцене (entityId ⊆ present). База для директив скрытости; omit = никого.
  readonly concealed?: readonly string[];
  // Кого вообще можно держать в сцене (для резолва имён). По умолчанию = текущий present.
  readonly roster: readonly StoryOocPresenceRosterEntry[];
  readonly captureTrace?: (trace: StoryStageTrace) => void;
};

function normalizeStoryOocText(value: string): string {
  return value.trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е');
}

/**
 * Чистый резолвер: имена из черновика модели → новый состав сцены.
 *
 * Семантика — «кто остаётся»: модель перечисляет остающихся, мы убираем остальных. Резолвим имена в
 * entityId по ростеру (точное совпадение, затем первый токен). Игроки всегда в составе. Порядок —
 * как в текущем present (стабильно), затем те, кого модель ВЕРНУЛА в сцену (Ф5 G-A п.6: `roster`
 * теперь может нести entityId, отсутствующие в текущем `present`, — например, ранее ушедший по ходу
 * персонаж сетапа; см. `buildStoryOocPresenceRoster` в `story-turn-v2-pipeline.ts`), в порядке ростера.
 * Возвращаем null, если состав и локация не изменились или директива не про присутствие (пустой/
 * опущенный список present трактуем как «без изменений» — это страховка от молчаливого фейла модели;
 * чтобы изолировать игрока, модель должна явно назвать хотя бы одного остающегося).
 */
export function resolveStoryOocPresenceOverride(input: {
  readonly draft: StoryOocPresenceDraft;
  readonly present: readonly string[];
  readonly concealed?: readonly string[];
  readonly roster: readonly StoryOocPresenceRosterEntry[];
}): StoryOocPresenceOverride | null {
  const { draft, present } = input;
  const currentConcealed = input.concealed ?? [];
  const rosterIds = new Set(input.roster.map((entry) => entry.entityId));
  const playerIds = new Set(
    input.roster.filter((entry) => entry.isPlayer).map((entry) => entry.entityId),
  );

  const nameIndex = buildStoryOocNameIndex(input.roster);
  const location = draft.location?.trim() ?? '';
  const nextLocation = location.length > 0 ? location : null;

  // present опущен или пуст → состав не трогаем (ambiguous), применяем только локацию.
  const hasPresentDirective = draft.present !== undefined && draft.present.length > 0;

  let nextPresent: string[];

  if (!hasPresentDirective) {
    nextPresent = [...present];
  } else {
    const stays = new Set<string>(playerIds);

    for (const rawName of draft.present ?? []) {
      const resolved = resolveStoryOocName(rawName, nameIndex);

      if (resolved !== null && rosterIds.has(resolved)) {
        stays.add(resolved);
      }
    }

    // Из текущего состава оставляем только тех, кто «остаётся» (порядок present сохраняем).
    const keptFromPresent = present.filter((entityId) => stays.has(entityId));
    // Ф5 (G-A) п.6 «путь возврата»: модель могла назвать по имени персонажа, которого сейчас в present
    // нет (roster шире present — участник сетапа, ушедший ранее). Раньше nextPresent строился только
    // фильтром по present, поэтому такого «вернувшегося» отбрасывало молча — OOC умел лишь убирать.
    // Добавляем их следом, в порядке ростера, стабильно и детерминированно.
    const returning = input.roster
      .map((entry) => entry.entityId)
      .filter((entityId) => stays.has(entityId) && !present.includes(entityId));

    nextPresent = [...keptFromPresent, ...returning];

    // Никогда не оставляем сцену совсем пустой: если игроки не были в present, добавим их.
    for (const playerId of playerIds) {
      if (!nextPresent.includes(playerId)) {
        nextPresent.push(playerId);
      }
    }
  }

  // Скрытость (подслушивание): семантика полного списка, как у present — модель перечисляет, кто
  // после директивы находится в сцене СКРЫТНО. Поле опущено → скрытость не трогаем (null в
  // override). Резолв по ростеру + ужимание до нового состава (скрытым может быть только
  // присутствующий).
  let nextConcealed: string[] | null = null;

  if (draft.concealed !== undefined) {
    const resolved = new Set<string>();

    for (const rawName of draft.concealed) {
      const resolvedId = resolveStoryOocName(rawName, nameIndex);

      if (resolvedId !== null && rosterIds.has(resolvedId)) {
        resolved.add(resolvedId);
      }
    }

    nextConcealed = nextPresent.filter((entityId) => resolved.has(entityId));
  }

  const presentChanged =
    nextPresent.length !== present.length ||
    nextPresent.some((entityId, index) => entityId !== present[index]);
  const locationChanged = nextLocation !== null;
  const concealedChanged =
    nextConcealed !== null &&
    (nextConcealed.length !== currentConcealed.length ||
      nextConcealed.some((entityId, index) => entityId !== currentConcealed[index]));

  if (!presentChanged && !locationChanged && !concealedChanged) {
    return null;
  }

  return {
    present: nextPresent,
    location: nextLocation,
    concealed: concealedChanged ? nextConcealed : null,
  };
}

function buildStoryOocNameIndex(
  roster: readonly StoryOocPresenceRosterEntry[],
): ReadonlyMap<string, string> {
  const index = new Map<string, string>();

  const setIfAbsent = (key: string, entityId: string): void => {
    if (key.length > 0 && !index.has(key)) {
      index.set(key, entityId);
    }
  };

  // Проход 1: полные имена/алиасы (точные ключи).
  for (const entry of roster) {
    for (const name of entry.names) {
      setIfAbsent(normalizeStoryOocText(name), entry.entityId);
    }
  }

  // Проход 2: первый токен имени — лишь фолбэк, точные ключи не перетирает.
  for (const entry of roster) {
    for (const name of entry.names) {
      const token = normalizeStoryOocText(name).split(' ')[0] ?? '';
      setIfAbsent(token, entry.entityId);
    }
  }

  return index;
}

function resolveStoryOocName(
  rawName: string,
  nameIndex: ReadonlyMap<string, string>,
): string | null {
  const normalized = normalizeStoryOocText(rawName);

  if (normalized.length === 0) {
    return null;
  }

  const exact = nameIndex.get(normalized);

  if (exact !== undefined) {
    return exact;
  }

  const firstToken = normalized.split(' ')[0] ?? '';

  return firstToken.length >= 2 ? nameIndex.get(firstToken) ?? null : null;
}

/** Прощающий разбор ответа модели: любой JSON-объект → черновик. null — если объекта нет вовсе. */
export function parseStoryOocPresenceResponse(rawText: string): StoryOocPresenceDraft | null {
  const extracted = extractStoryJsonObject(rawText);

  if (typeof extracted !== 'object' || extracted === null || Array.isArray(extracted)) {
    return null;
  }

  const record = extracted as Record<string, unknown>;
  const rawPresent = record.present ?? record.remain ?? record.stays;
  const present = Array.isArray(rawPresent)
    ? rawPresent
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0)
    : undefined;
  const rawLocation = record.location ?? record.place ?? record.where;
  const location =
    typeof rawLocation === 'string' && rawLocation.trim().length > 0 ? rawLocation.trim() : null;
  const rawConcealed = record.concealed ?? record.hidden ?? record.eavesdropping;
  const concealed = Array.isArray(rawConcealed)
    ? rawConcealed
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0)
    : undefined;

  return { present, location, concealed };
}

/**
 * Вкладывает OOC-переопределение присутствия в дельту стейта сцены для персиста. Override уже
 * применён к shared ПЕРЕД ходом (все стадии играли новым составом), а 9a-экстракт строил свою
 * дельту поверх этого же post-override shared. Поэтому present из override ставим ТОЛЬКО когда
 * экстракт present не трогал: повторный full-replace поверх экстрактного сужения возвращал бы в
 * кадр персонажа, нарративно ушедшего В ЭТОМ ЖЕ ходу (при живом «character-left» в журнале).
 * location — тем же правилом (только если 9a её не выставил). Когда 9a не дал дельты, собираем
 * минимальную. Возвращает исходную дельту, если переопределения нет.
 */
export function mergeStoryPresenceOverrideIntoDelta(
  delta: StoryMechanicsStateDelta | null,
  override: StoryOocPresenceOverride | null,
): StoryMechanicsStateDelta | null {
  if (override === null) {
    return delta;
  }

  const baseScene = delta?.scene ?? {};
  const scene: NonNullable<StoryMechanicsStateDelta['scene']> = {
    ...baseScene,
    ...(baseScene.present === undefined ? { present: [...override.present] } : {}),
    ...(override.location !== null && baseScene.location === undefined
      ? { location: override.location }
      : {}),
    // Скрытость из OOC — тем же правилом, что present: только если 9a её не выставил (экстракт
    // строил свою дельту поверх post-override набора скрытых и его слово точнее). `!= null`
    // (а не `!== null`) — терпимость к легаси-конструкциям override без поля concealed.
    ...(override.concealed != null && baseScene.concealedPresent === undefined
      ? { concealedPresent: [...override.concealed] }
      : {}),
  };

  if (delta !== null) {
    return { ...delta, scene };
  }

  return {
    version: 1,
    stats: [],
    flags: [],
    scene,
    debug: { mechanicsUsed: ['ooc-presence'], rationale: '' },
  };
}

export async function interpretStoryOocPresence(
  input: InterpretStoryOocPresenceInput,
): Promise<StoryOocPresenceOverride | null> {
  if (input.oocDirective.trim().length === 0 || input.roster.length === 0) {
    return null;
  }

  const baseMessages = buildStoryOocPresenceMessages(input);

  for (let attempt = 1; attempt <= STORY_OOC_PRESENCE_MAX_ATTEMPTS; attempt += 1) {
    const messages =
      attempt === 1
        ? baseMessages
        : [...baseMessages, { role: 'system' as const, content: STORY_OOC_PRESENCE_RETRY_HINT }];

    try {
      const completion = await input.adapter.completeChat({
        providerId: input.providerId,
        model: input.model,
        settings: input.settings,
        messages,
        signal: input.signal ?? new AbortController().signal,
      });
      input.captureTrace?.(toStoryStageTrace(messages, completion.content));

      const draft = parseStoryOocPresenceResponse(completion.content);

      if (draft !== null) {
        return resolveStoryOocPresenceOverride({
          draft: gateStoryOocConcealmentDraft(draft, input),
          present: input.present,
          ...(input.concealed === undefined ? {} : { concealed: input.concealed }),
          roster: input.roster,
        });
      }
    } catch {
      // Best-effort: сбой провайдера/таймаут не должен ронять ход — пробуем ещё раз, затем null.
    }
  }

  return null;
}

const STORY_OOC_PRESENCE_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON {"present":["имя",...],"concealed":[],"location":null} без markdown.';

// Лексический гейт директив скрытости: изменения concealed из черновика модели применяются ТОЛЬКО
// когда сама OOC-директива про скрытность/обнаружение (или называет скрытого по имени). Страховка
// от лени локалки: на директиву «останьтесь одни» модель может вернуть "concealed": [] — без гейта
// это молча раскрыло бы тщательно посаженного в укрытие персонажа.
export const STORY_OOC_CONCEALMENT_DIRECTIVE_GATE =
  /пряч|спрят|скры|затаи|подслуш|подгляд|подсматр|тайком|тайно|незамет|замет|обнаруж|раскры|укры|застука|выследи|высле|шпион|крад[её]тся|исподтишка|инкогнито/iu;

function gateStoryOocConcealmentDraft(
  draft: StoryOocPresenceDraft,
  input: InterpretStoryOocPresenceInput,
): StoryOocPresenceDraft {
  if (draft.concealed === undefined) {
    return draft;
  }
  if (STORY_OOC_CONCEALMENT_DIRECTIVE_GATE.test(input.oocDirective)) {
    return draft;
  }

  // Директива без лексики скрытости: пропускаем изменение concealed, только если она называет
  // кого-то из НЫНЕ скрытых по имени (например «Тихона больше нет в укрытии» без глагола из гейта).
  const concealedIds = new Set(input.concealed ?? []);
  const directive = normalizeStoryOocText(input.oocDirective);
  const mentionsConcealedName = input.roster
    .filter((entry) => concealedIds.has(entry.entityId))
    .flatMap((entry) => entry.names)
    .some((name) => {
      const normalized = normalizeStoryOocText(name);

      return normalized.length >= 2 && directive.includes(normalized);
    });

  return mentionsConcealedName ? draft : { ...draft, concealed: undefined };
}

function buildStoryOocPresenceMessages(
  input: InterpretStoryOocPresenceInput,
): ProviderChatMessage[] {
  const presentSet = new Set(input.present);
  const concealedSet = new Set(input.concealed ?? []);
  const rosterLines = input.roster
    .filter((entry) => presentSet.has(entry.entityId))
    .map((entry) => {
      const display = entry.names.find((name) => name.trim().length > 0) ?? entry.entityId;
      const marks = [
        entry.isPlayer ? 'игрок, остаётся всегда' : null,
        concealedSet.has(entry.entityId) ? 'сейчас СКРЫТ — подслушивает' : null,
      ].filter((mark): mark is string => mark !== null);

      return `- ${display}${marks.length > 0 ? ` (${marks.join('; ')})` : ''}`;
    });

  return [
    {
      role: 'system',
      content: [
        'Ты интерпретируешь авторскую OOC-директиву о составе сцены.',
        'По директиве определи, КТО физически остаётся в сцене после неё.',
        'Семантика — «кто остаётся»: перечисли всех, кто продолжает присутствовать. Кого автор увёл/исключил («ушёл», «вышел», «остались одни», «наедине», «отошёл») — НЕ включай.',
        'Игрок (протагонист) присутствует всегда — его всегда включай в present.',
        'concealed — кто из present находится в сцене СКРЫТНО (прячется, подслушивает, остаётся незамеченным для остальных). Если автор кого-то спрятал («затаился», «подслушивает», «незаметно») — включи его в concealed (и в present тоже). Если скрытого обнаружили/он вышел из укрытия — убери его из concealed. Если директива не про скрытность — верни текущих скрытых без изменений.',
        'Если автор сменил место действия — верни новую локацию в location, иначе location: null.',
        'Если директива НЕ про состав сцены и не про место — верни всех присутствующих без изменений и location: null.',
        'Не выдумывай персонажей: используй только имена из списка присутствующих.',
        'Верни строго JSON без markdown и пояснений.',
        'JSON shape: {"present":["имя1","имя2"],"concealed":[],"location":null}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `Локация: ${input.location?.trim() || 'неизвестно'}`,
        'Сейчас в сцене:',
        rosterLines.length > 0 ? rosterLines.join('\n') : '- (никого)',
        '',
        `OOC-директива автора: ${input.oocDirective.trim()}`,
        '',
        'Кто остаётся в сцене после этой директивы (и кто из них скрыт)? Верни JSON.',
      ].join('\n'),
    },
  ];
}

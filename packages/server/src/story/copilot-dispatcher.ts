import type { ProviderChatMessage } from '@main/providers/types';
import {
  copilotDispatcherDecisionSchema,
  type CopilotDispatcherDecision,
  type CopilotOperationKind,
} from '@shared/story-copilot';
import type { StoryStageCall } from './story-stage-model-selection';
import type { CopilotRecallResult } from './copilot-recall';
import { extractStoryJsonObject, toStoryStageTrace, type StoryStageTrace } from './story-llm-json';

/**
 * Диспетчер соавтора (Ф5): по сообщению автора решает ровно одно — ответить текстом или запустить
 * типовую операцию (правка/создание сущности, заполнение чек-листа, черновик сцены). Целевая модель
 * — ЛОКАЛЬНАЯ (малый контекст, мусорный JSON), поэтому цикл — retry×3 с retry-hint отдельной
 * system-репликой, как у планировщика хода (см. `runStoryScenePlanner`,
 * packages/server/src/story/story-v2-planner.ts). Провал после 3 попыток — fail-loud (throw):
 * деградацию в текстовый ответ автору делает вызывающая сторона (этап Б), не этот модуль.
 */

export const COPILOT_DISPATCHER_MAX_ATTEMPTS = 3;

// Капы истории треда — применяет вызывающая сторона (этап Б) при сборке threadHistory; константы
// объявлены здесь, чтобы жить рядом с остальными капами промпта диспетчера.
export const COPILOT_THREAD_HISTORY_LIMIT = 12;
export const COPILOT_THREAD_MESSAGE_CHAR_LIMIT = 1200;

export class CopilotDispatcherError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'CopilotDispatcherError';
  }
}

const COPILOT_DISPATCHER_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';

const COPILOT_DISPATCHER_SYSTEM_PROMPT = [
  'Ты — диспетчер соавтора интерактивной истории. По сообщению автора выбери РОВНО одно:',
  '1) action "reply" — ответить текстом: совет, анализ, обсуждение, уточняющий вопрос;',
  '2) action "operation" — запустить типовую операцию, когда автор просит ИЗМЕНИТЬ проект.',
  '',
  'Операции:',
  '- "entity.patch" — изменить карточку СУЩЕСТВУЮЩЕЙ сущности (поля, описание, агент). targetEntityId обязателен (id из директории).',
  '- "entity.create" — создать НОВУЮ сущность. kindId — вид: character (персонаж), location (локация), faction (группа/гильдия), item, quest, rule, species, magic-system.',
  '- "entity.fields-preview" — показать список полей открытой карточки (что можно заполнить). targetEntityId — id из директории.',
  '- "entity.fill-from-draft" — заполнить пустые поля открытой карточки ИЗ ЧЕРНОВИКА (с домыслом, если просят «придумай»). targetEntityId — id из директории.',
  '- "entity.fill-agent-from-draft" — заполнить агента открытой карточки (цели/границы/инициатива/голос) ИЗ ЧЕРНОВИКА. targetEntityId — id из директории.',
  '- "entity.fill-agent" — заполнить агента открытой карточки (цели/границы/инициатива/голос) ИЗ ДАННЫХ МИРА (её карточка + контекст), строго секция agent. targetEntityId — id из директории.',
  '- "audit.fill" — заполнить пропуски из чек-листа готовности (пустые поля, цели агентов).',
  '- "scene.propose" — предложить черновик новой сцены (участники, место, опенинг).',
  '- "draft.patch" — написать или отредактировать черновик истории целиком (Markdown-канвас).',
  '- "draft.extract" — извлечь из черновика новые сущности (персонажей, локации, группы) в кодекс проекта.',
  '- "draft.preview" — показать СПИСОК того, что можно извлечь из черновика, БЕЗ создания карточек (dry-run на вопрос «какие сущности можешь извлечь?»).',
  '- "beliefs.extract" — извлечь ПЕРСПЕКТИВЫ/убеждения персонажей друг о друге из ТЕКСТА ЧЕРНОВИКА.',
  '- "perspectives.suggest" — вывести перспективы ОТКРЫТОЙ карточки ИЗ ДАННЫХ МИРА (других карточек/контекста). targetEntityId — эта сущность.',
  '- "relations.extract" — извлечь из черновика СВЯЗИ между уже существующими сущностями кодекса (запускать после того, как сущности уже добавлены).',
  '- "relations.suggest" — вывести связи ОТКРЫТОЙ карточки ИЗ ДАННЫХ МИРА (других карточек/контекста), а не из черновика. targetEntityId — эта сущность.',
  '- "parameters.patch" — изменить параметры истории (жанры, тон, темп, рейтинг, перспектива).',
  '- "scene.patch" — изменить ПОДГОТОВКУ существующей сцены (участники, место, опенинг, цели актёров). targetEntityId — id или название сцены из списка сцен проекта в снапшоте.',
  '- "profile-field.create" — предложить новое поле профиля вида сущности (kindId).',
  '- "attribute-template.create" — предложить новый шаблон в глобальную библиотеку атрибутов.',
  '',
  'Ответ — строго один JSON-объект без markdown:',
  '{"action":"reply","text":"..."}',
  '{"action":"operation","operation":"entity.create","kindId":"character","instruction":"..."}',
  '{"action":"operation","operation":"entity.patch","targetEntityId":"<id>","instruction":"..."}',
  '',
  'Правила:',
  '- instruction — подробная инструкция исполнителю по-русски: что сделать, с деталями из контекста (имена, id, факты).',
  '- Просят создать/добавить — entity.create. Изменить/дополнить существующее — entity.patch (найди id в директории).',
  '- «Заполни пробелы/пропуски» — audit.fill. Просят НОВУЮ сцену — scene.propose.',
  '- Просят изменить/дополнить УЖЕ СУЩЕСТВУЮЩУЮ сцену (добавить участника, поменять место, задать цели актёру) — scene.patch, targetEntityId ищи в блоке [Сцены проекта] снапшота (id или title сцены).',
  '- Просят про черновик (написать/править/переписать/извлечь) — draft.patch (написать/поправить текст) или draft.extract/beliefs.extract (извлечь сущности/убеждения из уже написанного текста).',
  '- Черновик истории УЖЕ сохранён в проекте (см. блок [Черновик истории] в снапшоте) — операции draft.extract/draft.patch/beliefs.extract/relations.extract читают его сами. НИКОГДА не проси автора прислать/вставить текст черновика. Если черновик присутствует и автор просит извлечь из него персонажей/сущности — сразу operation draft.extract (или beliefs.extract для убеждений), НЕ reply.',
  '- Просят извлечь/построить/найти СВЯЗИ между сущностями (а не сами сущности) — relations.extract, не draft.extract: draft.extract относит НОВЫЕ сущности только к уже существующим, а relations.extract ищет связи между сущностями, которые уже есть в кодексе.',
  '- «Заполни связи ИЗ ЧЕРНОВИКА» (открытой карточки) — relations.extract; «заполни связи» БЕЗ слова «черновик» — relations.suggest (выводит связи открытой сущности из данных мира: других карточек и контекста). targetEntityId — открытая сущность.',
  '- «Заполни перспективы ИЗ ЧЕРНОВИКА» (открытой карточки) — beliefs.extract; «заполни перспективы» БЕЗ слова «черновик» — perspectives.suggest (выводит перспективы из данных мира). targetEntityId — открытая сущность.',
  '- «Заполни агента ИЗ ЧЕРНОВИКА» (открытой карточки) — entity.fill-agent-from-draft; «заполни агента» БЕЗ слова «черновик» — entity.fill-agent (строго секция agent из данных мира). targetEntityId — открытая сущность.',
  '- Спрашивают, ЧТО/какие сущности можно извлечь из черновика, или просят СПИСОК/превью извлекаемого (без создания) — draft.preview, не draft.extract и не reply. Собственно создание карточек («извлеки …») — draft.extract.',
  '- Просят заполнить поля/атрибуты КОНКРЕТНОЙ (открытой) карточки ИЗ ЧЕРНОВИКА («заполни поля из черновика, чего не хватает — придумай») — entity.fill-from-draft (targetEntityId — эта сущность), НЕ draft.extract (тот создаёт НОВЫЕ) и НЕ audit.fill. Просто «заполни поля»/«дополни карточку» без слова «черновик» — entity.patch. «Покажи, какие поля можешь заполнить» — entity.fields-preview.',
  '- Просят пожанровое/тон/темп/рейтинг — parameters.patch.',
  '- Просят новое поле профиля персонажа/сущности — profile-field.create (kindId — вид сущности).',
  '- Просят новый шаблон в библиотеку атрибутов — attribute-template.create.',
  '- Запрос неоднозначен или данных мало — action "reply" с уточняющим вопросом.',
].join('\n');

// Библиотечный режим соавтора (снос пикера проектов на /library*, см. copilot-service.ts
// isLibraryScope): скрытый служебный проект-контейнер не несёт ни кодекса, ни сцен, ни черновика —
// поэтому набор доступных операций сведён к ЕДИНСТВЕННОЙ, применимой к глобальной, не привязанной к
// проекту библиотеке атрибутов. Сюжетные операции явно объявлены недоступными, чтобы модель не
// пыталась выбрать entity.patch/scene.propose/etc. по инерции обучающих примеров.
export const COPILOT_LIBRARY_DISPATCHER_SYSTEM_PROMPT = [
  'Ты — диспетчер соавтора ГЛОБАЛЬНОЙ библиотеки атрибутов (не проект, а общий, переиспользуемый в',
  'любом проекте справочник шаблонов полей профиля). По сообщению автора выбери РОВНО одно:',
  '1) action "reply" — ответить текстом: совет, уточняющий вопрос, объяснение, что доступно;',
  '2) action "operation" — запустить операцию "attribute-template.create", когда автор просит',
  '   предложить/добавить/создать новый шаблон атрибута в библиотеку.',
  '',
  'Ответ — строго один JSON-объект без markdown:',
  '{"action":"reply","text":"..."}',
  '{"action":"operation","operation":"attribute-template.create","instruction":"..."}',
  '',
  'Правила:',
  '- instruction — подробная инструкция исполнителю по-русски: какой атрибут предложить, для какого',
  '  вида сущности, с какими деталями (тип поля, категория, 18+ или нет).',
  '- Сюжетные операции (сущности, сцены, черновик, параметры истории, поля профиля проекта) здесь',
  '  НЕДОСТУПНЫ — если автор просит о них, ответь "reply" и предложи открыть соавтора внутри',
  '  конкретного проекта истории (панель соавтора там же, что и обычно, — на экранах проекта).',
  '- Запрос неоднозначен или данных мало — action "reply" с уточняющим вопросом.',
].join('\n');

// Пер-операционные описания для динамического (контекст-осознанного) промпта диспетчера: когда тред
// открыт на конкретном экране (surface ≠ project), диспетчер получает ТОЛЬКО разрешённые операции —
// меньше выбора → надёжнее на локальной модели, а раннер деградирует остальное в reply (защита).
const COPILOT_OPERATION_DESCRIPTIONS: Record<CopilotOperationKind, string> = {
  'entity.patch':
    '- "entity.patch" — изменить карточку СУЩЕСТВУЮЩЕЙ сущности (поля, описание, агент). targetEntityId — id из директории (можно опустить, если контекст задаёт открытую карточку).',
  'entity.create':
    '- "entity.create" — создать НОВУЮ сущность. kindId — вид: character (персонаж), location (локация), faction (группа/гильдия), item, quest, rule, species, magic-system.',
  'entity.fields-preview':
    '- "entity.fields-preview" — показать СПИСОК полей открытой карточки (что можно заполнить), без изменений.',
  'entity.fill-from-draft':
    '- "entity.fill-from-draft" — заполнить ПУСТЫЕ поля открытой карточки данными ИЗ ЧЕРНОВИКА (с домыслом недостающего, если автор просит «придумай»).',
  'entity.fill-agent-from-draft':
    '- "entity.fill-agent-from-draft" — заполнить АГЕНТА открытой карточки (цели/границы/инициатива/голос) ИЗ ЧЕРНОВИКА.',
  'entity.fill-agent':
    '- "entity.fill-agent" — заполнить АГЕНТА открытой карточки (цели/границы/инициатива/голос) из ДАННЫХ МИРА (карточка/контекст), строго секция agent; дефолт для «заполни агента» без слова «черновик».',
  'audit.fill': '- "audit.fill" — заполнить пропуски из чек-листа готовности (пустые поля, цели агентов).',
  'scene.propose': '- "scene.propose" — предложить черновик новой сцены (участники, место, опенинг).',
  'draft.patch': '- "draft.patch" — написать или отредактировать черновик истории целиком (Markdown-канвас).',
  'draft.extract':
    '- "draft.extract" — извлечь из черновика новые сущности (персонажей, локации, группы) в кодекс проекта.',
  'draft.preview':
    '- "draft.preview" — показать СПИСОК извлекаемого из черновика БЕЗ создания карточек (на вопрос «что можешь извлечь?»).',
  'beliefs.extract':
    '- "beliefs.extract" — извлечь ПЕРСПЕКТИВЫ/убеждения персонажей друг о друге из ТЕКСТА ЧЕРНОВИКА (на карточке — перспективы открытой сущности).',
  'perspectives.suggest':
    '- "perspectives.suggest" — вывести перспективы ОТКРЫТОЙ карточки из ДАННЫХ МИРА (других карточек/контекста); дефолт для «заполни перспективы» без слова «черновик».',
  'relations.extract':
    '- "relations.extract" — извлечь СВЯЗИ между существующими сущностями из ТЕКСТА ЧЕРНОВИКА (только когда автор упомянул черновик).',
  'relations.suggest':
    '- "relations.suggest" — вывести связи ОТКРЫТОЙ карточки из ДАННЫХ МИРА (других карточек/контекста); дефолт для «заполни связи» без слова «черновик».',
  'parameters.patch': '- "parameters.patch" — изменить параметры истории (жанры, тон, темп, рейтинг, перспектива).',
  'scene.patch':
    '- "scene.patch" — изменить ПОДГОТОВКУ существующей сцены (участники, место, опенинг, цели актёров). targetEntityId — id/название сцены (можно опустить, если контекст задаёт открытую сцену).',
  'profile-field.create': '- "profile-field.create" — предложить новое поле профиля вида сущности (kindId).',
  'attribute-template.create': '- "attribute-template.create" — предложить новый шаблон в глобальную библиотеку атрибутов.',
};

export type CopilotDispatcherFocus = {
  readonly entityLabel?: string;
  readonly entityKindId?: string;
  readonly sceneTitle?: string;
};

// Динамический системный промпт диспетчера для контекст-ограниченного экрана (surface ≠ project).
// Перечисляет только `allowedOperations`; на просьбу вне списка велит вернуть reply-подсказку. Для
// surface=project вызывающая сторона использует полный COPILOT_DISPATCHER_SYSTEM_PROMPT без изменений.
export function buildCopilotDispatcherSystemPrompt(
  allowedOperations: readonly CopilotOperationKind[],
  focus?: CopilotDispatcherFocus,
): string {
  const focusLines: string[] = [];

  if (focus?.entityLabel !== undefined) {
    focusLines.push(
      '',
      `Контекст: открыта карточка сущности «${focus.entityLabel}»${
        focus.entityKindId ? ` (вид ${focus.entityKindId})` : ''
      }. Операции применяй К НЕЙ — targetEntityId/kindId можно не указывать, контекст подставит их автоматически.`,
    );
  } else if (focus?.sceneTitle !== undefined) {
    focusLines.push(
      '',
      `Контекст: открыта сцена «${focus.sceneTitle}». scene.patch применяй к ней — targetEntityId можно не указывать.`,
    );
  }

  if (allowedOperations.length === 0) {
    return [
      'Ты — диспетчер соавтора интерактивной истории. На этом экране типовых операций НЕТ.',
      ...focusLines,
      '',
      'Всегда возвращай action "reply": совет, анализ, обсуждение или уточняющий вопрос. Если автор',
      'просит изменить проект — вежливо подскажи, на каком экране это делается (создание сущностей — в',
      'вики мира, параметры — на экране параметров, сцена — на её экране).',
      '',
      'Ответ — строго один JSON-объект без markdown: {"action":"reply","text":"..."}',
    ].join('\n');
  }

  return [
    'Ты — диспетчер соавтора интерактивной истории. По сообщению автора выбери РОВНО одно:',
    '1) action "reply" — ответить текстом: совет, анализ, обсуждение, уточняющий вопрос;',
    '2) action "operation" — запустить типовую операцию, когда автор просит ИЗМЕНИТЬ проект.',
    ...focusLines,
    '',
    'На этом экране доступны ТОЛЬКО следующие операции:',
    ...allowedOperations.map((operation) => COPILOT_OPERATION_DESCRIPTIONS[operation]),
    '',
    'Ответ — строго один JSON-объект без markdown:',
    '{"action":"reply","text":"..."}',
    '{"action":"operation","operation":"<одна из доступных выше>","instruction":"..."}',
    '',
    'Правила:',
    '- instruction — подробная инструкция исполнителю по-русски: что сделать, с деталями из контекста (имена, id, факты).',
    '- Если автор просит операцию, которой НЕТ в списке доступных выше, — верни action "reply" и подскажи, на каком экране проекта это делается. НЕ выбирай операцию не из списка.',
    '- Черновик истории уже сохранён в проекте (блок [Черновик истории] в снапшоте) — операции draft.*/beliefs.extract/relations.extract читают его сами; никогда не проси автора прислать текст.',
    // Роутинг-подсказки по извлечению добавляем ТОЛЬКО когда операция в списке доступных — иначе на
    // экране без неё правило звало бы недоступную операцию. Локальная модель по инерции отвечает на
    // ВОПРОС текстом (reply) — явное правило разворачивает «что можно извлечь?» в draft.preview.
    ...extractionRoutingRules(allowedOperations),
    '- Запрос неоднозначен или данных мало — action "reply" с уточняющим вопросом.',
  ].join('\n');
}

// Явные роутинг-правила извлечения для динамического промпта — каждое включается, только если его
// операция среди разрешённых на экране. Без них локалка сваливает вопрос-о-извлечении в вольный reply.
function extractionRoutingRules(allowedOperations: readonly CopilotOperationKind[]): string[] {
  const allowed = new Set<CopilotOperationKind>(allowedOperations);
  const rules: string[] = [];

  if (allowed.has('entity.fields-preview')) {
    rules.push(
      '- «Покажи/какие поля/атрибуты можешь заполнить», список полей открытой карточки — operation "entity.fields-preview", НЕ reply.',
    );
  }

  if (allowed.has('entity.fill-from-draft')) {
    rules.push(
      '- «Заполни поля/атрибуты открытой карточки ИЗ ЧЕРНОВИКА» (в т.ч. «чего не хватает — придумай») — operation "entity.fill-from-draft". А просто «заполни поля»/«дополни карточку» БЕЗ слова «черновик» — entity.patch (выводит из мира истории). Заполнение пропусков чек-листа готовности — audit.fill.',
    );
  }

  if (allowed.has('entity.fill-agent-from-draft') && allowed.has('entity.fill-agent')) {
    // Та же развилка, что у связей/перспектив: единственный сигнал — слово «черновик». ДЕЦИЗИВНО,
    // иначе локалка по инерции валит «заполни агента» в общий entity.patch (правит лишние поля).
    rules.push(
      '- АГЕНТ открытой карточки (цели/границы/инициатива/голос). Смотри на слово «черновик»/«draft»: ЕСТЬ → operation "entity.fill-agent-from-draft" (из ТЕКСТА черновика). НЕТ («заполни агента», «настрой агента») → operation "entity.fill-agent" (из ДАННЫХ МИРА, строго секция agent). БЕЗ явного «черновик» НИКОГДА не выбирай entity.fill-agent-from-draft, и НЕ используй общий entity.patch для агента.',
    );
  } else if (allowed.has('entity.fill-agent-from-draft')) {
    rules.push(
      '- «Заполни агента ИЗ ЧЕРНОВИКА» открытой карточки (цели/границы/инициатива/голос) — operation "entity.fill-agent-from-draft".',
    );
  } else if (allowed.has('entity.fill-agent')) {
    rules.push(
      '- «Заполни/настрой агента» открытой карточки (цели/границы/инициатива/голос) — operation "entity.fill-agent" (из данных мира, строго секция agent).',
    );
  }

  if (allowed.has('draft.preview')) {
    rules.push(
      '- Вопрос «какие/что сущности можно извлечь из черновика», просьба показать СПИСОК/превью извлекаемого (без создания) — это operation "draft.preview", НЕ reply: сама операция и даёт список.',
    );
  }

  if (allowed.has('draft.extract')) {
    rules.push(
      '- «Извлеки <вид> из черновика», «создай карточки из черновика» — operation "draft.extract" (создаёт сущности).',
    );
  }

  if (allowed.has('relations.suggest') && allowed.has('relations.extract')) {
    // Развилка для локальной модели: единственный сигнал — слово «черновик». Формулируем ДЕЦИЗИВНО,
    // иначе модель по инерции берёт relations.extract даже на «заполни связи» без черновика.
    rules.push(
      '- СВЯЗИ открытой карточки. Смотри на слово «черновик»/«draft» в просьбе: ЕСТЬ оно → operation "relations.extract" (связи из ТЕКСТА черновика). НЕТ его («заполни связи», «построй связи», «свяжи») → operation "relations.suggest" (связи из ДАННЫХ МИРА: других карточек и контекста). БЕЗ явного слова «черновик» НИКОГДА не выбирай relations.extract.',
    );
  } else if (allowed.has('relations.extract')) {
    rules.push(
      '- «Извлеки/построй/заполни связи из черновика» — operation "relations.extract" (связи между существующими сущностями из текста черновика), НЕ draft.extract.',
    );
  } else if (allowed.has('relations.suggest')) {
    rules.push(
      '- «Заполни/построй связи» открытой карточки — operation "relations.suggest" (связи сущности из данных мира).',
    );
  }

  if (allowed.has('perspectives.suggest') && allowed.has('beliefs.extract')) {
    rules.push(
      '- ПЕРСПЕКТИВЫ/убеждения открытой карточки. Смотри на слово «черновик»/«draft»: ЕСТЬ → operation "beliefs.extract" (из ТЕКСТА черновика). НЕТ («заполни перспективы») → operation "perspectives.suggest" (из ДАННЫХ МИРА). БЕЗ явного «черновик» НИКОГДА не выбирай beliefs.extract.',
    );
  } else if (allowed.has('perspectives.suggest')) {
    rules.push(
      '- «Заполни перспективы» открытой карточки — operation "perspectives.suggest" (перспективы сущности из данных мира).',
    );
  }

  return rules;
}

export function buildCopilotDispatcherMessages(input: {
  readonly systemPrompt?: string;
  readonly snapshotBlock: string;
  readonly recall?: CopilotRecallResult;
  readonly threadHistory: readonly { role: 'user' | 'assistant'; content: string }[];
  readonly userMessage: string;
}): ProviderChatMessage[] {
  const userSections = [
    input.snapshotBlock,
    '',
    ...(input.recall === undefined
      ? []
      : ['[Найденный контекст]', ...formatCopilotRecallSection(input.recall), '']),
    '[История треда]',
    ...formatCopilotThreadHistorySection(input.threadHistory),
    '',
    '[Сообщение автора]',
    input.userMessage,
  ];

  return [
    { role: 'system', content: input.systemPrompt ?? COPILOT_DISPATCHER_SYSTEM_PROMPT },
    { role: 'user', content: userSections.join('\n') },
  ];
}

function formatCopilotRecallSection(recall: CopilotRecallResult): string[] {
  const lines: string[] = [];

  if (recall.canonContext !== null) {
    lines.push(recall.canonContext);
  }

  if (recall.memories.length > 0) {
    lines.push('Память:', ...recall.memories.map((memory) => `- ${memory}`));
  }

  return lines.length === 0 ? ['ничего не найдено'] : lines;
}

function formatCopilotThreadHistorySection(
  history: readonly { role: 'user' | 'assistant'; content: string }[],
): string[] {
  if (history.length === 0) {
    return ['(тред только начался)'];
  }

  return history.map((message) => `${message.role === 'user' ? 'Автор' : 'Соавтор'}: ${message.content}`);
}

export async function runCopilotDispatcher(input: {
  readonly call: StoryStageCall;
  readonly messages: readonly ProviderChatMessage[];
  readonly captureTrace?: (trace: StoryStageTrace) => void;
  readonly signal?: AbortSignal;
}): Promise<CopilotDispatcherDecision> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= COPILOT_DISPATCHER_MAX_ATTEMPTS; attempt += 1) {
    const messages =
      attempt === 1
        ? input.messages
        : [...input.messages, { role: 'system' as const, content: COPILOT_DISPATCHER_RETRY_HINT }];
    const completion = await input.call.adapter.completeChat({
      providerId: input.call.providerId,
      model: input.call.model,
      messages,
      settings: input.call.settings,
      signal: input.signal ?? new AbortController().signal,
    });

    input.captureTrace?.(
      toStoryStageTrace(messages, completion.content, {
        providerId: input.call.providerId,
        model: input.call.model,
      }),
    );

    const parsed = copilotDispatcherDecisionSchema.safeParse(
      sanitizeCopilotDispatcherRaw(extractStoryJsonObject(completion.content)),
    );

    if (parsed.success) {
      return parsed.data;
    }

    lastError = parsed.error;
  }

  throw new CopilotDispatcherError(
    `Диспетчер соавтора не вернул валидное решение после ${COPILOT_DISPATCHER_MAX_ATTEMPTS} попыток.`,
    { cause: lastError },
  );
}

// Частые формы, которыми локальная модель заменяет канонические имена операций из
// copilotOperationKindSchema — сопоставляем best-effort, не изобретая сложную эвристику.
const COPILOT_OPERATION_ALIASES: Record<string, string> = {
  entity_create: 'entity.create',
  create: 'entity.create',
  patch: 'entity.patch',
  entity_patch: 'entity.patch',
  scene: 'scene.propose',
  audit: 'audit.fill',
  draft_patch: 'draft.patch',
  draft: 'draft.patch',
  extract: 'draft.extract',
  draft_extract: 'draft.extract',
  preview: 'draft.preview',
  draft_preview: 'draft.preview',
  entity_fields_preview: 'entity.fields-preview',
  fields_preview: 'entity.fields-preview',
  entity_fill_from_draft: 'entity.fill-from-draft',
  fill_from_draft: 'entity.fill-from-draft',
  entity_fill_agent_from_draft: 'entity.fill-agent-from-draft',
  fill_agent_from_draft: 'entity.fill-agent-from-draft',
  agent_from_draft: 'entity.fill-agent-from-draft',
  entity_fill_agent: 'entity.fill-agent',
  fill_agent: 'entity.fill-agent',
  agent: 'entity.fill-agent',
  beliefs: 'beliefs.extract',
  beliefs_extract: 'beliefs.extract',
  perspectives_suggest: 'perspectives.suggest',
  perspectives: 'perspectives.suggest',
  suggest_perspectives: 'perspectives.suggest',
  relations: 'relations.extract',
  relations_extract: 'relations.extract',
  relation_extract: 'relations.extract',
  relations_suggest: 'relations.suggest',
  relation_suggest: 'relations.suggest',
  suggest_relations: 'relations.suggest',
  parameters: 'parameters.patch',
  params: 'parameters.patch',
  parameters_patch: 'parameters.patch',
  scene_patch: 'scene.patch',
  field: 'profile-field.create',
  profile_field_create: 'profile-field.create',
  field_create: 'profile-field.create',
  template: 'attribute-template.create',
  attribute_template_create: 'attribute-template.create',
  template_create: 'attribute-template.create',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Best-effort санитайзер ДО Zod (как sanitizeStoryPlannerRaw в story-v2-planner.ts): срезаем до
// известных ключей и мапим распространённые альтернативные формы operation. Не строгий парсер —
// цель лишь спасти явно узнаваемый мусор, остальное отфильтрует сама схема на следующей попытке.
export function sanitizeCopilotDispatcherRaw(raw: unknown): unknown {
  if (!isRecord(raw)) {
    return raw;
  }

  const operation =
    typeof raw.operation === 'string'
      ? (COPILOT_OPERATION_ALIASES[raw.operation] ?? raw.operation)
      : raw.operation;

  return {
    action: raw.action,
    ...(typeof raw.text === 'string' ? { text: raw.text } : {}),
    ...(operation === undefined ? {} : { operation }),
    ...(typeof raw.instruction === 'string' ? { instruction: raw.instruction } : {}),
    ...(raw.targetEntityId === undefined ? {} : { targetEntityId: raw.targetEntityId }),
    ...(raw.kindId === undefined ? {} : { kindId: raw.kindId }),
  };
}

import { z } from 'zod';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderChatMessage } from '@main/providers/types';
import {
  storyCompletionCanonFactSchema,
  type StoryCompletionCanonFact,
  type StoryCompletionCanonFactResult,
} from '@shared/story-completion';
import {
  completeStoryCodexExtractionText,
  formatStoryCodexDirectoryForPrompt,
  formatStorySceneExtractionContext,
  matchStoryCodexDirectoryEntry,
  parseStoryCodexExtractionJson,
  pickExtractionArray,
  pickExtractionRecord,
  projectStoryCodexDirectory,
  resolveCodexCandidateClassification,
  safeParseStoryCodexExtractionJson,
  type StorySceneCodexDirectoryEntry,
  type StorySceneCodexExtractorInput,
} from './story-scene-codex-extraction';
import { loadStorySceneContext, resolveStoryResponsePlan } from './story-runtime-setup';

/**
 * Scene-completion canon-fact extractor. Reads the played scene plus the existing project `rule`
 * directory and proposes new / refined canon facts as `StoryCompletionCanonFact` candidates. The
 * model writes the prose; relation/action defaults and existing-entity matching are deterministic.
 */

export type StorySceneCanonExtractorResult = {
  readonly canonFacts: readonly StoryCompletionCanonFact[];
  // Ф4 (00plans/story-stress-gripes-plan.md, G-B): наблюдаемость по образцу droppedCount в Ф1
  // (canon-event-extractor) — «сырых айтемов было N>0, выжило 0» иначе тонет в молчаливом continue
  // схема-парса (canonExtractionFactSchema молча дропала айтемы без name, а name у слабой локалки
  // часто пуст/переименован). rawCount — сколько элементов вернула модель ДО схема-валидации;
  // keptCount — сколько прошло валидацию (после fallback-имени). Дедуп факт-vs-событие/факт-vs-факт
  // происходит ПОЗЖЕ, в story-scene-completion.ts, и может дожать keptCount>0 обратно до нуля — это
  // отдельный сигнал, собираемый на уровне сервиса (story-scenes-service.ts), не здесь.
  readonly rawCount: number;
  readonly keptCount: number;
  readonly rawText?: string;
};

export type StorySceneCanonRegenerateInput = StorySceneCodexExtractorInput & {
  readonly candidate: StoryCompletionCanonFact;
};

export type StorySceneCanonRegenerateResult = {
  readonly result: StoryCompletionCanonFactResult;
  readonly relation: StoryCompletionCanonFact['relation'];
  readonly action: StoryCompletionCanonFact['action'];
  readonly rawText?: string;
};

export type StorySceneCanonExtractor = {
  readonly extract: (
    input: StorySceneCodexExtractorInput,
  ) => Promise<StorySceneCanonExtractorResult>;
  readonly regenerate: (
    input: StorySceneCanonRegenerateInput,
  ) => Promise<StorySceneCanonRegenerateResult>;
};

// Ф4 (00plans/story-stress-gripes-plan.md, G-B): «молчаливая схема» — name раньше был обязателен
// (min(1)), а слабая локалка нередко отдаёт факт только через `fact`/`summary`, переименовав или
// пропустив `name`. Схема требовала name → safeParse молча проваливался, секция репортилась 'ok' с
// пустым итогом. name теперь опционален; недостающее имя достраивается в buildCanonFactCandidate
// (fallbackCanonFactName) из fact/summary — схема здесь только проверяет форму присланного значения.
// Ф4-доводка №2 (G-B): все опциональные поля — .nullish(), не .optional(). Zod .optional()
// принимает undefined, но НЕ null, а локалка честно пишет null в незаполненные поля
// («"relation": null») — и safeParse убивал ВЕСЬ айтем с идеально заполненными name/fact/summary
// (живой пример: ре-тест «признание Тимофея» 2026-07-10, warn-лог показал валидный факт,
// отброшенный целиком). Даунстрим (buildCanonFactCandidate) и так всюду терпит null через `?? ''`.
const canonExtractionFactSchema = z
  .object({
    name: z.string().trim().max(200).nullish(),
    label: z.string().trim().max(200).nullish(),
    summary: z.string().trim().max(5000).nullish(),
    fact: z.string().trim().max(5000).nullish(),
    status: z.string().trim().max(120).nullish(),
    scope: z.string().trim().max(2000).nullish(),
    source: z.string().trim().max(2000).nullish(),
    implications: z.string().trim().max(2000).nullish(),
    contradictions: z.string().trim().max(2000).nullish(),
    relation: z.string().trim().nullish(),
    existingRefSlug: z.string().trim().nullish(),
    existingName: z.string().trim().nullish(),
  })
  .passthrough();

export function createStorySceneCanonExtractor(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
}): StorySceneCanonExtractor {
  return {
    async extract(request) {
      const { project, session } = await loadStorySceneContext(input.repositories, {
        projectId: request.projectId,
        sessionId: request.sessionId,
      });
      const responsePlan = await resolveStoryResponsePlan(input.repositories, project, session);
      const { provider, chatModel } = responsePlan.modelSelection;
      const adapter = input.adapterRegistry.get(provider.kind);
      const providerSettings = decodeJson<JsonValue>(provider.settings_json);
      const existing = await input.repositories.storyCodex.listEntities({
        projectId: request.projectId,
        kindId: 'rule',
      });
      const directory = projectStoryCodexDirectory(existing, 'fact');
      const rawText = await completeStoryCodexExtractionText({
        adapter,
        providerId: provider.id,
        model: chatModel.provider_model_id,
        settings: providerSettings,
        messages: buildStorySceneCanonExtractionMessages({ request, directory }),
      });

      const parsed = parseStorySceneCanonExtraction(rawText, directory);

      // Ф4-доводка (G-B): «сырых>0, выжило 0» уходит ревьюеру как all-rejected issue, но БЕЗ куска
      // сырого ответа диагностировать ПРИЧИНУ (русские ключи? строки вместо объектов? мусор?)
      // пост-фактум невозможно — rawText нигде не персистится. Логируем сниппет ровно в этом случае.
      if (parsed.rawCount > 0 && parsed.keptCount === 0) {
        console.warn(
          `Ф4 (G-B): все ${parsed.rawCount} сырых канон-фактов отброшены на парсе. Сниппет ответа: ${rawText.slice(0, 800)}`,
        );
      }

      return {
        canonFacts: parsed.facts,
        rawCount: parsed.rawCount,
        keptCount: parsed.keptCount,
        rawText,
      };
    },

    async regenerate(request) {
      const { project, session } = await loadStorySceneContext(input.repositories, {
        projectId: request.projectId,
        sessionId: request.sessionId,
      });
      const responsePlan = await resolveStoryResponsePlan(input.repositories, project, session);
      const { provider, chatModel } = responsePlan.modelSelection;
      const adapter = input.adapterRegistry.get(provider.kind);
      const providerSettings = decodeJson<JsonValue>(provider.settings_json);
      const rawText = await completeStoryCodexExtractionText({
        adapter,
        providerId: provider.id,
        model: chatModel.provider_model_id,
        settings: providerSettings,
        messages: buildStorySceneCanonRegenerateMessages(request),
      });

      return {
        ...parseStorySceneCanonRegeneration(rawText, request.candidate),
        rawText,
      };
    },
  };
}

export function buildStorySceneCanonExtractionMessages(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
}): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории и извлекаешь факты канона из завершенной сцены.',
        'Канон — это атомарные утверждения о мире и истории, которые нужно помнить и не переписывать случайно.',
        'Качество важнее экономии токенов. Не выдумывай факты, которых нет в данных сцены.',
        'Пиши только по-русски. Верни строго JSON без markdown, пояснений до или после JSON.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStorySceneCanonExtractionPrompt(input),
    },
  ];
}

export function buildStorySceneCanonExtractionPrompt(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
}): string {
  const instructions = input.request.instructions?.trim();
  const canonEvents = input.request.canonEvents ?? [];

  return [
    // Fix 9 качество (00plans/story-canon-refinement-plan.md): если у нас уже есть извлечённые события
    // сцены — деривируем факты ИЗ них (грунтует факт в конкретике, отсеивает интенции/договорённости).
    // Без событий (extractor события не сконфигурирован/упал) — холодный проход как раньше (fallback).
    ...(canonEvents.length > 0
      ? buildCanonFactDerivationIntroLines(canonEvents)
      : buildCanonFactColdIntroLines()),
    'Если факт уже существует и сцена его уточняет, используй relation "refinement" и заполни existingRefSlug или existingName существующей записи.',
    'Если факт полностью покрыт существующей записью, используй relation "duplicate".',
    'Если факт противоречит существующему канону или ты не уверен, используй relation "conflict".',
    'Для совершенно новых фактов используй relation "new" и оставь existingRefSlug и existingName пустыми (null).',
    'Допустимые значения relation: new, refinement, duplicate, conflict.',
    'status выбирай из: принято, секрет, гипотеза, отклонено.',
    'Формат ответа строго JSON:',
    '{"facts":[{"name":"короткое название факта","label":"то же, что name","summary":"1 фраза для карточки","fact":"точная формулировка факта","status":"принято","scope":"область действия","source":"откуда факт","implications":"что меняет или ограничивает","contradictions":"возможные конфликты или пусто","relation":"new","existingRefSlug":null,"existingName":null}]}',
    instructions === undefined || instructions.length === 0
      ? null
      : `Дополнительная инструкция пользователя: ${instructions}`,
    '',
    ...formatStorySceneExtractionContext({
      sessionTitle: input.request.sessionTitle,
      storySettings: input.request.storySettings,
      checkpointSummaries: input.request.checkpointSummaries,
      sceneSummary: input.request.sceneSummary,
    }),
    '',
    'Существующие факты канона:',
    formatStoryCodexDirectoryForPrompt(input.directory, 'факт'),
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

// Fix 9 качество: холодный проход (нет извлечённых событий сцены — fallback как было в базовом Fix 9).
function buildCanonFactColdIntroLines(): readonly string[] {
  return [
    'Извлеки из завершенной сцены новые и уточняющие факты канона.',
    'Не возвращай персонажей, локации, группы и сюжетные линии: для них есть отдельные слои.',
    // Fix 9 (00plans/story-fixes-plan.md): планка была слишком узкой («только незыблемые правила/запреты»),
    // из-за чего бытовые сцены давали 0 фактов. Разрешаем «мягкий канон» — устойчивые обстоятельства мира,
    // которые сцена ПОДТВЕРДИЛА и которые стоит помнить, а не только вечные законы.
    'Хорошие факты: устойчивые обстоятельства мира, которые сцена установила или подтвердила и которые важно помнить дальше — решения, договорённости, обещания, запреты, тайны, правила, стартовые условия, устойчивые состояния мест/предметов/явлений (например: «гостиница „Прибой“ закрывается на зиму», «маяк меняет ритм в шторм»).',
    // Fix 9 качество: разграничение слоёв — намерение/план/договорённость о будущем это НЕ факт канона.
    'Намерение, план, решение-что-сделать-дальше или договорённость о будущем — это НЕ факт канона (их место в сюжетных линиях и памяти).',
    'Это НЕ мимолётные действия или эмоции одного хода; факт должен оставаться верным и после сцены.',
    // Fix 9: люк «нет фактов → []» был слишком лёгким для слабой модели → систематический ноль. Просим
    // сначала честно поискать подтверждённые сценой обстоятельства; пусто — только если их правда нет.
    'Сначала выпиши все устойчивые обстоятельства, которые сцена подтвердила. Верни {"facts":[]} ТОЛЬКО если сцена не установила ни одного факта о мире (например, чисто разговорная сцена без новых обстоятельств).',
  ];
}

// Fix 9 качество: деривационный проход — есть извлечённые события сцены, факты выводим ИЗ них.
// Ф4 (00plans/story-stress-gripes-plan.md, G-B): «кап-голодание» — на reveal-насыщенной сцене вехи
// (canonEvents) занимают весь адаптивный кап (Ф1), и старая инструкция ограничивала деривацию ТОЛЬКО
// перечисленным списком событий, хотя ниже в промпте уже есть сводки чекпоинтов и итог сцены
// (formatStorySceneExtractionContext) — публичное раскрытие могло попасть в сводку, но не влезть в
// кап событий. Инструкция теперь явно велит смотреть и туда, плюс даёт пример именно РАСКРЫТИЯ (самый
// частый источник canonFacts=0 на насыщенных сценах).
function buildCanonFactDerivationIntroLines(
  canonEvents: readonly { readonly summary: string }[],
): readonly string[] {
  return [
    'Тебе даны СОБЫТИЯ завершённой сцены (что произошло). Выведи из них устойчивые ФАКТЫ КАНОНА — то, что стало ВЕРНО о мире и остаётся верным ПОСЛЕ сцены.',
    'Смотри также на сводки сцены ниже (сводки чекпоинтов и итог сцены) — если публичное раскрытие не попало в список событий выше (например, срезано капом ключевых вех), но упомянуто в сводках, это ВСЁ РАВНО факт канона: выводи факты из событий И из сводок сцены, не ограничивайся только перечисленным списком.',
    'Правила отбора:',
    '- Факт канона — устойчивое обстоятельство мира (что теперь ПРАВДА и не переписывается случайно): раскрытая тайна, установленное правило/запрет, изменившееся состояние места/предмета/явления, подтверждённое родство/происхождение, необратимое изменение статуса.',
    '- НЕ факт (НЕ возвращай): намерения, планы, решения-что-сделать-дальше, договорённости о будущем, эмоции и впечатления, разовые действия. Их место — сюжетные линии и память, а не канон.',
    '- Не пересказывай событие дословно — формулируй durable-истину, которую оно установило. Пример: событие «Гордей рассказал, что Осип сам погасил свет» → факт «Осип Верес намеренно погасил свет маяка в ночь исчезновения» (устойчивая правда о прошлом мира). Событие «Лика решила плыть к островам одна» → НЕ факт (это намерение), пропусти.',
    '- Пример РАСКРЫТИЯ: событие «Юна раскрыла, что за скупкой домов на мысу стоит компания „Мыс-Инвест“» → факт «За скупкой домов на мысу стоит компания „Мыс-Инвест“» (обёртка «раскрыла, что» снята — остаётся сама устойчивая истина).',
    // Ф4 (00plans/story-h-gripes-plan.md, H-D): «факт-пересказ события» — модель честно следует
    // инструкции выше не копировать событие дословно, но перефразирует СЛАБО (тот же глагол
    // действия, те же придаточные) — лексически это выглядит как новый факт, а по сути пересказ.
    // Явное правило + анти-пример закрывают САМЫЙ частый паттерн (общее решение/действие группы).
    '- Событие фиксирует ЧТО ПРОИЗОШЛО; факт — устойчивая ИСТИНА, которая существует ПОСЛЕ события. Не повторяй формулировку события — переформулируй её в состояние мира.',
    '- Пример ПЕРЕСКАЗА (так делать не надо): событие «Лика, Марта и Гордей заключили союз для защиты маяка» → факт «Существует союз Лики, Марты и Гордея с целью защиты маяка», а НЕ «Лика, Марта и Гордей заключили союз для защиты маяка» ещё раз другими словами — это то же событие, а не факт. Факт, начинающийся с того же глагола действия, что и событие («заключили», «стал», «решили»…), — пересказ, а не факт.',
    '- Одна durable-истина = один факт; не дроби и не дублируй.',
    '- Если события и сводки не устанавливают ни одной устойчивой истины о мире — верни {"facts":[]}.',
    '',
    'События сцены:',
    ...canonEvents.map((event, index) => `${index + 1}. ${event.summary}`),
  ];
}

// Ф4-доводка (G-B): локалка любит отдавать элементы массива НЕ по формату — голой строкой
// («facts»: ["За скупкой стоит …"]) или объектом с русифицированными ключами («факт», «имя»).
// До этой нормализации такие элементы молча падали на safeParse (строка не объект) либо давали
// кандидата без единого текстового поля (все распознанные ключи пусты → null) — и весь урожай
// сцены превращался в all-rejected. Нормализуем ДО схемы: строка → {fact}, русские ключи →
// канонические (только если канонический ключ не занят). Живой пример: валидационная сцена
// «отъезд Тимофея» (2026-07-10) — reveal «Мыс-Инвест» дал rawCount>0 / keptCount=0, а дедуп-пробник
// исключил дедуп из подозреваемых.
const CANON_FACT_KEY_ALIASES: readonly (readonly [alias: string, canonical: string])[] = [
  ['факт', 'fact'],
  ['имя', 'name'],
  ['название', 'name'],
  ['сводка', 'summary'],
  ['описание', 'summary'],
];

function coerceCanonFactItemShape(value: unknown): unknown {
  if (typeof value === 'string') {
    const trimmed = value.trim();

    return trimmed.length === 0 ? value : { fact: trimmed };
  }

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return value;
  }

  const record = value as Record<string, unknown>;
  const normalized: Record<string, unknown> = { ...record };

  for (const [alias, canonical] of CANON_FACT_KEY_ALIASES) {
    if (normalized[canonical] === undefined && typeof record[alias] === 'string') {
      normalized[canonical] = record[alias];
    }
  }

  return normalized;
}

// Ф4 (00plans/story-stress-gripes-plan.md, G-B): rawCount/keptCount — та же наблюдаемость, что
// droppedCount у canon-event-extractor.ts (Ф1), только на другой оси: не «срезали хвост капом», а
// «схема/фолбэк-имя не смогли построить кандидата ни из одного сырого айтема». rawCount считается ДО
// схема-валидации (сколько элементов вообще пришло в массиве от модели), keptCount — сколько из них
// стали валидными кандидатами (после fallback-имени в buildCanonFactCandidate).
export function parseStorySceneCanonExtraction(
  rawText: string,
  directory: readonly StorySceneCodexDirectoryEntry[],
): {
  readonly facts: StoryCompletionCanonFact[];
  readonly rawCount: number;
  readonly keptCount: number;
} {
  const rawFacts = pickExtractionArray(parseStoryCodexExtractionJson(rawText), [
    'facts',
    'canonFacts',
    'candidates',
  ]);
  const result: StoryCompletionCanonFact[] = [];

  for (const rawFact of rawFacts) {
    const parsed = canonExtractionFactSchema.safeParse(coerceCanonFactItemShape(rawFact));

    if (!parsed.success) {
      continue;
    }

    const candidate = buildCanonFactCandidate(parsed.data, directory);

    if (candidate === null) {
      continue;
    }

    result.push(candidate);
  }

  return { facts: result, rawCount: rawFacts.length, keptCount: result.length };
}

export function buildStorySceneCanonRegenerateMessages(
  input: StorySceneCanonRegenerateInput,
): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории и переписываешь один факт канона по сцене.',
        'Сохраняй смысл факта; меняется только формулировка и поля. Не превращай факт в персонажа, локацию или линию.',
        'Качество важнее экономии токенов. Пиши только по-русски. Верни строго JSON без markdown.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStorySceneCanonRegeneratePrompt(input),
    },
  ];
}

export function buildStorySceneCanonRegeneratePrompt(input: StorySceneCanonRegenerateInput): string {
  const instructions = input.instructions?.trim();
  const existing = input.candidate.existingEntity;

  return [
    'Перегенерируй один факт канона на основе сцены и текущего черновика факта.',
    'status выбирай из: принято, секрет, гипотеза, отклонено.',
    'relation выбирай из: new, refinement, duplicate, conflict.',
    'Формат ответа строго JSON:',
    '{"fact":{"name":"...","label":"...","summary":"...","fact":"...","status":"...","scope":"...","source":"...","implications":"...","contradictions":"...","relation":"..."}}',
    instructions === undefined || instructions.length === 0
      ? null
      : `Дополнительная инструкция пользователя: ${instructions}`,
    '',
    `Текущий черновик факта: ${JSON.stringify(input.candidate.result)}`,
    existing === null
      ? null
      : `Существующая запись канона: ${existing.name.trim() || existing.label} — ${existing.fact}`,
    '',
    ...formatStorySceneExtractionContext({
      sessionTitle: input.sessionTitle,
      storySettings: input.storySettings,
      checkpointSummaries: input.checkpointSummaries,
      sceneSummary: input.sceneSummary,
    }),
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function parseStorySceneCanonRegeneration(
  rawText: string,
  candidate: StoryCompletionCanonFact,
): {
  readonly result: StoryCompletionCanonFactResult;
  readonly relation: StoryCompletionCanonFact['relation'];
  readonly action: StoryCompletionCanonFact['action'];
} {
  const record = pickExtractionRecord(safeParseStoryCodexExtractionJson(rawText), [
    'fact',
    'canonFact',
    'result',
  ]);
  const parsed = canonExtractionFactSchema.partial({ name: true }).safeParse(record ?? {});
  const data = parsed.success ? parsed.data : {};
  const name = (data.name ?? '').trim() || candidate.result.name;
  const { relation, action } = resolveCodexCandidateClassification({
    modelRelation: data.relation ?? candidate.relation,
    matched: candidate.existingEntity !== null,
    kind: 'canon',
  });
  const validated = storyCompletionCanonFactSchema.parse({
    ...candidate,
    relation,
    action,
    result: {
      name,
      label: (data.label ?? '').trim() || name,
      summary: data.summary ?? candidate.result.summary,
      fact: data.fact ?? candidate.result.fact,
      status: data.status ?? candidate.result.status,
      scope: data.scope ?? candidate.result.scope,
      source: data.source ?? candidate.result.source,
      implications: data.implications ?? candidate.result.implications,
      contradictions: data.contradictions ?? candidate.result.contradictions,
    },
  });

  return {
    relation: validated.relation,
    action: validated.action,
    result: validated.result,
  };
}

function buildCanonFactCandidate(
  data: z.output<typeof canonExtractionFactSchema>,
  directory: readonly StorySceneCodexDirectoryEntry[],
): StoryCompletionCanonFact | null {
  const name = resolveCanonFactName(data);

  if (name === null) {
    return null;
  }

  const matched = matchStoryCodexDirectoryEntry({
    directory,
    refSlugHint: data.existingRefSlug ?? null,
    nameHint: data.existingName ?? null,
    candidateName: name,
  });
  const { relation, action } = resolveCodexCandidateClassification({
    modelRelation: data.relation ?? undefined,
    matched: matched !== null,
    kind: 'canon',
  });

  return storyCompletionCanonFactSchema.parse({
    id: createId(),
    relation,
    action,
    existingEntity:
      matched === null
        ? null
        : {
            id: matched.id,
            refSlug: matched.refSlug,
            label: matched.label.trim() || matched.name.trim() || 'Факт канона',
            name: matched.name,
            fact: matched.detail,
          },
    result: {
      name,
      label: (data.label ?? '').trim() || name,
      summary: data.summary ?? '',
      fact: data.fact ?? '',
      status: data.status ?? 'принято',
      scope: data.scope ?? '',
      source: data.source ?? '',
      implications: data.implications ?? '',
      contradictions: data.contradictions ?? '',
    },
    decision: 'approved',
  });
}

// Ф4 (00plans/story-stress-gripes-plan.md, G-B): «молчаливая схема» — name у слабой локалки нередко
// пуст/переименован (модель кладёт содержимое факта только в `fact`/`summary`). Раньше отсутствие
// name тихо дропало кандидата уже на schema-парсе (0 фактов, секция репортилась 'ok', будто извлечение
// честно вернуло пусто). Явный name в приоритете; если его нет — берём короткий срез начала
// fact/summary как заглушку имени (обрезка по границе слова, не посреди слова — тот же приём, что
// truncateProfileValue в story-runtime-profile-context.ts). Если и name, и fact, и summary пусты —
// кандидата строить не из чего, возвращаем null (rawCount айтем учтёт, keptCount — нет).
const CANON_FACT_FALLBACK_NAME_MAX_LENGTH = 80;

function resolveCanonFactName(data: z.output<typeof canonExtractionFactSchema>): string | null {
  const explicitName = (data.name ?? '').trim();

  if (explicitName.length > 0) {
    return explicitName;
  }

  const factText = (data.fact ?? '').trim();
  const summaryText = (data.summary ?? '').trim();
  const fallbackSource = factText.length > 0 ? factText : summaryText;

  return fallbackSource.length > 0 ? truncateCanonFactFallbackName(fallbackSource) : null;
}

function truncateCanonFactFallbackName(value: string): string {
  if (value.length <= CANON_FACT_FALLBACK_NAME_MAX_LENGTH) {
    return value;
  }

  const slice = value.slice(0, CANON_FACT_FALLBACK_NAME_MAX_LENGTH);
  const wordBoundary = slice.lastIndexOf(' ');
  const kept = wordBoundary > 0 ? slice.slice(0, wordBoundary) : slice;

  return `${kept.trimEnd()}…`;
}

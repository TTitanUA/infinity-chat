import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { JsonValue, StoryEntityProfileFieldRow } from '@main/db/schema';
import { copilotEntityCreatePayloadSchema, type CopilotEntityCreatePayload } from '@shared/story-copilot';
import {
  STORY_ENTITY_KIND_LABELS,
  storyEntityKindIdSchema,
  type StoryEntityKindId,
} from '@shared/story-codex';
import { storyProjectDraftSettingsSchema } from '@shared/story-settings';
import {
  formatStoryProfileFieldPromptBlock,
  type StoryProfilePromptJsonValue,
} from '@shared/story-profile-field-prompts';
import { resolveCopilotEntityRef, type CopilotDirectoryEntry } from '../copilot-project-snapshot';
import { chunkDraftMarkdown } from './draft-chunking';
import { matchRequestedStoryKinds } from './requested-kinds';
import {
  buildStoryExtractedAttributeVisibility,
  remapStoryExtractedAttributeKeys,
} from './extracted-attributes';
import {
  completeCopilotStageJson,
  CopilotOperationError,
  fixCopilotJsonSemicolons,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «извлечь сущности из черновика» (Ф7a, реструктурирована 2026-07-06): ТРИ LLM-стадии.
 * 1) СПИСОК сущностей (по образцу entity-create.ts card-стадии, но пачкой/по чанкам и с дедупом
 *    против директории проекта) — только {kindId, name, summary}, БЕЗ атрибутов: локальная модель
 *    заполняет профиль надёжнее, если её не просят одновременно перечислить сущности И раскрыть
 *    каждую (см. ниже).
 * 2) Консолидация идентичности — БЕЗ ИЗМЕНЕНИЙ (схлопывает варианты имени одного носителя).
 * 3) Пер-сущностный проход ЗАПОЛНЕНИЯ профиля: короткий сфокусированный промпт на каждую
 *    консолидированную сущность (локальная модель тянет короткие фокусированные промпты надёжнее
 *    одного большого — см. entity-create.ts). Связи в draft.extract больше не извлекаются — это
 *    отдельная операция relations.extract.
 */

const COPILOT_DRAFT_EXTRACT_ENTITIES_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений. Пары ключ-значение внутри объектов разделяй ЗАПЯТЫМИ, не точками с запятой.';
const COPILOT_DRAFT_EXTRACT_FILL_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений. Пары ключ-значение внутри объектов разделяй ЗАПЯТЫМИ, не точками с запятой.';
const COPILOT_DRAFT_EXTRACT_CONSOLIDATION_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON {"groups":[{"keep":<номер>,"drop":[<номера>]}]} без markdown и пояснений.';
// Кап на сущности В ОДНОМ куске (ответ модели на один чанк). Итоговый кап после дедупа по всем
// кускам — COPILOT_DRAFT_EXTRACT_MAX_ENTITIES_TOTAL: свип по большому черновику должен уметь поднять
// больше сущностей, чем помещалось в один обрезанный до 24k промпт (иначе покрытие хвоста бессмысленно).
const COPILOT_DRAFT_EXTRACT_MAX_ENTITIES = 12;
// Итоговый кап (≤ 30 — потолок proposalIds в контракте sendTurn, с запасом на главный proposal).
const COPILOT_DRAFT_EXTRACT_MAX_ENTITIES_TOTAL = 24;
// Бюджет символов на один кусок черновика (стадия списка): чанкер режет черновик на куски этого
// размера, стадия списка обходит все куски (см. draft-chunking.ts).
export const COPILOT_DRAFT_EXTRACT_CHUNK_CHARS = 24_000;
// Бюджет символов контекста ОДНОЙ сущности на стадии заполнения: собираем только куски черновика, где
// встречается имя сущности (см. selectDraftExtractFillContext), и режем на этот бюджет — фокус на
// сущности важнее полноты, раздувать промпт локальной модели ей же и вредит.
const COPILOT_DRAFT_EXTRACT_FILL_CONTEXT_CHARS = 16_000;

const copilotDraftExtractEntityDraftSchema = z
  .object({
    kindId: z.string().trim().min(1).max(60).optional(),
    name: z.string().trim().min(1).max(300),
    summary: z.string().trim().max(500).optional(),
  })
  .strict();

type CopilotDraftExtractEntityDraft = z.output<typeof copilotDraftExtractEntityDraftSchema>;

const copilotDraftExtractEntitiesDraftSchema = z
  .object({
    entities: z.array(copilotDraftExtractEntityDraftSchema).max(COPILOT_DRAFT_EXTRACT_MAX_ENTITIES),
  })
  .strict();

const copilotDraftExtractFillDraftSchema = z
  .object({
    attributes: z.record(z.string(), z.string()),
  })
  .strict();

// Стадия-консолидатор: модель указывает группы дублей одного носителя ссылками на НОМЕРА входного
// списка (1-based) — keep=каноничная запись, drop=варианты под снос. Индексы устойчивее к тому, что
// локалка слегка перепишет имя в ответе, чем матч по строке имени.
const copilotDraftExtractConsolidationGroupSchema = z
  .object({
    keep: z.number().int().min(1),
    drop: z.array(z.number().int().min(1)).max(COPILOT_DRAFT_EXTRACT_MAX_ENTITIES_TOTAL),
  })
  .strict();

const copilotDraftExtractConsolidationSchema = z
  .object({
    groups: z
      .array(copilotDraftExtractConsolidationGroupSchema)
      .max(COPILOT_DRAFT_EXTRACT_MAX_ENTITIES_TOTAL),
  })
  .strict();

export async function runDraftExtractOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const draftMarkdown = readDraftMarkdown(ctx.project.settings_json);

  if (draftMarkdown.trim().length === 0) {
    throw new CopilotOperationError('Черновик пуст — извлекать нечего.');
  }

  // Свип по всему черновику вместо обрезки на 24k: чанкер режет черновик по секциям, каждая стадия
  // обходит все куски. Маленький черновик = один кусок = прежнее поведение (без лишних вызовов).
  const chunking = chunkDraftMarkdown(draftMarkdown, { maxChars: COPILOT_DRAFT_EXTRACT_CHUNK_CHARS });

  if (chunking.totalChunks > chunking.chunks.length) {
    ctx.emitProgress?.(
      `Черновик крупный — беру первые ${chunking.chunks.length} из ${chunking.totalChunks} частей`,
    );
  }

  // Виды, которые просил автор («извлеки персонажей» → только character): сужают и промпт стадии
  // списка, и детерминированный пост-фильтр в dedupeEntityDrafts. Без этого исполнитель хардкодом
  // тащил все виды, игнорируя просьбу автора (инцидент «попросил персонажей — потащил всё»).
  // По сообщению АВТОРА, не по перефразу диспетчера: диспетчер разворачивает «извлеки канон» в
  // «локации/фракции/правила/магсистемы» и парсинг его instruction подтянул бы лишние виды.
  const { kinds: requestedKinds, restricted } = resolveDraftExtractKinds(
    ctx.userMessage ?? ctx.instruction,
  );
  const allowedKinds = new Set<string>(requestedKinds);
  // Единственный запрошенный вид становится дефолтом для сущности с пустым/мусорным kindId (автор
  // просил локации — модель забыла проставить вид — считаем это локацией, а не персонажем-по-умолчанию).
  const fallbackKind: StoryEntityKindId = requestedKinds.length === 1 ? requestedKinds[0]! : 'character';
  // «Придумай данные для отсутствующих атрибутов»: когда автор ЯВНО просит домыслить, fill-стадия
  // заполняет пустые поля правдоподобными значениями вместо дефолта «оставь пустым — не выдумывай».
  // Сигнал ловим и из сообщения автора, и из инструкции диспетчера (любой источник включает режим).
  const inventMissing = resolveDraftExtractInventMode(ctx.userMessage, ctx.instruction);

  const fieldsByKind = await loadDraftExtractProfileFields(ctx, requestedKinds);

  // Пер-чанковая устойчивость: один кусок, не отдавший валидный JSON после ретраев, НЕ должен ронять
  // весь свип (на 5-кусковом черновике слабая локалка легко спотыкается на одной части). Сохраняем
  // сущности успешных кусков; fail-loud остаётся, только если провалились ВСЕ куски — тогда это честная
  // ошибка парсинга, а не ложное «ничего не нашлось» (тот же инвариант, что был у одиночного вызова).
  const entityDrafts: CopilotDraftExtractEntityDraft[] = [];
  let entitiesStageError: CopilotOperationError | null = null;
  let succeededEntityChunks = 0;
  for (const [index, chunk] of chunking.chunks.entries()) {
    ctx.emitProgress?.(formatChunkProgress('Стадия 1/3: список сущностей', index, chunking.chunks.length));
    // Имена, уже извлечённые из предыдущих кусков, уходят в промпт следующего куска: каждый кусок иначе
    // «слеп» к остальным и заново вводит того же протагониста в другой форме («Элидас»/«Элидас (Эл)»).
    const alreadyExtractedNames = entityDrafts.map((draft) => draft.name);

    try {
      entityDrafts.push(
        ...(await runDraftExtractEntitiesStage(
          ctx,
          chunk,
          alreadyExtractedNames,
          requestedKinds,
          restricted,
        )),
      );
      succeededEntityChunks += 1;
    } catch (error) {
      if (!(error instanceof CopilotOperationError)) {
        throw error;
      }
      entitiesStageError = error;
      // Эта часть не разобралась после ретраев — пропускаем, попытки уже в трассе.
    }
  }

  if (succeededEntityChunks === 0 && entitiesStageError !== null) {
    throw entitiesStageError;
  }

  // Дедуп НОВЫХ извлечённых сущностей против СУЩЕСТВУЮЩИХ — по ПОЛНОМУ пулу (fullEntityDirectory), а
  // не capped entityDirectory: иначе существующая, но вытесненная из капа сущность (низкая importance)
  // не матчится и создаётся дубль.
  const dedupedDrafts = dedupeEntityDrafts(
    entityDrafts,
    ctx.snapshot.fullEntityDirectory ?? ctx.snapshot.entityDirectory,
    {
      maxEntities: COPILOT_DRAFT_EXTRACT_MAX_ENTITIES_TOTAL,
      allowedKinds,
      fallbackKind,
    },
  );

  if (dedupedDrafts.length === 0) {
    throw new CopilotOperationError('Новых сущностей в черновике не нашлось.');
  }

  // Финальная консолидация идентичности (как validate-стадия старых тулз): детерминированный дедуп
  // выше схлопывает лишь СОВПАДАЮЩИЕ имена, но при свипе кусками одного носителя модель вводит под
  // разными формами в разных кусках («Элидас» в одном, «Эл» в другом) — их имена не совпадают, дедуп
  // по имени пропускает, а фаззи-мёрдж по префиксу опасен («Эл» ⊂ «Элиара»). Отдельный дешёвый LLM-
  // проход по СПИСКУ извлечённого (не по всему черновику) глобально видит все имена сразу и схлопывает
  // варианты одного носителя под каноничное имя. Fail-soft: провал прохода не роняет извлечение.
  const consolidatedDrafts = await consolidateDraftExtractIdentities(ctx, dedupedDrafts);

  // Стадия 3/3: заполнение профиля КАЖДОЙ сущности отдельным сфокусированным вызовом (локальная
  // модель тянет короткие фокусированные промпты надёжнее одного большого батча). Пер-сущностная
  // устойчивость: провал ОДНОЙ сущности после ретраев не должен ронять всю операцию — она просто
  // остаётся без атрибутов, остальные не затронуты.
  const filledAttributesByIndex: Record<string, string>[] = [];
  for (const [index, entity] of consolidatedDrafts.entries()) {
    ctx.emitProgress?.(
      formatChunkProgress(`Стадия 3/3: заполняю профиль «${entity.name}»`, index, consolidatedDrafts.length),
    );

    try {
      filledAttributesByIndex.push(
        await runDraftExtractEntityFillStage(ctx, entity, fieldsByKind, chunking.chunks, inventMissing),
      );
    } catch (error) {
      if (!(error instanceof CopilotOperationError)) {
        throw error;
      }
      // Эта сущность не разобралась после ретраев — деградируем в «без атрибутов», прочие сущности
      // не затрагиваем (та же пер-элементная устойчивость, что и у стадии списка/связей раньше).
      filledAttributesByIndex.push({});
    }
  }

  const payloads = consolidatedDrafts.map((draft, index) => {
    const fieldKeys = new Set((fieldsByKind.get(draft.kindId) ?? []).map((field) => field.key));
    // Алиасы вольных LLM-ключей → активные поля своего вида (goal→goals), несовпавшие остаются
    // сиротами; всё извлечённое — private (см. extracted-attributes.ts, решение автора 2026-07-05).
    // label поднимаем из attributes в лейбл сущности: поле label хранится в entity.label, а не в
    // attributes.label — оставленный в attributes ключ был бы невидимым мёртвым грузом (схема
    // стадии верхнеуровневого label не имеет, модели больше некуда его положить).
    const { label: extractedLabel, ...attributes } = remapStoryExtractedAttributeKeys({
      attributes: filledAttributesByIndex[index] ?? {},
      fieldKeys,
    });
    const attributeVisibility = buildStoryExtractedAttributeVisibility(attributes);
    const label = extractedLabel?.trim().slice(0, 300) ?? '';

    return copilotEntityCreatePayloadSchema.parse({
      kindId: draft.kindId,
      name: draft.name,
      ...(label.length === 0 ? {} : { label }),
      ...(draft.summary === undefined ? {} : { summary: draft.summary }),
      attributes,
      ...(Object.keys(attributeVisibility).length === 0 ? {} : { attributeVisibility }),
    });
  });

  const [firstPayload, ...restPayloads] = payloads as [CopilotEntityCreatePayload, ...CopilotEntityCreatePayload[]];
  const names = consolidatedDrafts.map((draft) => draft.name).join(', ');

  return {
    kind: 'entity.create',
    payload: firstPayload,
    summaryText: `Извлёк из черновика ${consolidatedDrafts.length} сущностей: ${names}`,
    ...(restPayloads.length === 0
      ? {}
      : { extraProposals: restPayloads.map((payload) => ({ kind: 'entity.create' as const, payload })) }),
  };
}

/**
 * Операция «превью извлекаемого» (A, draft.preview): детерминированный dry-run — прогоняет ТОЛЬКО
 * стадии списка + консолидации draft.extract (БЕЗ пер-сущностного fill и БЕЗ создания предложений) и
 * возвращает автору ТЕКСТОВЫЙ список того, что реально извлечётся (с дедупом против кодекса). Раньше
 * «какие сущности можешь извлечь?» уходило в вольный reply диспетчера — список зависел от настроения
 * модели и пропускал сущности; теперь это тот же список, что даст настоящее извлечение. Возвращает
 * reply-результат (без proposal — см. CopilotOperationReplyResult).
 */
export async function runDraftPreviewOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const draftMarkdown = readDraftMarkdown(ctx.project.settings_json);

  if (draftMarkdown.trim().length === 0) {
    throw new CopilotOperationError('Черновик пуст — извлекать нечего.');
  }

  const chunking = chunkDraftMarkdown(draftMarkdown, { maxChars: COPILOT_DRAFT_EXTRACT_CHUNK_CHARS });
  const { kinds: requestedKinds, restricted } = resolveDraftExtractKinds(ctx.userMessage ?? ctx.instruction);
  const allowedKinds = new Set<string>(requestedKinds);
  const fallbackKind: StoryEntityKindId = requestedKinds.length === 1 ? requestedKinds[0]! : 'character';

  // Стадия списка по кускам (тот же помощник, что и у draft.extract) — пер-чанковая устойчивость.
  const entityDrafts: CopilotDraftExtractEntityDraft[] = [];
  let stageError: CopilotOperationError | null = null;
  let succeededChunks = 0;
  for (const [index, chunk] of chunking.chunks.entries()) {
    ctx.emitProgress?.(formatChunkProgress('Список извлекаемого', index, chunking.chunks.length));
    const alreadyExtractedNames = entityDrafts.map((draft) => draft.name);

    try {
      entityDrafts.push(
        ...(await runDraftExtractEntitiesStage(ctx, chunk, alreadyExtractedNames, requestedKinds, restricted)),
      );
      succeededChunks += 1;
    } catch (error) {
      if (!(error instanceof CopilotOperationError)) {
        throw error;
      }
      stageError = error;
    }
  }

  if (succeededChunks === 0 && stageError !== null) {
    throw stageError;
  }

  // Дедуп НОВЫХ извлечённых сущностей против СУЩЕСТВУЮЩИХ — по ПОЛНОМУ пулу (fullEntityDirectory), а
  // не capped entityDirectory: иначе существующая, но вытесненная из капа сущность (низкая importance)
  // не матчится и создаётся дубль.
  const dedupedDrafts = dedupeEntityDrafts(
    entityDrafts,
    ctx.snapshot.fullEntityDirectory ?? ctx.snapshot.entityDirectory,
    {
      maxEntities: COPILOT_DRAFT_EXTRACT_MAX_ENTITIES_TOTAL,
      allowedKinds,
      fallbackKind,
    },
  );

  if (dedupedDrafts.length === 0) {
    return {
      reply:
        'В черновике не нашлось новых сущностей для извлечения — всё уже есть в кодексе (или запрошенного вида в черновике нет).',
    };
  }

  const consolidatedDrafts = await consolidateDraftExtractIdentities(ctx, dedupedDrafts);

  return { reply: formatDraftPreviewReply(consolidatedDrafts) };
}

// Группировка превью по видам с русскими лейблами + подсказка, как запустить извлечение. Существующие
// в кодексе уже отсеяны дедупом (dedupeEntityDrafts), поэтому список — ровно то, что создаст извлечение.
function formatDraftPreviewReply(
  drafts: readonly CopilotDraftExtractResolvedEntityDraft[],
): string {
  const byKind = new Map<StoryEntityKindId, string[]>();
  for (const draft of drafts) {
    const list = byKind.get(draft.kindId) ?? [];
    list.push(draft.name);
    byKind.set(draft.kindId, list);
  }

  const lines = [...byKind.entries()].map(
    ([kindId, names]) =>
      `${STORY_ENTITY_KIND_LABELS[kindId]} (${names.length}): ${names.join(', ')}`,
  );

  return [
    `Из черновика можно извлечь ${drafts.length} ${pluralizeEntities(drafts.length)} (существующие в кодексе не дублируются):`,
    ...lines,
    '',
    'Скажи, например, «Извлеки всех персонажей из черновика» — я создам карточки. Добавь «придумай данные для отсутствующих атрибутов», чтобы я домыслил пустые поля; связи строятся отдельно: «Построй связи для персонажей».',
  ].join('\n');
}

function pluralizeEntities(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;

  if (mod10 === 1 && mod100 !== 11) {
    return 'сущность';
  }

  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) {
    return 'сущности';
  }

  return 'сущностей';
}

export type CopilotDraftExtractResolvedEntityDraft = {
  readonly kindId: CopilotEntityCreatePayload['kindId'];
  readonly name: string;
  readonly summary?: string;
};

// Набор ПО УМОЛЧАНИЮ — когда автор не назвал вид явно («извлеки сущности из черновика»). Канон (rule),
// сюжетные линии (quest), виды существ (species) и магсистемы в него НЕ входят (решение автора — тащить
// их только по явному запросу, чтобы не зашумлять обычное извлечение); их поднимает лишь ключевое слово.
const DRAFT_EXTRACT_DEFAULT_KIND_IDS: readonly StoryEntityKindId[] = [
  'character',
  'location',
  'faction',
  'item',
];

function resolveDraftExtractKinds(instruction: string): {
  readonly kinds: readonly StoryEntityKindId[];
  readonly restricted: boolean;
} {
  // Виды, ЯВНО названные автором (общий матчер с relations.extract — см. requested-kinds.ts). Пост-
  // фильтр ещё и детерминированный (dedupeEntityDrafts) — на слово в промпте локалка не полагается.
  const matched = matchRequestedStoryKinds(instruction);

  // Ни один вид не назван — набор по умолчанию (4 базовых), без жёсткого «ТОЛЬКО» в промпте.
  return matched.length > 0
    ? { kinds: matched, restricted: true }
    : { kinds: DRAFT_EXTRACT_DEFAULT_KIND_IDS, restricted: false };
}

// Автор просит ДОМЫСЛИТЬ недостающие атрибуты («придумай данные для всех атрибутов, которых нет в
// черновике», «домысли», «заполни все поля», «invent/fill all»). По умолчанию fill-стадия НЕ выдумывает
// (оставляет пустым отсутствующее) — этот режим включает домысел ТОЛЬКО по явной просьбе автора.
// Проверяем и сообщение автора, и инструкцию диспетчера — любой источник сигнала включает режим.
const DRAFT_EXTRACT_INVENT_KEYWORDS =
  /придума|домысл|додума|выдума|дофантаз|нафантаз|заполни\s+(все|всё)|все\s+пол|invent|fill\s+all|make\s+up/u;

export function resolveDraftExtractInventMode(userMessage: string | undefined, instruction: string): boolean {
  const haystack = [userMessage ?? '', instruction].join('\n').toLocaleLowerCase('ru');

  return DRAFT_EXTRACT_INVENT_KEYWORDS.test(haystack);
}

// «character (персонаж)» — модель получает и англ. kindId для enum, и русскую подсказку из общего реестра.
function draftExtractKindPromptLabel(kindId: StoryEntityKindId): string {
  return `${kindId} (${STORY_ENTITY_KIND_LABELS[kindId].toLocaleLowerCase('ru')})`;
}

function buildDraftExtractEntitiesSystemPrompt(
  requestedKinds: readonly StoryEntityKindId[],
  restricted: boolean,
): string {
  const kindsEnum = requestedKinds.join('|');
  const kindsDescription = requestedKinds.map(draftExtractKindPromptLabel).join(', ');

  return [
    'Ты исполнитель операции «извлечь сущности из черновика» интерактивной истории.',
    restricted
      ? `Извлеки из черновика ТОЛЬКО сущности этих видов: ${kindsDescription}. Сущности прочих видов НЕ включай.`
      : 'Извлеки из черновика ключевые СУЩНОСТИ, которых ещё нет в директории проекта.',
    'Составь СПИСОК сущностей (имя, вид, 1-2 фразы summary) — БЕЗ подробных атрибутов, атрибуты соберём отдельным проходом по каждой.',
    'Верни строго JSON без markdown:',
    `{"entities":[{"kindId":"${kindsEnum}","name":"...","summary":"1-2 предложения"}]}`,
    '0-12 сущностей. Не включай то, что уже есть в директории проекта ниже (по имени или по смыслу).',
    `kindId — вид сущности: ${kindsDescription}.`,
    'ИМЯ И ИДЕНТИЧНОСТЬ (не дроби одного носителя на несколько сущностей):',
    '- Одна сущность = один конкретный носитель (человек, место, группа, предмет), а НЕ его роль, ранг, класс, титул, тип, функция, эпитет, прозвище или маска.',
    '- Бери СОБСТВЕННОЕ ИМЯ из черновика. Родовое или ролевое обозначение («Протагонист», «Трактирщик», «Божество», «Стартовая локация», «Эльфийская фракция») ставь в name ТОЛЬКО когда собственного имени у носителя в черновике нет; иначе имя — в name, а роль/ранг/титул/тип опишет отдельный проход заполнения.',
    '- Если у персонажа есть имя, то его ранг, класс, титул, скрытая роль или маска (напр. имя + ранг «Высший», «паладин», «оборотень», «трактирщик-под-прикрытием») — это НЕ отдельная сущность: это тот же персонаж.',
    '- Один и тот же носитель под полным именем и его краткой формой, сокращением, инициалом или прозвищем — это ОДНА сущность под ПОЛНЫМ именем, а не две (не заводи отдельную запись на короткую форму уже названного).',
    '- Не переименовывай, не сокращай, не меняй пол, не подменяй имя прозвищем или уменьшительной формой.',
    'ЯЗЫК: все текстовые ЗНАЧЕНИЯ (name, summary) пиши на русском языке проекта, не на английском. Идентификатор схемы kindId оставляй как задан (латиницей), не переводи.',
  ].join('\n');
}

// Полные строки полей профиля per-вид: питают и fieldsBlock стадии заполнения (formatStoryProfile-
// FieldPromptBlock требует полную форму — описание/подсказку/обязательность), и набор ключей для
// алиас-перекладки при сборке payload'ов (extracted-attributes.ts). Грузим только запрошенные виды —
// незапрошенные всё равно отфильтруются, читать их поля незачем.
export async function loadDraftExtractProfileFields(
  ctx: CopilotOperationContext,
  kinds: readonly StoryEntityKindId[],
): Promise<ReadonlyMap<string, readonly StoryEntityProfileFieldRow[]>> {
  const entries = await Promise.all(
    kinds.map(async (kindId) => {
      const fields = await ctx.repositories.storyProfileFields.listFields({
        projectId: ctx.project.id,
        kindId,
      });

      return [kindId, fields] as const;
    }),
  );

  return new Map(entries);
}

async function runDraftExtractEntitiesStage(
  ctx: CopilotOperationContext,
  chunk: string,
  alreadyExtractedNames: readonly string[],
  requestedKinds: readonly StoryEntityKindId[],
  restricted: boolean,
): Promise<readonly CopilotDraftExtractEntityDraft[]> {
  const messages = [
    {
      role: 'system' as const,
      content: buildDraftExtractEntitiesSystemPrompt(requestedKinds, restricted),
    },
    {
      role: 'user' as const,
      content: [
        'Директория проекта (не дублируй уже существующее):',
        formatDirectoryForPrompt(ctx.snapshot.entityDirectory),
        ...(alreadyExtractedNames.length === 0
          ? []
          : [
              '',
              'Уже извлечено из предыдущих частей черновика (НЕ повторяй эти сущности, ни в какой другой форме имени — включая их краткие формы, сокращения, инициалы, титулы и прозвища):',
              alreadyExtractedNames.join(', '),
            ]),
        '',
        'Черновик истории:',
        chunk,
        '',
        '[Инструкция]',
        ctx.instruction,
      ].join('\n'),
    },
  ];

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotDraftExtractEntitiesDraftSchema,
    sanitize: sanitizeCopilotDraftExtractEntitiesDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_DRAFT_EXTRACT_ENTITIES_RETRY_HINT,
  });

  return draft.entities;
}

// Дедуп: против директории проекта (resolveCopilotEntityRef резолвится → сущность уже есть,
// отбрасываем) и между собой (повторное имя — оставляем первое вхождение; при свипе по кускам одна
// сущность легко всплывает в нескольких соседних частях). Итоговый кап maxEntities применяется здесь
// на выходе поверх пер-чанковых ответов.
function dedupeEntityDrafts(
  drafts: readonly CopilotDraftExtractEntityDraft[],
  directory: readonly CopilotDirectoryEntry[],
  options: {
    readonly maxEntities: number;
    readonly allowedKinds: ReadonlySet<string>;
    readonly fallbackKind: StoryEntityKindId;
  },
): CopilotDraftExtractResolvedEntityDraft[] {
  const seenNames = new Set<string>();
  const result: CopilotDraftExtractResolvedEntityDraft[] = [];

  for (const draft of drafts) {
    const normalizedName = normalizeEntityName(draft.name);

    if (normalizedName.length === 0 || seenNames.has(normalizedName)) {
      continue;
    }

    if (resolveCopilotEntityRef(directory, draft.name) !== null) {
      // Уже есть в директории проекта — сущность не новая, отбрасываем молча (это ожидаемый путь
      // фильтра, не ошибка формы).
      continue;
    }

    const kindId = normalizeKindId(draft.kindId, options.fallbackKind);

    if (!options.allowedKinds.has(kindId)) {
      // Вид не запрошен автором (или вне 4 видов draft.extract) — отбрасываем, НЕ занимая слот имени:
      // тот же name правильного вида из другого куска ещё сможет пройти. Детерминированный пост-фильтр
      // поверх промпта, потому что локальная модель на «только персонажей» полагаться не даёт.
      continue;
    }

    seenNames.add(normalizedName);
    result.push({
      kindId,
      name: draft.name,
      ...(draft.summary === undefined ? {} : { summary: draft.summary }),
    });

    if (result.length >= options.maxEntities) {
      break;
    }
  }

  return result;
}

// Финальная консолидация идентичности (аналог validate-стадии старых standalone-тулз извлечения,
// удалённых в 944f007e). Детерминированный дедуп по имени схлопывает лишь СОВПАДЕНИЯ; при свипе
// кусками один носитель приходит под разными формами из разных кусков («Элидас»/«Эл»), их имена не
// совпадают, а фаззи-мёрдж по префиксу опасен («Эл» ⊂ «Элиара»). Один дешёвый LLM-проход по СПИСКУ
// извлечённого (не по всему черновику) видит все имена сразу и глобально схлопывает варианты одного
// носителя под каноничное имя. Fail-soft: провал прохода после ретраев возвращает исходный список —
// консолидация необязательна, ронять уже извлечённые сущности из-за неё нельзя.
async function consolidateDraftExtractIdentities(
  ctx: CopilotOperationContext,
  drafts: readonly CopilotDraftExtractResolvedEntityDraft[],
): Promise<CopilotDraftExtractResolvedEntityDraft[]> {
  // 0-1 сущность — пар для схлопывания нет.
  if (drafts.length < 2) {
    return [...drafts];
  }

  ctx.emitProgress?.('Сверка дублей извлечённого');

  let parsed: z.output<typeof copilotDraftExtractConsolidationSchema>;
  try {
    parsed = await completeCopilotStageJson({
      call: ctx.call,
      messages: [
        { role: 'system' as const, content: buildDraftExtractConsolidationSystemPrompt() },
        {
          role: 'user' as const,
          content: [
            'Извлечённые сущности (номер. имя | вид | описание):',
            drafts
              .map((draft, index) => `${index + 1}. ${draft.name} | ${draft.kindId} | ${draft.summary ?? ''}`)
              .join('\n'),
          ].join('\n'),
        },
      ],
      schema: copilotDraftExtractConsolidationSchema,
      sanitize: sanitizeCopilotDraftExtractConsolidation,
      preprocessRaw: fixCopilotJsonSemicolons,
      ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
      ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
      retryHint: COPILOT_DRAFT_EXTRACT_CONSOLIDATION_RETRY_HINT,
    });
  } catch (error) {
    if (!(error instanceof CopilotOperationError)) {
      throw error;
    }
    // Провал прохода после ретраев (или отмена — тогда это не CopilotOperationError и пробрасывается
    // выше) не должен терять уже извлечённое: отдаём детерминированно-дедуплицированный список как есть.
    return [...drafts];
  }

  // Собираем индексы-дубли под снос (1-based → 0-based). Жёстко валидируем ответ модели: keep НИКОГДА
  // не дропаем, drop вне диапазона игнорируем, самоссылку keep=drop игнорируем.
  const dropIndexes = new Set<number>();
  for (const group of parsed.groups) {
    const keepIndex = group.keep - 1;
    for (const rawDrop of group.drop) {
      const dropIndex = rawDrop - 1;

      if (dropIndex === keepIndex || dropIndex < 0 || dropIndex >= drafts.length) {
        continue;
      }

      dropIndexes.add(dropIndex);
    }
  }

  if (dropIndexes.size === 0) {
    return [...drafts];
  }

  const consolidated = drafts.filter((_, index) => !dropIndexes.has(index));

  // Страховка от вырожденного ответа (модель предложила снести всё): пустой результат откатываем.
  return consolidated.length > 0 ? consolidated : [...drafts];
}

function buildDraftExtractConsolidationSystemPrompt(): string {
  return [
    'Ты финальный проход-консолидатор операции «извлечь сущности из черновика».',
    'На входе — пронумерованный список уже извлечённых сущностей (имя | вид | краткое описание).',
    'Задача: найти записи, обозначающие ОДНОГО И ТОГО ЖЕ реального носителя под разными формами имени — полное имя и его краткую форму, сокращение, инициал, прозвище, титул или ранг (напр. «Элидас» и «Эл»; «Александр» и «Саша»; персонаж и запись его ранга/маски). Для каждой такой группы оставь КАНОНИЧНУЮ запись (обычно полное собственное имя) и перечисли остальные как дубли.',
    'КОНСЕРВАТИВНО: объединяй ТОЛЬКО при явной уверенности по описаниям, что это один носитель. Разные носители с похожими или префиксными именами («Эл», «Элиара», «Элена») — НЕ дубли. Сомневаешься — НЕ объединяй.',
    'Объединяй только записи ОДНОГО вида. Верни строго JSON без markdown:',
    '{"groups":[{"keep":<номер каноничной записи>,"drop":[<номера дублей>]}]}',
    'Номера — из входного списка (1-based). Если дублей нет — верни {"groups":[]}.',
  ].join('\n');
}

// Санитайзер стадии консолидации: в ОТЛИЧИЕ от стадии сущностей нераспознанную форму (не объект /
// без groups-массива) трактуем как «дублей нет» (пустые группы), а НЕ гоняем ретраи. Консолидация
// необязательна, и ложное «не сливать» безвредно (максимум дубль остаётся, как было до стадии) —
// ретраить дорогой вызов на локалке ради необязательного улучшения незачем. Внутри — отбрасываем
// группы без числового keep и нечисловые элементы drop.
function sanitizeCopilotDraftExtractConsolidation(raw: unknown): unknown {
  if (!isRecord(raw) || !Array.isArray(raw.groups)) {
    return { groups: [] };
  }

  const isPositiveInt = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 1;

  const groups = raw.groups
    .filter(isRecord)
    .filter((group) => isPositiveInt(group.keep))
    .map((group) => ({
      keep: group.keep,
      drop: Array.isArray(group.drop) ? group.drop.filter(isPositiveInt) : [],
    }));

  return { groups };
}

// Стадия 3/3: заполнение профиля ОДНОЙ сущности отдельным LLM-вызовом. Короткий сфокусированный
// промпт (имя + поля вида + контекст, где встречается ИМЕННО эта сущность) тянет глубже, чем один
// большой батч на все сущности разом (см. entity-create.ts card-стадию — тот же принцип).
export async function runDraftExtractEntityFillStage(
  ctx: CopilotOperationContext,
  entity: CopilotDraftExtractResolvedEntityDraft,
  fieldsByKind: ReadonlyMap<string, readonly StoryEntityProfileFieldRow[]>,
  chunks: readonly string[],
  inventMissing: boolean,
): Promise<Record<string, string>> {
  const fields = fieldsByKind.get(entity.kindId) ?? [];
  const fieldsBlock = formatStoryProfileFieldPromptBlock(
    fields.map((field) => ({
      key: field.key,
      label: field.label,
      description: field.description,
      fieldType: field.field_type,
      valueFormat: field.value_format,
      promptHint: field.prompt_hint,
      settings: decodeJson<StoryProfilePromptJsonValue>(field.settings_json),
      genderScope: field.gender_scope,
      defaultVisibility: field.default_visibility,
      isRequired: field.is_required,
      sortOrder: field.sort_order,
    })),
    { emptyText: 'Активных полей нет.', includeToolContext: true },
  );

  const draftContext = selectDraftExtractFillContext(entity.name, chunks);

  const messages = [
    {
      role: 'system' as const,
      content: buildDraftExtractFillSystemPrompt(entity, fieldsBlock, inventMissing),
    },
    {
      role: 'user' as const,
      content: ['Черновик истории (фрагменты про эту сущность):', draftContext].join('\n'),
    },
  ];

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotDraftExtractFillDraftSchema,
    sanitize: sanitizeCopilotDraftExtractFillDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_DRAFT_EXTRACT_FILL_RETRY_HINT,
  });

  return draft.attributes;
}

// Контекст стадии заполнения: вместо всего черновика — только куски, где встречается имя сущности
// (нормализация ё→е + регистронезависимо, как в normalizeEntityName), склеенные и урезанные до
// бюджета. Это фокусирует промпт локальной модели на нужной сущности вместо всего черновика разом.
// Если имя нигде не встречается буквально (модель могла обобщить или переформулировать имя на
// стадии списка) — отдаём голову первого куска, чтобы вызов не остался вовсе без контекста.
function selectDraftExtractFillContext(entityName: string, chunks: readonly string[]): string {
  const needle = normalizeEntityName(entityName);
  const matchingChunks = chunks.filter((chunk) => normalizeEntityName(chunk).includes(needle));
  const source = matchingChunks.length > 0 ? matchingChunks : chunks.slice(0, 1);

  return source.join('\n\n').slice(0, COPILOT_DRAFT_EXTRACT_FILL_CONTEXT_CHARS);
}

function buildDraftExtractFillSystemPrompt(
  entity: CopilotDraftExtractResolvedEntityDraft,
  fieldsBlock: string,
  inventMissing: boolean,
): string {
  // Правило заполнения зависит от режима. По умолчанию — консервативно (не выдумывать). В режиме
  // домысла (автор явно попросил «придумай данные») — заполнять КАЖДОЕ поле, домысливая недостающее
  // правдоподобно и консистентно с сущностью/ролью/миром (но НЕ противореча тому, что есть в черновике).
  const fillRule = inventMissing
    ? 'Заполни КАЖДОЕ поле профиля без исключений. Где данные есть в черновике — бери их. Где ПУСТО — ДОМЫСЛИ правдоподобное значение, консистентное с этой сущностью, её ролью, видом и миром истории. НЕ противоречь тому, что уже сказано в черновике. НЕ оставляй поля пустыми.'
    : 'Заполняй КАЖДОЕ поле, для которого в черновике есть данные ИЛИ которое ОДНОЗНАЧНО выводится (напр. пол — по внешности/имени). Пустым оставляй ТОЛЬКО отсутствующее — факты не выдумывай.';

  return [
    `Ты собираешь ВСЮ информацию о ОДНОЙ сущности из черновика интерактивной истории. Сущность: «${entity.name}» (вид: ${draftExtractKindPromptLabel(entity.kindId)}).`,
    fillRule,
    'ЯЗЫК ЗНАЧЕНИЙ — ТОЛЬКО РУССКИЙ. Все значения attributes пиши по-русски, ДАЖЕ если в черновике попадаются английские слова/термины — переводи их на русский (НЕ "location; galaxy; space sector", а "локация; галактика; сектор космоса"; НЕ "forest edge", а "опушка леса"). Латиницей оставляй ТОЛЬКО ключи полей из списка ниже — сами ключи НЕ переводи и НЕ подставляй в значения.',
    'Поля пиши compact tag-list через "; ", кроме description, где допустима короткая проза.',
    'Верни строго JSON без markdown: {"attributes":{"<ключ поля>":"..."}}.',
    'Активные поля профиля и правила заполнения:',
    fieldsBlock,
    '',
    'Повтор перед ответом: КЛЮЧИ attributes — латиницей как в списке выше; ВСЕ ЗНАЧЕНИЯ — на русском (английские термины из черновика переводи, не копируй).',
  ].join('\n');
}

function formatDirectoryForPrompt(directory: readonly CopilotDirectoryEntry[]): string {
  if (directory.length === 0) {
    return 'Сущностей пока нет.';
  }

  // Имя-первым, БЕЗ UUID: дедупу (стадия сущностей) нужно имя, а не id, который локальная модель
  // копировать не умеет. Показываем собственное имя (entry.name), а роль/титул (label) в скобках,
  // если отличается — иначе модель не свяжет черновиковое «Элидас» с existing-сущностью, у которой
  // label=«Протагонист», и заново её извлечёт (детерминированный дедуп это ловит, но лучше не плодить).
  return directory.map((entry) => `${formatCopilotDirectoryName(entry)} | ${entry.kindId} | ${entry.summary}`).join('\n');
}

// «Элидас (Протагонист)» когда имя ≠ label, иначе просто имя. Общий вид ссылки на сущность в промптах
// операций (дедуп/резолв матчат и name, и label — см. resolveCopilotEntityRef).
function formatCopilotDirectoryName(entry: CopilotDirectoryEntry): string {
  const name = entry.name.trim();
  const label = entry.label.trim();

  return name.length > 0 && name.toLocaleLowerCase('ru') !== label.toLocaleLowerCase('ru') && label.length > 0
    ? `${name} (${label})`
    : name || label;
}

function normalizeKindId(
  value: string | undefined,
  fallback: StoryEntityKindId,
): CopilotEntityCreatePayload['kindId'] {
  const parsed = storyEntityKindIdSchema.safeParse(value);

  return parsed.success ? parsed.data : fallback;
}

function normalizeEntityName(value: string): string {
  // Складываем ё→е: при свипе локалка легко пишет одно имя то через «е», то через «ё» в разных
  // кусках («Звездный»/«Звёздный»), и без этого дедуп по имени их не схлопнет.
  return value.trim().toLocaleLowerCase('ru').replace(/ё/gu, 'е');
}

// Прогресс стадии: одночанковый (маленький) черновик — прежний короткий лейбл; свип — с номером части.
function formatChunkProgress(label: string, index: number, total: number): string {
  return total <= 1 ? label : `${label} (часть ${index + 1}/${total})`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Санитайзер стадии 1: entities не-массив → как есть (см. ниже); каждый элемент — kindId вне enum
// остаётся как есть (нормализация в конкретный kindId происходит позже, в normalizeKindId, ПОСЛЕ
// дедупа — здесь схема проверяет только форму строки); name обязателен (без name — отбрасываем). Кап
// на длину массива режем сами (см. entity-create.ts — иначе схема .max() забраковала бы ВЕСЬ ответ
// из-за одной лишней сущности и сожгла бы retry).
function sanitizeCopilotDraftExtractEntitiesDraft(raw: unknown): unknown {
  // Мусорный вход (JSON не распарсился → null, или форма без entities-массива) НЕ маскируем в
  // «валидное пусто» — возвращаем как есть, чтобы safeParse провалился и стадия ушла в retry.
  // Ложное «Новых сущностей не нашлось» на живом черновике хуже честного ретрая (live-гейт Ф7a).
  if (!isRecord(raw) || !Array.isArray(raw.entities)) {
    return raw;
  }

  const entities = raw.entities
    .filter(isRecord)
    .filter((entity) => typeof entity.name === 'string' && entity.name.trim().length > 0)
    .map((entity) => ({
      ...(typeof entity.kindId === 'string' ? { kindId: entity.kindId } : {}),
      name: entity.name,
      ...(typeof entity.summary === 'string' ? { summary: entity.summary } : {}),
    }))
    .slice(0, COPILOT_DRAFT_EXTRACT_MAX_ENTITIES);

  return { entities };
}

// Санитайзер стадии заполнения: мусорный вход (не объект / без attributes-объекта) НЕ маскируем в
// «валидное пусто» — стадия уходит в retry (тот же принцип, что у стадии списка). Внутри — примитивы
// в строки, вложенные объекты/массивы отбрасываются, ключ name удаляем (имя верхнеуровневое, а не
// атрибут — см. entity-create.ts sanitizeCopilotEntityCreateCardDraft). Свободные ключи вне активных
// полей НЕ фильтруем здесь — они станут приватными сиротами «Прочего» при сборке payload'а
// (remapStoryExtractedAttributeKeys), это осознанное поведение, а не утечка.
function sanitizeCopilotDraftExtractFillDraft(raw: unknown): unknown {
  if (!isRecord(raw) || !isRecord(raw.attributes)) {
    return raw;
  }

  return { attributes: sanitizeAttributesRecord(raw.attributes) };
}

function sanitizeAttributesRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }

  const result: Record<string, string> = {};

  for (const [key, entry] of Object.entries(value)) {
    if (key === 'name' || isRecord(entry) || Array.isArray(entry)) {
      continue;
    }

    result[key] = String(entry);
  }

  return result;
}

// Копия узкого среза copilot-project-snapshot.ts readDraftMarkdown (см. draft-patch.ts — та же
// причина: снапшот сознательно не тянет draftMarkdown, операции читают его сами).
export function readDraftMarkdown(settingsJson: JsonValue): string {
  const settings = decodeJson<unknown>(settingsJson);
  const storySettings = isRecord(settings) && isRecord(settings.story) ? settings.story : {};
  const parsed = storyProjectDraftSettingsSchema.safeParse(storySettings);

  return parsed.success ? parsed.data.draftMarkdown : '';
}

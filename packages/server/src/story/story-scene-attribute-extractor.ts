import { z } from 'zod';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue, StoryEntityRow } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderChatMessage } from '@main/providers/types';
import {
  storyCompletionAttributeChangeSchema,
  type StoryCompletionAttributeChange,
} from '@shared/story-completion';
import {
  completeStoryCodexExtractionText,
  formatStorySceneExtractionContext,
  matchStoryCodexDirectoryEntry,
  parseStoryCodexExtractionJson,
  pickExtractionArray,
  pickExtractionRecord,
  projectStoryCodexDirectory,
  safeParseStoryCodexExtractionJson,
  type StorySceneCodexDirectoryEntry,
  type StorySceneCodexExtractorInput,
} from './story-scene-codex-extraction';
import { loadStorySceneContext, resolveStoryResponsePlan } from './story-runtime-setup';

/**
 * Scene-completion character-attribute extractor (Ф5.2). Reads the played scene plus each
 * character's current attributes and proposes durable trait changes as
 * `StoryCompletionAttributeChange` candidates. Entities are resolved deterministically; the model
 * writes only the attribute key/value/visibility. Always an update to an existing entity.
 */

export type StorySceneAttributeExtractorResult = {
  readonly attributeChanges: readonly StoryCompletionAttributeChange[];
  readonly forwards: readonly StoryAttributeForward[];
  readonly rawText?: string;
};

/**
 * Fix 10-real Шаг 3 (C.2): контент, который классификатор считает НЕ атрибутом сущности (связь-ключ
 * `отношение_к_X` или кастомный ключ вне allowlist/сущности), больше не дропается молча — он
 * форвардится в holder-scoped память (см. `buildForwardedMemoryReflections` в story-scene-completion).
 * Держатель резолвнут детерминированно (как у обычного attribute-кандидата), чтобы форвард нёс тот же
 * reach, что и остальная память субъекта.
 */
export type StoryAttributeForward = {
  readonly holderEntityId: string;
  readonly holderLabel: string;
  readonly holderRefSlug: string | null;
  readonly attributeKey: string;
  readonly value: string;
  readonly note: string;
};

export type StorySceneAttributeRegenerateInput = StorySceneCodexExtractorInput & {
  readonly candidate: StoryCompletionAttributeChange;
};

export type StorySceneAttributeRegenerateResult = {
  readonly result: StoryCompletionAttributeChange['result'];
  readonly action: StoryCompletionAttributeChange['action'];
  readonly rawText?: string;
};

export type StorySceneAttributeExtractor = {
  readonly extract: (
    input: StorySceneCodexExtractorInput,
  ) => Promise<StorySceneAttributeExtractorResult>;
  readonly regenerate: (
    input: StorySceneAttributeRegenerateInput,
  ) => Promise<StorySceneAttributeRegenerateResult>;
};

const RELATIONSHIP_ATTRIBUTE_KEY_PREFIXES = [
  'отношение_к_',
  'отношения_к_',
  'отношение_с_',
  'отношения_с_',
  'чувства_к_',
  'чувство_к_',
  'мнение_о_',
  'мнение_об_',
] as const;

/**
 * Fix 10-real (C.1): ключ вида «отношение_к_X» / «чувства_к_X» / «мнение_о_X» кодирует ПАРУ
 * (держатель, о_ком) — это слой Связей/Мнений, а не атрибут сущности. Такие ключи всегда
 * дропаются из durable-атрибутов (их независимо подхватывают relation/belief-экстракторы).
 */
export function isRelationshipAttributeKey(key: string): boolean {
  const normalized = key.trim().toLocaleLowerCase('ru').replace(/[\s-]+/gu, '_');
  return RELATIONSHIP_ATTRIBUTE_KEY_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

/**
 * Fix 10-real (A): allowlist «существующих/определённых» атрибутов — ключи включённых профильных
 * полей персонажа (storagePath вида `attributes.<key>`). Кандидаты с ключом ВНЕ allowlist —
 * «кастомные/выдуманные», их durable-канал больше не принимает (место такого контента — память).
 */
export function buildAttributeAllowlistFromFields(
  fields: readonly { readonly storage_path: string }[],
): Set<string> {
  const prefix = 'attributes.';
  const allowed = new Set<string>();
  for (const field of fields) {
    if (field.storage_path.startsWith(prefix)) {
      const key = field.storage_path.slice(prefix.length).trim();
      if (key.length > 0) {
        allowed.add(key);
      }
    }
  }
  return allowed;
}

const attributeExtractionItemSchema = z
  .object({
    entity: z.string().trim().min(1).max(200),
    attributeKey: z.string().trim().min(1).max(120),
    value: z.string().trim().max(2000),
    visibility: z.string().trim().nullish(),
    note: z.string().trim().max(2000).nullish(),
    relation: z.string().trim().nullish(),
  })
  .passthrough();

// Ф5 (H-E): 300 символов на пару даёт модели достаточно ядра прежнего значения, чтобы обновлять
// текст, а не заменять его функциональной ролью сцены; при ~12 парах в справочнике это умеренная
// добавка к промпту локалки (см. story-h-gripes-plan.md).
const attributeValuePreviewMaxLength = 300;

export function createStorySceneAttributeExtractor(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
}): StorySceneAttributeExtractor {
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
      const entities = await input.repositories.storyCodex.listEntities({
        projectId: request.projectId,
        kindId: 'character',
      });
      const directory = projectStoryCodexDirectory(entities, 'summary');
      const attributesById = indexEntityAttributes(entities);
      const profileFields = await input.repositories.storyProfileFields.listFields({
        projectId: request.projectId,
        kindId: 'character',
      });
      const allowedKeys = buildAttributeAllowlistFromFields(profileFields);
      const rawText = await completeStoryCodexExtractionText({
        adapter,
        providerId: provider.id,
        model: chatModel.provider_model_id,
        settings: providerSettings,
        messages: buildStorySceneAttributeExtractionMessages({ request, directory, attributesById }),
      });

      const { attributeChanges, forwards } = parseStorySceneAttributeExtraction(
        rawText,
        directory,
        attributesById,
        allowedKeys,
      );

      return { attributeChanges, forwards, rawText };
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
        messages: buildStorySceneAttributeRegenerateMessages(request),
      });

      return {
        ...parseStorySceneAttributeRegeneration(rawText, request.candidate),
        rawText,
      };
    },
  };
}

export function buildStorySceneAttributeExtractionMessages(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
  readonly attributesById: ReadonlyMap<string, Record<string, JsonValue>>;
}): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории и извлекаешь долговременные изменения атрибутов персонажей из завершённой сцены.',
        'Атрибут — устойчивая черта персонажа (характер, навык, статус, состояние, секрет), которую стоит запомнить надолго.',
        'Используй ТОЛЬКО персонажей из справочника ниже. Не выдумывай персонажей. Не предлагай мимолётные эмоции — только durable-изменения.',
        'visibility: public (видно игроку) или private (скрытая черта). Качество важнее экономии токенов. Только по-русски. Строго JSON без markdown.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStorySceneAttributeExtractionPrompt(input),
    },
  ];
}

export function buildStorySceneAttributeExtractionPrompt(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
  readonly attributesById: ReadonlyMap<string, Record<string, JsonValue>>;
}): string {
  const instructions = input.request.instructions?.trim();

  return [
    'Извлеки из завершённой сцены новые и изменившиеся долговременные атрибуты персонажей.',
    'entity — имя или refSlug персонажа строго из справочника. attributeKey — ключ СУЩЕСТВУЮЩЕГО атрибута персонажа из справочника ниже (например: характер, роль, цели). Не выдумывай новые ключи.',
    'value — новое значение атрибута одной строкой. Если атрибут уже точно такой — не возвращай его.',
    'Если атрибут уже имеет значение (см. справочник ниже) — верни ОБНОВЛЁННОЕ значение, СОХРАНИВ прежнее ядро (биографию, характер, устойчивые черты), если сцена его не опровергла. Добавляй новое к прежнему, а не выбрасывай прежнее ради того, что случилось только в этой сцене.',
    'Если изменений атрибутов нет, верни {"changes":[]}.',
    'Формат строго JSON:',
    '{"changes":[{"entity":"имя или refSlug","attributeKey":"например, характер","value":"новое значение","visibility":"public","note":"почему/контекст"}]}',
    'Отношение, чувство или мнение о ДРУГОМ персонаже — это НЕ атрибут (это связь). Не возвращай ключи вида «отношение_к_…».',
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
    'Персонажи и их текущие атрибуты (используй только их):',
    formatStoryAttributeDirectory(input.directory, input.attributesById),
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function parseStorySceneAttributeExtraction(
  rawText: string,
  directory: readonly StorySceneCodexDirectoryEntry[],
  attributesById: ReadonlyMap<string, Record<string, JsonValue>>,
  allowedKeys?: ReadonlySet<string>,
): {
  readonly attributeChanges: StoryCompletionAttributeChange[];
  readonly forwards: StoryAttributeForward[];
} {
  const rawItems = pickExtractionArray(parseStoryCodexExtractionJson(rawText), [
    'changes',
    'attributeChanges',
    'attributes',
    'candidates',
  ]);
  const attributeChanges: StoryCompletionAttributeChange[] = [];
  const forwards: StoryAttributeForward[] = [];

  for (const rawItem of rawItems) {
    const parsed = attributeExtractionItemSchema.safeParse(rawItem);

    if (!parsed.success) {
      continue;
    }

    const classification = classifyAttributeCandidate(parsed.data, directory, attributesById, allowedKeys);

    if (classification.kind === 'attribute') {
      attributeChanges.push(classification.change);
    } else if (classification.kind === 'forward') {
      forwards.push(classification.forward);
    }
  }

  return { attributeChanges, forwards };
}

export function buildStorySceneAttributeRegenerateMessages(
  input: StorySceneAttributeRegenerateInput,
): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории и переписываешь одно изменение атрибута персонажа по сцене.',
        'Персонаж зафиксирован — НЕ меняй его. Меняется только значение атрибута, его видимость и пояснение (ключ можно уточнить).',
        'Качество важнее экономии токенов. Пиши только по-русски. Верни строго JSON без markdown.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStorySceneAttributeRegeneratePrompt(input),
    },
  ];
}

export function buildStorySceneAttributeRegeneratePrompt(
  input: StorySceneAttributeRegenerateInput,
): string {
  const instructions = input.instructions?.trim();
  const { result } = input.candidate;

  return [
    'Перегенерируй одно долговременное изменение атрибута на основе сцены и текущего черновика.',
    `Персонаж зафиксирован: ${result.entityLabel}. Не меняй его.`,
    'attributeKey — ключ атрибута (можно оставить или уточнить). value — новое значение одной строкой.',
    'Если у атрибута есть прежнее значение (см. ниже) — сохрани его ядро (биографию, характер, устойчивые черты), если сцена его не опровергла; добавляй новое к прежнему, а не заменяй его целиком тем, что случилось только в этой сцене.',
    'visibility: public (видно игроку) или private (скрытая черта).',
    'Формат строго JSON:',
    '{"change":{"attributeKey":"характер","value":"новое значение","visibility":"public","note":"почему/контекст"}}',
    instructions === undefined || instructions.length === 0
      ? null
      : `Дополнительная инструкция пользователя: ${instructions}`,
    '',
    `Текущий черновик атрибута: ${JSON.stringify(result)}`,
    input.candidate.existingAttributeValue === null
      ? null
      : `Прежнее значение атрибута: ${input.candidate.existingAttributeValue}`,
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

export function parseStorySceneAttributeRegeneration(
  rawText: string,
  candidate: StoryCompletionAttributeChange,
): {
  readonly result: StoryCompletionAttributeChange['result'];
  readonly action: StoryCompletionAttributeChange['action'];
} {
  const record = pickExtractionRecord(safeParseStoryCodexExtractionJson(rawText), [
    'change',
    'attributeChange',
    'result',
  ]);
  const parsed = attributeExtractionItemSchema
    .partial({ entity: true, attributeKey: true, value: true })
    .safeParse(record ?? {});
  const data = parsed.success ? parsed.data : {};
  const attributeKey = (data.attributeKey ?? '').trim() || candidate.result.attributeKey;
  const value = data.value === undefined ? candidate.result.value : data.value;
  const action =
    candidate.existingAttributeValue !== null && candidate.existingAttributeValue === value.trim()
      ? 'skip'
      : 'update';
  const validated = storyCompletionAttributeChangeSchema.parse({
    ...candidate,
    action,
    result: {
      ...candidate.result,
      attributeKey,
      value,
      visibility:
        data.visibility === undefined || data.visibility === null
          ? candidate.result.visibility
          : normalizeAttributeVisibility(data.visibility),
      note: data.note ?? candidate.result.note,
    },
  });

  return {
    action: validated.action,
    result: validated.result,
  };
}

type AttributeCandidateClassification =
  | { readonly kind: 'attribute'; readonly change: StoryCompletionAttributeChange }
  | { readonly kind: 'forward'; readonly forward: StoryAttributeForward }
  | { readonly kind: 'reject' };

/**
 * Fix 10-real Шаг 3 (C.2): экстрактор больше не дропает молча то, что не проходит durable-атрибутные
 * гейты — relationship-ключи (C.1) и не-allowlisted/не-существующие ключи (A) форвардятся в
 * holder-scoped память (см. `buildForwardedMemoryReflections`). Держателя без резолва (entity===null)
 * форвардить некуда — это единственный настоящий reject.
 */
function classifyAttributeCandidate(
  data: z.output<typeof attributeExtractionItemSchema>,
  directory: readonly StorySceneCodexDirectoryEntry[],
  attributesById: ReadonlyMap<string, Record<string, JsonValue>>,
  allowedKeys?: ReadonlySet<string>,
): AttributeCandidateClassification {
  const entity = matchStoryCodexDirectoryEntry({
    directory,
    refSlugHint: data.entity,
    nameHint: data.entity,
    candidateName: data.entity,
  });

  if (entity === null) {
    return { kind: 'reject' };
  }

  const buildForward = (): StoryAttributeForward => ({
    holderEntityId: entity.id,
    holderLabel: entity.name.trim() || entity.label,
    holderRefSlug: entity.refSlug ?? null,
    attributeKey: data.attributeKey,
    value: data.value,
    note: data.note ?? '',
  });

  // Fix 10-real (C.1): отношение/чувство/мнение о другом персонаже — это связь, не атрибут. Раньше
  // дропалось; теперь форвардится держателю в память (связь всё равно держит relation/belief-пайплайн).
  if (isRelationshipAttributeKey(data.attributeKey)) {
    return { kind: 'forward', forward: buildForward() };
  }

  // Fix 10-real (A): принимаем только «существующие» атрибуты — определённое профильное поле ИЛИ
  // ключ, который уже есть на самой сущности (напр. `secret`: промпт экстрактора прямо приглашает
  // его извлекать, но это не профильное поле). Выдуманные новые ключи (не поле и не на сущности) —
  // форвардятся в память (Шаг 3, C.2), а не дропаются. Relationship-ключи уже отсеяны выше (C.1).
  if (allowedKeys !== undefined && !allowedKeys.has(data.attributeKey)) {
    const entityAttributes = attributesById.get(entity.id) ?? {};

    if (!Object.prototype.hasOwnProperty.call(entityAttributes, data.attributeKey)) {
      return { kind: 'forward', forward: buildForward() };
    }
  }

  const existingValue = readAttributeString(attributesById.get(entity.id), data.attributeKey);

  // No durable change if the value is unchanged — drop as a skip.
  const action = existingValue !== null && existingValue === data.value.trim() ? 'skip' : 'update';

  // Ф5 (H-E): кодовая страховка от промпта, который просит модель обновлять, а не заменять — она
  // не всегда слушается. Только на update с реальным прежним значением (create-кандидат с
  // existingValue===null такого риска не несёт); НЕ блокирует и НЕ трогает decision/action —
  // только приписывает предупреждение к note, ревью-UI покажет диф через existingAttributeValue.
  const note =
    action === 'update' && existingValue !== null && detectAttributeDetailLoss(existingValue, data.value)
      ? appendAttributeDetailLossWarning(data.note ?? '')
      : (data.note ?? '');

  return {
    kind: 'attribute',
    change: storyCompletionAttributeChangeSchema.parse({
      id: createId(),
      action,
      existingAttributeValue: existingValue,
      result: {
        entityId: entity.id,
        entityLabel: entity.name.trim() || entity.label,
        attributeKey: data.attributeKey,
        value: data.value,
        visibility: normalizeAttributeVisibility(data.visibility ?? undefined),
        note,
      },
      decision: 'approved',
    }),
  };
}

// Ф5 (H-E): пороги детекта «локалка заменила накопленную характерность функциональной ролью
// сцены». (i) новое значение заметно короче старого — старое должно быть достаточно длинным
// (>60 символов), чтобы короткие атрибуты (mood и т.п.) не ловили ложные срабатывания. (ii) новое
// значение почти не содержит «корней» слов из старого — легитимное сжатие (перефраз с теми же
// смысловыми словами) не должно триггерить note.
const ATTRIBUTE_DETAIL_LOSS_MIN_OLD_LENGTH = 60;
const ATTRIBUTE_DETAIL_LOSS_LENGTH_RATIO = 0.6;
const ATTRIBUTE_DETAIL_LOSS_MIN_ROOT_COVERAGE = 0.5;

const ATTRIBUTE_DETAIL_LOSS_WARNING =
  '⚠ возможна потеря деталей: новое значение заметно короче и почти не сохраняет ключевые слова прежнего — сверь с прежним значением (existingAttributeValue) в ревью.';

/**
 * Ф5 (H-E): кодовая страховка на случай, если модель не послушалась инструкции промпта «обновляй,
 * не заменяй». НЕ автоблок и НЕ merge — только диагностический note для ревью-UI (см.
 * classifyAttributeCandidate). Эвристика намеренно консервативна (обе проверки И), чтобы не давить
 * ложными срабатываниями на легитимных сжатиях/опровержениях сценой.
 */
function detectAttributeDetailLoss(oldValue: string, newValue: string): boolean {
  const trimmedOld = oldValue.trim();
  const trimmedNew = newValue.trim();

  if (trimmedOld.length <= ATTRIBUTE_DETAIL_LOSS_MIN_OLD_LENGTH) {
    return false;
  }

  if (trimmedNew.length >= trimmedOld.length * ATTRIBUTE_DETAIL_LOSS_LENGTH_RATIO) {
    return false;
  }

  return computeAttributeRootCoverage(trimmedOld, trimmedNew) < ATTRIBUTE_DETAIL_LOSS_MIN_ROOT_COVERAGE;
}

function appendAttributeDetailLossWarning(note: string): string {
  const trimmed = note.trim();

  return trimmed.length === 0
    ? ATTRIBUTE_DETAIL_LOSS_WARNING
    : `${trimmed} ${ATTRIBUTE_DETAIL_LOSS_WARNING}`;
}

/**
 * Доля «корней» слов старого значения, которые нашлись (как точное совпадение или как
 * префикс/расширение) среди корней нового значения. 1 — старое значение пустое по значимым
 * словам (нечего терять), 0 — новое значение не сохранило ни одного корня старого.
 */
function computeAttributeRootCoverage(oldValue: string, newValue: string): number {
  const oldRoots = extractAttributeWordRoots(oldValue);

  if (oldRoots.length === 0) {
    return 1;
  }

  const newRoots = extractAttributeWordRoots(newValue);
  const newRootSet = new Set(newRoots);
  const matched = oldRoots.filter(
    (root) =>
      newRootSet.has(root) || newRoots.some((newRoot) => newRoot.startsWith(root) || root.startsWith(newRoot)),
  );

  return matched.length / oldRoots.length;
}

/**
 * Значимые слова (>3 символов) старого/нового значения, приведённые к грубому «корню» — отброшены
 * последние 1-2 символа у достаточно длинных слов, чтобы падежные/числовые окончания
 * («центр»/«центра», «морякoм»/«моряк») не портили сравнение. Простой префикс/стем-подход, без
 * внешних библиотек морфологии (см. план: «локально в этом файле»).
 */
function extractAttributeWordRoots(value: string): string[] {
  const words = value
    .toLocaleLowerCase('ru')
    .split(/[^a-zа-яё0-9]+/imu)
    .filter((word) => word.length > 3);

  return Array.from(new Set(words.map(toAttributeWordRoot)));
}

function toAttributeWordRoot(word: string): string {
  if (word.length > 6) {
    return word.slice(0, word.length - 2);
  }

  if (word.length > 4) {
    return word.slice(0, word.length - 1);
  }

  return word;
}

function normalizeAttributeVisibility(
  value: string | undefined,
): StoryCompletionAttributeChange['result']['visibility'] {
  const lowered = value?.trim().toLocaleLowerCase('en');

  return lowered === 'private' || lowered === 'hidden' ? 'private' : 'public';
}

function indexEntityAttributes(
  entities: readonly StoryEntityRow[],
): Map<string, Record<string, JsonValue>> {
  const map = new Map<string, Record<string, JsonValue>>();

  for (const entity of entities) {
    map.set(entity.id, asRecord(decodeJson<JsonValue>(entity.attributes_json)));
  }

  return map;
}

function readAttributeString(
  attributes: Record<string, JsonValue> | undefined,
  key: string,
): string | null {
  const value = attributes?.[key];

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  return null;
}

function formatStoryAttributeDirectory(
  directory: readonly StorySceneCodexDirectoryEntry[],
  attributesById: ReadonlyMap<string, Record<string, JsonValue>>,
): string {
  if (directory.length === 0) {
    return 'нет';
  }

  return directory
    .map((entry) => {
      const ref = entry.refSlug ?? 'без refSlug';
      const name = entry.name.trim() || entry.label.trim();
      const attributes = attributesById.get(entry.id) ?? {};
      const pairs = Object.entries(attributes)
        .map(([key, value]) => `${key}=${previewAttributeValue(value)}`)
        .filter((pair) => pair.length > 0)
        .slice(0, 12)
        .join('; ');

      return `- ${name} (${ref})${pairs.length === 0 ? '' : `: ${pairs}`}`;
    })
    .join('\n');
}

function previewAttributeValue(value: JsonValue): string {
  const text =
    typeof value === 'string'
      ? value
      : typeof value === 'number' || typeof value === 'boolean'
        ? String(value)
        : '';
  const trimmed = text.trim().replace(/\s+/gu, ' ');

  if (trimmed.length <= attributeValuePreviewMaxLength) {
    return trimmed;
  }

  return `${trimmed.slice(0, attributeValuePreviewMaxLength).trimEnd()}...`;
}

function asRecord(value: JsonValue): Record<string, JsonValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
}

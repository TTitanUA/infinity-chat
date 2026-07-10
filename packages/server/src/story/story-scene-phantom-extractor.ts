import { z } from 'zod';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue, StoryEntityRow } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderChatMessage } from '@main/providers/types';
import {
  storyCompletionPhantomChangeSchema,
  type StoryCompletionPhantomChange,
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
 * Scene-completion PHANTOM extractor (Ф5, рефлексия→фантом). Reads the played scene plus each
 * character's current attributes and proposes what a witness (holder) now KNOWS/PERCEIVES about a
 * target's specific ATTRIBUTE, as `StoryCompletionPhantomChange` candidates. Holder/target resolve
 * deterministically; the model writes the perceived value. `attributeKey` is grounded against the
 * target's REAL attributes — invented keys are dropped (anti-spam guard for the local model). The
 * perceived value may DIVERGE from truth (decision 2b) — a false phantom is allowed and surfaced as
 * «неверно» in the perspectives panel. Review-gated, distinct from per-turn 9b proposals.
 */

export type StoryScenePhantomExtractorResult = {
  readonly phantomChanges: readonly StoryCompletionPhantomChange[];
  readonly rawText?: string;
};

export type StoryScenePhantomRegenerateInput = StorySceneCodexExtractorInput & {
  readonly candidate: StoryCompletionPhantomChange;
};

export type StoryScenePhantomRegenerateResult = {
  readonly result: StoryCompletionPhantomChange['result'];
  readonly action: StoryCompletionPhantomChange['action'];
  readonly rawText?: string;
};

export type StoryScenePhantomExtractor = {
  readonly extract: (
    input: StorySceneCodexExtractorInput,
  ) => Promise<StoryScenePhantomExtractorResult>;
  readonly regenerate: (
    input: StoryScenePhantomRegenerateInput,
  ) => Promise<StoryScenePhantomRegenerateResult>;
};

// subjectKind='attribute' (по умолчанию, для обратной совместимости с моделью, которая его не
// пришлёт) — как раньше: target/attributeKey обязательны и гейтятся справочником/реальными
// атрибутами. subjectKind='proposition' — убеждение о ПРИЧИНЕ/ФАКТЕ события: target/attributeKey
// модель вправе не присылать (проверено ниже по subjectKind, а не через zod required).
const phantomExtractionItemSchema = z
  .object({
    holder: z.string().trim().min(1).max(200),
    target: z.string().trim().max(200).nullish(),
    attributeKey: z.string().trim().max(120).nullish(),
    // nullish, не optional: null от локалки = «не проставила» (см. доводку №3 — .optional() убил бы айтем).
    subjectKind: z.enum(['attribute', 'proposition']).nullish(),
    summary: z.string().trim().min(1).max(5000),
    confidence: z.coerce.number().min(0).max(1).optional(),
    note: z.string().trim().max(2000).nullish(),
    relation: z.string().trim().nullish(),
  })
  .passthrough();

const attributeValuePreviewMaxLength = 160;

export function createStoryScenePhantomExtractor(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
}): StoryScenePhantomExtractor {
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
      const rawText = await completeStoryCodexExtractionText({
        adapter,
        providerId: provider.id,
        model: chatModel.provider_model_id,
        settings: providerSettings,
        messages: buildStoryScenePhantomExtractionMessages({ request, directory, attributesById }),
      });

      return {
        phantomChanges: parseStoryScenePhantomExtraction(rawText, directory, attributesById),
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
        messages: buildStoryScenePhantomRegenerateMessages(request),
      });

      return {
        ...parseStoryScenePhantomRegeneration(rawText, request.candidate),
        rawText,
      };
    },
  };
}

export function buildStoryScenePhantomExtractionMessages(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
  readonly attributesById: ReadonlyMap<string, Record<string, JsonValue>>;
}): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории и извлекаешь из завершённой сцены два вида фантомов (знаний/впечатлений/убеждений персонажей).',
        '1) Фантом-атрибут: носитель (holder) УЗНАЛ или составил впечатление о конкретном АТРИБУТЕ другого персонажа (target). Оно может оказаться ВЕРНЫМ или ОШИБОЧНЫМ — это нормально, не подгоняй под правду. Используй ТОЛЬКО персонажей из справочника и ТОЛЬКО ключи атрибутов из их списка ниже. Не выдумывай персонажей и атрибуты.',
        '2) Фантом-убеждение о событии: holder составил УБЕЖДЕНИЕ о ПРИЧИНЕ или ФАКТЕ какого-то события (например «причина крушения — бракованная линза»), которое НЕ привязано ни к персонажу-цели, ни к атрибуту и тоже может быть верным или ложным. Для такого фантома укажи subjectKind:"proposition" и НЕ указывай target/attributeKey — вся суть убеждения идёт в summary.',
        'Бери только то, что в сцене ЯВНО узнано/воспринято/во что holder явно поверил, а не мимолётные реакции и не общие мнения. Если ничего такого нет — верни пустой список.',
        'confidence — 0..1. Качество важнее экономии токенов. Только по-русски. Строго JSON без markdown.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStoryScenePhantomExtractionPrompt(input),
    },
  ];
}

export function buildStoryScenePhantomExtractionPrompt(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
  readonly attributesById: ReadonlyMap<string, Record<string, JsonValue>>;
}): string {
  const instructions = input.request.instructions?.trim();

  return [
    'Извлеки из завершённой сцены два вида фантомов.',
    'Фантом-атрибут: holder — кто узнал/воспринял; target — о ком; attributeKey — КЛЮЧ атрибута цели строго из её списка ниже; subjectKind можно не указывать (по умолчанию "attribute").',
    'summary — что holder теперь думает об этом атрибуте цели (одной-двумя фразами). Может расходиться с реальным значением — так и пиши, если в сцене он понял неверно.',
    'Фантом-убеждение о событии: holder — кто уверовал; subjectKind:"proposition"; target и attributeKey НЕ указывай; summary — само убеждение о причине/факте события (одной-двумя фразами), тоже может быть ложным.',
    'confidence — 0..1 (насколько твёрдо holder в это поверил).',
    'Если ничего такого не узнано/не составлено, верни {"phantoms":[]}.',
    'Формат строго JSON (пример на оба вида):',
    '{"phantoms":[{"holder":"имя или refSlug","target":"имя или refSlug","attributeKey":"ключ_атрибута_из_списка","summary":"что holder теперь думает","confidence":0.7,"note":"что в сцене дало это знание"},{"holder":"имя или refSlug","subjectKind":"proposition","summary":"холдер уверен, что причина крушения — бракованная линза","confidence":0.6,"note":"что в сцене дало это убеждение"}]}',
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
    'Персонажи и их атрибуты (target и attributeKey бери только отсюда):',
    formatStoryPhantomDirectory(input.directory, input.attributesById),
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function parseStoryScenePhantomExtraction(
  rawText: string,
  directory: readonly StorySceneCodexDirectoryEntry[],
  attributesById: ReadonlyMap<string, Record<string, JsonValue>>,
): StoryCompletionPhantomChange[] {
  const rawItems = pickExtractionArray(parseStoryCodexExtractionJson(rawText), [
    'phantoms',
    'phantomChanges',
    'beliefs',
    'candidates',
  ]);
  const result: StoryCompletionPhantomChange[] = [];

  for (const rawItem of rawItems) {
    const parsed = phantomExtractionItemSchema.safeParse(rawItem);

    if (!parsed.success) {
      continue;
    }

    const change = buildPhantomChangeCandidate(parsed.data, directory, attributesById);

    if (change !== null) {
      result.push(change);
    }
  }

  return result;
}

export function buildStoryScenePhantomRegenerateMessages(
  input: StoryScenePhantomRegenerateInput,
): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории и переписываешь одно знание/впечатление/убеждение персонажа по сцене.',
        'Носитель (holder) и — если это фантом-атрибут — цель (target) с ключом атрибута зафиксированы: НЕ меняй их. Меняется только формулировка впечатления/убеждения, уверенность и пояснение.',
        'Впечатление или убеждение может быть верным или ошибочным — не подгоняй под правду. Качество важнее экономии токенов. Пиши только по-русски. Верни строго JSON без markdown.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStoryScenePhantomRegeneratePrompt(input),
    },
  ];
}

export function buildStoryScenePhantomRegeneratePrompt(
  input: StoryScenePhantomRegenerateInput,
): string {
  const instructions = input.instructions?.trim();
  const { result } = input.candidate;

  return [
    result.subjectKind === 'proposition'
      ? 'Перегенерируй одно убеждение о причине/факте события на основе сцены и текущего черновика.'
      : 'Перегенерируй одно знание/впечатление о конкретном атрибуте на основе сцены и текущего черновика.',
    result.subjectKind === 'proposition'
      ? `Носитель зафиксирован: holder = ${result.holderLabel}. Не меняй его. Это фантом-убеждение о событии — target и attributeKey не указываются.`
      : `Стороны зафиксированы: holder = ${result.holderLabel}, target = ${result.targetLabel}, attributeKey = ${result.attributeKey}. Не меняй их.`,
    'summary — что holder теперь думает/во что верит (одной-двумя фразами). confidence — 0..1.',
    'Формат строго JSON:',
    '{"change":{"summary":"что holder теперь думает","confidence":0.7,"note":"что в сцене дало это знание"}}',
    instructions === undefined || instructions.length === 0
      ? null
      : `Дополнительная инструкция пользователя: ${instructions}`,
    '',
    `Текущий черновик фантома: ${JSON.stringify(result)}`,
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

export function parseStoryScenePhantomRegeneration(
  rawText: string,
  candidate: StoryCompletionPhantomChange,
): {
  readonly result: StoryCompletionPhantomChange['result'];
  readonly action: StoryCompletionPhantomChange['action'];
} {
  const record = pickExtractionRecord(safeParseStoryCodexExtractionJson(rawText), [
    'change',
    'phantomChange',
    'phantom',
    'result',
  ]);
  const parsed = phantomExtractionItemSchema
    .partial({ holder: true, target: true, attributeKey: true, summary: true })
    .safeParse(record ?? {});
  const data = parsed.success ? parsed.data : {};
  const lowered = data.relation?.trim().toLocaleLowerCase('en');
  const action = lowered === 'duplicate' || lowered === 'conflict' ? 'skip' : candidate.action;
  const validated = storyCompletionPhantomChangeSchema.parse({
    ...candidate,
    action,
    result: {
      ...candidate.result,
      summary: (data.summary ?? '').trim() || candidate.result.summary,
      confidence: data.confidence ?? candidate.result.confidence,
      note: data.note ?? candidate.result.note,
    },
  });

  return {
    action: validated.action,
    result: validated.result,
  };
}

function buildPhantomChangeCandidate(
  data: z.output<typeof phantomExtractionItemSchema>,
  directory: readonly StorySceneCodexDirectoryEntry[],
  attributesById: ReadonlyMap<string, Record<string, JsonValue>>,
): StoryCompletionPhantomChange | null {
  const holder = matchStoryCodexDirectoryEntry({
    directory,
    refSlugHint: data.holder,
    nameHint: data.holder,
    candidateName: data.holder,
  });

  if (holder === null) {
    return null;
  }

  const targetValue = (data.target ?? '').trim();
  const target =
    targetValue.length === 0
      ? null
      : matchStoryCodexDirectoryEntry({
          directory,
          refSlugHint: targetValue,
          nameHint: targetValue,
          candidateName: targetValue,
        });

  // Явный subjectKind:"proposition" от модели, либо — на слабой локальной модели, которая забыла
  // проставить subjectKind, — цель не резолвится и attributeKey не задан, а summary осмысленный:
  // трактуем как убеждение о событии, а не роняем кандидата.
  const isProposition =
    data.subjectKind === 'proposition' ||
    (data.subjectKind == null &&
      target === null &&
      (data.attributeKey ?? '').trim().length === 0);

  if (isProposition) {
    return storyCompletionPhantomChangeSchema.parse({
      id: createId(),
      action: 'create',
      result: {
        holderEntityId: holder.id,
        holderLabel: holder.name.trim() || holder.label,
        subjectKind: 'proposition',
        targetEntityId: null,
        targetLabel: '',
        attributeKey: '',
        attributeLabel: '',
        summary: data.summary,
        confidence: data.confidence ?? 0.6,
        note: data.note ?? '',
        truthValue: '',
      },
      decision: 'approved',
    });
  }

  if (target === null || holder.id === target.id) {
    return null;
  }

  // Anti-spam guard: attributeKey must be a REAL attribute of the target. The model invents keys on
  // a weak local model — an invented key would create an unassessable phantom that pollutes whoKnows.
  // Applies ONLY to the attribute path — proposition phantoms above are not attribute-pinned.
  const targetAttributes = attributesById.get(target.id) ?? {};
  const attributeKey = resolveTargetAttributeKey(data.attributeKey ?? '', targetAttributes);

  if (attributeKey === null) {
    return null;
  }

  return storyCompletionPhantomChangeSchema.parse({
    id: createId(),
    action: 'create',
    result: {
      holderEntityId: holder.id,
      holderLabel: holder.name.trim() || holder.label,
      subjectKind: 'attribute',
      targetEntityId: target.id,
      targetLabel: target.name.trim() || target.label,
      attributeKey,
      attributeLabel: '',
      summary: data.summary,
      confidence: data.confidence ?? 0.6,
      note: data.note ?? '',
      truthValue: readAttributeString(targetAttributes[attributeKey]),
    },
    decision: 'approved',
  });
}

function readAttributeString(value: JsonValue | undefined): string {
  if (typeof value === 'string') {
    return value.trim();
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((entry) => readAttributeString(entry))
      .filter((entry) => entry.length > 0)
      .join('; ');
  }

  return '';
}

// Сопоставление ключа атрибута с реальными ключами цели (точное → регистронезависимое). Возвращает
// канонический ключ цели или null, если такого атрибута у цели нет.
function resolveTargetAttributeKey(
  candidateKey: string,
  targetAttributes: Record<string, JsonValue>,
): string | null {
  const trimmed = candidateKey.trim();

  if (trimmed.length === 0) {
    return null;
  }

  const keys = Object.keys(targetAttributes);

  if (keys.includes(trimmed)) {
    return trimmed;
  }

  const lowered = trimmed.toLocaleLowerCase('ru');
  const matched = keys.find((key) => key.toLocaleLowerCase('ru') === lowered);

  return matched ?? null;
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

function formatStoryPhantomDirectory(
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

      return `- ${name} (${ref})${pairs.length === 0 ? ': нет атрибутов' : `: ${pairs}`}`;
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

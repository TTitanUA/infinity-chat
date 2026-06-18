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
  projectStoryCodexDirectory,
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
  readonly rawText?: string;
};

export type StorySceneAttributeExtractor = {
  readonly extract: (
    input: StorySceneCodexExtractorInput,
  ) => Promise<StorySceneAttributeExtractorResult>;
};

const attributeExtractionItemSchema = z
  .object({
    entity: z.string().trim().min(1).max(200),
    attributeKey: z.string().trim().min(1).max(120),
    value: z.string().trim().max(2000),
    visibility: z.string().trim().optional(),
    note: z.string().trim().max(2000).optional(),
    relation: z.string().trim().optional(),
  })
  .passthrough();

const attributeValuePreviewMaxLength = 160;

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
      const rawText = await completeStoryCodexExtractionText({
        adapter,
        providerId: provider.id,
        model: chatModel.provider_model_id,
        settings: providerSettings,
        messages: buildStorySceneAttributeExtractionMessages({ request, directory, attributesById }),
      });

      return {
        attributeChanges: parseStorySceneAttributeExtraction(rawText, directory, attributesById),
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
    'entity — имя или refSlug персонажа строго из справочника. attributeKey — ключ атрибута (можно существующий или новый).',
    'value — новое значение атрибута одной строкой. Если атрибут уже точно такой — не возвращай его.',
    'Если изменений атрибутов нет, верни {"changes":[]}.',
    'Формат строго JSON:',
    '{"changes":[{"entity":"имя или refSlug","attributeKey":"например, отношение_к_деревне","value":"новое значение","visibility":"public","note":"почему/контекст"}]}',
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
): StoryCompletionAttributeChange[] {
  const rawItems = pickExtractionArray(parseStoryCodexExtractionJson(rawText), [
    'changes',
    'attributeChanges',
    'attributes',
    'candidates',
  ]);
  const result: StoryCompletionAttributeChange[] = [];

  for (const rawItem of rawItems) {
    const parsed = attributeExtractionItemSchema.safeParse(rawItem);

    if (!parsed.success) {
      continue;
    }

    const change = buildAttributeChangeCandidate(parsed.data, directory, attributesById);

    if (change !== null) {
      result.push(change);
    }
  }

  return result;
}

function buildAttributeChangeCandidate(
  data: z.output<typeof attributeExtractionItemSchema>,
  directory: readonly StorySceneCodexDirectoryEntry[],
  attributesById: ReadonlyMap<string, Record<string, JsonValue>>,
): StoryCompletionAttributeChange | null {
  const entity = matchStoryCodexDirectoryEntry({
    directory,
    refSlugHint: data.entity,
    nameHint: data.entity,
    candidateName: data.entity,
  });

  if (entity === null) {
    return null;
  }

  const existingValue = readAttributeString(attributesById.get(entity.id), data.attributeKey);

  // No durable change if the value is unchanged — drop as a skip.
  const action = existingValue !== null && existingValue === data.value.trim() ? 'skip' : 'update';

  return storyCompletionAttributeChangeSchema.parse({
    id: createId(),
    action,
    existingAttributeValue: existingValue,
    result: {
      entityId: entity.id,
      entityLabel: entity.name.trim() || entity.label,
      attributeKey: data.attributeKey,
      value: data.value,
      visibility: normalizeAttributeVisibility(data.visibility),
      note: data.note ?? '',
    },
    decision: 'approved',
  });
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

import { z } from 'zod';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderChatMessage } from '@main/providers/types';
import {
  storyCompletionStorylineUpdateSchema,
  type StoryCompletionStorylineUpdate,
} from '@shared/story-completion';
import {
  completeStoryCodexExtractionText,
  formatStoryCodexDirectoryForPrompt,
  formatStorySceneExtractionContext,
  matchStoryCodexDirectoryEntry,
  parseStoryCodexExtractionJson,
  pickExtractionArray,
  projectStoryCodexDirectory,
  resolveCodexCandidateClassification,
  type StorySceneCodexDirectoryEntry,
  type StorySceneCodexExtractorInput,
} from './story-scene-codex-extraction';
import { loadStorySceneContext, resolveStoryResponsePlan } from './story-runtime-setup';

/**
 * Scene-completion storyline extractor. Reads the played scene plus the existing project `quest`
 * directory and proposes new storylines and updates to existing ones as
 * `StoryCompletionStorylineUpdate` candidates. The model writes the prose; relation/action defaults
 * and existing-entity matching are deterministic.
 */

export type StorySceneStorylineExtractorResult = {
  readonly storylineUpdates: readonly StoryCompletionStorylineUpdate[];
  readonly rawText?: string;
};

export type StorySceneStorylineExtractor = {
  readonly extract: (
    input: StorySceneCodexExtractorInput,
  ) => Promise<StorySceneStorylineExtractorResult>;
};

const storylineExtractionSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    label: z.string().trim().max(200).optional(),
    summary: z.string().trim().max(5000).optional(),
    dramatic_question: z.string().trim().max(2000).optional(),
    engine: z.string().trim().max(2000).optional(),
    stakes: z.string().trim().max(2000).optional(),
    entry_point: z.string().trim().max(2000).optional(),
    beats: z.string().trim().max(5000).optional(),
    resolution_options: z.string().trim().max(5000).optional(),
    related_entities: z.string().trim().max(2000).optional(),
    state: z.string().trim().max(200).optional(),
    relation: z.string().trim().optional(),
    existingRefSlug: z.string().trim().nullish(),
    existingName: z.string().trim().nullish(),
  })
  .passthrough();

export function createStorySceneStorylineExtractor(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
}): StorySceneStorylineExtractor {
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
        kindId: 'quest',
      });
      const directory = projectStoryCodexDirectory(existing, 'state');
      const rawText = await completeStoryCodexExtractionText({
        adapter,
        providerId: provider.id,
        model: chatModel.provider_model_id,
        settings: providerSettings,
        messages: buildStorySceneStorylineExtractionMessages({ request, directory }),
      });

      return {
        storylineUpdates: parseStorySceneStorylineExtraction(rawText, directory),
        rawText,
      };
    },
  };
}

export function buildStorySceneStorylineExtractionMessages(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
}): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории и извлекаешь сюжетные линии из завершенной сцены.',
        'Сюжетная линия — это развивающийся через несколько сцен конфликт, тайна, арка или цепочка последствий.',
        'Качество важнее экономии токенов. Не выдумывай линии, которых нет в логике сцены.',
        'Пиши только по-русски. Верни строго JSON без markdown, пояснений до или после JSON.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStorySceneStorylineExtractionPrompt(input),
    },
  ];
}

export function buildStorySceneStorylineExtractionPrompt(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
}): string {
  const instructions = input.request.instructions?.trim();

  return [
    'Извлеки из завершенной сцены новые сюжетные линии и обновления существующих линий.',
    'Не возвращай персонажей, локации, группы или факты канона как линии истории.',
    'Если линия уже существует и сцена ее развивает, используй relation "evolution" (состояние изменилось) или "refinement" (добавились детали) и заполни existingRefSlug или existingName.',
    'Если линия полностью покрыта существующей записью, используй relation "duplicate".',
    'Если линия противоречит существующей линии или ты не уверен, используй relation "conflict".',
    'Для совершенно новых линий используй relation "new" и оставь existingRefSlug и existingName пустыми (null).',
    'Допустимые значения relation: new, refinement, evolution, duplicate, conflict.',
    'beats и resolution_options пиши как компактные списки через "; ".',
    'Если новых линий и обновлений нет, верни {"storylines":[]}.',
    'Формат ответа строго JSON:',
    '{"storylines":[{"name":"название линии","label":"то же, что name","summary":"1 фраза о сути линии","dramatic_question":"какой вопрос линия проверяет","engine":"конфликт; желание; тайна","stakes":"что можно потерять или обрести","entry_point":"с чего линия входит в историю","beats":"старт; осложнение; перелом","resolution_options":"мирное закрытие; разрыв","related_entities":"имена связанных сущностей","state":"активна","relation":"new","existingRefSlug":null,"existingName":null}]}',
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
    'Существующие сюжетные линии:',
    formatStoryCodexDirectoryForPrompt(input.directory, 'состояние'),
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function parseStorySceneStorylineExtraction(
  rawText: string,
  directory: readonly StorySceneCodexDirectoryEntry[],
): StoryCompletionStorylineUpdate[] {
  const rawStorylines = pickExtractionArray(parseStoryCodexExtractionJson(rawText), [
    'storylines',
    'storylineUpdates',
    'candidates',
  ]);
  const result: StoryCompletionStorylineUpdate[] = [];

  for (const rawStoryline of rawStorylines) {
    const parsed = storylineExtractionSchema.safeParse(rawStoryline);

    if (!parsed.success) {
      continue;
    }

    result.push(buildStorylineCandidate(parsed.data, directory));
  }

  return result;
}

function buildStorylineCandidate(
  data: z.output<typeof storylineExtractionSchema>,
  directory: readonly StorySceneCodexDirectoryEntry[],
): StoryCompletionStorylineUpdate {
  const matched = matchStoryCodexDirectoryEntry({
    directory,
    refSlugHint: data.existingRefSlug ?? null,
    nameHint: data.existingName ?? null,
    candidateName: data.name,
  });
  const { relation, action } = resolveCodexCandidateClassification({
    modelRelation: data.relation,
    matched: matched !== null,
    kind: 'storyline',
  });

  return storyCompletionStorylineUpdateSchema.parse({
    id: createId(),
    relation,
    action,
    existingEntity:
      matched === null
        ? null
        : {
            id: matched.id,
            refSlug: matched.refSlug,
            label: matched.label.trim() || matched.name.trim() || 'Сюжетная линия',
            name: matched.name,
            state: matched.detail,
          },
    result: {
      name: data.name,
      label: (data.label ?? '').trim() || data.name,
      summary: data.summary ?? '',
      dramatic_question: data.dramatic_question ?? '',
      engine: data.engine ?? '',
      stakes: data.stakes ?? '',
      entry_point: data.entry_point ?? '',
      beats: data.beats ?? '',
      resolution_options: data.resolution_options ?? '',
      related_entities: data.related_entities ?? '',
      state: data.state ?? 'активна',
    },
    decision: 'approved',
  });
}

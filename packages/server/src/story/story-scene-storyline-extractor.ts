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
  type StoryCompletionStorylineResult,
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
 * Scene-completion storyline extractor. Reads the played scene plus the existing project `quest`
 * directory and proposes new storylines and updates to existing ones as
 * `StoryCompletionStorylineUpdate` candidates. The model writes the prose; relation/action defaults
 * and existing-entity matching are deterministic.
 */

export type StorySceneStorylineExtractorResult = {
  readonly storylineUpdates: readonly StoryCompletionStorylineUpdate[];
  readonly rawText?: string;
};

export type StorySceneStorylineRegenerateInput = StorySceneCodexExtractorInput & {
  readonly candidate: StoryCompletionStorylineUpdate;
};

export type StorySceneStorylineRegenerateResult = {
  readonly result: StoryCompletionStorylineResult;
  readonly relation: StoryCompletionStorylineUpdate['relation'];
  readonly action: StoryCompletionStorylineUpdate['action'];
  readonly rawText?: string;
};

export type StorySceneStorylineExtractor = {
  readonly extract: (
    input: StorySceneCodexExtractorInput,
  ) => Promise<StorySceneStorylineExtractorResult>;
  readonly regenerate: (
    input: StorySceneStorylineRegenerateInput,
  ) => Promise<StorySceneStorylineRegenerateResult>;
};

const storylineExtractionSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    label: z.string().trim().max(200).nullish(),
    summary: z.string().trim().max(5000).nullish(),
    dramatic_question: z.string().trim().max(2000).nullish(),
    engine: z.string().trim().max(2000).nullish(),
    stakes: z.string().trim().max(2000).nullish(),
    entry_point: z.string().trim().max(2000).nullish(),
    beats: z.string().trim().max(5000).nullish(),
    resolution_options: z.string().trim().max(5000).nullish(),
    related_entities: z.string().trim().max(2000).nullish(),
    state: z.string().trim().max(200).nullish(),
    relation: z.string().trim().nullish(),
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
        messages: buildStorySceneStorylineRegenerateMessages(request),
      });

      return {
        ...parseStorySceneStorylineRegeneration(rawText, request.candidate),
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

export function buildStorySceneStorylineRegenerateMessages(
  input: StorySceneStorylineRegenerateInput,
): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории и переписываешь одну сюжетную линию по сцене.',
        'Сохраняй суть линии; меняется только формулировка и поля. Не превращай линию в персонажа, локацию или факт канона.',
        'Качество важнее экономии токенов. Пиши только по-русски. Верни строго JSON без markdown.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStorySceneStorylineRegeneratePrompt(input),
    },
  ];
}

export function buildStorySceneStorylineRegeneratePrompt(
  input: StorySceneStorylineRegenerateInput,
): string {
  const instructions = input.instructions?.trim();
  const existing = input.candidate.existingEntity;

  return [
    'Перегенерируй одну сюжетную линию на основе сцены и текущего черновика линии.',
    'relation выбирай из: new, refinement, evolution, duplicate, conflict.',
    'beats и resolution_options пиши как компактные списки через "; ".',
    'Формат ответа строго JSON:',
    '{"storyline":{"name":"...","label":"...","summary":"...","dramatic_question":"...","engine":"...","stakes":"...","entry_point":"...","beats":"...","resolution_options":"...","related_entities":"...","state":"...","relation":"..."}}',
    instructions === undefined || instructions.length === 0
      ? null
      : `Дополнительная инструкция пользователя: ${instructions}`,
    '',
    `Текущий черновик линии: ${JSON.stringify(input.candidate.result)}`,
    existing === null
      ? null
      : `Существующая линия: ${existing.name.trim() || existing.label} — состояние: ${existing.state}`,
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

export function parseStorySceneStorylineRegeneration(
  rawText: string,
  candidate: StoryCompletionStorylineUpdate,
): {
  readonly result: StoryCompletionStorylineResult;
  readonly relation: StoryCompletionStorylineUpdate['relation'];
  readonly action: StoryCompletionStorylineUpdate['action'];
} {
  const record = pickExtractionRecord(safeParseStoryCodexExtractionJson(rawText), [
    'storyline',
    'storylineUpdate',
    'result',
  ]);
  const parsed = storylineExtractionSchema.partial({ name: true }).safeParse(record ?? {});
  const data = parsed.success ? parsed.data : {};
  const name = (data.name ?? '').trim() || candidate.result.name;
  const { relation, action } = resolveCodexCandidateClassification({
    modelRelation: data.relation ?? candidate.relation,
    matched: candidate.existingEntity !== null,
    kind: 'storyline',
  });

  return {
    relation,
    action,
    result: {
      name,
      label: (data.label ?? '').trim() || name,
      summary: data.summary ?? candidate.result.summary,
      dramatic_question: data.dramatic_question ?? candidate.result.dramatic_question,
      engine: data.engine ?? candidate.result.engine,
      stakes: data.stakes ?? candidate.result.stakes,
      entry_point: data.entry_point ?? candidate.result.entry_point,
      beats: data.beats ?? candidate.result.beats,
      resolution_options: data.resolution_options ?? candidate.result.resolution_options,
      related_entities: data.related_entities ?? candidate.result.related_entities,
      state: data.state ?? candidate.result.state,
    },
  };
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
    modelRelation: data.relation ?? undefined,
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

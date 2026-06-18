import { z } from 'zod';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderChatMessage } from '@main/providers/types';
import {
  storyCompletionBeliefChangeSchema,
  type StoryCompletionBeliefChange,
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
 * Scene-completion L2 consolidation extractor (Ф5.2). Reads the played scene plus the character
 * directory and proposes durable beliefs/sentiments a holder now holds ABOUT a target, as
 * `StoryCompletionBeliefChange` candidates. Holder/target resolve deterministically; the model
 * writes the belief prose. Review-gated, distinct from the per-turn 9b proposals.
 */

export type StorySceneBeliefExtractorResult = {
  readonly beliefChanges: readonly StoryCompletionBeliefChange[];
  readonly rawText?: string;
};

export type StorySceneBeliefExtractor = {
  readonly extract: (
    input: StorySceneCodexExtractorInput,
  ) => Promise<StorySceneBeliefExtractorResult>;
};

const beliefExtractionItemSchema = z
  .object({
    holder: z.string().trim().min(1).max(200),
    target: z.string().trim().min(1).max(200),
    kind: z.string().trim().optional(),
    stateKey: z.string().trim().max(120).optional(),
    summary: z.string().trim().min(1).max(5000),
    confidence: z.coerce.number().min(0).max(1).optional(),
    note: z.string().trim().max(2000).optional(),
    relation: z.string().trim().optional(),
  })
  .passthrough();

export function createStorySceneBeliefExtractor(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
}): StorySceneBeliefExtractor {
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
      const rawText = await completeStoryCodexExtractionText({
        adapter,
        providerId: provider.id,
        model: chatModel.provider_model_id,
        settings: providerSettings,
        messages: buildStorySceneBeliefExtractionMessages({ request, directory }),
      });

      return {
        beliefChanges: parseStorySceneBeliefExtraction(rawText, directory),
        rawText,
      };
    },
  };
}

export function buildStorySceneBeliefExtractionMessages(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
}): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории и извлекаешь долговременные мнения и чувства персонажей друг о друге из завершённой сцены.',
        'Мнение (belief) — устойчивое суждение носителя о цели. Чувство (sentiment) — устойчивое эмоциональное отношение носителя к цели.',
        'Используй ТОЛЬКО персонажей из справочника. Не выдумывай. Бери только то, что закрепилось за сцену, не мимолётные реакции.',
        'confidence — 0..1. Качество важнее экономии токенов. Только по-русски. Строго JSON без markdown.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStorySceneBeliefExtractionPrompt(input),
    },
  ];
}

export function buildStorySceneBeliefExtractionPrompt(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
}): string {
  const instructions = input.request.instructions?.trim();

  return [
    'Извлеки из завершённой сцены новые и изменившиеся долговременные мнения/чувства персонажей о других.',
    'holder — носитель мнения, target — о ком мнение (имена или refSlug строго из справочника).',
    'kind: belief (суждение) или sentiment (чувство). stateKey — короткий ключ темы (например about-player, доверие).',
    'summary — формулировка мнения/чувства одной-двумя фразами. confidence — 0..1.',
    'Если новых устойчивых мнений нет, верни {"beliefs":[]}.',
    'Формат строго JSON:',
    '{"beliefs":[{"holder":"имя или refSlug","target":"имя или refSlug","kind":"belief","stateKey":"about-player","summary":"...","confidence":0.7,"note":"контекст"}]}',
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
    'Персонажи (используй только их):',
    formatStoryBeliefDirectory(input.directory),
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function parseStorySceneBeliefExtraction(
  rawText: string,
  directory: readonly StorySceneCodexDirectoryEntry[],
): StoryCompletionBeliefChange[] {
  const rawItems = pickExtractionArray(parseStoryCodexExtractionJson(rawText), [
    'beliefs',
    'beliefChanges',
    'candidates',
  ]);
  const result: StoryCompletionBeliefChange[] = [];

  for (const rawItem of rawItems) {
    const parsed = beliefExtractionItemSchema.safeParse(rawItem);

    if (!parsed.success) {
      continue;
    }

    const change = buildBeliefChangeCandidate(parsed.data, directory);

    if (change !== null) {
      result.push(change);
    }
  }

  return result;
}

function buildBeliefChangeCandidate(
  data: z.output<typeof beliefExtractionItemSchema>,
  directory: readonly StorySceneCodexDirectoryEntry[],
): StoryCompletionBeliefChange | null {
  const holder = matchStoryCodexDirectoryEntry({
    directory,
    refSlugHint: data.holder,
    nameHint: data.holder,
    candidateName: data.holder,
  });
  const target = matchStoryCodexDirectoryEntry({
    directory,
    refSlugHint: data.target,
    nameHint: data.target,
    candidateName: data.target,
  });

  if (holder === null || target === null) {
    return null;
  }

  const kind = data.kind?.trim().toLocaleLowerCase('en') === 'sentiment' ? 'sentiment' : 'belief';
  const lowered = data.relation?.trim().toLocaleLowerCase('en');
  const action = lowered === 'duplicate' || lowered === 'conflict' ? 'skip' : 'create';

  return storyCompletionBeliefChangeSchema.parse({
    id: createId(),
    action,
    result: {
      holderEntityId: holder.id,
      holderLabel: holder.name.trim() || holder.label,
      targetEntityId: target.id,
      targetLabel: target.name.trim() || target.label,
      kind,
      stateKey: normalizeBeliefStateKey(data.stateKey, target),
      summary: data.summary,
      confidence: data.confidence ?? 0.6,
      note: data.note ?? '',
    },
    decision: 'approved',
  });
}

function normalizeBeliefStateKey(
  value: string | undefined,
  target: StorySceneCodexDirectoryEntry,
): string {
  const trimmed = (value ?? '').trim();

  if (trimmed.length > 0) {
    return trimmed.slice(0, 120);
  }

  const base = (target.refSlug ?? (target.name.trim() || target.label))
    .toLocaleLowerCase('en')
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '');

  return `about-${base.length === 0 ? 'target' : base}`.slice(0, 120);
}

function formatStoryBeliefDirectory(directory: readonly StorySceneCodexDirectoryEntry[]): string {
  if (directory.length === 0) {
    return 'нет';
  }

  return directory
    .map((entry) => {
      const ref = entry.refSlug ?? 'без refSlug';
      const name = entry.name.trim() || entry.label.trim();

      return `- ${name} (${ref})`;
    })
    .join('\n');
}

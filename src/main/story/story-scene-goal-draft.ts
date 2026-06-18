import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import { loadStorySceneContext, resolveStoryResponsePlan } from './story-runtime-setup';

/**
 * Авточерновик начальных целей на сцену (Ф4.3-UI 3/3): дешёвый одношаговый LLM-проход на этапе
 * подготовки сцены. По стартовой ситуации + краткому описанию каждого персонажа модель предлагает
 * по 1–3 КОРОТКИХ сценовых цели на холдера; пользователь правит их в редакторе перед стартом.
 *
 * Контекст подготовки (location/openingSituation/characters) приходит из рендерера (там он уже
 * загружен в живом черновике, ещё не сохранён), поэтому main НЕ требует подтверждённой сцены —
 * только резолвит модель проекта. Парсинг прощающий (как у прочих экстрактов): мусор отбрасывается.
 */

export const MAX_STORY_GOAL_DRAFT_CHARACTERS = 12;
export const MAX_STORY_GOAL_DRAFT_GOALS_PER_CHARACTER = 3;

export type StorySceneGoalDraftCharacter = {
  readonly entityId: string;
  readonly label: string;
  readonly summary: string;
};

export type StorySceneGoalDraftInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly location: string;
  readonly openingSituation: string;
  readonly characters: readonly StorySceneGoalDraftCharacter[];
};

export type StorySceneGoalDraftResult = {
  readonly goalsByEntityId: Readonly<Record<string, string[]>>;
  readonly rawText?: string;
};

export type StorySceneGoalDraftGenerator = {
  readonly draft: (input: StorySceneGoalDraftInput) => Promise<StorySceneGoalDraftResult>;
};

export function createStorySceneGoalDraftGenerator(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
}): StorySceneGoalDraftGenerator {
  return {
    async draft(request) {
      const characters = request.characters.slice(0, MAX_STORY_GOAL_DRAFT_CHARACTERS);

      if (characters.length === 0) {
        return { goalsByEntityId: {} };
      }

      const { project, session } = await loadStorySceneContext(input.repositories, {
        projectId: request.projectId,
        sessionId: request.sessionId,
      });
      const responsePlan = await resolveStoryResponsePlan(input.repositories, project, session);
      const { provider, chatModel } = responsePlan.modelSelection;
      const adapter = input.adapterRegistry.get(provider.kind);
      const providerSettings = decodeJson<JsonValue>(provider.settings_json);
      const rawText = await collectProviderText({
        adapter,
        providerId: provider.id,
        model: chatModel.provider_model_id,
        settings: providerSettings,
        messages: buildStorySceneGoalDraftMessages({ ...request, characters }),
      });

      return {
        goalsByEntityId: parseStorySceneGoalDraft(rawText, characters.map((entry) => entry.entityId)),
        rawText,
      };
    },
  };
}

export function buildStorySceneGoalDraftMessages(
  input: StorySceneGoalDraftInput,
): readonly ProviderChatMessage[] {
  const systemContent = [
    'Ты помогаешь подготовить сцену интерактивной истории.',
    'Предложи начальные цели НА ЭТУ СЦЕНУ для каждого указанного персонажа — чего он хочет добиться именно сейчас, в этой сцене.',
    'Цели должны быть КОРОТКИМИ, конкретными и сценовыми (по 1–3 на персонажа), а не общими чертами характера или вечными мотивами.',
    'Опирайся на стартовую ситуацию и природу каждого персонажа. Не выдумывай факты, которых нет в данных.',
    'Пиши только по-русски, без markdown и пояснений.',
    'entityId бери ИЗ СПИСКА персонажей ниже, не придумывай.',
    'Верни строго JSON: {"goals":[{"entityId":"...","goals":["цель 1","цель 2"]}]}.',
  ].join('\n');

  const userContent = [
    input.location.trim().length > 0 ? `Место: ${input.location.trim()}` : null,
    input.openingSituation.trim().length > 0
      ? `Стартовая ситуация: ${input.openingSituation.trim()}`
      : 'Стартовая ситуация не указана.',
    '',
    'Персонажи (entityId — имя — описание):',
    input.characters
      .map((character) => {
        const summary = character.summary.trim();

        return `- ${character.entityId} — ${character.label}${summary.length > 0 ? ` — ${summary}` : ''}`;
      })
      .join('\n'),
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userContent },
  ];
}

const goalDraftEntrySchema = z.object({
  entityId: z.string().trim().min(1).max(80),
  goals: z.array(z.unknown()).default([]),
});

const goalDraftEnvelopeSchema = z.object({
  goals: z.array(goalDraftEntrySchema).default([]),
});

/**
 * Прощающий разбор ответа модели в `Record<entityId, string[]>`. Оставляем только известных
 * холдеров, обрезаем/тримим/дедупим тексты, ограничиваем число целей на персонажа. Любой сбой
 * парсинга → пустой результат (кнопка просто ничего не подставит, без падения).
 */
export function parseStorySceneGoalDraft(
  rawText: string,
  knownEntityIds: readonly string[],
): Record<string, string[]> {
  const allowed = new Set(knownEntityIds);
  const result: Record<string, string[]> = {};

  let parsed: z.output<typeof goalDraftEnvelopeSchema>;

  try {
    parsed = goalDraftEnvelopeSchema.parse(parseJsonObjectFromProviderText(rawText));
  } catch {
    return result;
  }

  for (const entry of parsed.goals) {
    if (!allowed.has(entry.entityId) || result[entry.entityId] !== undefined) {
      continue;
    }

    const goals = coerceGoalTexts(entry.goals);

    if (goals.length > 0) {
      result[entry.entityId] = goals;
    }
  }

  return result;
}

function coerceGoalTexts(value: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const goals: string[] = [];

  for (const raw of value) {
    if (typeof raw !== 'string') {
      continue;
    }

    const text = raw.trim().slice(0, 240);
    const key = text.toLowerCase();

    if (text.length === 0 || seen.has(key)) {
      continue;
    }

    seen.add(key);
    goals.push(text);

    if (goals.length >= MAX_STORY_GOAL_DRAFT_GOALS_PER_CHARACTER) {
      break;
    }
  }

  return goals;
}

async function collectProviderText(input: {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly messages: readonly ProviderChatMessage[];
  readonly settings: JsonValue;
}): Promise<string> {
  const completion = await input.adapter.completeChat({
    providerId: input.providerId,
    model: input.model,
    messages: input.messages,
    settings: input.settings,
    signal: new AbortController().signal,
  });

  return completion.content;
}

function parseJsonObjectFromProviderText(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/iu)?.[1]?.trim();
  const firstBraceIndex = trimmed.indexOf('{');
  const lastBraceIndex = trimmed.lastIndexOf('}');
  const braced =
    firstBraceIndex >= 0 && lastBraceIndex > firstBraceIndex
      ? trimmed.slice(firstBraceIndex, lastBraceIndex + 1)
      : undefined;
  const candidates = [fenced, trimmed, braced].filter(
    (candidate): candidate is string => candidate !== undefined && candidate.length > 0,
  );

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Try the next extraction strategy.
    }
  }

  throw new RangeError('Модель не вернула корректный JSON с целями персонажей.');
}

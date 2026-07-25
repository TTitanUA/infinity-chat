import { z } from 'zod';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderChatMessage } from '@main/providers/types';
import {
  storyCompletionCanonEventSchema,
  type StoryCompletionCanonEvent,
} from '@shared/story-completion';
import { reachWorldKnown, type StoryReach } from '@shared/story-knowledge-reach';
import {
  completeStoryCodexExtractionText,
  formatStoryCodexDirectoryForPrompt,
  formatStorySceneExtractionContext,
  matchStoryCodexDirectoryEntry,
  parseStoryCodexExtractionJson,
  pickExtractionArray,
  projectStoryCodexDirectory,
  type StorySceneCodexDirectoryEntry,
  type StorySceneCodexExtractorInput,
} from './story-scene-codex-extraction';
import { reachFromStorySceneWitnesses } from './story-scene-completion';
import { loadStorySceneContext, resolveStoryResponsePlan } from './story-runtime-setup';

/**
 * Fix 9 (00plans/story-fixes-plan.md): scene-completion canon EVENT extractor. «События канона» —
 * дискретные пункты таймлайна сыгранной сцены (что произошло, в хронологическом порядке), в отличие
 * от `story-scene-canon-extractor.ts`, который извлекает устойчивые ФАКТЫ о мире. До этого файла
 * продюсера кандидатов-событий не было вовсе: вкладка «События канона» в ревью завершения всегда
 * показывала 0/0, потому что `buildStorySceneCompletionReview` (story-scene-completion.ts) только
 * маппит УЖЕ существующие `story_events` сессии, а во время игры их никто не писал. Путь ПРИМЕНЕНИЯ
 * новых событий уже существовал (`applyCanonEventStep` в story-scenes-service.ts, создаёт событие
 * независимо от sourceEventId) — этот файл закрывает единственный пробел: продюсер кандидатов.
 */

export type StorySceneCanonEventExtractorResult = {
  readonly canonEvents: readonly StoryCompletionCanonEvent[];
  // Ф1 (00plans/story-stress-gripes-plan.md): сколько валидных событий сверх адаптивного капа
  // (resolveStoryCanonEventMax) были срезаны — видимость потерь вместо молчаливого slice.
  readonly droppedCount: number;
  readonly rawText?: string;
};

export type StorySceneCanonEventExtractor = {
  readonly extract: (
    input: StorySceneCodexExtractorInput,
  ) => Promise<StorySceneCanonEventExtractorResult>;
};

const canonEventExtractionEntitySchema = z
  .object({
    entity: z.string().trim().nullish(),
    role: z.string().trim().nullish(),
  })
  .passthrough();

const canonEventExtractionSchema = z
  .object({
    summary: z.string().trim().min(1).max(2000),
    storyTime: z.string().trim().max(500).nullish(),
    entities: z.array(canonEventExtractionEntitySchema).optional(),
  })
  .passthrough();

export function createStorySceneCanonEventExtractor(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
}): StorySceneCanonEventExtractor {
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
      // В отличие от canon-facts (только `rule`), участником события может быть персонаж, локация,
      // группа и т.д. — берём ВЕСЬ справочник сущностей проекта, без фильтра по kindId.
      const existing = await input.repositories.storyCodex.listEntities({
        projectId: request.projectId,
      });
      // detailAttributeKey='description': projectStoryCodexDirectory кладёт в `detail` значение
      // attributes.<key>. У сущностей описание лежит в attributes.description — так строки справочника
      // в промпте несут «кто это», а не только имя (пустой detail безвреден для видов без description).
      const directory = projectStoryCodexDirectory(existing, 'description');
      const rawText = await completeStoryCodexExtractionText({
        adapter,
        providerId: provider.id,
        model: chatModel.provider_model_id,
        settings: providerSettings,
        messages: buildStorySceneCanonEventExtractionMessages({ request, directory }),
      });
      // Ф1: промпт (buildStorySceneCanonEventExtractionPrompt) и парсер-срез двигаются синхронно —
      // оба читают кап из одного и того же request.turnCount через resolveStoryCanonEventMax.
      const max = resolveStoryCanonEventMax(request.turnCount);
      // 0049: reach нового события выводим детерминированно из состава сцены (свидетели), а не
      // спрашиваем у слабой локальной модели — она бы «кто об этом знает» не удержала.
      const { events, droppedCount } = parseStorySceneCanonEventExtraction(
        rawText,
        directory,
        max,
        reachFromStorySceneWitnesses(request.storySettings),
      );

      return {
        canonEvents: events,
        droppedCount,
        rawText,
      };
    },
  };
}

export function buildStorySceneCanonEventExtractionMessages(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
}): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории и извлекаешь события канона (таймлайн) из завершенной сцены.',
        'Событие канона — атомарный пункт хронологии: что объективно произошло в сцене, кратко и по фактам.',
        'Качество важнее экономии токенов. Не выдумывай события, которых нет в данных сцены.',
        'Пиши только по-русски. Верни строго JSON без markdown, пояснений до или после JSON.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStorySceneCanonEventExtractionPrompt(input),
    },
  ];
}

export function buildStorySceneCanonEventExtractionPrompt(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
}): string {
  const instructions = input.request.instructions?.trim();
  // Ф1 (00plans/story-stress-gripes-plan.md): промпт-лимит двигается синхронно с код-капом
  // (parseStorySceneCanonEventExtraction) — оба читают кап из одного resolveStoryCanonEventMax.
  const max = resolveStoryCanonEventMax(input.request.turnCount);

  return [
    'Извлеки из завершенной сцены дискретные события канона — хронологию того, что произошло.',
    'Каждое событие — объективный факт в прошедшем времени, 1-2 фразы, без домыслов и оценок персонажей.',
    'Порядок событий в ответе должен соответствовать хронологии сцены.',
    'Не возвращай персонажей, факты канона, связи или сюжетные линии: для них есть отдельные слои — верни только события таймлайна.',
    // Fix 9 качество (00plans/story-canon-refinement-plan.md): разграничение слоёв — событие разовое,
    // не путать с устойчивым фактом мира или намерением/планом персонажа (для них отдельные слои).
    'Событие — это то, что ПРОИЗОШЛО РАЗОВО (действие/происшествие). НЕ устойчивый факт о мире и НЕ намерение/план персонажа — для них отдельные слои.',
    'Для каждого события укажи storyTime — время суток или фазу сцены (например, "рассвет", "поздний вечер"), если её можно определить из сцены; иначе оставь поле пустым. Не обязательно давать каждому событию уникальную метку.',
    'Для каждого события укажи entities — список участников: имя персонажа/локации СТРОГО из справочника ниже и короткую роль в событии (например, "инициатор", "свидетель", "место").',
    // Fix 9 качество: кап ужесточён с 12 (летопись) до 6 (только ключевые вехи) — см. STORY_CANON_EVENT_MAX.
    // Ф1: N растёт адаптивно с длиной сцены (resolveStoryCanonEventMax), а не захардкожен.
    `Верни только КЛЮЧЕВЫЕ вехи сцены — значимые повороты, решения, раскрытия, изменения ситуации. НЕ более ${max}. НЕ включай мелкие или атмосферные действия (вошёл, поблагодарил, посмотрел в окно, кивнул) — только то, что двигает историю.`,
    'Если сцена не содержит различимых событий (например, чисто описательная зарисовка без действий), верни {"events":[]}.',
    'Формат ответа строго JSON:',
    '{"events":[{"summary":"что произошло","storyTime":"внутримировая метка времени или пусто","entities":[{"entity":"имя или refSlug из справочника","role":"роль в событии"}]}]}',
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
    'Справочник сущностей (персонажи, локации, группы и т.д.):',
    formatStoryCodexDirectoryForPrompt(input.directory, 'сущность'),
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

// Fix 9 качество: кап ключевых вех канона на сцену — страховка в коде поверх промпт-инструкции
// (слабая локальная модель промпт-лимиты игнорирует не всегда надёжно). Ф1 (00plans/story-stress-
// gripes-plan.md): этот кап калиброван на короткие сцены (3-5 ходов) и остаётся нижней границей/
// дефолтом адаптивной формулы resolveStoryCanonEventMax — на 30-ходовом прогоне вехи сверх капа
// терялись молча (G-E), потому что кап не рос вместе со сценой.
export const STORY_CANON_EVENT_MAX = 6;

// Верхняя граница адаптивного капа — даже у очень длинной сцены не раздуваем ревью/факт-экстракцию
// (см. Ф4 в плане) сверх разумного числа вех.
const STORY_CANON_EVENT_MAX_CEILING = 12;

// Ф1: кап растёт с длиной сцены — ceil(turnCount/4), зажатый в [STORY_CANON_EVENT_MAX,
// STORY_CANON_EVENT_MAX_CEILING]. Невалидный/отсутствующий turnCount (старые сцены без Ф1 turn-
// taking, либо сцена ещё не игралась) → дефолт STORY_CANON_EVENT_MAX.
export function resolveStoryCanonEventMax(turnCount: number | undefined): number {
  if (
    typeof turnCount !== 'number' ||
    !Number.isFinite(turnCount) ||
    turnCount < 0
  ) {
    return STORY_CANON_EVENT_MAX;
  }

  return Math.min(
    STORY_CANON_EVENT_MAX_CEILING,
    Math.max(STORY_CANON_EVENT_MAX, Math.ceil(turnCount / 4)),
  );
}

export function parseStorySceneCanonEventExtraction(
  rawText: string,
  directory: readonly StorySceneCodexDirectoryEntry[],
  max: number = STORY_CANON_EVENT_MAX,
  // 0049: охват знания события — кто узнает, что это произошло. Дефолт мирознаемый ради обратной
  // совместимости существующих вызовов/тестов; боевой путь всегда передаёт свидетелей сцены.
  reach: StoryReach = reachWorldKnown(),
): { readonly events: StoryCompletionCanonEvent[]; readonly droppedCount: number } {
  const rawEvents = pickExtractionArray(parseStoryCodexExtractionJson(rawText), [
    'events',
    'canonEvents',
    'candidates',
  ]);
  const result: StoryCompletionCanonEvent[] = [];

  for (const rawEvent of rawEvents) {
    const parsed = canonEventExtractionSchema.safeParse(rawEvent);

    if (!parsed.success) {
      continue;
    }

    result.push(buildCanonEventCandidate(parsed.data, directory, reach));
  }

  // Ф1: видимость потерь — раньше slice(0, MAX) молча резал ХВОСТ ответа (промпт просит хронологию,
  // значит терялись самые ПОЗДНИЕ вехи сцены) без единого следа для ревьюера.
  const droppedCount = Math.max(0, result.length - max);

  return { events: result.slice(0, max), droppedCount };
}

function buildCanonEventCandidate(
  data: z.output<typeof canonEventExtractionSchema>,
  directory: readonly StorySceneCodexDirectoryEntry[],
  reach: StoryReach,
): StoryCompletionCanonEvent {
  const entityLinks = dedupeEntityLinksById(
    (data.entities ?? []).flatMap((entry) => {
      const matched = matchStoryCodexDirectoryEntry({
        directory,
        refSlugHint: entry.entity,
        nameHint: entry.entity,
        candidateName: entry.entity ?? '',
      });

      if (matched === null) {
        return [];
      }

      const role =
        entry.role !== undefined && entry.role !== null && entry.role.length > 0
          ? entry.role
          : 'участник';

      return [{ entityId: matched.id, role }];
    }),
  );
  const storyTime = data.storyTime ?? '';

  return storyCompletionCanonEventSchema.parse({
    id: createId(),
    // Новое событие: нет sourceEventId — это НЕ уже существующий story_event сессии.
    summary: data.summary,
    storyTime: storyTime.length > 0 ? storyTime : null,
    sceneKey: null,
    entityLinks,
    reachJson: { all: reach.all, holders: [...reach.holders] },
    decision: 'approved',
  });
}

function dedupeEntityLinksById(
  links: readonly { readonly entityId: string; readonly role: string }[],
): { readonly entityId: string; readonly role: string }[] {
  const seen = new Set<string>();
  const result: { readonly entityId: string; readonly role: string }[] = [];

  for (const link of links) {
    if (seen.has(link.entityId)) {
      continue;
    }

    seen.add(link.entityId);
    result.push(link);
  }

  return result;
}

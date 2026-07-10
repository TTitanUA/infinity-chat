import { z } from 'zod';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue, StoryRelationRow } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderChatMessage } from '@main/providers/types';
import {
  storyCompletionRelationChangeSchema,
  type StoryCompletionRelationChange,
} from '@shared/story-completion';
import { reachSharedWith, reachWorldKnown, type StoryReach } from '@shared/story-knowledge-reach';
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
import { isStoryThemeEntityKindId } from './story-runtime-context';

/**
 * Scene-completion relation extractor (Ф5.2). Reads the played scene plus the existing entity and
 * relation directories, and proposes new / refined objective-layer relations as
 * `StoryCompletionRelationChange` candidates. Source/target are resolved to entity ids
 * deterministically (refSlug or name); existing relations are matched by the resolved
 * source→target→type triple. The model writes only the type/note prose.
 *
 * Ф1 (00plans/story-h-gripes-plan.md, H-A): reach ТЕПЕРЬ извлекается — зеркало
 * story-scene-attribute-extractor.ts (visibility public/private в item-схеме + промпт + санитайзер).
 * Дефолт-на-неизвестное осознанно PUBLIC (`reachWorldKnown`): обычная связь мирознаема, иначе голодает
 * канал гарантированных relation-фактов (`story-relation-candidates.ts`, `reach.all`-only) — вернётся
 * баг «зовёт тётю мамой». `private` маппится в `reachSharedWith(source + свидетели сцены)` — свидетели
 * читаются из `request.storySettings.sceneSetup` (participants + playerRoleEntityId), уже доступного
 * этому экстрактору без правок сервисного слоя.
 */

export type StorySceneRelationExtractorResult = {
  readonly relationChanges: readonly StoryCompletionRelationChange[];
  readonly rawText?: string;
};

export type StorySceneRelationRegenerateInput = StorySceneCodexExtractorInput & {
  readonly candidate: StoryCompletionRelationChange;
};

export type StorySceneRelationRegenerateResult = {
  readonly result: StoryCompletionRelationChange['result'];
  readonly relation: StoryCompletionRelationChange['relation'];
  readonly action: StoryCompletionRelationChange['action'];
  readonly rawText?: string;
};

export type StorySceneRelationExtractor = {
  readonly extract: (
    input: StorySceneCodexExtractorInput,
  ) => Promise<StorySceneRelationExtractorResult>;
  readonly regenerate: (
    input: StorySceneRelationRegenerateInput,
  ) => Promise<StorySceneRelationRegenerateResult>;
};

const relationExtractionItemSchema = z
  .object({
    source: z.string().trim().min(1).max(200),
    target: z.string().trim().min(1).max(200),
    relationType: z.string().trim().min(1).max(120),
    note: z.string().trim().max(2000).nullish(),
    relation: z.string().trim().nullish(),
    // Ф1 (H-A): готча локальной модели — пишет null в незаполненные поля (см. MEMORY
    // zod-optional-rejects-null-from-local-model) → .nullish(), НИКОГДА .optional().
    visibility: z.string().trim().nullish(),
  })
  .passthrough();

// Баг локальной модели (см. диагноз в шапке файла): вместо содержательного типа отношения модель
// иногда пишет в relationType служебное слово вида дельты (то же, что должно быть только в поле
// relation). Санитайзер ловит это по значению, а не доверяет промпт-запрету одному — модель мала и
// склонна к путанице полей.
const RELATION_DELTA_WORDS = new Set(['new', 'refinement', 'evolution', 'duplicate', 'conflict']);

function isRelationDeltaWord(value: string): boolean {
  return RELATION_DELTA_WORDS.has(value.trim().toLocaleLowerCase('en'));
}

export function createStorySceneRelationExtractor(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
}): StorySceneRelationExtractor {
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
      const [entities, relations] = await Promise.all([
        input.repositories.storyCodex.listEntities({ projectId: request.projectId }),
        input.repositories.storyCodex.listRelations({ projectId: request.projectId }),
      ]);
      // Лик Rule/Quest (см. [[story-codex-rule-quest-leak]]): тематические сущности кодекса —
      // утверждения о сюжете, не акторы; они не могут быть сторонами объективной связи. Убираем их
      // из справочника связей, иначе модель плодит «бред» вроде «Жанр истории → Лес».
      const directory = projectStoryCodexDirectory(
        entities.filter((entity) => !isStoryThemeEntityKindId(entity.kind_id)),
        'summary',
      );
      const rawText = await completeStoryCodexExtractionText({
        adapter,
        providerId: provider.id,
        model: chatModel.provider_model_id,
        settings: providerSettings,
        messages: buildStorySceneRelationExtractionMessages({ request, directory }),
      });

      return {
        relationChanges: parseStorySceneRelationExtraction(
          rawText,
          directory,
          relations,
          resolveStorySceneWitnessEntityIds(request),
        ),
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
        messages: buildStorySceneRelationRegenerateMessages(request),
      });

      return {
        ...parseStorySceneRelationRegeneration(rawText, request.candidate),
        rawText,
      };
    },
  };
}

export function buildStorySceneRelationExtractionMessages(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
}): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории и извлекаешь связи между сущностями из завершённой сцены.',
        'Связь — это объективное отношение между двумя сущностями (например: союзник, враг, родитель, владеет, служит).',
        'Используй ТОЛЬКО сущности из справочника ниже. Не выдумывай сущностей и связей, которых нет в сцене.',
        'visibility: public (обычная, мирознаемая связь) или private (тайна, знают только участники сцены). Большинство связей — public.',
        'Качество важнее экономии токенов. Пиши только по-русски. Верни строго JSON без markdown.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStorySceneRelationExtractionPrompt(input),
    },
  ];
}

export function buildStorySceneRelationExtractionPrompt(input: {
  readonly request: StorySceneCodexExtractorInput;
  readonly directory: readonly StorySceneCodexDirectoryEntry[];
}): string {
  const instructions = input.request.instructions?.trim();

  return [
    'Извлеки из завершённой сцены новые и изменившиеся объективные связи между сущностями.',
    'source = holder (от чьего лица связь), target — о ком. И то и другое — имена или refSlug строго из справочника. relationType — короткий тип связи.',
    'relationType — содержательный тип отношения (союзник, друг, наставник, враг…). НИКОГДА не пиши в relationType служебные слова new/refinement/evolution/duplicate/conflict — им место только в поле relation.',
    'note — короткая ОБЪЕКТИВНАЯ сводка связи: кто кому кто, суть и как она влияет на поведение. Это единственный текст связи, который попадёт в контекст сцены к персонажам, поэтому делай его самодостаточным и нейтральным (без чувств одной стороны).',
    'Если связь уже существует и сцена её уточняет/усиливает — relation "refinement" или "evolution".',
    'Если связь уже полностью отражена — relation "duplicate". Если противоречит или ты не уверен — relation "conflict".',
    'Для новых связей используй relation "new". Допустимые relation: new, refinement, evolution, duplicate, conflict.',
    'visibility: "private" — только если связь скрывается ХОТЯ БЫ от одной из вовлечённых в сцену сторон (секрет, тайный сговор, скрытое чувство). Обычные социальные связи (родство, дружба, служба) — всегда "public", иначе персонажи начнут забывать очевидное родство.',
    'Если новых или изменившихся связей нет, верни {"relations":[]}.',
    'Формат строго JSON:',
    '{"relations":[{"source":"имя или refSlug","target":"имя или refSlug","relationType":"союзник","note":"объективная суть связи: кто кому кто и как влияет на поведение","relation":"new","visibility":"public"}]}',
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
    'Справочник сущностей (используй только их):',
    formatStoryRelationEntityDirectory(input.directory),
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function parseStorySceneRelationExtraction(
  rawText: string,
  directory: readonly StorySceneCodexDirectoryEntry[],
  relations: readonly StoryRelationRow[],
  // Ф1 (H-A): свидетели сцены (participants + playerRoleEntityId) — holders приватной связи ПОМИМО
  // source. Опционален и дефолтится в [] ради обратной совместимости существующих вызовов/тестов
  // (создание связи всё ещё валидно без свидетелей — просто holders = только source).
  witnessEntityIds: readonly string[] = [],
): StoryCompletionRelationChange[] {
  const rawItems = pickExtractionArray(parseStoryCodexExtractionJson(rawText), [
    'relations',
    'relationChanges',
    'candidates',
  ]);
  const existingByPair = indexRelationsByPair(relations);
  // Fix 11 (00plans/story-fixes-plan.md): идентичность связи = НАПРАВЛЕННАЯ пара (source→target).
  // Двусторонность моделируется двумя отдельными связями (А→Б и Б→А), а тип-слово в идентичность НЕ
  // входит. Поэтому кандидаты дедупим по паре: модель нередко выдаёт несколько типов на одну пару
  // («союзник» + «наследница») — это ОДНА связь, выраженная дважды. Оставляем последний кандидат
  // (обычно уточнённый); эволюция типа по сценам копится в story_relation_history через apply-update.
  const byPair = new Map<string, StoryCompletionRelationChange>();

  for (const rawItem of rawItems) {
    const parsed = relationExtractionItemSchema.safeParse(rawItem);

    if (!parsed.success) {
      continue;
    }

    const change = buildRelationChangeCandidate(
      parsed.data,
      directory,
      existingByPair,
      witnessEntityIds,
    );

    if (change === null) {
      continue;
    }

    const key = `${change.result.sourceEntityId}|${change.result.targetEntityId}`;
    const priorChange = byPair.get(key);
    // Готча пар-дедупа (Fix 11 «последний побеждает»): контент (тип/note/relation) от последнего
    // кандидата — как раньше (обычно самый уточнённый). Но reach — НЕ контент, а безопасность:
    // private НЕ должен затираться повторным public-упоминанием той же пары на этом же проходе
    // (модель могла раз честно пометить секрет, а раз — забыть). Берём самый строгий reach из ДВУХ.
    if (priorChange === undefined) {
      byPair.set(key, change);
      continue;
    }

    const stricterReach = pickStricterReach(priorChange.result.reachJson, change.result.reachJson);

    byPair.set(key, {
      ...change,
      result: {
        ...change.result,
        // Клонируем holders в свежий мутабельный массив: StoryReach несёт `readonly string[]`, а
        // зод-схема результата — мутабельный `string[]` (structural mismatch иначе не даст собрать).
        reachJson: { all: stricterReach.all, holders: [...stricterReach.holders] },
      },
    });
  }

  return [...byPair.values()];
}

// Ф1 (H-A): «строже» = private побеждает public. Оба private → holders объединяются (никого не теряем).
function pickStricterReach(a: StoryReach, b: StoryReach): StoryReach {
  if (a.all && b.all) {
    return reachWorldKnown();
  }

  if (a.all) {
    return b;
  }

  if (b.all) {
    return a;
  }

  return reachSharedWith([...a.holders, ...b.holders]);
}

export function buildStorySceneRelationRegenerateMessages(
  input: StorySceneRelationRegenerateInput,
): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты служебный помощник интерактивной истории и переписываешь одну связь между сущностями по сцене.',
        'Стороны связи (source и target) уже зафиксированы — НЕ меняй их. Меняется только тип, сила, видимость и пояснение.',
        'Качество важнее экономии токенов. Пиши только по-русски. Верни строго JSON без markdown.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: buildStorySceneRelationRegeneratePrompt(input),
    },
  ];
}

export function buildStorySceneRelationRegeneratePrompt(
  input: StorySceneRelationRegenerateInput,
): string {
  const instructions = input.instructions?.trim();
  const { result } = input.candidate;

  return [
    'Перегенерируй одну объективную связь на основе сцены и текущего черновика.',
    `Стороны связи зафиксированы: source = ${result.sourceLabel}, target = ${result.targetLabel}. Не меняй их.`,
    'relationType — короткий тип связи.',
    'relationType — содержательный тип отношения (союзник, друг, наставник, враг…). НИКОГДА не пиши в relationType служебные слова new/refinement/evolution/duplicate/conflict — им место только в поле relation.',
    'note — короткая объективная сводка связи (кто кому кто, суть и как влияет на поведение): единственный текст связи, который уходит персонажам в контекст. Нейтрально и самодостаточно.',
    'relation выбирай из: new, refinement, evolution, duplicate, conflict.',
    'Формат строго JSON:',
    '{"change":{"relationType":"союзник","note":"объективная суть связи: кто кому кто и как влияет на поведение","relation":"refinement"}}',
    instructions === undefined || instructions.length === 0
      ? null
      : `Дополнительная инструкция пользователя: ${instructions}`,
    '',
    `Текущий черновик связи: ${JSON.stringify(result)}`,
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

export function parseStorySceneRelationRegeneration(
  rawText: string,
  candidate: StoryCompletionRelationChange,
): {
  readonly result: StoryCompletionRelationChange['result'];
  readonly relation: StoryCompletionRelationChange['relation'];
  readonly action: StoryCompletionRelationChange['action'];
} {
  const record = pickExtractionRecord(safeParseStoryCodexExtractionJson(rawText), [
    'change',
    'relationChange',
    'result',
  ]);
  const parsed = relationExtractionItemSchema
    .partial({ source: true, target: true, relationType: true })
    .safeParse(record ?? {});
  const data = parsed.success ? parsed.data : {};
  const { relation, action } = classifyRelationChange(
    data.relation ?? undefined,
    candidate.existingRelation !== null,
  );
  // Баг локальной модели (см. RELATION_DELTA_WORDS): регенерация уже несёт валидный исходный тип у
  // candidate.result.relationType — если модель повторила ошибку и написала служебное слово дельты
  // в relationType, ИГНОРИРУЕМ это значение (тот же фолбэк на исходный тип, что и для пустой строки),
  // а не отбрасываем весь кандидат — в отличие от первичной экстракции, тут есть на что откатиться.
  const regeneratedRelationType = (data.relationType ?? '').trim();
  const nextRelationType =
    regeneratedRelationType.length === 0 || isRelationDeltaWord(regeneratedRelationType)
      ? candidate.result.relationType
      : regeneratedRelationType;
  const validated = storyCompletionRelationChangeSchema.parse({
    ...candidate,
    relation,
    action,
    result: {
      ...candidate.result,
      relationType: nextRelationType,
      note: data.note ?? candidate.result.note,
    },
  });

  return {
    relation: validated.relation,
    action: validated.action,
    result: validated.result,
  };
}

function buildRelationChangeCandidate(
  data: z.output<typeof relationExtractionItemSchema>,
  directory: readonly StorySceneCodexDirectoryEntry[],
  existingByPair: ReadonlyMap<string, StoryRelationRow>,
  witnessEntityIds: readonly string[],
): StoryCompletionRelationChange | null {
  const source = matchStoryCodexDirectoryEntry({
    directory,
    refSlugHint: data.source,
    nameHint: data.source,
    candidateName: data.source,
  });
  const target = matchStoryCodexDirectoryEntry({
    directory,
    refSlugHint: data.target,
    nameHint: data.target,
    candidateName: data.target,
  });

  // Both endpoints must resolve to known entities — otherwise the relation is unanchored.
  if (source === null || target === null || source.id === target.id) {
    return null;
  }

  // Баг локальной модели (см. RELATION_DELTA_WORDS): relationType — служебное слово вида дельты, а
  // не содержательный тип отношения. Связь без содержательного типа бессмысленна в кодексе — note не
  // спасает (текст объективный, но лейбл всё равно "Фенвик — evolution — Тобиас"). Отбрасываем
  // кандидата целиком, а не пытаемся угадать тип — мусор в кодексе хуже пропущенной дельты.
  if (isRelationDeltaWord(data.relationType)) {
    return null;
  }

  // Fix 11: матчим существующую связь по НАПРАВЛЕННОЙ паре (source→target), НЕ по тройке с тип-словом.
  // Модель слепа к существующим связям и дрейфует тип-слово — раньше тройка почти никогда не совпадала
  // → всё уходило в create (связи плодились). Теперь совпавшая пара → classifyRelationChange даёт update
  // (даже если модель написала relation:"new"), apply обновляет строку и аппендит историю.
  const existing = existingByPair.get(relationPairKey(source.id, target.id));
  const { relation, action } = classifyRelationChange(
    data.relation ?? undefined,
    existing !== undefined,
  );
  // Ф1 (H-A): public/null/мусор → мирознаемо (дефолт-на-неизвестное осознанно PUBLIC — см. шапку
  // файла); private → знают source (holder связи) и свидетели ЭТОЙ сцены (participants +
  // playerRoleEntityId). `reachSharedWith` дедупит и отбрасывает пустые id.
  const reachJson: StoryReach =
    normalizeRelationVisibility(data.visibility ?? undefined) === 'private'
      ? reachSharedWith([source.id, ...witnessEntityIds])
      : reachWorldKnown();

  return storyCompletionRelationChangeSchema.parse({
    id: createId(),
    relation,
    action,
    existingRelation:
      existing === undefined
        ? null
        : {
            id: existing.id,
            sourceEntityId: existing.source_entity_id,
            targetEntityId: existing.target_entity_id,
            relationType: existing.relation_type,
          },
    result: {
      sourceEntityId: source.id,
      targetEntityId: target.id,
      sourceLabel: source.name.trim() || source.label,
      targetLabel: target.name.trim() || target.label,
      relationType: data.relationType,
      reachJson,
      note: data.note ?? '',
    },
    decision: 'approved',
  });
}

// Санитайзер (см. RELATION_DELTA_WORDS выше — та же осторожность к малой локалке): значение вне
// {public, private} (мусор/синоним/null) → консервативный дефолт 'public'. Зеркалит
// normalizeAttributeVisibility в story-scene-attribute-extractor.ts.
function normalizeRelationVisibility(value: string | undefined): 'public' | 'private' {
  const lowered = value?.trim().toLocaleLowerCase('en');

  return lowered === 'private' || lowered === 'hidden' || lowered === 'secret' ? 'private' : 'public';
}

function classifyRelationChange(
  modelRelation: string | undefined,
  matched: boolean,
): {
  readonly relation: StoryCompletionRelationChange['relation'];
  readonly action: StoryCompletionRelationChange['action'];
} {
  const lowered = modelRelation?.trim().toLocaleLowerCase('en');
  const allowed = ['new', 'refinement', 'evolution', 'duplicate', 'conflict'] as const;
  const normalized = allowed.find((value) => value === lowered);

  if (!matched) {
    const relation = normalized === 'conflict' ? 'conflict' : 'new';

    return { relation, action: relation === 'conflict' ? 'skip' : 'create' };
  }

  const relation = normalized === undefined || normalized === 'new' ? 'refinement' : normalized;
  const action = relation === 'duplicate' || relation === 'conflict' ? 'skip' : 'update';

  return { relation, action };
}

function indexRelationsByPair(
  relations: readonly StoryRelationRow[],
): Map<string, StoryRelationRow> {
  const map = new Map<string, StoryRelationRow>();

  for (const relation of relations) {
    if (relation.status !== 'active') {
      continue;
    }

    // При наличии дублей одной пары (наследие бага «связи плодятся») последний перезаписывает — на
    // любую из строк ляжет update; новые завершения так сходятся к одной связи на направленную пару.
    map.set(relationPairKey(relation.source_entity_id, relation.target_entity_id), relation);
  }

  return map;
}

// Fix 11: идентичность связи — направленная пара (source→target). Тип-слово в ключ НЕ входит (модель
// его дрейфует). А→Б и Б→А — разные ключи (две стороны двусторонней связи сосуществуют).
function relationPairKey(sourceId: string, targetId: string): string {
  return `${sourceId}|${targetId}`;
}

// Ф1 (H-A): свидетели сцены для private-reach — те, кто физически присутствовал (participants) и
// сыгранная роль игрока (playerRoleEntityId), если она привязана к сущности-персонажу. sceneSetup
// опционален (черновая/неподготовленная сцена) — тогда свидетелей нет, holders = только source.
function resolveStorySceneWitnessEntityIds(
  request: StorySceneCodexExtractorInput,
): readonly string[] {
  const setup = request.storySettings.sceneSetup;

  if (setup === undefined) {
    return [];
  }

  return [...setup.participants, ...(setup.playerRoleEntityId === null ? [] : [setup.playerRoleEntityId])];
}

function formatStoryRelationEntityDirectory(
  directory: readonly StorySceneCodexDirectoryEntry[],
): string {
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

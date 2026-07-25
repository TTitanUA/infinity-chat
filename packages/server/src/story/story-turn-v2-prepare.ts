import type { Repositories } from '@main/db/repositories';
import { decodeJson } from '@main/db/json';
import type {
  MessageRow,
  ProjectRow,
  SessionRow,
  StoryEntityProfileFieldRow,
  StoryEntityRow,
  StoryRelationRow,
} from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderAdapter } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import { normalizeStoryReach } from '@shared/story-knowledge-reach';
import type { StoryAgenticInputSplit } from '@shared/story-agentic-input';
import type { StoryScenePreparation } from '@shared/story-settings';
import {
  computeStoryNpcAgenda,
  formatStorySceneActiveGoalTexts,
  resolveStoryScenePresent,
  storyTurnsSinceLastSpoke,
  type StoryMechanicsState,
  type StoryNpcAgenda,
} from '@shared/story-state';
import {
  parseStoryRetrievalTopK,
  STORY_PLANNER_SAMPLING_CHAT_KEY,
  STORY_RETRIEVAL_TOP_K_DEFAULT,
  storyNpcSamplingChatKey,
} from '@shared/story-stage-sampling';
import { buildStoryV2PerceptionLogByEntityId } from './story-v2-perception-log';
import { readStoryAgenticActors, type StoryAgenticActor } from './story-agentic-runtime';
import { buildStoryMemoryCandidates, type StoryCandidateSource } from './story-candidate-pool';
import {
  buildStoryNpcPrivateRedactionTextByHolder,
  buildStoryNpcProfileContextByHolder,
  collectStoryProfileContextSceneEntityIds,
} from './story-runtime-profile-context';
import {
  buildStoryRelationCandidates,
  buildStoryRelationFactsByEntityId,
  selectStoryNonThemeRelationRows,
  type StoryObjectiveRelation,
} from './story-relation-candidates';
import type { StoryNpcAgentPersona } from './story-npc-agent';
import { resolveStoryRerankerSelection } from './story-reranker-selection';
import type { StoryReranker } from './story-reranker';
import { buildStorySceneSharedMemory } from './story-scene-memory-assembly';
import { resolveStoryStageCall, type StoryStageCall } from './story-stage-model-selection';
import type { StoryRuntimeJournal } from './story-runtime-narrator-journal';
import {
  buildStoryNpcFocusByHolder,
  buildStorySubjectiveContextByHolder,
} from './story-subjective-context';
import type { StoryRuntimeEntityRef } from './story-runtime-context';
import {
  runStoryTurnV2Pipeline,
  type StoryTurnV2Result,
  type StoryV2Npc,
} from './story-turn-v2-pipeline';

/**
 * Подготовка живого хода v2: достаёт данные (память, субъективку, персоны НПС, реранкер-конфиг),
 * собирает память сцены и гоняет пайплайн v2. Возвращает turn-инструкцию писателю для стрима.
 * Сделано отдельным модулем, чтобы врезка в `createStoryNarratorResponse` оставалась тонкой.
 */
export async function prepareStoryV2Turn(input: {
  readonly repositories: Pick<
    Repositories,
    'memory' | 'storySubjective' | 'storyCodex' | 'providers' | 'projectAiChatSettings'
  >;
  readonly adapter: ProviderAdapter;
  readonly adapterRegistry: ProviderAdapterRegistry;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly signal?: AbortSignal;
  readonly journal?: StoryRuntimeJournal;
  readonly reranker: StoryReranker;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly sceneSetup: StoryScenePreparation;
  readonly state: StoryMechanicsState;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  // Durable L1 для компиляции образа сцены (Ф4.2): из них собирается per-NPC viewer-aware срез.
  readonly storyEntities: readonly StoryEntityRow[];
  readonly storyProfileFields: readonly StoryEntityProfileFieldRow[];
  readonly inputSplit: StoryAgenticInputSplit;
  readonly publicRecentMessages: readonly MessageRow[];
  readonly currentAssistantMessageId: string;
  // Скрытое присутствие: дайджест транскрипта без реплик игрока (см. runStoryTurnV2Pipeline).
  readonly recentTranscriptConcealedPlayer?: string;
  readonly recentTranscript: string;
  // B4/А1 (автономия): ambient-ход (сцена сама). Включает ambient-режим планировщика (отбор инициатора
  // по повестке) и урезанный кап инициаторов.
  readonly ambient?: boolean;
}): Promise<StoryTurnV2Result> {
  const aiPersonalEntityIds = readStoryAgenticActors(input.sceneSetup)
    .filter((actor) => actor.controller === 'ai-personal')
    .map((actor) => actor.entityId);
  const presentEntityIds = collectStoryPresentEntityIds(input.sceneSetup);
  const refByEntityId = new Map(input.storyEntityRefs.map((ref) => [ref.id, ref]));

  const [subjectiveRows, memoryRows, relationRows, rerankerSelection, stageSamplingRows] =
    await Promise.all([
    input.repositories.storySubjective.listStatesForHolders({
      projectId: input.project.id,
      sessionId: input.session.id,
      holderEntityIds: aiPersonalEntityIds,
    }),
    input.repositories.memory.listProjectMemory({
      projectId: input.project.id,
      sessionId: input.session.id,
    }),
    input.repositories.storyCodex.listRelations({ projectId: input.project.id }),
    resolveStoryRerankerSelection(input.repositories, input.project),
    input.repositories.projectAiChatSettings.listSettings({ projectId: input.project.id }),
  ]);

  // Ф1 model roles: набор проекта — общий fallback для всех стадий, у которых нет своей модели.
  const projectCall: StoryStageCall = {
    adapter: input.adapter,
    providerId: input.providerId,
    model: input.model,
    settings: input.settings,
  };
  // Per-stage резолюция (story-npc-<entityId> / story-planner): своя модель+сэмплинг поверх модели
  // проекта, если строка задаёт модель; иначе — набор проекта + сэмплинг-оверлей строки (если строка
  // есть); нет строки вовсе → набор проекта как есть. Карта по chat_key для O(1) поиска per holder.
  const stageSamplingByChatKey = new Map(stageSamplingRows.map((row) => [row.chat_key, row]));
  const [callByEntityId, plannerCall] = await Promise.all([
    Promise.all(
      aiPersonalEntityIds.map(
        async (entityId): Promise<readonly [string, StoryStageCall]> => [
          entityId,
          await resolveStoryStageCall({
            repositories: input.repositories,
            adapterRegistry: input.adapterRegistry,
            ...(input.journal === undefined ? {} : { journal: input.journal }),
            stageRow: stageSamplingByChatKey.get(storyNpcSamplingChatKey(entityId)) ?? null,
            fallback: projectCall,
          }),
        ],
      ),
    ).then((entries) => new Map(entries)),
    resolveStoryStageCall({
      repositories: input.repositories,
      adapterRegistry: input.adapterRegistry,
      ...(input.journal === undefined ? {} : { journal: input.journal }),
      stageRow: stageSamplingByChatKey.get(STORY_PLANNER_SAMPLING_CHAT_KEY) ?? null,
      fallback: projectCall,
    }),
  ]);

  const subjectiveContextBlocks = buildStorySubjectiveContextByHolder({
    holderEntityIds: aiPersonalEntityIds,
    presentEntityIds,
    rows: subjectiveRows,
    storyEntityRefs: input.storyEntityRefs,
  });
  // Образ сцены на старте/ход (Ф4.2): per-NPC viewer-aware L1 (свой полный профиль + только
  // публичные атрибуты других present). Это первый канал, дающий агенту НПС сырые L1-атрибуты.
  // Осознание сцены (Волна 2): профили участников, ушедших из кадра (participants − живой present
  // снапшота), помечаются «(сейчас не в сцене)» — профиль перед глазами не должен перевешивать
  // отсутствие. (OOC-override этого хода применяется позже, в пайплайне; пометка отстаёт от него
  // на этот единственный ход — авторитетный якорь отсутствия там же, в absent-блоке промпта.)
  const livePresent = new Set(resolveStoryScenePresent(input.state.scene));
  const absentEntityIds = new Set(
    input.sceneSetup.participants.filter((entityId) => !livePresent.has(entityId)),
  );
  const profileContextByHolder = buildStoryNpcProfileContextByHolder({
    entities: input.storyEntities,
    profileFields: input.storyProfileFields,
    sceneEntityIds: collectStoryProfileContextSceneEntityIds(input.sceneSetup),
    holderEntityIds: aiPersonalEntityIds,
    absentEntityIds,
  });
  // Ф6.1: источник firewall-редакции — приватные атрибуты холдера (вместо устаревшего private_notes).
  const privateRedactionByHolder = buildStoryNpcPrivateRedactionTextByHolder({
    entities: input.storyEntities,
    profileFields: input.storyProfileFields,
    holderEntityIds: aiPersonalEntityIds,
  });
  const npcFocusByHolder = buildStoryNpcFocusByHolder({
    holderEntityIds: aiPersonalEntityIds,
    rows: subjectiveRows,
  });
  const actorByEntityId = new Map(
    readStoryAgenticActors(input.sceneSetup).map((actor) => [actor.entityId, actor]),
  );

  const npcs: StoryV2Npc[] = aiPersonalEntityIds.map((entityId) => {
    const ref = refByEntityId.get(entityId);
    const actor = actorByEntityId.get(entityId);
    const label = ref?.label || entityId;
    const focus = npcFocusByHolder.get(entityId);
    // Глубина контекста этого НПС (№ 9 п.2): из строки настроек генерации стейджа; нет строки/ключа
    // → дефолт. RAG-параметр живёт в том же settings-JSON, что и сэмплинг, но в провайдера не уходит.
    const stageRow = stageSamplingByChatKey.get(storyNpcSamplingChatKey(entityId));
    const retrievalTopK =
      (stageRow === undefined
        ? null
        : parseStoryRetrievalTopK(decodeJson<JsonValue>(stageRow.settings_json))) ??
      STORY_RETRIEVAL_TOP_K_DEFAULT;

    return {
      entityId,
      label,
      names: [ref?.label, ref?.name].filter(
        (name): name is string => typeof name === 'string' && name.trim().length > 0,
      ),
      persona: buildStoryNpcPersona({
        entityId,
        label,
        actor,
        privateRedactionText: privateRedactionByHolder.get(entityId) ?? '',
      }),
      subjectiveContextBlock:
        subjectiveContextBlocks.get(entityId) ?? 'Субъективный контекст персонажа:\nnone',
      profileContextBlock: profileContextByHolder.get(entityId) ?? '',
      currentThought: focus?.currentThought ?? null,
      drive: focus?.drive ?? null,
      call: callByEntityId.get(entityId) ?? projectCall,
      retrievalTopK,
    };
  });

  // Ф-M3: память входит в пул со своей моделью знания — мирознаемая общим кандидатом, узкая (reach по
  // воспринявшим) скоупится на present-holder'ов. Закрывает лик «А вспоминает память про Б, которого
  // там не было»: untagged-памяти, доходившей до всех, больше нет.
  const memoryItems: StoryCandidateSource[] = buildStoryMemoryCandidates({
    memory: memoryRows
      .filter((row) => row.status === 'active' && row.content.trim().length > 0)
      .map((row) => ({ id: row.id, text: row.content, reach: normalizeStoryReach(row.reach_json) })),
    holderEntityIds: aiPersonalEntityIds,
  });

  // Связи как кандидаты ретрива (Ф3.3): visibility задаёт модель знания внутри
  // buildStoryRelationCandidates — не-приватные едут общим кандидатом (общее канон-знание для всех
  // НПС сцены), приватные — секретом только своему present-холдеру (и не писателю). Поэтому здесь
  // private БОЛЬШЕ НЕ режем глобально — пускаем все активные связи, а гейт делает билдер по visibility.
  // Лик Rule/Quest: связи с тематической стороной (правило/квест) — «бред», в пул не пускаем
  // (см. [[story-codex-rule-quest-leak]]). Гасит и исторически накопленные порченые связи.
  const objectiveRelations = selectStoryNonThemeRelationRows(
    relationRows.filter((row) => row.status === 'active'),
    (entityId) => refByEntityId.get(entityId)?.kindId,
  ).map(toStoryObjectiveRelation);
  const relationLabelOf = (entityId: string): string =>
    refByEntityId.get(entityId)?.label ?? entityId;
  const relationCandidates = buildStoryRelationCandidates({
    // visibility задаёт модель знания внутри билдера — не-приватные общим кандидатом, приватные
    // секретом своему present-холдеру.
    relations: objectiveRelations,
    holderEntityIds: aiPersonalEntityIds,
    labelOf: relationLabelOf,
  });
  // Родство как ГАРАНТИРОВАННЫЙ факт (фикс «персонаж плавает в родстве»): не-приватные связи
  // доходят до НПС вне рерайта (top-k их вытесняет). Только связи ПЕРСОНАЖ↔ПЕРСОНАЖ (связи с
  // локациями/группами — шум). № 9 п.1: срез PER-NPC — каждый НПС видит только связи, где он сам
  // сторона; родство Б↔В, в котором его нет, больше не льётся ему в промпт как «факт не про него».
  const isCharacterEntity = (entityId: string): boolean =>
    refByEntityId.get(entityId)?.kindId === 'character';
  const relationFactsByEntityId = buildStoryRelationFactsByEntityId({
    relations: objectiveRelations,
    viewerEntityIds: aiPersonalEntityIds,
    sceneEntityIds: new Set<string>([
      ...presentEntityIds,
      ...aiPersonalEntityIds,
      ...input.sceneSetup.participants,
      ...(input.sceneSetup.playerRoleEntityId === null
        ? []
        : [input.sceneSetup.playerRoleEntityId]),
    ]),
    labelOf: relationLabelOf,
    isCharacter: isCharacterEntity,
  });

  const shared = buildStorySceneSharedMemory({
    scene: input.state.scene,
    sceneDirection: input.sceneSetup.sceneDirection,
  });
  const perceptionLogByEntityId = buildStoryV2PerceptionLogByEntityId(
    aiPersonalEntityIds,
    input.state.scene.perceptionLog,
  );
  // Активные цели на сцену на холдера (Ф4.3): приватный слой, едет только в dedicated-срез самого
  // холдера. Стартуют пустыми и накапливаются 9a-экстрактом по ходу игры.
  const sceneGoals = input.state.scene.goals ?? {};
  const goalsByEntityId = new Map(
    aiPersonalEntityIds.map((entityId) => [
      entityId,
      formatStorySceneActiveGoalTexts(sceneGoals[entityId] ?? []),
    ]),
  );
  const entityLabels = new Map(
    input.storyEntityRefs.map((ref) => [ref.id, ref.label]),
  );
  const priorAssistantMessage =
    [...input.publicRecentMessages]
      .reverse()
      .find(
        (message) =>
          message.role === 'assistant' && message.id !== input.currentAssistantMessageId,
      )?.content ?? null;

  // Ф1 turn-taking: «кто давно молчал» — детерминированно из scene.spokeLog по счётчику ходов сцены.
  // Планировщик использует это для естественной ротации слова. null = НПС ещё не говорил в этой сцене.
  const currentTurnCount = input.state.scene.turnCount ?? 0;
  const turnsSinceLastSpokeByEntityId = new Map<string, number | null>(
    aiPersonalEntityIds.map((entityId) => [
      entityId,
      storyTurnsSinceLastSpoke(input.state.scene.spokeLog, currentTurnCount, entityId),
    ]),
  );

  // B4/А0 (автономия): стоячая повестка каждого НПС — число активных целей сцены + флаг драйва + застой
  // (А2). Детерминированно из уже собранных scene.goals, focus.drive и монотонного currentTurnCount.
  // Планировщик использует это как стимул-НЕзависимый повод дать НПС слово (он преследует своё, а не
  // только реагирует), а застой обнуляется, когда НПС берёт слово → ambient-инициатива ротируется.
  const agendaByEntityId = new Map<string, StoryNpcAgenda>(
    aiPersonalEntityIds.map((entityId) => [
      entityId,
      computeStoryNpcAgenda({
        goals: sceneGoals[entityId] ?? [],
        hasDrive: (npcFocusByHolder.get(entityId)?.drive ?? '').trim().length > 0,
        currentTurnCount,
      }),
    ]),
  );

  return runStoryTurnV2Pipeline({
    adapter: input.adapter,
    providerId: input.providerId,
    model: input.model,
    settings: input.settings,
    plannerCall,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
    reranker: input.reranker,
    rerankerSelection,
    inputSplit: input.inputSplit,
    shared,
    establishedFacts: input.state.scene.establishedFacts ?? [],
    memoryItems,
    relations: relationCandidates,
    relationFactsByEntityId,
    npcs,
    priorAssistantMessage,
    recentTranscript: input.recentTranscript,
    ...(input.recentTranscriptConcealedPlayer === undefined
      ? {}
      : { recentTranscriptConcealedPlayer: input.recentTranscriptConcealedPlayer }),
    entityLabels,
    perceptionLogByEntityId,
    goalsByEntityId,
    turnsSinceLastSpokeByEntityId,
    agendaByEntityId,
    ...(input.ambient === true ? { ambient: true } : {}),
    maxReactors: input.sceneSetup.sceneDirection.maxReactors,
    // Приватный асайд (`(Приватно <Адресат>: ...)`): чей это игрок-персонаж — для редакции-
    // наблюдения «<playerLabel> вполголоса говорит с ...» у не-адресованных реакторов.
    playerRoleEntityId: input.sceneSetup.playerRoleEntityId,
    // Ф5 (G-A) п.5/6: полный состав сетапа сцены (стабилен, не мутируется после создания) — шире
    // текущего present. Питает OOC-ростер (путь возврата ушедшего по имени) и писательский блок
    // «Покинули сцену» (participants − present).
    participants: input.sceneSetup.participants,
    // Осознание сцены (Волна 1): лейбл привязанной локации-сущности — НПС получает явную связку
    // «Место: X» ↔ профиль-блок локации в своём промпте.
    locationEntityLabel:
      input.sceneSetup.locationEntityId === null
        ? null
        : (refByEntityId.get(input.sceneSetup.locationEntityId)?.label ?? null),
  });
}

// Персона НПС для хода теперь целиком выводится из актёра сцены (per-scene ручки: initiative/voice/
// boundaries) — durable-карточка персонажа-агента снята. Стоящие цели персонажа доезжают до НПС
// через profileContextBlock (attributes.goals), отдельного канала persona.goals больше нет.
function buildStoryNpcPersona(input: {
  readonly entityId: string;
  readonly label: string;
  readonly actor: StoryAgenticActor | undefined;
  readonly privateRedactionText: string;
}): StoryNpcAgentPersona {
  return {
    entityId: input.entityId,
    displayName: input.label,
    initiative: input.actor?.initiative ?? 'med',
    voice: input.actor?.voice ?? 'natural',
    boundaries: [...(input.actor?.boundaries ?? [])],
    privateRedactionText: input.privateRedactionText,
  };
}

function toStoryObjectiveRelation(row: StoryRelationRow): StoryObjectiveRelation {
  return {
    id: row.id,
    sourceEntityId: row.source_entity_id,
    targetEntityId: row.target_entity_id,
    relationType: row.relation_type,
    summary: readStoryRelationSummary(row.attributes_json),
    reach: normalizeStoryReach(decodeJson<JsonValue>(row.reach_json)),
  };
}

function readStoryRelationSummary(attributesJson: unknown): string | null {
  const attributes = decodeJson<unknown>(attributesJson);

  if (typeof attributes !== 'object' || attributes === null || Array.isArray(attributes)) {
    return null;
  }

  const summary = (attributes as Record<string, unknown>)['summary'];

  return typeof summary === 'string' ? summary : null;
}

function collectStoryPresentEntityIds(sceneSetup: StoryScenePreparation): string[] {
  return [
    ...new Set([
      ...sceneSetup.participants,
      ...readStoryAgenticActors(sceneSetup).map((actor) => actor.entityId),
    ]),
  ];
}

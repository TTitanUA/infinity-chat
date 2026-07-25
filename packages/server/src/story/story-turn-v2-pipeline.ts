import type { ProviderAdapter } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import type { StoryAgenticInputSplit } from '@shared/story-agentic-input';
import type { StoryStageCall } from './story-stage-model-selection';
import {
  type StoryNpcPrivateProposal,
  type StoryNpcPublicOutput,
  type StoryPlannerDagNode,
  type StorySceneMemory,
  type StorySceneSharedMemory,
  type StoryScenePerceptionLogEntry,
  type StoryScenePrivateMemory,
} from '@shared/story-scene-memory';
import { isStoryConditionObservable, type StoryNpcAgenda } from '@shared/story-state';
import type { StoryStageTrace } from './story-llm-json';
import {
  buildStoryConcealedMentionMatcher,
  concealStorySceneSharedMemoryForOpenNpc,
  selectStoryDedicatedNpcSceneView,
  selectStoryPlannerSceneView,
  selectStoryWriterSceneView,
  toStoryPublicPlayerStimulus,
} from '@shared/story-turn-firewall';
import {
  buildStoryCandidatePool,
  selectStoryCandidatesForNarrator,
  type StoryCandidateSource,
} from './story-candidate-pool';
import { dedupeStoryTopKCandidates } from './story-candidate-dedup';
import { runStoryNpcAgent, type StoryNpcAgentPersona } from './story-npc-agent';
import {
  interpretStoryOocPresence,
  type StoryOocPresenceOverride,
  type StoryOocPresenceRosterEntry,
} from './story-ooc-presence';
import {
  buildStoryNpcRerankQuery,
  rerankStoryCandidatesForNpcs,
} from './story-npc-retrieval';
import {
  assertStoryRerankerSelection,
  type StoryReranker,
  type StoryRerankerSelection,
} from './story-reranker';
import {
  computeStoryPreemptionNudge,
  type StoryPreemptionNudge,
} from './story-preemption';
import {
  buildStorySalienceInterests,
  scoreStorySalience,
  splitStorySalienceSecretText,
  type StorySalienceTag,
} from './story-salience';
import {
  computeStoryConversationClusters,
  resolveStoryAsideAddressee,
  runStoryScenePlanner,
  selectStoryReactorCandidates,
  STORY_AMBIENT_INITIATOR_CAP,
  type StoryActiveNpc,
} from './story-v2-planner';
import type { StoryNpcAgentPlayerAside } from './story-npc-agent';
import { buildStoryWriterRerankQuery, buildStoryWriterTurnInstruction } from './story-writer';

/**
 * Оркестратор хода v2: связывает стадии пайплайна в один проход и отдаёт turn-инструкцию писателю
 * (стрим прозы делает существующий conversation-runner). Стадии и контракты — в
 * `00plans/story-turn-loop-v2-plan.md`. Все НПС в 4c — dedicated (изолированный полный проход);
 * shared-режим отложен.
 */

export const STORY_V2_DEFAULT_TOP_K = 12;

export type StoryV2Npc = {
  readonly entityId: string;
  readonly label: string;
  readonly names: readonly string[];
  readonly persona: StoryNpcAgentPersona;
  readonly subjectiveContextBlock: string;
  // Образ сцены (Ф4.2): viewer-aware L1-срез этого НПС (свой полный профиль + публичный чужой).
  readonly profileContextBlock: string;
  // Текущий фокус для rerank-запроса (B3): сырые summary активной скрытой мысли и драйва, либо null.
  readonly currentThought: string | null;
  readonly drive: string | null;
  // Ф1 model roles: фактический вызов этого НПС (adapter/providerId/model/settings). Если у НПС нет
  // своей строки настроек ИЛИ строка не задаёт модель — это набор проекта (+ сэмплинг-оверлей строки,
  // если она есть); resolveStoryStageCall уже собрал это поле в prepare.
  readonly call: StoryStageCall;
  // Retrieval Top-K этого НПС (№ 9 п.2): сколько фрагментов реранкер выбирает ему под запрос.
  // RAG-параметр (не sampling), настраивается в диалоге генерации; дефолт STORY_V2_DEFAULT_TOP_K.
  readonly retrievalTopK: number;
};

export type StoryV2NpcTurnDebug = {
  readonly entityId: string;
  readonly label: string;
  readonly status: 'ok' | 'degraded';
  readonly topKCount: number;
  readonly query: string;
  readonly public: StoryNpcPublicOutput;
  readonly proposal: StoryNpcPrivateProposal;
  readonly trace: StoryStageTrace | null;
  readonly error?: string;
};

export type StoryTurnV2Debug = {
  readonly activeNpcEntityIds: readonly string[];
  readonly candidatePoolSize: number;
  readonly sceneState: StorySceneSharedMemory;
  // #B: переопределение присутствия из OOC, применённое к этому ходу (null — OOC не менял состав).
  readonly presenceOverride: StoryOocPresenceOverride | null;
  readonly planner: {
    readonly beatHint: string | null;
    readonly dag: readonly StoryPlannerDagNode[];
    readonly trace: StoryStageTrace | null;
  };
  readonly npcs: readonly StoryV2NpcTurnDebug[];
  readonly writer: {
    readonly rerankQuery: string;
    readonly turnInstruction: string;
  };
};

export type StoryTurnV2Result = {
  readonly writerTurnInstruction: string;
  readonly beatHint: string | null;
  readonly npcPublicOutputs: readonly StoryNpcPublicOutput[];
  readonly npcPrivateProposals: readonly StoryNpcPrivateProposal[];
  // #B: финальный состав/локация хода после OOC-интерпретации (null — без изменений). Персистится
  // в снапшот вызывающим, чтобы изоляция держалась между ходами.
  readonly presenceOverride: StoryOocPresenceOverride | null;
  // Скрытое присутствие: пост-OOC набор скрытых этого хода + детерминированные раскрытия («скрытый
  // публично заговорил/действовал» — сознательный акт по контракту агента). null — скрытых в ходе
  // не было. Write-back (9a) строит финальный concealedPresent поверх этих данных + прозы.
  readonly concealment: {
    readonly concealedEntityIds: readonly string[];
    readonly revealedEntityIds: readonly string[];
  } | null;
  // B4/А3: молчащий present-НПС с «кипящей» повесткой (или null) — клиент подсветит на «переждать».
  readonly preemptionNudge: StoryPreemptionNudge | null;
  readonly debug: StoryTurnV2Debug;
};

export async function runStoryTurnV2Pipeline(input: {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  // Ф1 model roles: фактический вызов планировщика (story-planner роль или fallback на модель
  // проекта/settings выше). Omit — вызывающий ещё не прокинул резолюцию (использует набор проекта).
  readonly plannerCall?: StoryStageCall;
  readonly signal?: AbortSignal;
  readonly reranker: StoryReranker;
  readonly rerankerSelection: StoryRerankerSelection | undefined;
  readonly inputSplit: StoryAgenticInputSplit;
  readonly shared: StorySceneSharedMemory;
  readonly establishedFacts: readonly string[];
  readonly memoryItems: readonly StoryCandidateSource[];
  // Объективный слой связей present-холдеров, субъект-скоупленный per holder (Ф3.3).
  readonly relations: readonly StoryCandidateSource[];
  // Объективные связи как ГАРАНТИРОВАННЫЙ факт (тип родства и т.п.) — доходят до НПС вне рерайта,
  // чтобы родство не «плавало» при вытеснении из top-k. Не-приватные, сцен-скоупленные. № 9 п.1:
  // PER-NPC — каждый НПС получает срез связей, где он сам сторона (меньше «фактов не про него»).
  readonly relationFactsByEntityId?: ReadonlyMap<string, readonly string[]>;
  readonly npcs: readonly StoryV2Npc[];
  readonly priorAssistantMessage: string | null;
  readonly recentTranscript: string;
  // Скрытое присутствие: вариант дайджеста транскрипта БЕЗ реплик игрока — подаётся открытым НПС,
  // пока персонаж игрока скрыт (его прошлые входы не должны выдавать, что он здесь). Omit —
  // fallback на recentTranscript (back-compat/скрытых игроков нет).
  readonly recentTranscriptConcealedPlayer?: string;
  readonly entityLabels?: ReadonlyMap<string, string>;
  // Окно восприятия на персонажа из прошлых ходов (scene.perceptionLog). Подаётся в приватный слой
  // памяти каждого активного НПС, чтобы агент видел, что сам подмечал ранее (петля «noticed»).
  readonly perceptionLogByEntityId?: ReadonlyMap<string, readonly StoryScenePerceptionLogEntry[]>;
  // Тексты активных целей на сцену на холдера (scene.goals). Приватный слой: подаётся только в
  // dedicated-срез самого холдера (Ф4.3). Эволюционирует 9a-экстрактом (add/close).
  readonly goalsByEntityId?: ReadonlyMap<string, readonly string[]>;
  // Ф1 turn-taking: сколько «ходов» каждый present-НПС молчит (null = не говорил в сцене). Едет в
  // строку НПС в промпте планировщика для ротации слова.
  readonly turnsSinceLastSpokeByEntityId?: ReadonlyMap<string, number | null>;
  // B4/А0 (автономия): стоячая повестка каждого present-НПС (цели/застой/драйв). Едет в строку НПС
  // промпта планировщика как стимул-НЕзависимый повод действовать.
  readonly agendaByEntityId?: ReadonlyMap<string, StoryNpcAgenda>;
  readonly topK?: number;
  // № 4/B2: потолок реакторов на ход (настройка сцены `sceneDirection.maxReactors`).
  readonly maxReactors?: number;
  // B4/А1 (автономия): ambient-ход (сцена сама) — ambient-режим планировщика + урезанный кап инициаторов.
  readonly ambient?: boolean;
  // Приватный асайд (`(Приватно <Адресат>: ...)`): чей это игрок-персонаж — для редакции-наблюдения
  // «<playerLabel> вполголоса говорит с ...» у не-адресованных реакторов.
  readonly playerRoleEntityId?: string | null;
  // Ф5 (G-A) п.6: полный состав сетапа сцены (`scene.participants`, стабилен — не мутируется после
  // создания сцены), а не только текущий `shared.present`. Нужен для двух вещей: (1) ростер
  // OOC-интерпретатора шире present — «Тимофей вернулся» резолвится, даже если Тимофей уже не present
  // (см. buildStoryOocPresenceRoster); (2) писателю — список ушедших (participants − present), см.
  // departedEntityIds ниже. Omit/undefined → back-compat (роль строится только из present, как раньше).
  readonly participants?: readonly string[];
  // Осознание сцены (Волна 1): лейбл привязанной локации-сущности — НПС получает явную связку
  // «Место: X» ↔ профиль-блок локации. null/omit — сцена без привязки.
  readonly locationEntityLabel?: string | null;
}): Promise<StoryTurnV2Result> {
  // Fail-loud: реранкер — ядро ретрива, без него ход не стартует.
  assertStoryRerankerSelection(input.rerankerSelection);
  const selection = input.rerankerSelection;
  const topK = input.topK ?? STORY_V2_DEFAULT_TOP_K;
  const stimulus = toStoryPublicPlayerStimulus(input.inputSplit);
  const npcByEntityId = new Map(input.npcs.map((npc) => [npc.entityId, npc]));

  // #B: OOC-директива получает механический канал. До выбора реагирующих интерпретируем директивы
  // присутствия/локации и мутируем present/location на этот ход. Вызов идёт ТОЛЬКО когда OOC непуст;
  // best-effort (null → ход как раньше, OOC только текстом). `shared` ниже — единый источник для всех
  // стадий (планировщик, НПС, писатель, пул), поэтому override пробрасывается во весь ход разом.
  const presenceOverride = await interpretStoryOocPresence({
    adapter: input.adapter,
    providerId: input.providerId,
    model: input.model,
    settings: input.settings,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
    oocDirective: stimulus.oocDirective,
    location: input.shared.location,
    present: input.shared.present,
    ...(input.shared.concealedPresent === undefined
      ? {}
      : { concealed: input.shared.concealedPresent }),
    roster: buildStoryOocPresenceRoster({
      present: input.shared.present,
      participants: input.participants ?? [],
      npcByEntityId,
      entityLabels: input.entityLabels,
      playerRoleEntityId: input.playerRoleEntityId ?? null,
    }),
  });
  const sharedAfterOverride: StorySceneSharedMemory =
    presenceOverride === null
      ? input.shared
      : {
          ...input.shared,
          present: presenceOverride.present,
          ...(presenceOverride.location !== null ? { location: presenceOverride.location } : {}),
        };
  // Скрытое присутствие: пост-OOC набор скрытых, ужатый до эффективного present (OOC мог и увести
  // скрытого из сцены — тогда скрытость снимается вместе с присутствием). `shared` ниже несёт уже
  // согласованный concealedPresent — единый источник для стадий и write-back.
  const concealedEntityIds = (
    presenceOverride?.concealed ?? sharedAfterOverride.concealedPresent ?? []
  ).filter((entityId) => sharedAfterOverride.present.includes(entityId));
  const concealedSet = new Set(concealedEntityIds);
  const playerConcealed =
    input.playerRoleEntityId != null && concealedSet.has(input.playerRoleEntityId);
  const shared: StorySceneSharedMemory = {
    ...sharedAfterOverride,
    concealedPresent: concealedEntityIds,
  };

  const pool = buildStoryCandidatePool({
    shared,
    establishedFacts: input.establishedFacts,
    memoryItems: input.memoryItems,
    relations: input.relations,
  });

  // Участники сетапа вне текущего present (ушли по ходу игры): явный якорь отсутствия для каждого
  // НПС-агента (дыра «НПС говорит с пустотой» — раньше блок был только у писателя).
  const absentEntityIds = (input.participants ?? []).filter(
    (entityId) => !shared.present.includes(entityId),
  );
  // Для ОТКРЫТЫХ НПС скрытый неотличим от отсутствующего: он уходит в тот же absent-блок
  // («физически НЕ в сцене») — правдиво с их точки зрения и глушит обращения к нему.
  const openAbsentEntityIds = [...absentEntityIds, ...concealedEntityIds];

  // Приватный асайд (`(Приватно <Адресат>: ...)`, in-scene firewall): резолвим сырой адресат в
  // present-НПС детерминированным матчем. Резолвленные асайды идут ТОЛЬКО в приватный playerAside
  // своего адресата + всеведущему писателю; нерезолвленные (адресат не найден среди present) —
  // fail-open: их текст уходит в ПУБЛИЧНОЕ действие, чтобы информация не потерялась молча.
  // Скрытые исключены из адресатов асайда: шепнуть можно только тому, о чьём присутствии знаешь.
  const presentNpcsForAside = input.npcs.filter(
    (npc) => shared.present.includes(npc.entityId) && !concealedSet.has(npc.entityId),
  );
  const resolvedAsides: {
    readonly addresseeEntityIds: string[];
    readonly addresseeLabels: string[];
    readonly text: string;
  }[] = [];
  const unresolvedAsideTexts: string[] = [];

  for (const aside of input.inputSplit.privateAsides) {
    const addresseeEntityIds = resolveStoryAsideAddressee(aside.addressee, presentNpcsForAside);

    if (addresseeEntityIds.length === 0) {
      unresolvedAsideTexts.push(aside.text);
      continue;
    }

    resolvedAsides.push({
      addresseeEntityIds,
      addresseeLabels: addresseeEntityIds.map(
        (entityId) => npcByEntityId.get(entityId)?.label ?? entityId,
      ),
      text: aside.text,
    });
  }

  const unresolvedAsideText = unresolvedAsideTexts.join('\n');
  // Эффективное ПУБЛИЧНОЕ действие: видимое действие игрока + текст нерезолвленных асайдов
  // (fail-open). Приватный текст резолвленных асайдов сюда НЕ попадает.
  const effectivePublicVisibleAction = [stimulus.visibleAction, unresolvedAsideText]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join('\n');
  const forcedAsideAddresseeIds = [
    ...new Set(resolvedAsides.flatMap((aside) => aside.addresseeEntityIds)),
  ];
  const allAsideAddresseeLabels = resolvedAsides.flatMap((aside) => aside.addresseeLabels);
  const playerLabel =
    (input.playerRoleEntityId ? input.entityLabels?.get(input.playerRoleEntityId) : undefined) ??
    'Игрок';
  // Публичный стимул для планировщика/реранка/каждого НПС: та же oocDirective, но visibleAction
  // подменён на эффективный публичный (с добавленным нерезолвленным асайдом, без приватного текста).
  const publicStimulus = { ...stimulus, visibleAction: effectivePublicVisibleAction };
  // Скрытый ИГРОК: открытые НПС не воспринимают его действие вовсе (он для них не в сцене) — их
  // стимул пуст, ход для них живёт внутренней логикой сцены. Планировщик/писатель (GM-стороны) и
  // скрытые НПС видят настоящий стимул.
  const openStimulus = playerConcealed ? { ...publicStimulus, visibleAction: '' } : publicStimulus;
  // Имена скрытых для лексического скраба текстовых каналов (биты/нить/вопросы/журнал/beatHint):
  // структурная память экстракта пишется из всевидящей прозы и иначе шепнула бы соседям скрытого.
  const concealedNames = concealedEntityIds.flatMap((entityId) => [
    ...(npcByEntityId.get(entityId)?.names ?? []),
    ...(input.entityLabels?.get(entityId) === undefined
      ? []
      : [input.entityLabels.get(entityId) as string]),
    ...(entityId === (input.playerRoleEntityId ?? null) ? [playerLabel] : []),
  ]);
  const mentionsConcealed = buildStoryConcealedMentionMatcher(concealedNames);
  const openShared =
    concealedEntityIds.length === 0
      ? shared
      : concealStorySceneSharedMemoryForOpenNpc({ shared, concealedEntityIds, concealedNames });

  const { presentNpcEntityIds, addressedEntityIds: namedAddressedEntityIds } =
    selectStoryReactorCandidates({
      npcs: input.npcs.map((npc) => ({
        entityId: npc.entityId,
        names: npc.names,
        initiative: npc.persona.initiative,
      })),
      present: shared.present,
      // Скрытый игрок: пустое действие — по имени никого не «адресует» невидимый для сцены вход.
      visibleAction: openStimulus.visibleAction,
    });
  // Приватно адресованные — гарантированный пол реакции (как и названные по имени): к тебе
  // обратились приватно ⇒ ты обязан отреагировать. Скрытого адресовать нельзя (никто не знает,
  // что он здесь) — упоминание его имени в действии это разговор О нём, не с ним.
  const addressedEntityIds = [
    ...new Set([...namedAddressedEntityIds, ...forcedAsideAddresseeIds]),
  ].filter((entityId) => !concealedSet.has(entityId));
  // Ф6 turn-taking (эпистемика): детерминированный пре-пасс салиентности стимул↔интересы НПС.
  // Карта интересов каждого present-НПС собрана ТОЛЬКО из его собственных источников (persona-цели,
  // приватные атрибуты, scene.goals) — firewall держится. Реранкер (не chat) скорит; выше порога →
  // ярлык планировщику. Fail-soft внутри scoreStorySalience: сбой/нет скоров → пустая карта. Только
  // при present ≥ 2 (иначе планировщик и так не вызывается — не тратим вызов реранкера).
  const rawSalienceByEntityId: ReadonlyMap<string, StorySalienceTag> =
    presentNpcEntityIds.length >= 2
      ? await scoreStorySalience({
          reranker: input.reranker,
          selection,
          query: effectivePublicVisibleAction,
          interests: buildStorySalienceInterests(
            presentNpcEntityIds.map((entityId) => {
              const npc = npcByEntityId.get(entityId);

              return {
                entityId,
                goals: [...(input.goalsByEntityId?.get(entityId) ?? [])],
                secrets: splitStorySalienceSecretText(npc?.persona.privateRedactionText ?? ''),
              };
            }),
          ),
        })
      : new Map();
  // Скрытый игрок: салиентность считалась по НАСТОЯЩЕМУ действию, но открытые НПС его не видят —
  // ярлык «задет» оставляем только скрытым (они слышали), иначе планировщик получит повод дать
  // открытому НПС реакцию на невидимый для него стимул.
  const salienceByEntityId: ReadonlyMap<string, StorySalienceTag> = playerConcealed
    ? new Map([...rawSalienceByEntityId].filter(([entityId]) => concealedSet.has(entityId)))
    : rawSalienceByEntityId;
  const presentNpcs: StoryActiveNpc[] = presentNpcEntityIds.map((entityId) => ({
    entityId,
    label: npcByEntityId.get(entityId)?.label ?? entityId,
    initiative: npcByEntityId.get(entityId)?.persona.initiative ?? 'med',
    turnsSinceLastSpoke: input.turnsSinceLastSpokeByEntityId?.get(entityId) ?? null,
    salientInterest: salienceByEntityId.get(entityId) ?? null,
    agenda: input.agendaByEntityId?.get(entityId) ?? null,
    // Осознание сцены (Волна 1): наблюдаемая физика НПС компакт-тегами — планнер перестаёт
    // выбирать реактором «без сознания», не получая полного слоя conditions. ТОЛЬКО observable:
    // internal-состояния через beatHint планнера могли бы утечь другим НПС (фантом-файрвол).
    conditionTags: (shared.conditions?.[entityId] ?? [])
      .filter(isStoryConditionObservable)
      .map((condition) => `${condition.tag}${condition.severity ? ` (${condition.severity})` : ''}`),
    // Скрытое присутствие: планировщик (GM-сторона) знает, кто подслушивает, и не даёт ему слова
    // в открытом диалоге (см. инструкцию в story-v2-planner).
    concealed: concealedSet.has(entityId),
  }));
  // Читаемый состав сцены для планнера и rerank-запроса писателя: лейблы вместо сырых UUID,
  // игрок помечен «(игрок)» — раньше он в промпте планнера нигде не был расшифрован.
  const presentLabels = shared.present.map((entityId) => {
    const label = input.entityLabels?.get(entityId) ?? npcByEntityId.get(entityId)?.label ?? entityId;
    const marks = [
      entityId === (input.playerRoleEntityId ?? null) ? 'игрок' : null,
      concealedSet.has(entityId) ? 'скрыт — подслушивает' : null,
    ].filter((mark): mark is string => mark !== null);

    return marks.length > 0 ? `${label} (${marks.join('; ')})` : label;
  });

  // Именованный view: нужен и планировщику, и расчёту преэмпции (А3, повисшие вопросы).
  const plannerView = selectStoryPlannerSceneView(shared);
  let plannerTrace: StoryStageTrace | null = null;
  // B4/А1: в ambient-ходе держим мало инициаторов — кап = min(настройка сцены, STORY_AMBIENT_INITIATOR_CAP).
  const effectiveMaxReactors =
    input.ambient === true
      ? Math.min(input.maxReactors ?? STORY_AMBIENT_INITIATOR_CAP, STORY_AMBIENT_INITIATOR_CAP)
      : input.maxReactors;
  // Планировщик выбирает реагирующих среди present (dag = реакторы) и их порядок; адресованные —
  // гарантированный пол. Финальный активный набор — узлы dag (см. story-v2-planner).
  // Ф1 model roles: своя модель story-planner (если резолвер её собрал), иначе набор проекта.
  const plannerCall: StoryStageCall = input.plannerCall ?? {
    adapter: input.adapter,
    providerId: input.providerId,
    model: input.model,
    settings: input.settings,
  };
  const planner = await runStoryScenePlanner({
    adapter: plannerCall.adapter,
    providerId: plannerCall.providerId,
    model: plannerCall.model,
    settings: plannerCall.settings,
    plannerView,
    stimulus: publicStimulus,
    presentNpcs,
    presentLabels,
    addressedEntityIds,
    // Скрытый игрок: планировщику видно настоящее действие (GM-сторона), но он должен знать, что
    // открытые персонажи его НЕ воспринимают.
    ...(playerConcealed ? { stimulusConcealedFromScene: true } : {}),
    ...(effectiveMaxReactors === undefined ? {} : { maxReactors: effectiveMaxReactors }),
    ...(input.ambient === true ? { ambient: true } : {}),
    captureTrace: (trace) => {
      plannerTrace = trace;
    },
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  });
  const activeEntityIds = planner.dag.map((node) => node.npcEntityId);

  // beatHint для открытых НПС: если план упоминает скрытого (в любом падеже) — глушим. Применяется
  // и к промпту агента, и к его rerank-запросу: сырой хинт в запросе подтягивал бы память «про
  // скрытого» открытому НПС без текстовой опоры в его собственном ходе.
  const openBeatHint =
    planner.beatHint !== null && mentionsConcealed(planner.beatHint) ? null : planner.beatHint;

  // Per-NPC rerank: каждому активному НПС — свой top-k под его агенду/фокус.
  const npcQueryByEntityId = new Map(
    activeEntityIds.map((entityId) => [
      entityId,
      buildStoryNpcRerankQuery({
        agenda: formatStoryNpcAgenda(
          npcByEntityId.get(entityId),
          input.goalsByEntityId?.get(entityId) ?? [],
        ),
        currentThought: npcByEntityId.get(entityId)?.currentThought ?? null,
        drive: npcByEntityId.get(entityId)?.drive ?? null,
        beatHint: concealedSet.has(entityId) ? planner.beatHint : openBeatHint,
        // Скрытый игрок: запрос открытого НПС не должен нести невидимое для него действие.
        visibleAction: concealedSet.has(entityId)
          ? publicStimulus.visibleAction
          : openStimulus.visibleAction,
        addressees: collectStoryAddressees(input.npcs, entityId),
      }),
    ]),
  );
  const rerankByEntityId = await rerankStoryCandidatesForNpcs({
    reranker: input.reranker,
    selection,
    pool,
    topK,
    requests: activeEntityIds.map((entityId) => ({
      entityId,
      query: npcQueryByEntityId.get(entityId) ?? '',
      // № 9 п.2: глубина контекста — настройка этого НПС (диалог генерации), дефолт = глобальный topK.
      topK: npcByEntityId.get(entityId)?.retrievalTopK ?? topK,
    })),
  });

  // Память сцены с приватными слоями активных НПС: психика идёт отдельным subjectiveContextBlock,
  // а perceptionLog поднимается из снапшота прошлых ходов (петля «ход N пишет → ход N+1 читает»).
  const sceneMemory: StorySceneMemory = {
    shared,
    private: Object.fromEntries(
      activeEntityIds.map((entityId) => [
        entityId,
        buildStoryPrivateMemory(
          entityId,
          input.perceptionLogByEntityId?.get(entityId) ?? [],
          input.goalsByEntityId?.get(entityId) ?? [],
        ),
      ]),
    ),
  };

  const dependsOnByEntityId = new Map(
    planner.dag.map((node) => [node.npcEntityId, node]),
  );
  const orderedEntityIds = topologicalStoryNpcOrder(activeEntityIds, dependsOnByEntityId);
  const publicByEntityId = new Map<string, StoryNpcPublicOutput>();
  const npcPrivateProposals: StoryNpcPrivateProposal[] = [];
  const npcDebug: StoryV2NpcTurnDebug[] = [];

  for (const entityId of orderedEntityIds) {
    const npc = npcByEntityId.get(entityId);
    const fullSceneView = selectStoryDedicatedNpcSceneView(sceneMemory, entityId);

    if (npc === undefined || fullSceneView === null) {
      continue;
    }

    // Скрытый НПС видит всё (он подслушивает); открытый — срез без скрытых.
    const isConcealedNpc = concealedSet.has(entityId);
    const sceneView = isConcealedNpc ? fullSceneView : { ...fullSceneView, shared: openShared };

    const node = dependsOnByEntityId.get(entityId);
    const ancestorPublicOutputs = (node?.dependsOn ?? [])
      .map((dependencyId) => publicByEntityId.get(dependencyId))
      .filter((output): output is StoryNpcPublicOutput => output !== undefined);
    // № 9 п.3: семантический дедуп Top-K до сборки промпта — выбрасываем противоречивые перефразы
    // одного факта, выживает выше-ранговый. В живом ходе раньше дедупа по смыслу не было.
    const topKCandidates = dedupeStoryTopKCandidates(
      (rerankByEntityId.get(entityId)?.selected ?? []).map((entry) => entry.candidate),
    );
    let npcTrace: StoryStageTrace | null = null;
    // Приватный асайд для ЭТОГО НПС: адресован ему → полный текст (приватно); никому из адресованных
    // не является он, но асайды были → редактированное наблюдение (слов не разобрать); иначе — omit.
    const asidesForThisNpc = resolvedAsides.filter((aside) =>
      aside.addresseeEntityIds.includes(entityId),
    );
    const playerAside: StoryNpcAgentPlayerAside | undefined =
      asidesForThisNpc.length > 0
        ? { mode: 'addressed', text: asidesForThisNpc.map((aside) => aside.text).join('\n') }
        : resolvedAsides.length > 0
          ? {
              mode: 'observed',
              text: `${playerLabel} вполголоса говорит с ${[...new Set(allAsideAddresseeLabels)].join(', ')} — слов не разобрать.`,
            }
          : undefined;

    const outcome = await runStoryNpcAgent({
      // Ф1 model roles: свой вызов этого НПС (провайдер+модель+сэмплинг story-npc-<id>, если строка
      // задаёт модель; иначе набор проекта + сэмплинг-оверлей) — resolveStoryStageCall уже собрал его
      // в prepare (см. npc.call).
      adapter: npc.call.adapter,
      providerId: npc.call.providerId,
      model: npc.call.model,
      settings: npc.call.settings,
      ...(input.signal === undefined ? {} : { signal: input.signal }),
      persona: npc.persona,
      sceneView,
      subjectiveContextBlock: npc.subjectiveContextBlock,
      profileContextBlock: npc.profileContextBlock,
      locationEntityLabel: input.locationEntityLabel ?? null,
      absentEntityIds: isConcealedNpc ? absentEntityIds : openAbsentEntityIds,
      topK: topKCandidates,
      relationFacts: input.relationFactsByEntityId?.get(entityId) ?? [],
      ancestorPublicOutputs,
      stimulus: isConcealedNpc ? publicStimulus : openStimulus,
      ...(playerAside === undefined ? {} : { playerAside }),
      beatHint: isConcealedNpc ? planner.beatHint : openBeatHint,
      initiative: node?.initiative ?? false,
      // Скрытый игрок: открытым НПС — дайджест без его реплик (прошлые входы игрока не должны
      // выдавать, что он здесь); скрытым и при открытом игроке — полный.
      recentTranscript:
        !isConcealedNpc && playerConcealed
          ? input.recentTranscriptConcealedPlayer ?? input.recentTranscript
          : input.recentTranscript,
      ...(isConcealedNpc
        ? {
            selfConcealed: {
              anchor:
                shared.positions.find((entry) => entry.entityId === entityId)?.anchor ?? null,
            },
          }
        : {}),
      ...(input.entityLabels === undefined ? {} : { entityLabels: input.entityLabels }),
      captureTrace: (trace) => {
        npcTrace = trace;
      },
    });

    // Скрытый НПС, оставшийся скрытым (action и line null по контракту «остаться незамеченным»),
    // не даёт публичного выхода вовсе: даже visibleEmotion некому видеть. Его выход не попадает ни
    // потомкам по DAG, ни писателю (тому уйдёт блок «скрыто присутствует»). Непустой публичный
    // выход скрытого = сознательное раскрытие — идёт дальше как обычный.
    if (!isConcealedNpc || outcome.public.action !== null || outcome.public.line !== null) {
      publicByEntityId.set(entityId, outcome.public);
    }
    npcPrivateProposals.push(outcome.private);
    npcDebug.push({
      entityId,
      label: npc.label,
      status: outcome.status,
      topKCount: topKCandidates.length,
      query: npcQueryByEntityId.get(entityId) ?? '',
      public: outcome.public,
      proposal: outcome.private,
      trace: npcTrace,
      ...(outcome.error === undefined ? {} : { error: outcome.error }),
    });
  }

  // Порядок прозы для писателя — по порядку планировщика (orderedEntityIds).
  const npcPublicOutputs = orderedEntityIds
    .map((entityId) => publicByEntityId.get(entityId))
    .filter((output): output is StoryNpcPublicOutput => output !== undefined);

  // Скрытое присутствие: детерминированное раскрытие — скрытый произвёл публичный выход (его output
  // прошёл гейт выше). Сознательный акт по контракту агента («остаться скрытым = action/line null»).
  const revealedEntityIds = concealedEntityIds.filter((entityId) =>
    publicByEntityId.has(entityId),
  );
  const stillConcealedEntityIds = concealedEntityIds.filter(
    (entityId) => !publicByEntityId.has(entityId),
  );

  // Ф3 turn-taking: present-НПС, которых планировщик НЕ выбрал в этот ход — писателю отдельным блоком,
  // чтобы они не исчезали из кадра (и им не выдумывались реплики). Игрок сюда не попадает (не в npcs).
  // Скрытые сюда не входят: они не «молчат в кадре» — их в кадре нет (писателю уйдёт свой блок).
  const reactorSet = new Set(activeEntityIds);
  const silentNpcEntityIds = presentNpcEntityIds.filter(
    (entityId) => !reactorSet.has(entityId) && !concealedSet.has(entityId),
  );
  // Ф2→Ф3: смысловые адресаты (stimulusRead.targets), которых кап всё же оставил молчащими — писателю
  // как «к ним обратились напрямую», чтобы молчание задетого читалось битом, а не игнором.
  const semanticAddressedSet = new Set(planner.stimulusRead?.targets ?? []);
  const addressedSilentNpcEntityIds = silentNpcEntityIds.filter((entityId) =>
    semanticAddressedSet.has(entityId),
  );
  // B4/А3 (мягкая преэмпция): у кого из молчащих present-НПС «кипит повестка» (застой цели ≥ порога
  // или повис свой вопрос Ф5) — детерминированно, без LLM. Клиент подсветит это на кнопке «переждать»
  // (бейдж), не автоплей. Firewall: только label + вид повода (см. story-preemption).
  const danglingQuestionEntityIds = plannerView.openQuestions
    .map((question) => question.askedByEntityId)
    .filter((entityId): entityId is string => entityId !== undefined);
  const preemptionNudge = computeStoryPreemptionNudge({
    presentNpcs,
    reactorEntityIds: activeEntityIds,
    danglingQuestionEntityIds,
  });
  // Ф4: фоновые НПС (невербальная реакция без вызова агента) — планировщик их уже отобрал
  // (present − реакторы, кап). Агент для них не звался (не в dag); идут писателю пометкой «(фон)».
  // Скрытые в «фон» не попадают: фон — это ЗАМЕТНАЯ невербальная реакция, а заметный скрытый —
  // уже не скрытый.
  const backgroundNpcEntityIds = (planner.background ?? []).filter(
    (entityId) => !concealedSet.has(entityId),
  );
  // Ф7 turn-taking (schisming): связные компоненты реактор-DAG = параллельные разговоры. Писателю
  // отдаём их ТОЛЬКО при реальном расколе: ≥2 групп И хотя бы одна связана в разговор (≥2 членов).
  // Все-одиночки (нет ни одного ребра) — это НЕ схизм, а просто независимые реакторы (локальная
  // модель часто опускает рёбра) → не подаём, чтобы блок не сыпался ложно каждый ход.
  const conversationClusters = computeStoryConversationClusters(planner.dag);
  const schismingClusters =
    conversationClusters.length >= 2 && conversationClusters.some((cluster) => cluster.length >= 2)
      ? conversationClusters
      : undefined;
  // Ф5 (G-A) п.5: участники сетапа сцены, которых уже нет в present (ушли по ходу игры — нарративно
  // через 9a-departures прошлого хода или через OOC/пульт) — писателю отдельным блоком, чтобы он не
  // возвращал их в кадр по инерции прежней прозы/памяти. Тот же список, что и absentEntityIds
  // НПС-агентов выше (единый источник «кого физически нет»).
  const departedEntityIds = absentEntityIds;

  // Писатель всеведущ по замыслу (см. STEP 3): ему нужен ПОЛНЫЙ текст приватных асайдов, а не
  // редактированное наблюдение, — иначе рассказчик не сможет достоверно передать шёпот читателю.
  const writerOmniscientVisibleAction = [
    publicStimulus.visibleAction,
    ...resolvedAsides.map((aside) => `\n[Приватно, ${aside.addresseeLabels.join(', ')}]: ${aside.text}`),
  ]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join('\n');
  const writerStimulus = { ...publicStimulus, visibleAction: writerOmniscientVisibleAction };
  const writerRerankQuery = buildStoryWriterRerankQuery({
    beatHint: planner.beatHint,
    // Лейблы, не UUID: семантический запрос реранкера должен нести читаемые имена состава.
    present: presentLabels,
    visibleAction: writerOmniscientVisibleAction,
  });
  const writerRerank = await input.reranker.rerank({
    // Писатель всеведущ и реранкает нескоупленный пул, но секретные кандидаты (приватные связи —
    // секрет своего холдера) из его пула вырезаем, чтобы они не утекли в видимую прозу.
    query: writerRerankQuery,
    candidates: selectStoryCandidatesForNarrator(pool),
    selection,
    topK,
  });

  const writerTurnInstruction = buildStoryWriterTurnInstruction({
    sceneView: selectStoryWriterSceneView(shared),
    topK: writerRerank.selected.map((entry) => entry.candidate),
    npcPublicOutputs,
    silentNpcEntityIds,
    addressedSilentNpcEntityIds,
    backgroundNpcEntityIds,
    ...(schismingClusters === undefined ? {} : { conversationClusters: schismingClusters }),
    ...(departedEntityIds.length === 0 ? {} : { departedEntityIds }),
    ...(stillConcealedEntityIds.length === 0 ? {} : { concealedEntityIds: stillConcealedEntityIds }),
    ...(revealedEntityIds.length === 0 ? {} : { revealedEntityIds }),
    stimulus: writerStimulus,
    priorAssistantMessage: input.priorAssistantMessage,
    ...(input.entityLabels === undefined ? {} : { entityLabels: input.entityLabels }),
  });

  return {
    writerTurnInstruction,
    beatHint: planner.beatHint,
    npcPublicOutputs,
    npcPrivateProposals,
    presenceOverride,
    concealment:
      concealedEntityIds.length === 0
        ? null
        : { concealedEntityIds, revealedEntityIds },
    preemptionNudge,
    debug: {
      activeNpcEntityIds: activeEntityIds,
      candidatePoolSize: pool.length,
      sceneState: shared,
      presenceOverride,
      planner: { beatHint: planner.beatHint, dag: planner.dag, trace: plannerTrace },
      npcs: npcDebug,
      writer: { rerankQuery: writerRerankQuery, turnInstruction: writerTurnInstruction },
    },
  };
}

// Ростер для OOC-интерпретатора: имена/алиасы на резолв. Ф5 (G-A) п.6: набор — `participants ∪
// present` (не только present), чтобы модель могла ВЕРНУТЬ по имени персонажа сетапа, ушедшего по
// ходу игры (иначе имя не резолвится и OOC умеет только убирать, не возвращать). НПС берут имена из
// своей персоны; игрок — точным совпадением с playerRoleEntityId (не эвристикой «не НПС ⇒ игрок» —
// participants может нести и не-агентных статичных персонажей, которых игроком считать нельзя).
function buildStoryOocPresenceRoster(input: {
  readonly present: readonly string[];
  readonly participants: readonly string[];
  readonly npcByEntityId: ReadonlyMap<string, StoryV2Npc>;
  readonly entityLabels: ReadonlyMap<string, string> | undefined;
  readonly playerRoleEntityId: string | null;
}): StoryOocPresenceRosterEntry[] {
  const rosterEntityIds = [...new Set([...input.participants, ...input.present])];

  return rosterEntityIds.map((entityId) => {
    const npc = input.npcByEntityId.get(entityId);

    if (npc !== undefined) {
      const names = [...npc.names, npc.label].filter((name) => name.trim().length > 0);

      return { entityId, names: names.length > 0 ? names : [entityId], isPlayer: false };
    }

    const label = input.entityLabels?.get(entityId);
    const names = [label].filter(
      (name): name is string => typeof name === 'string' && name.trim().length > 0,
    );

    return {
      entityId,
      names: names.length > 0 ? names : [entityId],
      isPlayer: entityId === input.playerRoleEntityId,
    };
  });
}

function formatStoryNpcAgenda(
  npc: StoryV2Npc | undefined,
  sceneGoals: readonly string[],
): string {
  if (npc === undefined) {
    return '';
  }

  // Персона больше не держит стоящих целей (durable-карточка снята). Агенда для rerank-запроса
  // строится из активных целей на сцену (scene.goals); характер берётся из L1 через профиль.
  const parts = [...sceneGoals].filter((part) => part.trim().length > 0);

  return parts.length === 0 ? npc.label : parts.join('. ');
}

function collectStoryAddressees(npcs: readonly StoryV2Npc[], selfEntityId: string): string[] {
  return npcs.filter((npc) => npc.entityId !== selfEntityId).map((npc) => npc.label);
}

function buildStoryPrivateMemory(
  entityId: string,
  perceptionLog: readonly StoryScenePerceptionLogEntry[],
  goals: readonly string[],
): StoryScenePrivateMemory {
  return { entityId, perceptionLog, psyche: [], goals: [...goals], relationshipDeltas: [] };
}

// Топологический порядок активных НПС по DAG (deps идут раньше); DAG уже ацикличен после
// нормализации планировщика. Стабильный тай-брейк — порядок активного набора.
function topologicalStoryNpcOrder(
  activeEntityIds: readonly string[],
  nodesByEntityId: ReadonlyMap<string, { readonly dependsOn: readonly string[] }>,
): string[] {
  const remaining = new Set(activeEntityIds);
  const ordered: string[] = [];

  while (remaining.size > 0) {
    const ready = [...activeEntityIds].filter(
      (entityId) =>
        remaining.has(entityId) &&
        (nodesByEntityId.get(entityId)?.dependsOn ?? []).every((dep) => !remaining.has(dep)),
    );

    // Защита от зависших зависимостей (на случай рассинхрона): берём первый оставшийся.
    const batch = ready.length > 0 ? ready : [...activeEntityIds].filter((id) => remaining.has(id)).slice(0, 1);

    for (const entityId of batch) {
      ordered.push(entityId);
      remaining.delete(entityId);
    }
  }

  return ordered;
}

import {
  createEstimatedTokenizerRuntime,
  type TokenizerProfile,
  type TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { MessageRow, ProjectRow, SessionRow, StoryEntityRow } from '@main/db/schema';
import type { MemoryExtractionPolicy } from '@main/memory/memory-extraction-policy';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import {
  conversationErrorToStreamError,
  runProviderConversation,
  type ConversationStreamEvent,
} from '@main/runtime/conversation-runner';
import { mapMessage } from '@main/services/mappers';
import type { IpcResponse, JsonValue } from '@shared/ipc';
import {
  STORY_EXTRACTION_SAMPLING_CHAT_KEY,
  STORY_NARRATOR_SAMPLING_CHAT_KEY,
} from '@shared/story-stage-sampling';
import { parseMemorySettings } from '@shared/memory-settings';
import type { StoryAgenticInputSplit } from '@shared/story-agentic-input';
import {
  formatStorySceneActiveGoalTexts,
  storyMechanicsStateSchema,
  type StoryMechanicsState,
} from '@shared/story-state';
import { buildStoryCanonContext } from './story-canon-context';
import type { StoryCanonSemanticRetriever } from './story-canon-semantic-retriever';
import { hasStoryAgenticActors, readStoryAgenticActors } from './story-agentic-runtime';
import {
  validatePreparedStoryScene,
  validatePreparedStorySceneEntityRefs,
  type StoryRuntimeEntityRef,
} from './story-runtime-context';
import { assembleStoryRuntimeContextWithReport } from './story-runtime-assembly';
import {
  buildStoryRuntimeProfileContext,
  collectStoryProfileContextSceneEntityIds,
  loadStoryRuntimeProfileFields,
} from './story-runtime-profile-context';
import {
  loadProjectStoryEntities,
  mapStoryEntityRefs,
  resolveStoryResponsePlan,
  resolveTokenizerProfile,
  type StoryRuntimeResponsePlan,
} from './story-runtime-setup';
import { loadOrCreateCurrentStoryStateSnapshot } from './story-runtime-state';
import { updateStoryV2SubjectiveProposalMetadata } from './story-runtime-narrator-subjective-v2';
import {
  createStoryNarratorTraceRecorder,
  persistStoryTraceSafely,
  recordStoryTraceContextAssembly,
  recordStoryTraceProviderError,
  recordStoryTraceProviderRequest,
  recordStoryTraceProviderResponse,
  recordStoryV2TraceGraph,
} from './story-runtime-narrator-trace';
import {
  recordStoryContextAssemblyJournal,
  recordStoryMemoryExtractionPolicyFailureJournal,
  recordStorySceneContinuityFailureJournal,
  recordStorySceneExtractV2FailureJournal,
  type StoryRuntimeJournal,
} from './story-runtime-narrator-journal';
import {
  buildStorySceneContinuityDelta,
  extractStorySceneContinuity,
} from './story-scene-continuity-extractor';
import {
  buildStorySceneStateDelta,
  extractStorySceneState,
  type ExtractStorySceneStateResult,
} from './story-scene-extract';
import {
  mergeStoryPresenceOverrideIntoDelta,
  type StoryOocPresenceOverride,
} from './story-ooc-presence';
import type { StoryReranker } from './story-reranker';
import type { StoryTurnV2Debug } from './story-turn-v2-pipeline';
import { prepareStoryV2Turn } from './story-turn-v2-prepare';
import { resolveStoryStageCall, type StoryStageCall } from './story-stage-model-selection';
import { formatStoryRecentTranscriptDigest } from './story-recent-transcript';
import {
  buildStoryV2PerceptionDeltas,
  withStoryV2ConcealmentFallback,
  withStoryV2PerceptionDeltas,
  withStoryV2SpokeDeltas,
} from './story-v2-perception-log';
import { isStoryTurnAbort, StoryTurnCancelledError } from './story-turn-cancellation';
import {
  toStoryPublicPlayerStimulus,
  type StoryPublicPlayerStimulus,
} from '@shared/story-turn-firewall';
import type {
  StoryNpcPrivateProposal,
  StoryNpcPublicOutput,
  StorySceneSharedMemory,
} from '@shared/story-scene-memory';
import { validateStoryNarratorOutput } from './story-runtime-narrator-output-guardrails';
import { updateStoryNarrativeQualityMetadata } from './story-runtime-narrator-quality-metadata';
import {
  projectStoryMessagesForPublicTranscript,
  projectStoryUserInput,
} from './story-message-projection';

export type StoryRuntimeEventEmitter = (event: ConversationStreamEvent) => void;

export type StoryRuntimeContextDependencies = {
  readonly memoryExtractionPolicy?: MemoryExtractionPolicy;
  readonly storyCanonSemanticRetriever?: StoryCanonSemanticRetriever;
  readonly storyReranker?: StoryReranker;
  readonly tokenizerRuntime?: TokenizerRuntime;
  readonly traceMode?: 'production' | 'development';
};

export type { StoryRuntimeJournal } from './story-runtime-narrator-journal';

type StoryResponsePlan = StoryRuntimeResponsePlan;

type StoryV2PostTurnContext = {
  readonly shared: StorySceneSharedMemory;
  readonly stimulus: StoryPublicPlayerStimulus;
  readonly npcPublicOutputs: readonly StoryNpcPublicOutput[];
  readonly npcPrivateProposals: readonly StoryNpcPrivateProposal[];
  readonly entityLabels: ReadonlyMap<string, string>;
  // entityId → собственное имя персонажа (attributes.name). Резолвер who→id в 9a-экстракте
  // сопоставляет имя из прозы с персонажем, а не с одноимённым правилом/квестом кодекса.
  readonly entityNames: ReadonlyMap<string, string>;
  readonly turnIndex: number;
  // Ф1 turn-taking: монотонный счётчик ходов сцены до этого хода (шкала для spokeLog/turnsSinceLastSpoke).
  readonly turnCount: number;
  // Активные цели на сцену на холдера (из снапшота до хода). 9a-экстракт видит их, чтобы закрывать
  // достигнутые/брошенные цели (Ф4.3).
  readonly goalsByEntityId: ReadonlyMap<string, readonly string[]>;
  // #B: OOC-переопределение присутствия/локации этого хода (null — без изменений). Вкладывается в
  // дельту снапшота, чтобы новый состав/место держались между ходами.
  readonly presenceOverride: StoryOocPresenceOverride | null;
  // Ф5 (G-A): чей это игрок-персонаж — 9a-departures не удаляют его нарративным «уходом» (тот же гард,
  // что и у OOC-канала). null — сцена без игрока (ambient/нет playerRoleEntityId в сетапе).
  readonly playerRoleEntityId: string | null;
  // Осознание сцены (Волна 2): полный известный ростер сцены (participants ∪ actors) — скоуп
  // резолва arrivals в 9a (возврат/вход по имени резолвится шире present, но только в известных).
  readonly sceneRosterEntityIds: readonly string[];
  // Скрытое присутствие: пост-OOC набор скрытых хода + детерминированные раскрытия («скрытый
  // публично заговорил»). null — скрытых в ходе не было. 9a строит финальный concealedPresent
  // поверх этого; при фейле экстракта детерминированные раскрытия применяются fallback-дельтой.
  readonly concealment: {
    readonly concealedEntityIds: readonly string[];
    readonly revealedEntityIds: readonly string[];
  } | null;
};

export async function createStoryNarratorResponse(input: {
  readonly repositories: Repositories;
  readonly adapterRegistry: ProviderAdapterRegistry;
  readonly contextDependencies: StoryRuntimeContextDependencies;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly userMessage: MessageRow;
  readonly emit: StoryRuntimeEventEmitter;
  // Сигнал отмены хода («Стоп»): прокидывается в стрим прозы и v2-пайплайн; при обрыве ход
  // откатывается (см. story-turn-cancellation).
  readonly signal?: AbortSignal;
  readonly responsePlan?: StoryResponsePlan;
  readonly runId?: string;
  readonly journal?: StoryRuntimeJournal;
  readonly transientInstruction?: string;
  readonly storyEntities?: readonly StoryEntityRow[];
  readonly storyEntityRefs?: readonly StoryRuntimeEntityRef[];
  // B4/А1 (автономия): ambient-ход — сцена движется сама (нет реплики игрока). Планировщик выбирает
  // инициатора по повестке (агенда А0 / молчание Ф1 / повис Ф5). Гейт: только agentic-путь (v2).
  readonly ambient?: boolean;
}): Promise<IpcResponse<'storyRuntime:sendTurn'>> {
  const responsePlan =
    input.responsePlan ??
    (await resolveStoryResponsePlan(input.repositories, input.project, input.session));
  const { provider, chatModel } = responsePlan.modelSelection;
  const runId = input.runId ?? createId();
  const preparedSceneContext = validatePreparedStoryScene({
    project: input.project,
    session: input.session,
  });
  const inputProjection = projectStoryUserInput(input.userMessage.content);
  const inputSplit: StoryAgenticInputSplit = {
    rawInput: inputProjection.rawInput,
    playerAction: inputProjection.playerAction,
    playerSelfReport: inputProjection.playerSelfReport,
    oocDirective: inputProjection.oocDirective,
    privateAsides: inputProjection.privateAsides,
  };
  const agenticActors = readStoryAgenticActors(preparedSceneContext.sceneSetup);
  const isAgenticRuntime = hasStoryAgenticActors(preparedSceneContext.sceneSetup);
  // Turn-loop v2 owns the agentic (NPC) path when a reranker is wired; the legacy
  // planner -> character-agents -> composer path stays only as the fallback.
  const useV2 = isAgenticRuntime && input.contextDependencies.storyReranker !== undefined;
  // B4/А1: ambient-ход имеет смысл только на agentic-пути v2 (там планировщик отбирает инициатора по
  // повестке). На legacy-сцене (нет НПС-акторов/реранкера) двигать сцену без реплики игрока нечем —
  // fail-loud с внятной причиной, а не молчаливый пустой ход.
  if (input.ambient === true && !useV2) {
    throw new RangeError(
      'Ambient-ход (сцена сама) доступен только в agentic-сцене с НПС-акторами и настроенным реранкером.',
    );
  }
  const runtimeUserMessage = {
    ...input.userMessage,
    content: inputProjection.publicTranscript,
  } satisfies MessageRow;
  const stateBeforeSnapshot = await loadOrCreateCurrentStoryStateSnapshot({
    repositories: input.repositories,
    project: input.project,
    session: input.session,
    stateContext: preparedSceneContext,
  });
  const stateBefore = storyMechanicsStateSchema.parse(stateBeforeSnapshot.state_json);
  const assistantMetadata = {
    runId,
    providerId: provider.id,
    providerKind: provider.kind,
    modelId: chatModel.id,
    modelName: chatModel.display_name,
    providerModelId: chatModel.provider_model_id,
    story: { mode: 'interactive-story', turnKind: 'narrator' },
  };
  const assistantStreamingMessage =
    await input.repositories.messages.createStreamingAssistantMessage({
      projectId: input.project.id,
      sessionId: input.session.id,
      metadata: assistantMetadata,
      requireStoryScenePlayable: true,
    });
  const traceRecorder = createStoryNarratorTraceRecorder({
    traceMode: input.contextDependencies.traceMode ?? 'production',
    projectId: input.project.id,
    sessionId: input.session.id,
    runId,
    assistantMessageId: assistantStreamingMessage.id,
    userMessage: input.userMessage,
    modelSelection: responsePlan.modelSelection,
    variant: useV2 ? 'v2' : 'legacy',
  });

  input.emit({
    type: 'started',
    runId,
    projectId: input.project.id,
    sessionId: input.session.id,
    userMessage: mapMessage(input.userMessage),
    assistantMessage: mapMessage(assistantStreamingMessage),
  });

  let adapter: ProviderAdapter;
  let providerMessages: ProviderChatMessage[];
  let tokenizerRuntime: TokenizerRuntime;
  let tokenizerProfile: TokenizerProfile;
  let providerSettings: JsonValue;
  let assistantMessageForRunner = assistantStreamingMessage;
  let storyEntityRefs: readonly StoryRuntimeEntityRef[];
  let storyProfileContext: string | null;
  let v2PostTurnContext: StoryV2PostTurnContext | null = null;
  // Hoisted out of the try so the end-of-turn v2 trace build (which also needs the post-prose 9a/9b
  // extracts) can read the typed planner/NPC/writer debug. writerErrored gates that build: on a
  // writer stream failure the legacy providerError node already records the failure instead.
  let v2TraceDebug: StoryTurnV2Debug | null = null;
  let writerErrored = false;

  try {
    adapter = input.adapterRegistry.get(provider.kind);
    const recentMessages = await input.repositories.messages.listRecentMessages(
      input.session.id,
      50,
    );
    const publicRecentMessages = projectStoryMessagesForPublicTranscript(recentMessages);
    const recentTranscriptDigest = useV2
      ? // Exclude this turn's user + assistant messages: the player's current action is fed
        // separately as the explicit stimulus, so keeping it here would duplicate it.
        formatStoryRecentTranscriptDigest(publicRecentMessages, [
          assistantStreamingMessage.id,
          input.userMessage.id,
        ])
      : '';
    // Скрытое присутствие: вариант дайджеста БЕЗ реплик игрока — открытым НПС, пока персонаж
    // игрока скрыт (его прошлые входы выдали бы, что он здесь). Пайплайн выбирает вариант per-NPC.
    const recentTranscriptConcealedPlayerDigest = useV2
      ? formatStoryRecentTranscriptDigest(
          publicRecentMessages.filter((message) => message.role !== 'user'),
          [assistantStreamingMessage.id, input.userMessage.id],
        )
      : '';
    providerSettings = decodeJson<JsonValue>(provider.settings_json);
    tokenizerRuntime =
      input.contextDependencies.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
    tokenizerProfile = resolveTokenizerProfile(chatModel);
    const storyEntities =
      input.storyEntities ?? (await loadProjectStoryEntities(input.repositories, input.project));
    storyEntityRefs = input.storyEntityRefs ?? mapStoryEntityRefs(storyEntities);
    validatePreparedStorySceneEntityRefs({
      sceneSetup: preparedSceneContext.sceneSetup,
      storyEntityRefs,
    });
    const storyProfileFields = await loadStoryRuntimeProfileFields({
      kindIds: storyEntities.map((entity) => entity.kind_id),
      projectId: input.project.id,
      repositories: input.repositories,
    });

    storyProfileContext = buildStoryRuntimeProfileContext({
      entities: storyEntities,
      profileFields: storyProfileFields,
      sceneEntityIds: collectStoryProfileContextSceneEntityIds(preparedSceneContext.sceneSetup),
    });
    const v2Result =
      useV2 && input.contextDependencies.storyReranker !== undefined
        ? await prepareStoryV2Turn({
            repositories: input.repositories,
            adapter,
            adapterRegistry: input.adapterRegistry,
            providerId: provider.id,
            model: chatModel.provider_model_id,
            settings: providerSettings,
            reranker: input.contextDependencies.storyReranker,
            project: input.project,
            session: input.session,
            sceneSetup: preparedSceneContext.sceneSetup,
            state: stateBefore,
            storyEntityRefs,
            storyEntities,
            storyProfileFields,
            inputSplit,
            publicRecentMessages,
            currentAssistantMessageId: assistantStreamingMessage.id,
            recentTranscript: recentTranscriptDigest,
            recentTranscriptConcealedPlayer: recentTranscriptConcealedPlayerDigest,
            ...(input.ambient === true ? { ambient: true } : {}),
            ...(input.signal === undefined ? {} : { signal: input.signal }),
            ...(input.journal === undefined ? {} : { journal: input.journal }),
          })
        : null;
    if (v2Result !== null) {
      // Carry the v2 turn context out of the try so the background extracts (steps 9a/9b) can
      // write the scene state back to the snapshot and the NPC psyche into the review queue once
      // the prose is finalized.
      v2TraceDebug = v2Result.debug;
      v2PostTurnContext = {
        shared: v2Result.debug.sceneState,
        stimulus: toStoryPublicPlayerStimulus(inputSplit),
        npcPublicOutputs: v2Result.npcPublicOutputs,
        npcPrivateProposals: v2Result.npcPrivateProposals,
        entityLabels: new Map(storyEntityRefs.map((ref) => [ref.id, ref.label])),
        entityNames: new Map(
          storyEntityRefs
            .filter((ref): ref is StoryRuntimeEntityRef & { name: string } =>
              typeof ref.name === 'string' && ref.name.trim().length > 0,
            )
            .map((ref) => [ref.id, ref.name]),
        ),
        turnIndex: stateBefore.scene.beats?.length ?? 0,
        turnCount: stateBefore.scene.turnCount ?? 0,
        goalsByEntityId: buildStoryV2GoalsByEntityId(stateBefore.scene.goals),
        presenceOverride: v2Result.presenceOverride,
        concealment: v2Result.concealment,
        playerRoleEntityId: preparedSceneContext.sceneSetup.playerRoleEntityId,
        sceneRosterEntityIds: [
          ...new Set([
            ...preparedSceneContext.sceneSetup.participants,
            ...agenticActors.map((actor) => actor.entityId),
          ]),
        ],
      };
    }
    if (v2Result !== null) {
      const v2Metadata = mergeStoryV2Metadata(readMessageMetadata(assistantMessageForRunner), {
        ...v2Result.debug,
        beatHint: v2Result.beatHint,
        writer: {
          ...v2Result.debug.writer,
          status: 'pending',
          modelId: chatModel.id,
          providerModelId: chatModel.provider_model_id,
        },
      });
      // B4/А3: молчащий present-НПС с «кипящей» повесткой → на story.ambientNudge (sibling turnKind,
      // проверенно доставляемый клиенту путь). Только метаданные (label + вид повода), firewall-чисто.
      const v2Story = isRecord(v2Metadata.story) ? v2Metadata.story : {};
      assistantMessageForRunner = await input.repositories.messages.updateMessage({
        id: assistantStreamingMessage.id,
        metadata: {
          ...v2Metadata,
          story: { ...v2Story, ambientNudge: v2Result.preemptionNudge },
        },
      });
    }
    const storyCanonContext = await buildStoryCanonContext({
      repositories: input.repositories,
      project: input.project,
      session: input.session,
      entities: storyEntities,
      semanticQuery: buildTurnStoryCanonSemanticQuery(runtimeUserMessage),
      ...(input.contextDependencies.storyCanonSemanticRetriever === undefined
        ? {}
        : { semanticRetriever: input.contextDependencies.storyCanonSemanticRetriever }),
    });
    const agenticWriterInstructionMessage =
      v2Result === null
        ? null
        : ({
            role: 'user',
            content: v2Result.writerTurnInstruction,
          } as const satisfies ProviderChatMessage);
    const directorOocInstruction =
      agenticWriterInstructionMessage !== null || inputProjection.directorOoc.trim().length === 0
        ? null
        : `Режиссерская инструкция пользователя для текущего хода: ${inputProjection.directorOoc}`;
    const transientInstructionMessage =
      input.transientInstruction === undefined &&
      agenticWriterInstructionMessage === null &&
      directorOocInstruction === null
        ? null
        : ({
            role: 'user',
            content: [
              input.transientInstruction === undefined
                ? null
                : `Инструкция для перегенерации ответа: ${input.transientInstruction}`,
              directorOocInstruction,
              agenticWriterInstructionMessage?.content,
            ]
              .filter((entry): entry is string => entry !== null && entry !== undefined)
              .join('\n\n'),
          } as const satisfies ProviderChatMessage);
    const context = await assembleStoryRuntimeContextWithReport({
      project: input.project,
      session: input.session,
      // v2 feeds the writer a single prior message inside the turn instruction, so the
      // bulk recent-transcript window is suppressed to keep per-turn input near-constant.
      recentMessages: v2Result !== null ? [] : publicRecentMessages,
      selectedModelContextWindow: chatModel.context_window,
      tokenizerRuntime,
      tokenizerProfile,
      state: stateBefore,
      characterAgentIntents: [],
      storyEntityRefs,
      storyProfileContext,
      storyCanonContextMessage: storyCanonContext.message,
      ...(transientInstructionMessage === null ? {} : { transientInstructionMessage }),
    });
    providerMessages = context.messages;
    await recordStoryContextAssemblyJournal(input.journal, {
      project: input.project,
      session: input.session,
      providerId: provider.id,
      runId,
      modelSelection: responsePlan.modelSelection,
      report: context.report,
      storyCanonContext,
    });
    if (!useV2) {
      // v2 builds its own pipeline graph (RAG → planner → NPC → writer → extraction) at the end
      // of the turn; the legacy context/provider nodes only describe the writer call.
      recordStoryTraceContextAssembly(traceRecorder, {
        modelSelection: responsePlan.modelSelection,
        report: context.report,
      });
      recordStoryTraceProviderRequest(traceRecorder, {
        messages: providerMessages,
        modelSelection: responsePlan.modelSelection,
        providerSettings,
        runId,
      });
    }
  } catch (error) {
    // «Стоп» во время подготовки хода (RAG/планировщик/НПС): это не ошибка, а отмена — откатываем
    // недописанный ответ и не помечаем его failed, чтобы клиент сделал чистый rollback.
    if (isStoryTurnAbort(input.signal, error)) {
      await discardStoryCancelledAssistantMessage(input.repositories, assistantStreamingMessage);
      throw new StoryTurnCancelledError();
    }

    const streamError = conversationErrorToStreamError(error);
    const currentAssistantMessage =
      (await input.repositories.messages.getMessage(assistantStreamingMessage.id)) ??
      assistantStreamingMessage;

    await input.repositories.messages.updateMessage({
      id: assistantStreamingMessage.id,
      content: currentAssistantMessage.content,
      status: 'error',
      metadata: {
        ...assistantMetadata,
        ...readMessageMetadata(currentAssistantMessage),
        runId,
        error: streamError,
      },
    });

    input.emit({
      type: 'failed',
      runId,
      projectId: input.project.id,
      sessionId: input.session.id,
      assistantMessageId: assistantStreamingMessage.id,
      error: streamError,
    });

    recordStoryTraceProviderError(traceRecorder, {
      error,
      partialContent: '',
      modelSelection: responsePlan.modelSelection,
      runId,
    });
    await persistStoryTraceSafely(input.repositories, traceRecorder);

    throw error;
  }

  // Рассказчик (story-narrator, Ф1 model roles): своя модель+sampling поверх модели проекта для
  // стрима прозы. Нет строки ИЛИ строка не задаёт модель → модель проекта (+ сэмплинг-оверлей, если
  // строка есть) — байт-в-байт прежнее поведение; и легаси-нарратор, и v2-писатель используют его
  // одинаково (runProviderConversation ниже — общий вызов для обоих путей). Строка задаёт модель →
  // своя пара провайдер+модель (fail-soft на протухшей строке — см. resolveStoryStageCall).
  const narratorSamplingRow = await input.repositories.projectAiChatSettings.getSettings({
    projectId: input.project.id,
    chatKey: STORY_NARRATOR_SAMPLING_CHAT_KEY,
  });
  const narratorCall = await resolveStoryStageCall({
    repositories: input.repositories,
    adapterRegistry: input.adapterRegistry,
    ...(input.journal === undefined ? {} : { journal: input.journal }),
    stageRow: narratorSamplingRow,
    fallback: {
      adapter,
      providerId: provider.id,
      model: chatModel.provider_model_id,
      settings: providerSettings,
    },
  });

  const result = await runProviderConversation({
    repositories: input.repositories,
    adapter: narratorCall.adapter,
    runId,
    userMessage: input.userMessage,
    assistantMessage: assistantMessageForRunner,
    providerInput: {
      providerId: narratorCall.providerId,
      model: narratorCall.model,
      messages: providerMessages,
      settings: narratorCall.settings,
    },
    tokenizerRuntime,
    // Бюджет контекста писателя (сколько сообщений влезает) должен считаться токенизатором ЕГО
    // модели, а не проектной, когда narratorCall резолвил свою модель (см. StoryStageCall.tokenizerProfile).
    tokenizerProfile: narratorCall.tokenizerProfile ?? tokenizerProfile,
    emit: input.emit,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
    emitStarted: false,
    onProviderResponse: async ({ content }) => {
      if (useV2) {
        // The v2 writer node (with prose output) is recorded by the end-of-turn graph build.
        return;
      }

      recordStoryTraceProviderResponse(traceRecorder, {
        content,
        modelSelection: responsePlan.modelSelection,
        runId,
      });
      await persistStoryTraceSafely(input.repositories, traceRecorder);
    },
    onProviderError: async ({ partialContent, streamError }) => {
      writerErrored = true;
      recordStoryTraceProviderError(traceRecorder, {
        error: streamError,
        partialContent,
        modelSelection: responsePlan.modelSelection,
        runId,
      });
      await persistStoryTraceSafely(input.repositories, traceRecorder);
    },
    validateCompletedContent: validateCompletedStoryNarratorContent,
  }).catch(async (error: unknown) => {
    // «Стоп» во время стрима прозы: откатываем недописанный ответ и не помечаем его failed —
    // клиент сделает чистый rollback хода.
    if (isStoryTurnAbort(input.signal, error)) {
      await discardStoryCancelledAssistantMessage(input.repositories, assistantStreamingMessage);
      throw new StoryTurnCancelledError();
    }

    throw error;
  });
  let completedAssistantMessage =
    (await input.repositories.messages.getMessage(result.assistantMessage.id)) ??
    assistantStreamingMessage;
  completedAssistantMessage = await updateStoryNarrativeQualityMetadata({
    repositories: input.repositories,
    assistantMessage: completedAssistantMessage,
  });
  if (useV2) {
    completedAssistantMessage = await input.repositories.messages.updateMessage({
      id: completedAssistantMessage.id,
      metadata: mergeStoryV2Metadata(readMessageMetadata(completedAssistantMessage), {
        writer: {
          status: 'complete',
          modelId: chatModel.id,
          providerModelId: chatModel.provider_model_id,
          contentLength: completedAssistantMessage.content.length,
        },
      }),
    });
  }
  // Ф1 model roles: постадийная экстракция (9a сцена + 9b психика) — одна роль story-extraction на
  // оба прохода после прозы (у 9b есть несколько параллельных под-вызовов per-holder, все едут на
  // этой же модели). Резолвится только когда v2-извлечение реально нужно (v2PostTurnContext !== null).
  const extractionCall: StoryStageCall | null =
    useV2 && v2PostTurnContext !== null
      ? await resolveStoryStageCall({
          repositories: input.repositories,
          adapterRegistry: input.adapterRegistry,
          ...(input.journal === undefined ? {} : { journal: input.journal }),
          stageRow: await input.repositories.projectAiChatSettings.getSettings({
            projectId: input.project.id,
            chatKey: STORY_EXTRACTION_SAMPLING_CHAT_KEY,
          }),
          fallback: {
            adapter,
            providerId: provider.id,
            model: chatModel.provider_model_id,
            settings: providerSettings,
          },
        })
      : null;
  // v2 pass 9b: NPC durable psyche is extracted from the FINAL PROSE (the v2 agent returns only
  // public output), review-gated through the shared subjective machinery. Non-agentic scenes have
  // no AI characters, so they get no subjective extraction. extractionCall !== null здесь эквивалентно
  // `useV2 && v2PostTurnContext !== null` (см. его резолюцию выше) — явно ради TS narrowing.
  let assistantMessage =
    useV2 && v2PostTurnContext !== null && extractionCall !== null
      ? await updateStoryV2SubjectiveProposalMetadata({
          repositories: input.repositories,
          adapter: extractionCall.adapter,
          providerId: extractionCall.providerId,
          model: extractionCall.model,
          settings: extractionCall.settings,
          project: input.project,
          session: input.session,
          userMessage: input.userMessage,
          assistantMessage: completedAssistantMessage,
          turnRunId: runId,
          storyEntityRefs,
          holderEntityIds: agenticActors
            .filter((actor) => actor.controller === 'ai-personal')
            .map((actor) => actor.entityId),
          presentEntityIds: [
            ...new Set([
              ...preparedSceneContext.sceneSetup.participants,
              ...agenticActors.map((actor) => actor.entityId),
            ]),
          ],
          npcPrivateProposals: v2PostTurnContext.npcPrivateProposals,
          inputSplit,
          entityLabels: v2PostTurnContext.entityLabels,
          // B5: канал `(Я:)` → durable-психика персонажа игрока. Берём первого player-актёра.
          playerSelfReportHolderEntityId:
            agenticActors.find((actor) => actor.controller === 'player')?.entityId ?? null,
          // Абортированный ход не коммитит write-back'и (гонка с каскадом отката перегенерации).
          ...(input.signal === undefined ? {} : { signal: input.signal }),
        })
      : completedAssistantMessage;
  // extractionCall !== null здесь эквивалентно `useV2 && v2PostTurnContext !== null` (см. его
  // резолюцию выше) — оставлено явно ради TS narrowing на extractionCall.*, а не как отдельное условие.
  if (useV2 && v2PostTurnContext !== null && extractionCall !== null) {
    // v2 owns scene-state write-back: the 2-pass extract replaces the legacy continuity pass and
    // accumulates beats/openQuestions/positions across turns (the drift fix).
    assistantMessage = await updateStoryV2SceneStateSafely({
      repositories: input.repositories,
      journal: input.journal,
      adapter: extractionCall.adapter,
      providerId: extractionCall.providerId,
      model: extractionCall.model,
      settings: extractionCall.settings,
      runId,
      projectId: input.project.id,
      sessionId: input.session.id,
      userMessageId: input.userMessage.id,
      assistantMessage,
      context: v2PostTurnContext,
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
  } else {
    await updateStorySceneContinuitySafely({
      repositories: input.repositories,
      journal: input.journal,
      adapter,
      providerId: provider.id,
      model: chatModel.provider_model_id,
      settings: providerSettings,
      runId,
      projectId: input.project.id,
      sessionId: input.session.id,
      userMessageId: input.userMessage.id,
      assistantMessageId: assistantMessage.id,
      currentState: stateBefore,
      storyEntityRefs,
      playerAction: inputSplit.playerAction,
      narratorProse: assistantMessage.content,
    });
  }
  if (useV2 && v2TraceDebug !== null && !writerErrored) {
    // Build + persist the full v2 pipeline graph once both extracts (9a/9b) have written their
    // traces into the message metadata. upsertTrace keys on assistantMessageId, so this overwrites
    // any streaming-time persist with the complete graph.
    const finalMetadata = readMessageMetadata(assistantMessage);
    const finalStory = isRecord(finalMetadata.story) ? finalMetadata.story : {};
    const finalV2 = isRecord(finalStory.v2) ? finalStory.v2 : {};

    recordStoryV2TraceGraph(traceRecorder, {
      debug: v2TraceDebug,
      writerOutput: assistantMessage.content,
      writerModel: { providerId: narratorCall.providerId, model: narratorCall.model },
      extractMetadata: finalV2.extract,
      subjectiveExtractMetadata: finalV2.subjectiveExtract,
    });
    await persistStoryTraceSafely(input.repositories, traceRecorder);
  }
  const memorySettings = parseMemorySettings(
    await input.repositories.appSettings.get('memorySettings'),
  );
  const memoryExtractionInput = {
    projectId: input.project.id,
    sessionId: input.session.id,
    runId,
    userMessageId: input.userMessage.id,
    assistantMessageId: assistantMessage.id,
    memoryEnabled:
      preparedSceneContext.projectSettings.memoryEnabled &&
      memorySettings.automaticExtractionEnabled,
    source: 'story-narrator-turn',
    candidateScopeType: 'session',
    // Ф-M2: воспринявшие ход (участники сцены + актёры, включая игрока) — reach новой памяти.
    perceiverEntityIds: [
      ...new Set([
        ...preparedSceneContext.sceneSetup.participants,
        ...agenticActors.map((actor) => actor.entityId),
      ]),
    ],
  } as const;

  // Откат перегенерации: постановка джоба awaited (сама экстракция всё равно асинхронна в
  // воркере) — иначе быстрый ретрай гонялся с fire-and-forget-постановкой на границе хода.
  await runStoryMemoryExtractionPolicySafely(
    input.contextDependencies.memoryExtractionPolicy,
    input.journal,
    memoryExtractionInput,
  );

  return {
    ...result,
    assistantMessage: mapMessage(assistantMessage),
  };
}

// «Стоп»: недописанный ответ нарратора удаляется из истории (best-effort). Обычно снапшот/дельта
// ещё не записаны (извлечение не дошло), но на границе аборта возможна гонка «applyDelta успел
// до отмены» — усечение цепочки снимает и этот хвост (no-op, когда ветка ничего не писала).
async function discardStoryCancelledAssistantMessage(
  repositories: Repositories,
  assistantMessage: MessageRow,
): Promise<void> {
  try {
    await repositories.storyState.truncateForDiscardedMessages({
      projectId: assistantMessage.project_id,
      sessionId: assistantMessage.session_id,
      discardedAssistantMessageIds: [assistantMessage.id],
    });
  } catch {
    // best-effort: гонка/недоступность состояния не должна мешать убрать само сообщение.
  }

  try {
    await repositories.messages.deleteMessage({
      id: assistantMessage.id,
      sessionId: assistantMessage.session_id,
    });
  } catch {
    // best-effort: даже если удалить не удалось, ход не должен падать с другой ошибкой.
  }
}

// Активные цели на сцену на холдера из снапшота (до хода) → тексты, для подсказки 9a-экстракту.
function buildStoryV2GoalsByEntityId(
  goals: StoryMechanicsState['scene']['goals'],
): ReadonlyMap<string, readonly string[]> {
  const byEntityId = new Map<string, readonly string[]>();

  for (const [entityId, entries] of Object.entries(goals ?? {})) {
    const texts = formatStorySceneActiveGoalTexts(entries);

    if (texts.length > 0) {
      byEntityId.set(entityId, texts);
    }
  }

  return byEntityId;
}

async function updateStoryV2SceneStateSafely(input: {
  readonly repositories: Repositories;
  readonly journal: StoryRuntimeJournal | undefined;
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly runId: string;
  readonly projectId: string;
  readonly sessionId: string;
  readonly userMessageId: string;
  readonly assistantMessage: MessageRow;
  readonly context: StoryV2PostTurnContext;
  // Аборт хода (гонка с каскадом отката): абортированный ход не коммитит write-back'и.
  readonly signal?: AbortSignal;
}): Promise<MessageRow> {
  let trace: { systemPrompt: string; userPrompt: string; rawResponse: string } | null = null;

  if (isStoryTurnAbort(input.signal)) {
    return input.assistantMessage;
  }

  // Осознание сцены (Волна 2, D3): LLM-экстракт — best-effort. Раньше его фейл (не-ok/throw)
  // ранним return'ом молча ронял ВСЮ дельту хода, включая детерминированные части — уже
  // применённый OOC-override (автор убрал персонажа — тот «вернулся» на следующем ходу),
  // spokeLog/turnCount и perceptionLog. Теперь детерминированная дельта применяется ВСЕГДА,
  // LLM-часть — поверх, когда экстракт удался.
  let extractResult: ExtractStorySceneStateResult;

  try {
    extractResult = await extractStorySceneState({
      adapter: input.adapter,
      providerId: input.providerId,
      model: input.model,
      settings: input.settings,
      ...(input.signal === undefined ? {} : { signal: input.signal }),
      shared: input.context.shared,
      stimulus: input.context.stimulus,
      npcPublicOutputs: input.context.npcPublicOutputs,
      narratorProse: input.assistantMessage.content,
      entityLabels: input.context.entityLabels,
      entityNames: input.context.entityNames,
      goalsByEntityId: input.context.goalsByEntityId,
      // Осознание сцены (Волна 2): ростер для блока «за сценой» (кандидаты arrivals).
      rosterEntityIds: input.context.sceneRosterEntityIds,
      captureTrace: (captured) => {
        trace = captured;
      },
    });
  } catch (error) {
    extractResult = {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      rawText: '',
    };
  }

  // Ход оборван во время LLM-экстракта (регенерация уже обрывает его и ждёт): не коммитим НИЧЕГО —
  // ветка выкидывается, applyDelta/metadata упали бы на удалённых строках или наследили бы под
  // каскадом отката (ревью отката, находка № 1).
  if (isStoryTurnAbort(input.signal)) {
    return input.assistantMessage;
  }

  if (!extractResult.ok) {
    await recordStorySceneExtractV2FailureJournal(input.journal, {
      projectId: input.projectId,
      sessionId: input.sessionId,
      runId: input.runId,
      userMessageId: input.userMessageId,
      assistantMessageId: input.assistantMessage.id,
      error: extractResult.error,
    });
  }

  try {
    const sceneDelta = extractResult.ok
      ? buildStorySceneStateDelta({
          shared: input.context.shared,
          draft: extractResult.draft,
          turnIndex: input.context.turnIndex,
          entityLabels: input.context.entityLabels,
          entityNames: input.context.entityNames,
          // Ф5 turn-taking: выходы НПС хода → детерминированная атрибуция «кто задал вопрос».
          npcPublicOutputs: input.context.npcPublicOutputs,
          // Ф5 (G-A): та же проза, по которой шла экстракция — лексический гейт departures; игрок
          // неудаляем нарративным уходом.
          narratorProse: input.assistantMessage.content,
          playerRoleEntityId: input.context.playerRoleEntityId,
          // Осознание сцены (Волна 2): скоуп резолва arrivals — participants ∪ actors.
          rosterEntityIds: input.context.sceneRosterEntityIds,
          // Скрытое присутствие: база скрытых хода + детерминированные раскрытия из пайплайна.
          ...(input.context.concealment === null
            ? {}
            : { concealment: input.context.concealment }),
        })
      : null;
    // perceptionLog пишется детерминированно из NpcPrivateProposal.perceptionDeltas (не из LLM):
    // вкладываем его в ту же дельту сцены, чтобы за ход был один новый снапшот.
    const perceptionDeltas = buildStoryV2PerceptionDeltas(
      input.context.npcPrivateProposals,
      input.context.turnIndex,
    );
    // Ф1 turn-taking: кто произвёл публичный выход в этот ход → в spokeLog по номеру хода
    // (детерминированно, не LLM).
    const spokeDeltas = [...new Set(input.context.npcPublicOutputs.map((output) => output.entityId))].map(
      (entityId) => ({ entityId, turnIndex: input.context.turnCount }),
    );
    // #B: OOC-переопределение присутствия/локации — авторитетный новый состав хода; вкладываем его в
    // дельту, чтобы изоляция держалась дальше (present из override — только если 9a-экстракт present
    // не трогал: его сужение построено поверх post-override shared и уже учитывает состав).
    // Скрытое присутствие: при фейле LLM-экстракта детерминированные раскрытия («скрытый публично
    // заговорил») не теряем — иначе раскрывшийся остался бы «скрытым» в снапшоте. При живом
    // экстракте скрытость уже в sceneDelta (buildStorySceneConcealmentDelta).
    const deltaWithConcealment = extractResult.ok
      ? sceneDelta
      : withStoryV2ConcealmentFallback(
          sceneDelta,
          input.context.concealment,
          input.context.turnIndex,
          (entityId) => input.context.entityLabels.get(entityId) ?? entityId,
        );
    const delta = mergeStoryPresenceOverrideIntoDelta(
      withStoryV2SpokeDeltas(
        withStoryV2PerceptionDeltas(deltaWithConcealment, perceptionDeltas),
        spokeDeltas,
        input.context.turnCount + 1,
      ),
      input.context.presenceOverride,
    );

    if (delta !== null) {
      await input.repositories.storyState.applyDelta({
        projectId: input.projectId,
        sessionId: input.sessionId,
        userMessageId: input.userMessageId,
        assistantMessageId: input.assistantMessage.id,
        delta,
      });
    }

    return updateStoryV2SceneExtractMetadata(input.repositories, input.assistantMessage, {
      // 'degraded' — LLM-экстракт упал, но детерминированная дельта (OOC/spoke/turnCount/
      // perception) применена; наблюдаемо в трассе/журнале.
      status: extractResult.ok ? 'ok' : 'degraded',
      ...(extractResult.ok ? {} : { error: extractResult.error }),
      applied: summarizeStorySceneExtractDelta(delta),
      perceptionLogged: perceptionDeltas.length,
      ...(trace === null ? {} : { trace }),
    });
  } catch (error) {
    // Аборт — не ошибка экстракции: сообщение ветки может быть уже удалено каскадом отката, и
    // metadata-запись сама упала бы на несуществующей строке. Выходим без записи.
    if (isStoryTurnAbort(input.signal, error)) {
      return input.assistantMessage;
    }

    await recordStorySceneExtractV2FailureJournal(input.journal, {
      projectId: input.projectId,
      sessionId: input.sessionId,
      runId: input.runId,
      userMessageId: input.userMessageId,
      assistantMessageId: input.assistantMessage.id,
      error,
    });

    return updateStoryV2SceneExtractMetadata(input.repositories, input.assistantMessage, {
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
      ...(trace === null ? {} : { trace }),
    });
  }
}


function summarizeStorySceneExtractDelta(
  delta: ReturnType<typeof buildStorySceneStateDelta>,
): Record<string, unknown> {
  const scene = delta?.scene;

  if (scene === undefined) {
    return { changed: false };
  }

  return {
    changed: true,
    ...(scene.location !== undefined ? { location: scene.location } : {}),
    ...(scene.present !== undefined ? { present: scene.present } : {}),
    ...(scene.concealedPresent !== undefined ? { concealedPresent: scene.concealedPresent } : {}),
    ...(scene.timeBlock !== undefined && scene.timeBlock !== null
      ? { timeBlock: scene.timeBlock }
      : {}),
    ...(scene.currentThread !== undefined && scene.currentThread !== null
      ? { currentThread: scene.currentThread }
      : {}),
    beatsAdded: scene.beats?.length ?? 0,
    questionsOpened: (scene.openQuestions ?? []).filter((entry) => entry.status === 'open').length,
    questionsResolved: (scene.openQuestions ?? []).filter((entry) => entry.status === 'resolved')
      .length,
    positions: scene.positions?.length ?? 0,
    objectStates: scene.objectStates?.length ?? 0,
    goalDeltas: scene.goalDeltas?.length ?? 0,
  };
}

async function updateStoryV2SceneExtractMetadata(
  repositories: Repositories,
  assistantMessage: MessageRow,
  extract: Record<string, unknown>,
): Promise<MessageRow> {
  return repositories.messages.updateMessage({
    id: assistantMessage.id,
    metadata: mergeStoryV2Metadata(readMessageMetadata(assistantMessage), { extract }),
  });
}

async function updateStorySceneContinuitySafely(input: {
  readonly repositories: Repositories;
  readonly journal: StoryRuntimeJournal | undefined;
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly runId: string;
  readonly projectId: string;
  readonly sessionId: string;
  readonly userMessageId: string;
  readonly assistantMessageId: string;
  readonly currentState: StoryMechanicsState;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly playerAction: string;
  readonly narratorProse: string;
}): Promise<void> {
  try {
    const result = await extractStorySceneContinuity({
      adapter: input.adapter,
      providerId: input.providerId,
      model: input.model,
      settings: input.settings,
      projectId: input.projectId,
      sessionId: input.sessionId,
      currentState: input.currentState,
      storyEntityRefs: input.storyEntityRefs,
      playerAction: input.playerAction,
      narratorProse: input.narratorProse,
    });

    if (!result.ok) {
      await recordStorySceneContinuityFailureJournal(input.journal, {
        projectId: input.projectId,
        sessionId: input.sessionId,
        runId: input.runId,
        userMessageId: input.userMessageId,
        assistantMessageId: input.assistantMessageId,
        error: result.error,
      });
      return;
    }

    const delta = buildStorySceneContinuityDelta({
      currentState: input.currentState,
      extraction: result.extraction,
    });

    if (delta === null) {
      return;
    }

    await input.repositories.storyState.applyDelta({
      projectId: input.projectId,
      sessionId: input.sessionId,
      userMessageId: input.userMessageId,
      assistantMessageId: input.assistantMessageId,
      delta,
    });
  } catch (error) {
    await recordStorySceneContinuityFailureJournal(input.journal, {
      projectId: input.projectId,
      sessionId: input.sessionId,
      runId: input.runId,
      userMessageId: input.userMessageId,
      assistantMessageId: input.assistantMessageId,
      error,
    });
  }
}

async function runStoryMemoryExtractionPolicySafely(
  memoryExtractionPolicy: MemoryExtractionPolicy | undefined,
  journal: StoryRuntimeJournal | undefined,
  input: Parameters<MemoryExtractionPolicy['afterAssistantCompletion']>[0],
): Promise<void> {
  if (memoryExtractionPolicy === undefined) {
    return;
  }

  try {
    await memoryExtractionPolicy.afterAssistantCompletion(input);
  } catch (error) {
    await recordStoryMemoryExtractionPolicyFailureJournal(journal, {
      input,
      error,
    });
  }
}

function mergeStoryV2Metadata(
  metadata: Record<string, unknown>,
  v2: Record<string, unknown>,
): Record<string, unknown> {
  const story = isRecord(metadata.story) ? metadata.story : {};
  const currentV2 = isRecord(story.v2) ? story.v2 : {};

  return {
    ...metadata,
    story: {
      ...story,
      v2: {
        ...currentV2,
        ...v2,
      },
    },
  };
}

function readMessageMetadata(message: MessageRow): Record<string, unknown> {
  const metadata = decodeJson<unknown>(message.metadata_json);

  if (!isRecord(metadata)) {
    return {};
  }

  return metadata;
}

function validateCompletedStoryNarratorContent(content: string): {
  readonly code: 'unavailable';
  readonly message: string;
} | null {
  const validation = validateStoryNarratorOutput(content);

  if (validation.ok) {
    return null;
  }

  return { code: 'unavailable', message: validation.message };
}

function buildTurnStoryCanonSemanticQuery(userMessage: MessageRow): string {
  return userMessage.content;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

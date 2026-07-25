import type { Repositories } from '@main/db/repositories';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import { mapMessage } from './mappers';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import type { StorySceneCheckpointsService } from './story-scene-checkpoints-service';
import {
  prepareStoryRegenerateAssistantTurn,
  prepareStoryRollbackTurn,
} from '@main/story/story-runtime-branching';
import {
  buildStoryCharacterSceneKnowledge,
  recallStoryCharacterMemories,
  type StoryCharacterSetupKnowledgeDependencies,
} from '@main/story/story-character-setup-knowledge';
import { generateStoryChoices } from '@main/story/story-runtime-choices';
import { getStoryRuntimeContextState } from '@main/story/story-runtime-context-state';
import {
  createStoryNarratorResponse,
  type StoryRuntimeContextDependencies,
  type StoryRuntimeEventEmitter,
  type StoryRuntimeJournal,
} from '@main/story/story-runtime-narrator-response';
import { prepareStorySendTurn } from '@main/story/story-runtime-send-turn';
import {
  createStoryTurnRegistry,
  StoryTurnCancelledError,
  storyTurnKey,
  type StoryTurnRegistry,
} from '@main/story/story-turn-cancellation';
import {
  applyStorySubjectiveProposal,
  approveStorySubjectiveProposal,
  listPendingStorySubjectiveProposals,
  rejectStorySubjectiveProposal,
} from '@main/story/story-runtime-subjective-proposals';
import { decodeJson } from '@main/db/json';
import type { SessionRow } from '@main/db/schema';
import { mergeSessionStorySettings } from '@main/projects/session-configuration';
import { storySceneSessionSettingsSchema } from '@shared/story-settings';

export type {
  StoryRuntimeContextDependencies,
  StoryRuntimeEventEmitter,
} from '@main/story/story-runtime-narrator-response';

type StoryRuntimeServiceDependencies = StoryRuntimeContextDependencies & {
  readonly storySceneCheckpoints?: Pick<StorySceneCheckpointsService, 'enqueueDueCheckpoint'>;
  // Общий реестр ходов (редизайн resetGenerated): storyScenes.resetGenerated обрывает и джойнит
  // активный ход через ТОТ ЖЕ инстанс, что регистрирует ходы здесь. Опционален — тесты и
  // одиночные вызовы без сцен-сервиса получают собственный реестр.
  readonly turnRegistry?: StoryTurnRegistry;
};

export type StoryRuntimeService = {
  applySubjectiveProposal(
    input: IpcRequest<'storyRuntime:applySubjectiveProposal'>,
  ): Promise<IpcResponse<'storyRuntime:applySubjectiveProposal'>>;
  approveSubjectiveProposal(
    input: IpcRequest<'storyRuntime:approveSubjectiveProposal'>,
  ): Promise<IpcResponse<'storyRuntime:approveSubjectiveProposal'>>;
  cancelTurn(
    input: IpcRequest<'storyRuntime:cancelTurn'>,
  ): Promise<IpcResponse<'storyRuntime:cancelTurn'>>;
  generateChoices(
    input: IpcRequest<'storyRuntime:generateChoices'>,
  ): Promise<IpcResponse<'storyRuntime:generateChoices'>>;
  getContextState(
    input: IpcRequest<'storyRuntime:getContextState'>,
  ): Promise<IpcResponse<'storyRuntime:getContextState'>>;
  getCharacterSceneKnowledge(
    input: IpcRequest<'storyRuntime:getCharacterSceneKnowledge'>,
  ): Promise<IpcResponse<'storyRuntime:getCharacterSceneKnowledge'>>;
  recallCharacterMemories(
    input: IpcRequest<'storyRuntime:recallCharacterMemories'>,
  ): Promise<IpcResponse<'storyRuntime:recallCharacterMemories'>>;
  listPendingSubjectiveProposals(
    input: IpcRequest<'storyRuntime:listPendingSubjectiveProposals'>,
  ): Promise<IpcResponse<'storyRuntime:listPendingSubjectiveProposals'>>;
  rejectSubjectiveProposal(
    input: IpcRequest<'storyRuntime:rejectSubjectiveProposal'>,
  ): Promise<IpcResponse<'storyRuntime:rejectSubjectiveProposal'>>;
  regenerateAssistantMessage(
    input: IpcRequest<'storyRuntime:regenerateAssistantMessage'>,
    emit: StoryRuntimeEventEmitter,
  ): Promise<IpcResponse<'storyRuntime:regenerateAssistantMessage'>>;
  rollbackToMessage(
    input: IpcRequest<'storyRuntime:rollbackToMessage'>,
    emit: StoryRuntimeEventEmitter,
  ): Promise<IpcResponse<'storyRuntime:rollbackToMessage'>>;
  sendTurn(
    input: IpcRequest<'storyRuntime:sendTurn'>,
    emit: StoryRuntimeEventEmitter,
  ): Promise<IpcResponse<'storyRuntime:sendTurn'>>;
  playTurnSync(
    input: IpcRequest<'storyRuntime:playTurnSync'>,
  ): Promise<IpcResponse<'storyRuntime:sendTurn'>>;
  advanceScene(
    input: IpcRequest<'storyRuntime:advanceScene'>,
  ): Promise<IpcResponse<'storyRuntime:sendTurn'>>;
};

export function createStoryRuntimeService(
  repositories: Repositories,
  adapterRegistry: ProviderAdapterRegistry,
  journal?: StoryRuntimeJournal,
  contextDependencies: StoryRuntimeServiceDependencies = {},
): StoryRuntimeService {
  // По одному активному ходу на сессию; «Стоп» обрывает его (см. story-turn-cancellation).
  const turnRegistry = contextDependencies.turnRegistry ?? createStoryTurnRegistry();

  const knowledgeDependencies: StoryCharacterSetupKnowledgeDependencies = {
    repositories,
    ...(contextDependencies.storyCanonSemanticRetriever === undefined
      ? {}
      : { storyCanonSemanticRetriever: contextDependencies.storyCanonSemanticRetriever }),
    ...(contextDependencies.storyReranker === undefined
      ? {}
      : { storyReranker: contextDependencies.storyReranker }),
  };

  // Общее тело хода для `sendTurn`/`playTurnSync` (ход игрока) и `advanceScene` (B4/А1: ambient-ход,
  // сцена движется сама): планировщик → НПС-агенты → писатель → извлечение, включая регистрацию в
  // `turnRegistry` (отмена «Стоп») и постановку scene-checkpoint. Параметризован `turnKind`/`ambient`:
  // ambient-ход создаёт синтетическое user-сообщение `turnKind:'autonomous'` (пустой публичный ввод) и
  // включает ambient-режим планировщика (отбор инициатора по повестке).
  async function runStoryTurn(
    opts: {
      readonly projectId: string;
      readonly sessionId: string;
      readonly content: string;
      readonly selectedChoiceId?: string;
      readonly turnKind: 'player-action' | 'autonomous';
      readonly ambient: boolean;
    },
    emit: StoryRuntimeEventEmitter,
  ): Promise<IpcResponse<'storyRuntime:sendTurn'>> {
    const preparedTurn = await prepareStorySendTurn({
      repositories,
      projectId: opts.projectId,
      sessionId: opts.sessionId,
      content: opts.content,
      turnKind: opts.turnKind,
      ...(opts.ambient ? { requireAgenticRuntime: true } : {}),
      ...(opts.selectedChoiceId === undefined ? {} : { selectedChoiceId: opts.selectedChoiceId }),
      ...(contextDependencies.tokenizerRuntime === undefined
        ? {}
        : { tokenizerRuntime: contextDependencies.tokenizerRuntime }),
    });

    try {
      const result = await turnRegistry.run(
        storyTurnKey(opts.projectId, opts.sessionId),
        (signal) =>
          createStoryNarratorResponse({
            repositories,
            adapterRegistry,
            contextDependencies,
            project: preparedTurn.project,
            session: preparedTurn.session,
            userMessage: preparedTurn.userMessage,
            emit,
            signal,
            responsePlan: preparedTurn.responsePlan,
            runId: preparedTurn.runId,
            storyEntities: preparedTurn.storyEntities,
            storyEntityRefs: preparedTurn.storyEntityRefs,
            ...(opts.ambient ? { ambient: true } : {}),
            ...(journal === undefined ? {} : { journal }),
          }),
      );

      await enqueueStorySceneCheckpointSafely(contextDependencies.storySceneCheckpoints, journal, {
        projectId: opts.projectId,
        sessionId: opts.sessionId,
        runId: result.runId,
      });

      // Fix 2 (00plans/story-fixes-plan.md): после первого успешного хода двигаем фазу сцены
      // ready→playing (раньше её не двигал НИ ОДИН путь → список сцен роутил сыгранную ready-сцену
      // обратно в экран подготовки, наигранные ходы/«Завершить» были не видны). Не фейлим ход, если
      // перевод не удался — сам ход уже прошёл.
      try {
        await advanceScenePhaseToPlayingIfReady(repositories, preparedTurn.session);
      } catch (error) {
        console.warn('Fix 2: не удалось перевести фазу сцены в playing.', error);
      }

      return result;
    } catch (error) {
      if (error instanceof StoryTurnCancelledError) {
        // Полный откат «Стоп»: недописанный ответ уже удалён в createStoryNarratorResponse, убираем и
        // только что созданное user-сообщение (ход игрока вернётся в поле ввода; ambient — просто снят).
        // На НЕ-cancel ошибке сообщение НЕ трогаем: ассистент помечается status:'error' и остаётся —
        // user+assistant держатся парой (иначе осиротел бы error-ответ). Не-agentic ambient не доходит
        // сюда: `prepareStorySendTurn` с `requireAgenticRuntime` бросает ДО создания сообщения.
        await repositories.messages.deleteMessage({
          id: preparedTurn.userMessage.id,
          sessionId: opts.sessionId,
        });
      }

      throw error;
    }
  }

  async function executeSendTurn(
    input: IpcRequest<'storyRuntime:sendTurn'>,
    emit: StoryRuntimeEventEmitter,
  ): Promise<IpcResponse<'storyRuntime:sendTurn'>> {
    const parsed = ipcContracts['storyRuntime:sendTurn'].input.parse(input);

    return runStoryTurn(
      {
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        content: parsed.content,
        ...(parsed.selectedChoiceId === undefined
          ? {}
          : { selectedChoiceId: parsed.selectedChoiceId }),
        turnKind: 'player-action',
        ambient: false,
      },
      emit,
    );
  }

  return {
    async cancelTurn(input) {
      const parsed = ipcContracts['storyRuntime:cancelTurn'].input.parse(input);

      return { cancelled: turnRegistry.cancel(storyTurnKey(parsed.projectId, parsed.sessionId)) };
    },

    async applySubjectiveProposal(input) {
      const parsed = ipcContracts['storyRuntime:applySubjectiveProposal'].input.parse(input);
      const result = await applyStorySubjectiveProposal({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        proposalId: parsed.proposalId,
      });

      return {
        assistantMessage:
          result.assistantMessage === null ? null : mapMessage(result.assistantMessage),
        proposal: result.proposal,
        state: result.state,
      };
    },

    async approveSubjectiveProposal(input) {
      const parsed = ipcContracts['storyRuntime:approveSubjectiveProposal'].input.parse(input);
      const result = await approveStorySubjectiveProposal({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        proposalId: parsed.proposalId,
      });

      return {
        assistantMessage:
          result.assistantMessage === null ? null : mapMessage(result.assistantMessage),
        proposal: result.proposal,
        state: result.state,
      };
    },

    async generateChoices(input) {
      const parsed = ipcContracts['storyRuntime:generateChoices'].input.parse(input);
      const result = await generateStoryChoices({
        repositories,
        adapterRegistry,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        assistantMessageId: parsed.assistantMessageId,
        ...(contextDependencies.tokenizerRuntime === undefined
          ? {}
          : { tokenizerRuntime: contextDependencies.tokenizerRuntime }),
        ...(contextDependencies.storyCanonSemanticRetriever === undefined
          ? {}
          : { storyCanonSemanticRetriever: contextDependencies.storyCanonSemanticRetriever }),
      });

      return {
        assistantMessage: mapMessage(result.assistantMessage),
        choices: result.choices,
      };
    },

    async getContextState(input) {
      const parsed = ipcContracts['storyRuntime:getContextState'].input.parse(input);
      return getStoryRuntimeContextState({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        contextDependencies,
        ...(journal === undefined ? {} : { journal }),
      });
    },

    async getCharacterSceneKnowledge(input) {
      const parsed = ipcContracts['storyRuntime:getCharacterSceneKnowledge'].input.parse(input);

      return buildStoryCharacterSceneKnowledge({
        dependencies: knowledgeDependencies,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        entityId: parsed.entityId,
        sceneEntityIds: parsed.sceneEntityIds,
        presentEntityIds: parsed.presentEntityIds,
        seedQuery: parsed.seedQuery,
      });
    },

    async recallCharacterMemories(input) {
      const parsed = ipcContracts['storyRuntime:recallCharacterMemories'].input.parse(input);

      return recallStoryCharacterMemories({
        dependencies: knowledgeDependencies,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        entityId: parsed.entityId,
        query: parsed.query,
      });
    },

    async rejectSubjectiveProposal(input) {
      const parsed = ipcContracts['storyRuntime:rejectSubjectiveProposal'].input.parse(input);
      const result = await rejectStorySubjectiveProposal({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        proposalId: parsed.proposalId,
      });

      return {
        assistantMessage:
          result.assistantMessage === null ? null : mapMessage(result.assistantMessage),
        proposal: result.proposal,
        state: result.state,
      };
    },

    async listPendingSubjectiveProposals(input) {
      const parsed = ipcContracts['storyRuntime:listPendingSubjectiveProposals'].input.parse(input);
      return listPendingStorySubjectiveProposals({
        repositories,
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
      });
    },

    async sendTurn(input, emit) {
      return executeSendTurn(input, emit);
    },

    async playTurnSync(input) {
      const parsed = ipcContracts['storyRuntime:playTurnSync'].input.parse(input);
      return executeSendTurn(parsed, () => {});
    },

    async advanceScene(input) {
      const parsed = ipcContracts['storyRuntime:advanceScene'].input.parse(input);
      // Ambient-ход идёт только по agentic-пути v2, а тот требует реранкер. Проверяем ЗДЕСЬ (до создания
      // синтетического сообщения), чтобы на несконфигурированном реранкере не осталось осиротевшей реплики
      // (agentic-ность проверит `prepareStorySendTurn` тоже до создания). Так ни один путь не орфанит.
      if (contextDependencies.storyReranker === undefined) {
        throw new RangeError('Ambient-ход недоступен: реранкер сцены не сконфигурирован.');
      }
      // Синтетический ввод ambient-хода: публичное действие ПУСТОЕ; опциональный режиссёрский нудж
      // едет через OOC-канал (splitStoryAgenticInput распарсит `(OOC: …)`). Синхронный (no-op emit).
      const content = parsed.oocDirective === undefined ? '' : `(OOC: ${parsed.oocDirective})`;

      return runStoryTurn(
        {
          projectId: parsed.projectId,
          sessionId: parsed.sessionId,
          content,
          turnKind: 'autonomous',
          ambient: true,
        },
        () => {},
      );
    },

    async rollbackToMessage(input, emit) {
      const parsed = ipcContracts['storyRuntime:rollbackToMessage'].input.parse(input);

      // Prepare (деструктивный каскад отката ветки) — ВНУТРИ turnRegistry.run: реестр сначала
      // обрывает и ДОЖИДАЕТСЯ прежний ход сессии, и только потом каскад трогает БД. Иначе живой
      // ход дописывал write-back'и параллельно откату (ревью отката, находка № 1).
      return turnRegistry.run(storyTurnKey(parsed.projectId, parsed.sessionId), async (signal) => {
        const preparedTurn = await prepareStoryRollbackTurn({
          repositories,
          projectId: parsed.projectId,
          sessionId: parsed.sessionId,
          targetUserMessageId: parsed.targetUserMessageId,
          content: parsed.content,
          ...(contextDependencies.tokenizerRuntime === undefined
            ? {}
            : { tokenizerRuntime: contextDependencies.tokenizerRuntime }),
        });

        return createStoryNarratorResponse({
          repositories,
          adapterRegistry,
          contextDependencies,
          project: preparedTurn.project,
          session: preparedTurn.session,
          userMessage: preparedTurn.userMessage,
          emit,
          signal,
          responsePlan: preparedTurn.responsePlan,
          ...(journal === undefined ? {} : { journal }),
        });
      });
    },

    async regenerateAssistantMessage(input, emit) {
      const parsed = ipcContracts['storyRuntime:regenerateAssistantMessage'].input.parse(input);

      // Prepare внутри run — см. комментарий в rollbackToMessage.
      return turnRegistry.run(storyTurnKey(parsed.projectId, parsed.sessionId), async (signal) => {
        const preparedTurn = await prepareStoryRegenerateAssistantTurn({
          repositories,
          projectId: parsed.projectId,
          sessionId: parsed.sessionId,
          assistantMessageId: parsed.assistantMessageId,
        });

        return createStoryNarratorResponse({
          repositories,
          adapterRegistry,
          contextDependencies,
          project: preparedTurn.project,
          session: preparedTurn.session,
          userMessage: preparedTurn.userMessage,
          emit,
          signal,
          responsePlan: preparedTurn.responsePlan,
          ...(journal === undefined ? {} : { journal }),
          ...(parsed.instructions === undefined || parsed.instructions.length === 0
            ? {}
            : { transientInstruction: parsed.instructions }),
        });
      });
    },
  };
}

async function enqueueStorySceneCheckpointSafely(
  storySceneCheckpoints: Pick<StorySceneCheckpointsService, 'enqueueDueCheckpoint'> | undefined,
  journal: StoryRuntimeJournal | undefined,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
    readonly runId: string;
  },
): Promise<void> {
  if (storySceneCheckpoints === undefined) {
    return;
  }

  try {
    await storySceneCheckpoints.enqueueDueCheckpoint({
      projectId: input.projectId,
      sessionId: input.sessionId,
    });
  } catch (error) {
    await journal?.record({
      level: 'warn',
      source: 'main',
      area: 'story',
      event: 'story.scene.checkpoint.enqueue.failed',
      message: 'Story scene checkpoint enqueue failed.',
      projectId: input.projectId,
      sessionId: input.sessionId,
      runId: input.runId,
      error,
    });
  }
}

// Fix 2 (00plans/story-fixes-plan.md): перевод фазы сцены ready→playing после успешного хода. Раньше
// фазу не двигал ни один путь (confirmPreparation оставляет 'ready', сам ход её не трогал), из-за чего
// сыгранная сцена роутилась в списке как «подготовка», скрывая наигранные ходы и кнопку «Завершить».
// Трогаем ТОЛЬКО ready→playing: draft ещё не подтверждён, playing уже идёт, completed завершён.
async function advanceScenePhaseToPlayingIfReady(
  repositories: Repositories,
  session: SessionRow,
): Promise<void> {
  const decoded = decodeJson<unknown>(session.settings_json);
  const storySettings =
    decoded !== null && typeof decoded === 'object'
      ? (decoded as { readonly story?: unknown }).story
      : undefined;
  const parsed = storySceneSessionSettingsSchema.safeParse(storySettings);

  if (!parsed.success || parsed.data.phase !== 'ready') {
    return;
  }

  const nextStory = storySceneSessionSettingsSchema.parse({ ...parsed.data, phase: 'playing' });

  await repositories.sessions.updateSession({
    id: session.id,
    settings: mergeSessionStorySettings(session.settings_json, nextStory),
  });
}

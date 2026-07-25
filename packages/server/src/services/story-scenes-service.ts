import { decodeJson } from '@main/db/json';
import { createId } from '@main/db/ids';
import type {
  JsonValue as DbJsonValue,
  MessageRow,
  ProjectRow,
  SessionRow,
  StoryEntityRow,
  StoryEventEntityRow,
  SummaryRow,
  TimestampValue,
} from '@main/db/schema';
import type { Repositories } from '@main/db/repositories';
import { mergeSessionStorySettings } from '@main/projects/session-configuration';
import {
  buildCompactCheckpointSummary,
  buildForwardedMemoryReflections,
  buildStorySceneCompletionReview,
  dedupeCanonFactsAgainstEvents,
  mapStorySceneCheckpointSummariesForCompletion,
  reachFromStoryCompletionMemorySubject,
  reachFromStorySceneWitnesses,
} from '@main/story/story-scene-completion';
import type { StorySceneCompletionCheckpointSummary } from '@main/story/story-scene-completion';
import { projectStoryMessagesForMemoryVisible } from '@main/story/story-message-projection';
import { selectStorySceneCheckpointRange } from '@main/story/story-scene-checkpoint-ranges';
import type { StorySceneCheckpointSummarizer } from '@main/story/story-scene-checkpoint-summarizer';
import type { StorySceneCompletionSummaryRegenerator } from '@main/story/story-scene-completion-summary-regenerator';
import type { StorySceneCanonExtractor } from '@main/story/story-scene-canon-extractor';
import type { StorySceneCanonEventExtractor } from '@main/story/story-scene-canon-event-extractor';
import type { StorySceneStorylineExtractor } from '@main/story/story-scene-storyline-extractor';
import type { StorySceneGoalDraftGenerator } from '@main/story/story-scene-goal-draft';
import type { StorySceneCodexExtractorInput } from '@main/story/story-scene-codex-extraction';
import {
  buildFallbackStorySceneMemoryReflection,
  type StorySceneMemoryReflectionRegenerator,
} from '@main/story/story-scene-memory-reflection-regenerator';
import {
  mergeStoryCompletionReview,
  toProjectCompletionMemoryType,
} from '@main/story/story-scene-completion-review-merge';
import {
  applyCompletionCodexMergeUpdates,
  applyStoryCompletionCodexEntities,
  assertNoAppliedCompletionCodexEdits,
  collectCompletionCodexAppliedEntityIds,
  listIncompleteCompletionCodexItems,
  type StoryCompletionCodexApplyDependencies,
} from '@main/story/story-scene-completion-codex-apply';
import {
  applyCompletionRelationMergeUpdates,
  applyStoryCompletionRelationChanges,
  assertNoAppliedCompletionRelationEdits,
  collectCompletionRelationAppliedIds,
  listIncompleteCompletionRelationItems,
  type StoryCompletionRelationApplyDependencies,
} from '@main/story/story-scene-completion-relation-apply';
import {
  applyCompletionAttributeMergeUpdates,
  applyStoryCompletionAttributeChanges,
  assertNoAppliedCompletionAttributeEdits,
  collectCompletionAttributeAppliedEntityIds,
  listIncompleteCompletionAttributeItems,
  type StoryCompletionAttributeApplyDependencies,
} from '@main/story/story-scene-completion-attribute-apply';
import {
  applyCompletionBeliefMergeUpdates,
  applyStoryCompletionBeliefChanges,
  assertNoAppliedCompletionBeliefEdits,
  listIncompleteCompletionBeliefItems,
  type StoryCompletionBeliefApplyDependencies,
} from '@main/story/story-scene-completion-belief-apply';
import {
  applyCompletionPhantomMergeUpdates,
  applyStoryCompletionPhantomChanges,
  assertNoAppliedCompletionPhantomEdits,
  listIncompleteCompletionPhantomItems,
  type StoryCompletionPhantomApplyDependencies,
} from '@main/story/story-scene-completion-phantom-apply';
import type { StorySceneRelationExtractor } from '@main/story/story-scene-relation-extractor';
import type {
  StoryAttributeForward,
  StorySceneAttributeExtractor,
} from '@main/story/story-scene-attribute-extractor';
import type { StorySceneBeliefExtractor } from '@main/story/story-scene-belief-extractor';
import type { StoryScenePhantomExtractor } from '@main/story/story-scene-phantom-extractor';
import type { StoryCanonSemanticIndexer } from '@main/story/story-canon-semantic-indexer';
import type { MemorySemanticIndexer } from '@main/memory/memory-semantic-indexer';
import {
  createStoryTurnRegistry,
  storyTurnKey,
  type StoryTurnRegistry,
} from '@main/story/story-turn-cancellation';
import { ipcContracts, type IpcRequest, type IpcResponse, type JsonValue } from '@shared/ipc';
import {
  storyCompletionGatheringSchema,
  storyCompletionGatheringSectionDependencies,
  storyCompletionGatheringSectionIds,
  storyCompletionReviewPacketSchema,
  type StoryCompletionCanonEvent,
  type StoryCompletionCanonFact,
  type StoryCompletionCodexExtractionIssue,
  type StoryCompletionGathering,
  type StoryCompletionGatheringSectionId,
  type StoryCompletionGatheringSectionState,
  type StoryCompletionMemoryPromotion,
  type StoryCompletionMemoryReflection,
  type StoryCompletionReviewApplyInput,
  type StoryCompletionReviewPacket,
  type StoryCompletionAttributeChange,
  type StoryCompletionBeliefChange,
  type StoryCompletionPhantomChange,
  type StoryCompletionRelationChange,
  type StoryCompletionReviewStep,
  type StoryCompletionStorylineUpdate,
} from '@shared/story-completion';
import { normalizeStoryReach } from '@shared/story-knowledge-reach';
import {
  confirmedStoryScenePreparationSchema,
  createDefaultStorySceneSettings,
  storyScenePreparationSchema,
  storySceneSessionSettingsSchema,
  type StoryScenePreparation,
  type StorySceneSessionSettings,
} from '@shared/story-settings';
import {
  resolveStoryScenePresent,
  resolveStorySceneConcealedPresent,
  storyMechanicsStateSchema,
  type StoryMechanicsState,
  type StoryMechanicsStateDelta,
} from '@shared/story-state';
import { mapMemoryItem, mapSession } from './mappers';
import type {
  StoryCodexEventWithLinks,
  StoryCompletionEventInput,
  StoryCompletionMemoryPromotionInput,
} from '@main/db/repositories';
import type { StoryCompletionMemoryReflectionInput } from '@main/db/repositories/story-completion';

export type StoryScenesService = {
  create(input: IpcRequest<'storyScenes:create'>): Promise<IpcResponse<'storyScenes:create'>>;
  updatePreparation(
    input: IpcRequest<'storyScenes:updatePreparation'>,
  ): Promise<IpcResponse<'storyScenes:updatePreparation'>>;
  draftInitialGoals(
    input: IpcRequest<'storyScenes:draftInitialGoals'>,
  ): Promise<IpcResponse<'storyScenes:draftInitialGoals'>>;
  getLiveSceneState(
    input: IpcRequest<'storyScenes:getLiveSceneState'>,
  ): Promise<IpcResponse<'storyScenes:getLiveSceneState'>>;
  applyGmStateEdit(
    input: IpcRequest<'storyScenes:applyGmStateEdit'>,
  ): Promise<IpcResponse<'storyScenes:applyGmStateEdit'>>;
  changeSceneLocation(
    input: IpcRequest<'storyScenes:changeSceneLocation'>,
  ): Promise<IpcResponse<'storyScenes:changeSceneLocation'>>;
  addSceneCharacter(
    input: IpcRequest<'storyScenes:addSceneCharacter'>,
  ): Promise<IpcResponse<'storyScenes:addSceneCharacter'>>;
  listSceneRevisions(
    input: IpcRequest<'storyScenes:listSceneRevisions'>,
  ): Promise<IpcResponse<'storyScenes:listSceneRevisions'>>;
  revertScene(
    input: IpcRequest<'storyScenes:revertScene'>,
  ): Promise<IpcResponse<'storyScenes:revertScene'>>;
  updatePlayerRole(
    input: IpcRequest<'storyScenes:updatePlayerRole'>,
  ): Promise<IpcResponse<'storyScenes:updatePlayerRole'>>;
  updateSceneDirection(
    input: IpcRequest<'storyScenes:updateSceneDirection'>,
  ): Promise<IpcResponse<'storyScenes:updateSceneDirection'>>;
  updateSceneActorTuning(
    input: IpcRequest<'storyScenes:updateSceneActorTuning'>,
  ): Promise<IpcResponse<'storyScenes:updateSceneActorTuning'>>;
  confirmPreparation(
    input: IpcRequest<'storyScenes:confirmPreparation'>,
  ): Promise<IpcResponse<'storyScenes:confirmPreparation'>>;
  resetGenerated(
    input: IpcRequest<'storyScenes:resetGenerated'>,
  ): Promise<IpcResponse<'storyScenes:resetGenerated'>>;
  complete(input: IpcRequest<'storyScenes:complete'>): Promise<IpcResponse<'storyScenes:complete'>>;
  startCompletionGathering(
    input: IpcRequest<'storyScenes:startCompletionGathering'>,
  ): Promise<IpcResponse<'storyScenes:startCompletionGathering'>>;
  runCompletionSection(
    input: IpcRequest<'storyScenes:runCompletionSection'>,
  ): Promise<IpcResponse<'storyScenes:runCompletionSection'>>;
  cancelCompletionGathering(
    input: IpcRequest<'storyScenes:cancelCompletionGathering'>,
  ): Promise<IpcResponse<'storyScenes:cancelCompletionGathering'>>;
  finalizeCompletionGathering(
    input: IpcRequest<'storyScenes:finalizeCompletionGathering'>,
  ): Promise<IpcResponse<'storyScenes:finalizeCompletionGathering'>>;
  getCompletionReview(
    input: IpcRequest<'storyScenes:getCompletionReview'>,
  ): Promise<IpcResponse<'storyScenes:getCompletionReview'>>;
  applyCompletionReview(
    input: IpcRequest<'storyScenes:applyCompletionReview'>,
  ): Promise<IpcResponse<'storyScenes:applyCompletionReview'>>;
  applyCompletionReviewStep(
    input: IpcRequest<'storyScenes:applyCompletionReviewStep'>,
  ): Promise<IpcResponse<'storyScenes:applyCompletionReviewStep'>>;
  regenerateCompletionSummary(
    input: IpcRequest<'storyScenes:regenerateCompletionSummary'>,
  ): Promise<IpcResponse<'storyScenes:regenerateCompletionSummary'>>;
  regenerateCompletionMemoryReflection(
    input: IpcRequest<'storyScenes:regenerateCompletionMemoryReflection'>,
  ): Promise<IpcResponse<'storyScenes:regenerateCompletionMemoryReflection'>>;
  regenerateCompletionCanonFact(
    input: IpcRequest<'storyScenes:regenerateCompletionCanonFact'>,
  ): Promise<IpcResponse<'storyScenes:regenerateCompletionCanonFact'>>;
  regenerateCompletionStoryline(
    input: IpcRequest<'storyScenes:regenerateCompletionStoryline'>,
  ): Promise<IpcResponse<'storyScenes:regenerateCompletionStoryline'>>;
  regenerateCompletionRelationChange(
    input: IpcRequest<'storyScenes:regenerateCompletionRelationChange'>,
  ): Promise<IpcResponse<'storyScenes:regenerateCompletionRelationChange'>>;
  regenerateCompletionAttributeChange(
    input: IpcRequest<'storyScenes:regenerateCompletionAttributeChange'>,
  ): Promise<IpcResponse<'storyScenes:regenerateCompletionAttributeChange'>>;
  regenerateCompletionBeliefChange(
    input: IpcRequest<'storyScenes:regenerateCompletionBeliefChange'>,
  ): Promise<IpcResponse<'storyScenes:regenerateCompletionBeliefChange'>>;
  regenerateCompletionPhantomChange(
    input: IpcRequest<'storyScenes:regenerateCompletionPhantomChange'>,
  ): Promise<IpcResponse<'storyScenes:regenerateCompletionPhantomChange'>>;
  finalizeCompletionReview(
    input: IpcRequest<'storyScenes:finalizeCompletionReview'>,
  ): Promise<IpcResponse<'storyScenes:finalizeCompletionReview'>>;
};

export type StoryScenesServiceDependencies = {
  readonly storyCanonSemanticIndexer?: StoryCanonSemanticIndexer;
  readonly storySceneCheckpointSummarizer?: StorySceneCheckpointSummarizer;
  readonly storySceneCompletionSummaryRegenerator?: StorySceneCompletionSummaryRegenerator;
  readonly storySceneCompletionMemoryReflectionRegenerator?: StorySceneMemoryReflectionRegenerator;
  readonly storySceneCanonExtractor?: StorySceneCanonExtractor;
  readonly storySceneCanonEventExtractor?: StorySceneCanonEventExtractor;
  readonly storySceneStorylineExtractor?: StorySceneStorylineExtractor;
  readonly storySceneRelationExtractor?: StorySceneRelationExtractor;
  readonly storySceneAttributeExtractor?: StorySceneAttributeExtractor;
  readonly storySceneBeliefExtractor?: StorySceneBeliefExtractor;
  readonly storyScenePhantomExtractor?: StoryScenePhantomExtractor;
  readonly storySceneGoalDraftGenerator?: StorySceneGoalDraftGenerator;
  // Общий с storyRuntime реестр ходов: resetGenerated обрывает активный ход и джойнит его полное
  // завершение (включая пост-прозовые стадии 9a/9b) до начала отката. Дефолт — собственный
  // инстанс (тесты и вызовы без общего реестра).
  readonly turnRegistry?: StoryTurnRegistry;
  // Best-effort чистка векторов удалённой сессионной памяти после отката сцены.
  readonly memorySemanticIndexer?: MemorySemanticIndexer;
};

export function createStoryScenesService(
  repositories: Repositories,
  dependencies: StoryScenesServiceDependencies = {},
): StoryScenesService {
  const turnRegistry = dependencies.turnRegistry ?? createStoryTurnRegistry();
  const storyCodexApplyDependencies: StoryCompletionCodexApplyDependencies = {
    listEntities: (input) => repositories.storyCodex.listEntities(input),
    createEntity: (input) => repositories.storyCodex.createEntity(input),
    updateEntity: (input) => repositories.storyCodex.updateEntity(input),
    recordRevision: (input) => repositories.storyEntityRevisions.recordRevision(input),
  };
  const storyRelationApplyDependencies: StoryCompletionRelationApplyDependencies = {
    listRelations: (input) => repositories.storyCodex.listRelations(input),
    createRelation: (input) => repositories.storyCodex.createRelation(input),
    updateRelation: (input) => repositories.storyCodex.updateRelation(input),
    recordRevision: (input) => repositories.storyEntityRevisions.recordRevision(input),
  };
  const storyAttributeApplyDependencies: StoryCompletionAttributeApplyDependencies = {
    listEntities: (input) => repositories.storyCodex.listEntities(input),
    updateEntity: (input) => repositories.storyCodex.updateEntity(input),
    recordRevision: (input) => repositories.storyEntityRevisions.recordRevision(input),
  };
  const storyBeliefApplyDependencies: StoryCompletionBeliefApplyDependencies = {
    listStatesForHolders: (input) => repositories.storySubjective.listStatesForHolders(input),
    upsertState: (input) => repositories.storySubjective.upsertState(input),
    recordRevision: (input) => repositories.storyEntityRevisions.recordRevision(input),
  };
  const storyPhantomApplyDependencies: StoryCompletionPhantomApplyDependencies = {
    listStatesForHolders: (input) => repositories.storySubjective.listStatesForHolders(input),
    upsertState: (input) => repositories.storySubjective.upsertState(input),
    recordRevision: (input) => repositories.storyEntityRevisions.recordRevision(input),
  };

  return {
    async create(input) {
      const parsed = ipcContracts['storyScenes:create'].input.parse(input);
      const project = await loadStoryProject(repositories, parsed.projectId);
      const storySettings = createSceneSettings(parsed.preparation);

      if (parsed.preparation !== undefined) {
        await validatePreparationReferences(repositories, project.id, parsed.preparation);
      }

      return mapSession(
        await repositories.sessions.createSession({
          projectId: project.id,
          title: parsed.title,
          settings: {
            story: storySettings,
          },
        }),
      );
    },

    async updatePreparation(input) {
      const parsed = ipcContracts['storyScenes:updatePreparation'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      const project = await loadStoryProject(repositories, session.project_id);

      requireStorySceneSession(session);
      await validatePreparationReferences(repositories, project.id, parsed.preparation);

      const storySettings = storySceneSessionSettingsSchema.parse({
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
        sceneSetup: parsed.preparation,
      });

      return mapSession(
        await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, storySettings),
        }),
      );
    },

    async draftInitialGoals(input) {
      const parsed = ipcContracts['storyScenes:draftInitialGoals'].input.parse(input);

      if (dependencies.storySceneGoalDraftGenerator === undefined) {
        throw new Error('Генератор черновика целей сцены не подключен.');
      }

      const session = await loadSession(repositories, parsed.sessionId);

      requireStorySceneSession(session);

      const result = await dependencies.storySceneGoalDraftGenerator.draft({
        projectId: session.project_id,
        sessionId: parsed.sessionId,
        location: parsed.location,
        openingSituation: parsed.openingSituation,
        characters: parsed.characters,
      });

      return { goalsByEntityId: result.goalsByEntityId };
    },

    async getLiveSceneState(input) {
      const parsed = ipcContracts['storyScenes:getLiveSceneState'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);

      requireStorySceneSession(session);

      return buildStoryLiveSceneStateDto(repositories, parsed.projectId, parsed.sessionId);
    },

    async applyGmStateEdit(input) {
      const parsed = ipcContracts['storyScenes:applyGmStateEdit'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);

      requireStorySceneSession(session);

      const scene: NonNullable<StoryMechanicsStateDelta['scene']> = {};

      if (parsed.present !== undefined) {
        scene.present = parsed.present;
      }
      if (parsed.concealedPresent !== undefined) {
        scene.concealedPresent = parsed.concealedPresent;
      }
      if (parsed.positions !== undefined) {
        scene.positions = parsed.positions;
      }
      if (parsed.conditionDeltas !== undefined) {
        scene.conditionDeltas = parsed.conditionDeltas;
      }
      if (parsed.goalDeltas !== undefined) {
        scene.goalDeltas = parsed.goalDeltas;
      }
      if (parsed.perceptionReplace !== undefined) {
        scene.perceptionReplace = parsed.perceptionReplace;
      }

      if (Object.keys(scene).length > 0) {
        await repositories.storyState.applyGmStateEdit({
          projectId: parsed.projectId,
          sessionId: parsed.sessionId,
          delta: {
            version: 1,
            stats: [],
            flags: [],
            scene,
            debug: { mechanicsUsed: ['gm-edit'], rationale: 'Manual GM state edit.' },
          },
        });
      }

      return buildStoryLiveSceneStateDto(repositories, parsed.projectId, parsed.sessionId);
    },

    async changeSceneLocation(input) {
      const parsed = ipcContracts['storyScenes:changeSceneLocation'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      await requireStoryProjectScope(repositories, parsed.projectId, session);
      const storySettings = requireStorySceneSession(session);

      assertStorySceneNotCompleting(storySettings);

      if (storySettings.phase === 'completed') {
        throw new RangeError('Локацию нельзя менять в завершённой сцене.');
      }

      const scene = await requireCurrentStorySceneState(
        repositories,
        parsed.projectId,
        parsed.sessionId,
      );
      const location = parsed.location.trim();
      const turnIndex = scene.beats?.length ?? 0;

      await repositories.storyState.applyGmStateEdit({
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: {
            location,
            beats: [{ id: createId(), text: `Действие переносится: ${location}.`, turnIndex }],
            sceneChanges: [{ turnIndex, kind: 'location-changed', detail: `Локация: ${location}` }],
          },
          debug: { mechanicsUsed: ['gm-edit', 'scene-location'], rationale: 'Manual location change.' },
        },
      });

      return buildStoryLiveSceneStateDto(repositories, parsed.projectId, parsed.sessionId);
    },

    async addSceneCharacter(input) {
      const parsed = ipcContracts['storyScenes:addSceneCharacter'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      await requireStoryProjectScope(repositories, parsed.projectId, session);
      const storySettings = requireStorySceneSession(session);

      assertStorySceneNotCompleting(storySettings);

      if (storySettings.phase === 'completed') {
        throw new RangeError('Персонажа нельзя добавить в завершённую сцену.');
      }

      const sceneSetup = storyScenePreparationSchema.parse(storySettings.sceneSetup ?? {});

      if (sceneSetup.actors.some((actor) => actor.entityId === parsed.entityId)) {
        throw new RangeError('Персонаж уже в сцене.');
      }

      const characters = await repositories.storyCodex.listEntities({
        projectId: parsed.projectId,
        kindId: 'character',
      });
      const character = characters.find((entity) => entity.id === parsed.entityId);

      if (character === undefined) {
        throw new RangeError('Персонаж недоступен в этом проекте.');
      }

      // Каст сцены — это `actors` с controller `ai-personal`; добавляем туда нового персонажа, чтобы
      // рантайм собрал ему агента из профиля кодекса (отдельный agent-конфиг не обязателен).
      // Осознание сцены (Волна 2): дописываем и participants — иначе добавленный на лету персонаж
      // выпадал из departed-механики (participants − present) и OOC-ростера возврата по имени.
      const nextStorySettings = storySceneSessionSettingsSchema.parse({
        ...storySettings,
        sceneSetup: {
          ...sceneSetup,
          participants: sceneSetup.participants.includes(parsed.entityId)
            ? sceneSetup.participants
            : [...sceneSetup.participants, parsed.entityId],
          actors: [...sceneSetup.actors, { entityId: parsed.entityId, controller: 'ai-personal' }],
        },
      });
      const updatedSession = await repositories.sessions.updateSession({
        id: session.id,
        settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
      });

      const scene = await requireCurrentStorySceneState(
        repositories,
        parsed.projectId,
        parsed.sessionId,
      );
      const turnIndex = scene.beats?.length ?? 0;
      const present = [...resolveStoryScenePresent(scene)];

      if (!present.includes(parsed.entityId)) {
        present.push(parsed.entityId);
      }

      await repositories.storyState.applyGmStateEdit({
        projectId: parsed.projectId,
        sessionId: parsed.sessionId,
        delta: {
          version: 1,
          stats: [],
          flags: [],
          scene: {
            present,
            beats: [{ id: createId(), text: `${character.label} присоединяется к сцене.`, turnIndex }],
            sceneChanges: [
              {
                turnIndex,
                kind: 'character-added',
                detail: `Добавлен персонаж: ${character.label}`,
                entityId: parsed.entityId,
              },
            ],
          },
          debug: { mechanicsUsed: ['gm-edit', 'scene-character'], rationale: 'Manual character add.' },
        },
      });

      return {
        live: await buildStoryLiveSceneStateDto(repositories, parsed.projectId, parsed.sessionId),
        session: mapSession(updatedSession),
      };
    },

    async listSceneRevisions(input) {
      const parsed = ipcContracts['storyScenes:listSceneRevisions'].input.parse(input);
      await loadStoryProject(repositories, parsed.projectId);

      const scenes = await repositories.storyEntityRevisions.listSceneRevisionSummaries({
        projectId: parsed.projectId,
      });

      return { scenes };
    },

    async revertScene(input) {
      const parsed = ipcContracts['storyScenes:revertScene'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      await requireStoryProjectScope(repositories, parsed.projectId, session);

      // Откат по стабильному source_session_id (не по заголовку: он неуникален и
      // переименовывается — промах/задевание одноимённых сцен).
      const result = await repositories.storyEntityRevisions.revertScene({
        projectId: parsed.projectId,
        sourceSessionId: session.id,
      });

      return result;
    },

    async updatePlayerRole(input) {
      const parsed = ipcContracts['storyScenes:updatePlayerRole'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      await requireStoryProjectScope(repositories, parsed.projectId, session);
      const storySettings = requireStorySceneSession(session);

      assertStorySceneNotCompleting(storySettings);

      if (storySettings.phase === 'completed') {
        throw new RangeError('Роль игрока нельзя менять в завершенной сцене.');
      }

      const sceneSetup = storyScenePreparationSchema.parse(storySettings.sceneSetup ?? {});
      // Рантайм хода определяет НПС-агентов ПО КОНТРОЛЛЕРУ актёров (`readStoryAgenticActors` →
      // ai-personal), а не по playerRole*-полям — поэтому смена роли обязана согласовать actors,
      // иначе взятый под управление персонаж остаётся ai-personal и продолжает играть сам себя
      // (сцена, начатая режиссёром, «не переключается» на персонажа), а прежний player-актёр при
      // обратном переключении так и не возвращается в НПС-каст. Инвариант тот же, что задаёт
      // подготовка (buildStorySceneActors): ровно один player-актёр в режиме character, ноль — в
      // режиме director.
      const playerEntityId =
        parsed.playerRoleMode === 'character' ? parsed.playerRoleEntityId : null;

      if (playerEntityId !== null && !sceneSetup.participants.includes(playerEntityId)) {
        throw new RangeError(
          'Персонаж роли игрока должен быть участником сцены. Сначала добавь его в состав сцены.',
        );
      }

      const reconciledActors = sceneSetup.actors.map((actor) => {
        if (actor.entityId === playerEntityId) {
          return {
            ...actor,
            controller: 'player' as const,
            instructions: parsed.playerRoleInstructions,
            roleLabel: parsed.playerRoleLabel,
          };
        }

        // Бывший персонаж игрока (или любой другой player-актёр) возвращается в НПС-каст; его
        // персональные ручки (goals/initiative/voice/conditions/position) сохраняются как были.
        if (actor.controller === 'player') {
          return { ...actor, controller: 'ai-personal' as const, instructions: '', roleLabel: '' };
        }

        return actor;
      });
      // Участник без строки актёра (сцены, созданные headless/через сырой RPC, держат actors
      // пустыми) — достраиваем player-актёра, остальные поля добьют дефолты схемы на парсе ниже.
      const actors =
        playerEntityId !== null &&
        !reconciledActors.some((actor) => actor.entityId === playerEntityId)
          ? [
              ...reconciledActors,
              {
                entityId: playerEntityId,
                controller: 'player' as const,
                instructions: parsed.playerRoleInstructions,
                roleLabel: parsed.playerRoleLabel,
              },
            ]
          : reconciledActors;

      const nextStorySettings = storySceneSessionSettingsSchema.parse({
        ...storySettings,
        sceneSetup: {
          ...sceneSetup,
          actors,
          playerRoleEntityId: parsed.playerRoleEntityId,
          playerRoleInstructions: parsed.playerRoleInstructions,
          playerRoleLabel: parsed.playerRoleLabel,
          playerRoleMode: parsed.playerRoleMode,
        },
      });

      return mapSession(
        await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        }),
      );
    },

    async updateSceneDirection(input) {
      const parsed = ipcContracts['storyScenes:updateSceneDirection'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      await requireStoryProjectScope(repositories, parsed.projectId, session);
      const storySettings = requireStorySceneSession(session);

      assertStorySceneNotCompleting(storySettings);

      if (storySettings.phase === 'completed') {
        throw new RangeError('Тон и темп нельзя менять в завершенной сцене.');
      }

      const sceneSetup = storyScenePreparationSchema.parse(storySettings.sceneSetup ?? {});
      const nextStorySettings = storySceneSessionSettingsSchema.parse({
        ...storySettings,
        sceneSetup: {
          ...sceneSetup,
          sceneDirection: {
            tempo: parsed.tempo,
            toneTags: parsed.toneTags,
            notes: parsed.notes,
            maxReactors: parsed.maxReactors,
          },
        },
      });

      return mapSession(
        await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        }),
      );
    },

    async updateSceneActorTuning(input) {
      const parsed = ipcContracts['storyScenes:updateSceneActorTuning'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      await requireStoryProjectScope(repositories, parsed.projectId, session);
      const storySettings = requireStorySceneSession(session);

      assertStorySceneNotCompleting(storySettings);

      if (storySettings.phase === 'completed') {
        throw new RangeError('Инициативу и голос нельзя менять в завершенной сцене.');
      }

      const sceneSetup = storyScenePreparationSchema.parse(storySettings.sceneSetup ?? {});

      if (!sceneSetup.actors.some((actor) => actor.entityId === parsed.entityId)) {
        throw new RangeError('Персонаж не участвует в сцене.');
      }

      const actors = sceneSetup.actors.map((actor) =>
        actor.entityId === parsed.entityId
          ? { ...actor, initiative: parsed.initiative, voice: parsed.voice }
          : actor,
      );

      const nextStorySettings = storySceneSessionSettingsSchema.parse({
        ...storySettings,
        sceneSetup: {
          ...sceneSetup,
          actors,
        },
      });

      return mapSession(
        await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        }),
      );
    },

    async confirmPreparation(input) {
      const parsed = ipcContracts['storyScenes:confirmPreparation'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);

      const project = await loadStoryProject(repositories, session.project_id);
      requireStorySceneSession(session);

      const preparation = confirmedStoryScenePreparationSchema.parse(
        readExistingSceneSetup(session),
      );
      await validatePreparationReferences(repositories, project.id, preparation);

      const confirmedAt = new Date().toISOString();
      const storySettings = storySceneSessionSettingsSchema.parse({
        sessionKind: 'scene',
        phase: 'ready',
        preparationRequired: false,
        sceneSetup: {
          ...preparation,
          confirmed: true,
          confirmedAt,
        },
        readyAt: confirmedAt,
      });

      return mapSession(
        await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, storySettings),
        }),
      );
    },

    async resetGenerated(input) {
      const parsed = ipcContracts['storyScenes:resetGenerated'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      await requireStoryProjectScope(repositories, parsed.projectId, session);
      const storySettings = requireStorySceneSession(session);

      // Ранний фазовый гейт — дружелюбный отказ ДО обрыва активного хода; авторитетная проверка
      // повторяется ПОД локом в buildSettings (фаза могла смениться конкурентным вызовом).
      assertStorySceneResettable(storySettings);

      // Reset живёт в ТОМ ЖЕ реестре, что и ходы: активный ход обрывается и джойнится целиком
      // (включая пост-прозовые write-back'и 9a/9b) до начала отката — иначе хвост хода воскрешал
      // бы строки в уже очищенной сцене. Опоздавший новый ход встанет в очередь реестра и упрётся
      // в phase=draft.
      const result = await turnRegistry.run(storyTurnKey(parsed.projectId, session.id), () =>
        repositories.storySceneReset.resetGeneratedData({
          projectId: parsed.projectId,
          sessionId: session.id,
          buildSettings: (currentSettingsJson) => {
            const freshSettings = requireStorySceneSettings(currentSettingsJson);

            assertStorySceneResettable(freshSettings);

            const sceneSetup =
              freshSettings.sceneSetup === undefined
                ? undefined
                : storyScenePreparationSchema.parse({
                    ...freshSettings.sceneSetup,
                    confirmed: false,
                    confirmedAt: null,
                  });
            const nextStorySettings = storySceneSessionSettingsSchema.parse({
              sessionKind: 'scene',
              phase: 'draft',
              preparationRequired: true,
              ...(sceneSetup === undefined ? {} : { sceneSetup }),
            });

            return mergeSessionStorySettings(currentSettingsJson as DbJsonValue, nextStorySettings);
          },
        }),
      );

      // Пост-транзакция, best-effort: векторы удалённой сессионной памяти в семантическом индексе
      // (как чистка при удалении проекта) — сбой не откатывает уже применённый reset.
      if (dependencies.memorySemanticIndexer !== undefined) {
        for (const memoryItemId of result.deletedMemoryItemIds) {
          try {
            await dependencies.memorySemanticIndexer.deleteItem(memoryItemId);
          } catch (error) {
            console.warn('Memory vector cleanup after scene reset failed.', error);
          }
        }
      }

      // У незавершённой сцены durable-ревизий быть не должно (их пишет только completion-apply) —
      // ненулевой результат означает легаси-строки или write-back мимо гейтов, фиксируем в логе.
      if (result.revert.removedRevisions > 0 || result.revert.skippedDiverged > 0) {
        console.warn(
          `Scene reset reverted unexpected durable revisions (session ${session.id}): ` +
            `removed=${result.revert.removedRevisions}, skippedDiverged=${result.revert.skippedDiverged}.`,
        );
      }

      return mapSession(result.session);
    },

    async complete(input) {
      const parsed = ipcContracts['storyScenes:complete'].input.parse(input);

      return repositories.messages.withSessionMessageOrderLock(parsed.sessionId, async () => {
        const session = await loadSession(repositories, parsed.sessionId);
        await requireStoryProjectScope(repositories, parsed.projectId, session);
        const storySettings = requireStorySceneSession(session);

        if (storySettings.phase === 'completed') {
          const review = readCompletionReview(storySettings);

          if (review !== null) {
            return {
              session: mapSession(session),
              review,
            };
          }

          throw new RangeError('Сцена уже завершена.');
        }

        if (storySettings.phase === 'completing') {
          throw new RangeError(
            'Идёт посекционный сбор итогов — завершите или отмените его на экране завершения.',
          );
        }

        if (storySettings.phase !== 'ready' && storySettings.phase !== 'playing') {
          throw new RangeError('Сцену можно завершить только после подготовки.');
        }

        if (storySettings.preparationRequired || storySettings.sceneSetup?.confirmed !== true) {
          throw new RangeError('Сцену можно завершить только после подтверждения подготовки.');
        }

        if (await repositories.messages.hasActiveMessagesForSession(session.id)) {
          throw new RangeError('Нельзя завершить сцену, пока ход еще генерируется.');
        }

        const recentMessages = await repositories.messages.listRecentMessages(session.id, 100);
        const latestTurnMessage = [...recentMessages]
          .reverse()
          .find((message) => message.status === 'complete' && isStoryTurnRole(message.role));

        if (latestTurnMessage?.role === 'user') {
          throw new RangeError('Дождитесь ответа нарратора перед завершением сцены.');
        }

        // Ф1 (00plans/story-stress-gripes-plan.md, G-E): длина сцены для адаптивного капа canonEvents
        // (resolveStoryCanonEventMax) — кап 6 калиброван на короткие сцены и молча резал вехи на
        // длинных прогонах.
        const turnCount = await resolveCompletionTurnCount(repositories, {
          projectId: parsed.projectId,
          sessionId: session.id,
          recentMessages,
        });

        // Единый пайплайн с посекционным сбором (00plans/story-completion-gathering-plan.md):
        // те же секции-раннеры, что дергает экран завершения, но одним проходом в памяти и с одним
        // финальным персистом — прежнее поведение монолитного complete() для CLI/headless.
        // Параллелизм прежний: три последовательных шага, затем шесть кодекс-секций разом.
        const completedAt = new Date().toISOString();
        let gathering = createInitialCompletionGathering({
          resumePhase: storySettings.phase === 'ready' ? 'ready' : 'playing',
          sourceLastMessageId: latestTurnMessage?.id ?? null,
          turnCount: turnCount ?? 0,
          now: completedAt,
        });
        const sectionContext = {
          repositories,
          dependencies,
          projectId: parsed.projectId,
          session,
          storySettings,
        };

        for (const section of ['tail-checkpoint', 'scene-summary', 'canon-events'] as const) {
          const outcome = await executeCompletionGatheringSection({
            ...sectionContext,
            gathering,
            section,
          });
          gathering = withGatheringSectionOutcome(gathering, section, outcome, completedAt);
        }

        const codexOutcomes = await Promise.all(
          STORY_COMPLETION_CODEX_SECTION_IDS.map(async (section) => ({
            section,
            outcome: await executeCompletionGatheringSection({
              ...sectionContext,
              gathering,
              section,
            }),
          })),
        );

        for (const { section, outcome } of codexOutcomes) {
          gathering = withGatheringSectionOutcome(gathering, section, outcome, completedAt);
        }

        const review = await assembleCompletionReviewFromGathering({
          repositories,
          projectId: parsed.projectId,
          session,
          storySettings,
          gathering,
          completedAt,
        });
        const nextStorySettings = storySceneSessionSettingsSchema.parse({
          ...storySettings,
          phase: 'completed',
          completedAt,
          completionReview: review,
        });
        const updatedSession = await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        });

        return {
          session: mapSession(updatedSession),
          review,
        };
      });
    },

    async startCompletionGathering(input) {
      const parsed = ipcContracts['storyScenes:startCompletionGathering'].input.parse(input);

      return repositories.messages.withSessionMessageOrderLock(parsed.sessionId, async () => {
        const session = await loadSession(repositories, parsed.sessionId);
        await requireStoryProjectScope(repositories, parsed.projectId, session);
        const storySettings = requireStorySceneSession(session);

        // Идемпотентность: повторный старт возвращает уже идущий сбор (экран перезагрузился).
        if (storySettings.phase === 'completing' && storySettings.completionGathering !== undefined) {
          return {
            session: mapSession(session),
            gathering: storySettings.completionGathering,
          };
        }

        if (storySettings.phase === 'completed') {
          throw new RangeError('Сцена уже завершена.');
        }

        if (storySettings.phase !== 'ready' && storySettings.phase !== 'playing') {
          throw new RangeError('Сцену можно завершить только после подготовки.');
        }

        if (storySettings.preparationRequired || storySettings.sceneSetup?.confirmed !== true) {
          throw new RangeError('Сцену можно завершить только после подтверждения подготовки.');
        }

        if (await repositories.messages.hasActiveMessagesForSession(session.id)) {
          throw new RangeError('Нельзя начать сбор итогов, пока ход еще генерируется.');
        }

        const recentMessages = await repositories.messages.listRecentMessages(session.id, 100);
        const latestTurnMessage = [...recentMessages]
          .reverse()
          .find((message) => message.status === 'complete' && isStoryTurnRole(message.role));

        if (latestTurnMessage?.role === 'user') {
          throw new RangeError('Дождитесь ответа нарратора перед завершением сцены.');
        }

        const turnCount = await resolveCompletionTurnCount(repositories, {
          projectId: parsed.projectId,
          sessionId: session.id,
          recentMessages,
        });
        const gathering = createInitialCompletionGathering({
          resumePhase: storySettings.phase,
          sourceLastMessageId: latestTurnMessage?.id ?? null,
          turnCount: turnCount ?? 0,
          now: new Date().toISOString(),
        });
        const nextStorySettings = storySceneSessionSettingsSchema.parse({
          ...storySettings,
          phase: 'completing',
          completionGathering: gathering,
        });
        const updatedSession = await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        });

        return { session: mapSession(updatedSession), gathering };
      });
    },

    async runCompletionSection(input) {
      const parsed = ipcContracts['storyScenes:runCompletionSection'].input.parse(input);
      // Снимок состояния и валидация зависимостей — БЕЗ лока: LLM-вызов секции длинный, держать
      // под ним advisory-лок сессии нельзя (в фазе 'completing' ходов всё равно нет).
      const session = await loadSession(repositories, parsed.sessionId);
      await requireStoryProjectScope(repositories, parsed.projectId, session);
      const storySettings = requireStorySceneSession(session);

      if (storySettings.phase !== 'completing' || storySettings.completionGathering === undefined) {
        throw new RangeError('Сбор итогов не запущен.');
      }

      const gathering = storySettings.completionGathering;

      for (const dependency of storyCompletionGatheringSectionDependencies[parsed.section]) {
        const status = gathering.sections[dependency].status;
        // scene-summary с fallback-партиалом (LLM упал, стич сохранён) не блокирует зависимых.
        const satisfied =
          status === 'done' ||
          status === 'skipped' ||
          (dependency === 'scene-summary' && gathering.partials.sceneSummary !== undefined);

        if (!satisfied) {
          throw new RangeError(`Сначала выполните секцию «${dependency}».`);
        }
      }

      const outcome = await executeCompletionGatheringSection({
        repositories,
        dependencies,
        projectId: parsed.projectId,
        session,
        storySettings,
        gathering,
        section: parsed.section,
      });

      // Персист итога — read-merge-write под локом: клиент гоняет кодекс-секции параллельно, и
      // каждый merge должен видеть свежие статусы соседей (иначе lost update в settings_json).
      return repositories.messages.withSessionMessageOrderLock(parsed.sessionId, async () => {
        const freshSession = await loadSession(repositories, parsed.sessionId);
        const freshSettings = requireStorySceneSession(freshSession);

        if (
          freshSettings.phase !== 'completing' ||
          freshSettings.completionGathering?.id !== gathering.id
        ) {
          throw new RangeError('Сбор итогов был отменён или перезапущен.');
        }

        const nextGathering = withGatheringSectionOutcome(
          freshSettings.completionGathering,
          parsed.section,
          outcome,
          new Date().toISOString(),
        );
        const nextStorySettings = storySceneSessionSettingsSchema.parse({
          ...freshSettings,
          completionGathering: nextGathering,
        });
        const updatedSession = await repositories.sessions.updateSession({
          id: freshSession.id,
          settings: mergeSessionStorySettings(freshSession.settings_json, nextStorySettings),
        });

        return { session: mapSession(updatedSession), gathering: nextGathering };
      });
    },

    async cancelCompletionGathering(input) {
      const parsed = ipcContracts['storyScenes:cancelCompletionGathering'].input.parse(input);

      return repositories.messages.withSessionMessageOrderLock(parsed.sessionId, async () => {
        const session = await loadSession(repositories, parsed.sessionId);
        await requireStoryProjectScope(repositories, parsed.projectId, session);
        const storySettings = requireStorySceneSession(session);

        if (storySettings.phase !== 'completing' || storySettings.completionGathering === undefined) {
          throw new RangeError('Сбор итогов не запущен.');
        }

        // Решение пользователя: отмена сбрасывает партиалы начисто (следующий старт — с нуля).
        const { completionGathering, ...restSettings } = storySettings;
        const nextStorySettings = storySceneSessionSettingsSchema.parse({
          ...restSettings,
          phase: completionGathering.resumePhase,
        });
        const updatedSession = await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        });

        return mapSession(updatedSession);
      });
    },

    async finalizeCompletionGathering(input) {
      const parsed = ipcContracts['storyScenes:finalizeCompletionGathering'].input.parse(input);

      return repositories.messages.withSessionMessageOrderLock(parsed.sessionId, async () => {
        const session = await loadSession(repositories, parsed.sessionId);
        await requireStoryProjectScope(repositories, parsed.projectId, session);
        const storySettings = requireStorySceneSession(session);

        if (storySettings.phase !== 'completing' || storySettings.completionGathering === undefined) {
          throw new RangeError('Сбор итогов не запущен.');
        }

        // Жёстких требований к секциям нет: несделанные/упавшие уходят пустыми с пометками в
        // codexExtractionIssues, итог — на fallback-стиче (graceful-семантика прежнего complete()).
        // UI по умолчанию финализирует только когда всё done; «завершить с пропусками» — явная кнопка.
        const completedAt = new Date().toISOString();
        const review = await assembleCompletionReviewFromGathering({
          repositories,
          projectId: parsed.projectId,
          session,
          storySettings,
          gathering: storySettings.completionGathering,
          completedAt,
        });
        const { completionGathering, ...restSettings } = storySettings;
        void completionGathering;
        const nextStorySettings = storySceneSessionSettingsSchema.parse({
          ...restSettings,
          phase: 'completed',
          completedAt,
          completionReview: review,
        });
        const updatedSession = await repositories.sessions.updateSession({
          id: session.id,
          settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        });

        return { session: mapSession(updatedSession), review };
      });
    },

    async getCompletionReview(input) {
      const parsed = ipcContracts['storyScenes:getCompletionReview'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      await requireStoryProjectScope(repositories, parsed.projectId, session);
      const storySettings = requireStorySceneSession(session);

      return readCompletionReview(storySettings);
    },

    async applyCompletionReview(input) {
      const parsed = ipcContracts['storyScenes:applyCompletionReview'].input.parse(input);
      const session = await loadSession(repositories, parsed.sessionId);
      await requireStoryProjectScope(repositories, parsed.projectId, session);
      const storySettings = requireStorySceneSession(session);

      if (storySettings.phase !== 'completed') {
        throw new RangeError('Сначала завершите сцену.');
      }

      const review = readCompletionReview(storySettings);

      if (review === null || review.id !== parsed.reviewId || review.status !== 'pending') {
        throw new RangeError('Пакет завершения сцены недоступен.');
      }

      const mergedReview = mergeCompletionReviewApplyInput(review, parsed);
      const applyPlan = createCompletionReviewStepPlan({
        review: mergedReview,
        sessionTitle: session.title,
        storySettings,
        step: 'all',
      });
      const codexApply = await applyStoryCompletionCodexEntities({
        deps: storyCodexApplyDependencies,
        projectId: parsed.projectId,
        sceneKey: session.title,
        review: applyPlan.review,
        step: 'all',
      });
      const relationApply = await applyStoryCompletionRelationChanges({
        deps: storyRelationApplyDependencies,
        projectId: parsed.projectId,
        sceneKey: session.title,
        review: codexApply.review,
        step: 'all',
      });
      const attributeApply = await applyStoryCompletionAttributeChanges({
        deps: storyAttributeApplyDependencies,
        projectId: parsed.projectId,
        sceneKey: session.title,
        review: relationApply.review,
        step: 'all',
      });
      const beliefApply = await applyStoryCompletionBeliefChanges({
        deps: storyBeliefApplyDependencies,
        projectId: parsed.projectId,
        sceneKey: session.title,
        review: attributeApply.review,
        step: 'all',
      });
      const phantomApply = await applyStoryCompletionPhantomChanges({
        deps: storyPhantomApplyDependencies,
        projectId: parsed.projectId,
        sceneKey: session.title,
        review: beliefApply.review,
        step: 'all',
      });
      const appliedAt = new Date().toISOString();
      const appliedIds = collectCompletionReviewAppliedIds(phantomApply.review);
      const appliedReview = storyCompletionReviewPacketSchema.parse({
        ...phantomApply.review,
        status: 'applied',
        updatedAt: appliedAt,
        appliedAt,
        applied: appliedIds,
      });
      const nextStorySettings = storySceneSessionSettingsSchema.parse({
        ...storySettings,
        completionReview: appliedReview,
      });
      // In-world метка сцены для хребта времени (Ф0): берём timeBlock из последнего снапшота. Без throw
      // и без strict-парса — метка косметическая, не должна ронять завершение сцены на неполном снапшоте.
      const sceneSnapshot = await repositories.storyState.getCurrentSnapshot({
        projectId: parsed.projectId,
        sessionId: session.id,
      });
      const sceneSnapshotState =
        sceneSnapshot === null
          ? null
          : storyMechanicsStateSchema.safeParse(sceneSnapshot.state_json);
      const storyTimeLabel =
        sceneSnapshotState !== null && sceneSnapshotState.success
          ? (sceneSnapshotState.data.scene.timeBlock ?? null)
          : null;

      const persisted = await repositories.storyCompletion.applyCompletionReview({
        projectId: parsed.projectId,
        sessionId: session.id,
        reviewId: review.id,
        expectedReviewUpdatedAt: review.updatedAt,
        settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        memoryPromotions: applyPlan.memoryPromotions,
        memoryReflections: applyPlan.memoryReflections,
        storyEvents: applyPlan.storyEvents,
        storyTimeLabel,
        relationHistory: relationApply.relationHistory,
        attributeHistory: attributeApply.attributeHistory,
      });

      await upsertStoryEventsSafely(
        repositories,
        dependencies.storyCanonSemanticIndexer,
        parsed.projectId,
        persisted.storyEvents,
      );
      await upsertStoryEntitiesSafely(
        repositories,
        dependencies.storyCanonSemanticIndexer,
        parsed.projectId,
        [...codexApply.indexedEntities, ...attributeApply.indexedEntities],
      );

      return {
        session: mapSession(persisted.session),
        review: appliedReview,
        promotedMemory: persisted.memoryItems.map(mapMemoryItem),
        approvedCanonEvents: persisted.storyEvents.map(mapEvent),
      };
    },

    async applyCompletionReviewStep(input) {
      const parsed = ipcContracts['storyScenes:applyCompletionReviewStep'].input.parse(input);
      const { review, session, storySettings } = await loadPendingCompletionReviewContext(
        repositories,
        parsed.projectId,
        parsed.sessionId,
        parsed.reviewId,
      );
      const mergedReview = mergeCompletionReviewApplyInput(review, parsed);
      const stepPlan = createCompletionReviewStepPlan({
        review: mergedReview,
        sessionTitle: session.title,
        storySettings,
        step: parsed.step,
      });
      const codexApply = await applyStoryCompletionCodexEntities({
        deps: storyCodexApplyDependencies,
        projectId: parsed.projectId,
        sceneKey: session.title,
        review: stepPlan.review,
        step: parsed.step,
      });
      const relationApply = await applyStoryCompletionRelationChanges({
        deps: storyRelationApplyDependencies,
        projectId: parsed.projectId,
        sceneKey: session.title,
        review: codexApply.review,
        step: parsed.step,
      });
      const attributeApply = await applyStoryCompletionAttributeChanges({
        deps: storyAttributeApplyDependencies,
        projectId: parsed.projectId,
        sceneKey: session.title,
        review: relationApply.review,
        step: parsed.step,
      });
      const beliefApply = await applyStoryCompletionBeliefChanges({
        deps: storyBeliefApplyDependencies,
        projectId: parsed.projectId,
        sceneKey: session.title,
        review: attributeApply.review,
        step: parsed.step,
      });
      const phantomApply = await applyStoryCompletionPhantomChanges({
        deps: storyPhantomApplyDependencies,
        projectId: parsed.projectId,
        sceneKey: session.title,
        review: beliefApply.review,
        step: parsed.step,
      });
      const plannedReview = storyCompletionReviewPacketSchema.parse({
        ...phantomApply.review,
        applied: collectCompletionReviewAppliedIds(phantomApply.review),
      });
      const nextReview = areCompletionReviewsEqual(plannedReview, review)
        ? plannedReview
        : storyCompletionReviewPacketSchema.parse({
            ...plannedReview,
            updatedAt: new Date().toISOString(),
          });

      if (areCompletionReviewsEqual(nextReview, review)) {
        return {
          session: mapSession(session),
          review,
          promotedMemory: [],
          approvedCanonEvents: [],
        };
      }

      const nextStorySettings = storySceneSessionSettingsSchema.parse({
        ...storySettings,
        completionReview: nextReview,
      });
      const settings = mergeSessionStorySettings(session.settings_json, nextStorySettings);

      const persisted = await repositories.storyCompletion.applyCompletionReview({
        projectId: parsed.projectId,
        sessionId: session.id,
        reviewId: review.id,
        expectedReviewUpdatedAt: review.updatedAt,
        settings,
        memoryPromotions: stepPlan.memoryPromotions,
        memoryReflections: stepPlan.memoryReflections,
        storyEvents: stepPlan.storyEvents,
        relationHistory: relationApply.relationHistory,
        attributeHistory: attributeApply.attributeHistory,
      });

      await upsertStoryEventsSafely(
        repositories,
        dependencies.storyCanonSemanticIndexer,
        parsed.projectId,
        persisted.storyEvents,
      );
      await upsertStoryEntitiesSafely(
        repositories,
        dependencies.storyCanonSemanticIndexer,
        parsed.projectId,
        [...codexApply.indexedEntities, ...attributeApply.indexedEntities],
      );

      return {
        session: mapSession(persisted.session),
        review: nextReview,
        promotedMemory: persisted.memoryItems.map(mapMemoryItem),
        approvedCanonEvents: persisted.storyEvents.map(mapEvent),
      };
    },

    async regenerateCompletionSummary(input) {
      const parsed = ipcContracts['storyScenes:regenerateCompletionSummary'].input.parse(input);
      const { review, session, storySettings } = await loadPendingCompletionReviewContext(
        repositories,
        parsed.projectId,
        parsed.sessionId,
        parsed.reviewId,
      );

      if (review.sceneSummary.appliedStoryEventId !== undefined) {
        throw new RangeError('Итог сцены уже сохранён в канон и не может быть перегенерирован.');
      }

      const checkpointRows = await repositories.summaries.listStorySceneCheckpoints({
        projectId: parsed.projectId,
        sessionId: session.id,
      });
      const checkpointSummaries = mapStorySceneCheckpointSummariesForCompletion(checkpointRows);
      const generated =
        dependencies.storySceneCompletionSummaryRegenerator === undefined
          ? {
              content: buildFallbackCompletionSummary({
                checkpointSummaries,
                sessionTitle: session.title,
                storySettings,
              }),
            }
          : await dependencies.storySceneCompletionSummaryRegenerator.regenerate({
              projectId: parsed.projectId,
              sessionId: session.id,
              sessionTitle: session.title,
              storySettings,
              checkpointSummaries,
              instructions: parsed.instructions,
            });
      const updatedAt = new Date().toISOString();
      const nextReview = storyCompletionReviewPacketSchema.parse({
        ...review,
        updatedAt,
        source: {
          ...review.source,
          summaryId: checkpointSummaries.at(-1)?.id ?? review.source.summaryId,
        },
        sceneSummary: {
          ...review.sceneSummary,
          text: generated.content,
          decision: 'approved',
        },
      });
      const nextStorySettings = storySceneSessionSettingsSchema.parse({
        ...storySettings,
        completionReview: nextReview,
      });
      const persisted = await repositories.storyCompletion.applyCompletionReview({
        projectId: parsed.projectId,
        sessionId: session.id,
        reviewId: review.id,
        expectedReviewUpdatedAt: review.updatedAt,
        settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        memoryPromotions: [],
        memoryReflections: [],
        storyEvents: [],
      });

      return {
        session: mapSession(persisted.session),
        review: nextReview,
        promotedMemory: [],
        approvedCanonEvents: [],
      };
    },

    async regenerateCompletionMemoryReflection(input) {
      const parsed =
        ipcContracts['storyScenes:regenerateCompletionMemoryReflection'].input.parse(input);
      const { review, session, storySettings } = await loadPendingCompletionReviewContext(
        repositories,
        parsed.projectId,
        parsed.sessionId,
        parsed.reviewId,
      );
      const reflection = review.memoryReflections.find((item) => item.id === parsed.reflectionId);

      if (reflection === undefined) {
        throw new RangeError(`Unknown completion memory reflection: ${parsed.reflectionId}.`);
      }

      if (reflection.appliedMemoryItemId !== undefined || reflection.decision === 'rejected') {
        throw new RangeError('Рефлексия памяти уже применена и не может быть перегенерирована.');
      }

      const checkpointRows = await repositories.summaries.listStorySceneCheckpoints({
        projectId: parsed.projectId,
        sessionId: session.id,
      });
      const checkpointSummaries = mapStorySceneCheckpointSummariesForCompletion(checkpointRows);
      const memoryPromotionsById = new Map(
        review.memoryPromotions.map((promotion) => [promotion.id, promotion]),
      );
      const candidatePromotions = reflection.candidatePromotionIds
        .map((candidateId) => memoryPromotionsById.get(candidateId))
        .filter((promotion): promotion is StoryCompletionMemoryPromotion => promotion !== undefined);
      const regenerationInput = {
        projectId: parsed.projectId,
        sessionId: session.id,
        sessionTitle: session.title,
        storySettings,
        checkpointSummaries,
        subject: reflection.subject,
        topic: reflection.topic,
        relation: reflection.relation,
        action: reflection.action,
        currentContent: reflection.result.content,
        selectedExistingMemory: reflection.existingMemory.filter(
          (memory) => memory.selectedForSupersede,
        ),
        candidatePromotions,
        instructions: parsed.instructions,
      };
      const generated =
        dependencies.storySceneCompletionMemoryReflectionRegenerator === undefined
          ? {
              content: buildFallbackStorySceneMemoryReflection(regenerationInput),
            }
          : await dependencies.storySceneCompletionMemoryReflectionRegenerator.regenerate(
              regenerationInput,
            );
      const updatedAt = new Date().toISOString();
      const nextReview = storyCompletionReviewPacketSchema.parse({
        ...review,
        updatedAt,
        memoryReflections: review.memoryReflections.map((item) =>
          item.id === reflection.id
            ? {
                ...item,
                decision: 'approved',
                result: {
                  ...item.result,
                  content: generated.content,
                },
              }
            : item,
        ),
      });
      const nextStorySettings = storySceneSessionSettingsSchema.parse({
        ...storySettings,
        completionReview: nextReview,
      });
      const persisted = await repositories.storyCompletion.applyCompletionReview({
        projectId: parsed.projectId,
        sessionId: session.id,
        reviewId: review.id,
        expectedReviewUpdatedAt: review.updatedAt,
        settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        memoryPromotions: [],
        memoryReflections: [],
        storyEvents: [],
      });

      return {
        session: mapSession(persisted.session),
        review: nextReview,
        promotedMemory: [],
        approvedCanonEvents: [],
      };
    },

    async regenerateCompletionCanonFact(input) {
      const parsed = ipcContracts['storyScenes:regenerateCompletionCanonFact'].input.parse(input);
      const { review, session, storySettings } = await loadPendingCompletionReviewContext(
        repositories,
        parsed.projectId,
        parsed.sessionId,
        parsed.reviewId,
      );
      const candidate = review.canonFacts.find((item) => item.id === parsed.canonFactId);

      if (candidate === undefined) {
        throw new RangeError(`Unknown completion canon fact: ${parsed.canonFactId}.`);
      }

      if (candidate.appliedEntityId !== undefined || candidate.decision === 'rejected') {
        throw new RangeError('Факт канона уже применён и не может быть перегенерирован.');
      }

      const checkpointSummaries = mapStorySceneCheckpointSummariesForCompletion(
        await repositories.summaries.listStorySceneCheckpoints({
          projectId: parsed.projectId,
          sessionId: session.id,
        }),
      );
      const generated =
        dependencies.storySceneCanonExtractor === undefined
          ? { result: candidate.result, relation: candidate.relation, action: candidate.action }
          : await dependencies.storySceneCanonExtractor.regenerate({
              projectId: parsed.projectId,
              sessionId: session.id,
              sessionTitle: session.title,
              storySettings,
              checkpointSummaries,
              sceneSummary: review.sceneSummary.text,
              instructions: parsed.instructions,
              candidate,
            });
      const nextReview = storyCompletionReviewPacketSchema.parse({
        ...review,
        updatedAt: new Date().toISOString(),
        canonFacts: review.canonFacts.map((item) =>
          item.id === candidate.id
            ? {
                ...item,
                decision: 'approved',
                relation: generated.relation,
                action: generated.action,
                result: generated.result,
              }
            : item,
        ),
      });

      return persistRegeneratedCompletionReview(repositories, {
        projectId: parsed.projectId,
        session,
        storySettings,
        review,
        nextReview,
      });
    },

    async regenerateCompletionStoryline(input) {
      const parsed = ipcContracts['storyScenes:regenerateCompletionStoryline'].input.parse(input);
      const { review, session, storySettings } = await loadPendingCompletionReviewContext(
        repositories,
        parsed.projectId,
        parsed.sessionId,
        parsed.reviewId,
      );
      const candidate = review.storylineUpdates.find((item) => item.id === parsed.storylineId);

      if (candidate === undefined) {
        throw new RangeError(`Unknown completion storyline: ${parsed.storylineId}.`);
      }

      if (candidate.appliedEntityId !== undefined || candidate.decision === 'rejected') {
        throw new RangeError('Сюжетная линия уже применена и не может быть перегенерирована.');
      }

      const checkpointSummaries = mapStorySceneCheckpointSummariesForCompletion(
        await repositories.summaries.listStorySceneCheckpoints({
          projectId: parsed.projectId,
          sessionId: session.id,
        }),
      );
      const generated =
        dependencies.storySceneStorylineExtractor === undefined
          ? { result: candidate.result, relation: candidate.relation, action: candidate.action }
          : await dependencies.storySceneStorylineExtractor.regenerate({
              projectId: parsed.projectId,
              sessionId: session.id,
              sessionTitle: session.title,
              storySettings,
              checkpointSummaries,
              sceneSummary: review.sceneSummary.text,
              instructions: parsed.instructions,
              candidate,
            });
      const nextReview = storyCompletionReviewPacketSchema.parse({
        ...review,
        updatedAt: new Date().toISOString(),
        storylineUpdates: review.storylineUpdates.map((item) =>
          item.id === candidate.id
            ? {
                ...item,
                decision: 'approved',
                relation: generated.relation,
                action: generated.action,
                result: generated.result,
              }
            : item,
        ),
      });

      return persistRegeneratedCompletionReview(repositories, {
        projectId: parsed.projectId,
        session,
        storySettings,
        review,
        nextReview,
      });
    },

    async regenerateCompletionRelationChange(input) {
      const parsed =
        ipcContracts['storyScenes:regenerateCompletionRelationChange'].input.parse(input);
      const { review, session, storySettings } = await loadPendingCompletionReviewContext(
        repositories,
        parsed.projectId,
        parsed.sessionId,
        parsed.reviewId,
      );
      const candidate = review.relationChanges.find((item) => item.id === parsed.relationChangeId);

      if (candidate === undefined) {
        throw new RangeError(`Unknown completion relation change: ${parsed.relationChangeId}.`);
      }

      if (candidate.appliedRelationId !== undefined || candidate.decision === 'rejected') {
        throw new RangeError('Связь уже применена и не может быть перегенерирована.');
      }

      const checkpointSummaries = mapStorySceneCheckpointSummariesForCompletion(
        await repositories.summaries.listStorySceneCheckpoints({
          projectId: parsed.projectId,
          sessionId: session.id,
        }),
      );
      const generated =
        dependencies.storySceneRelationExtractor === undefined
          ? { result: candidate.result, relation: candidate.relation, action: candidate.action }
          : await dependencies.storySceneRelationExtractor.regenerate({
              projectId: parsed.projectId,
              sessionId: session.id,
              sessionTitle: session.title,
              storySettings,
              checkpointSummaries,
              sceneSummary: review.sceneSummary.text,
              instructions: parsed.instructions,
              candidate,
            });
      const nextReview = storyCompletionReviewPacketSchema.parse({
        ...review,
        updatedAt: new Date().toISOString(),
        relationChanges: review.relationChanges.map((item) =>
          item.id === candidate.id
            ? {
                ...item,
                decision: 'approved',
                relation: generated.relation,
                action: generated.action,
                result: generated.result,
              }
            : item,
        ),
      });

      return persistRegeneratedCompletionReview(repositories, {
        projectId: parsed.projectId,
        session,
        storySettings,
        review,
        nextReview,
      });
    },

    async regenerateCompletionAttributeChange(input) {
      const parsed =
        ipcContracts['storyScenes:regenerateCompletionAttributeChange'].input.parse(input);
      const { review, session, storySettings } = await loadPendingCompletionReviewContext(
        repositories,
        parsed.projectId,
        parsed.sessionId,
        parsed.reviewId,
      );
      const candidate = review.attributeChanges.find(
        (item) => item.id === parsed.attributeChangeId,
      );

      if (candidate === undefined) {
        throw new RangeError(`Unknown completion attribute change: ${parsed.attributeChangeId}.`);
      }

      if (candidate.appliedEntityId !== undefined || candidate.decision === 'rejected') {
        throw new RangeError('Атрибут уже применён и не может быть перегенерирован.');
      }

      const checkpointSummaries = mapStorySceneCheckpointSummariesForCompletion(
        await repositories.summaries.listStorySceneCheckpoints({
          projectId: parsed.projectId,
          sessionId: session.id,
        }),
      );
      const generated =
        dependencies.storySceneAttributeExtractor === undefined
          ? { result: candidate.result, action: candidate.action }
          : await dependencies.storySceneAttributeExtractor.regenerate({
              projectId: parsed.projectId,
              sessionId: session.id,
              sessionTitle: session.title,
              storySettings,
              checkpointSummaries,
              sceneSummary: review.sceneSummary.text,
              instructions: parsed.instructions,
              candidate,
            });
      const nextReview = storyCompletionReviewPacketSchema.parse({
        ...review,
        updatedAt: new Date().toISOString(),
        attributeChanges: review.attributeChanges.map((item) =>
          item.id === candidate.id
            ? {
                ...item,
                decision: 'approved',
                action: generated.action,
                result: generated.result,
              }
            : item,
        ),
      });

      return persistRegeneratedCompletionReview(repositories, {
        projectId: parsed.projectId,
        session,
        storySettings,
        review,
        nextReview,
      });
    },

    async regenerateCompletionBeliefChange(input) {
      const parsed =
        ipcContracts['storyScenes:regenerateCompletionBeliefChange'].input.parse(input);
      const { review, session, storySettings } = await loadPendingCompletionReviewContext(
        repositories,
        parsed.projectId,
        parsed.sessionId,
        parsed.reviewId,
      );
      const candidate = review.beliefChanges.find((item) => item.id === parsed.beliefChangeId);

      if (candidate === undefined) {
        throw new RangeError(`Unknown completion belief change: ${parsed.beliefChangeId}.`);
      }

      if (candidate.appliedStateId !== undefined || candidate.decision === 'rejected') {
        throw new RangeError('Мнение уже применено и не может быть перегенерировано.');
      }

      const checkpointSummaries = mapStorySceneCheckpointSummariesForCompletion(
        await repositories.summaries.listStorySceneCheckpoints({
          projectId: parsed.projectId,
          sessionId: session.id,
        }),
      );
      const generated =
        dependencies.storySceneBeliefExtractor === undefined
          ? { result: candidate.result, action: candidate.action }
          : await dependencies.storySceneBeliefExtractor.regenerate({
              projectId: parsed.projectId,
              sessionId: session.id,
              sessionTitle: session.title,
              storySettings,
              checkpointSummaries,
              sceneSummary: review.sceneSummary.text,
              instructions: parsed.instructions,
              candidate,
            });
      const nextReview = storyCompletionReviewPacketSchema.parse({
        ...review,
        updatedAt: new Date().toISOString(),
        beliefChanges: review.beliefChanges.map((item) =>
          item.id === candidate.id
            ? {
                ...item,
                decision: 'approved',
                action: generated.action,
                result: generated.result,
              }
            : item,
        ),
      });

      return persistRegeneratedCompletionReview(repositories, {
        projectId: parsed.projectId,
        session,
        storySettings,
        review,
        nextReview,
      });
    },

    async regenerateCompletionPhantomChange(input) {
      const parsed =
        ipcContracts['storyScenes:regenerateCompletionPhantomChange'].input.parse(input);
      const { review, session, storySettings } = await loadPendingCompletionReviewContext(
        repositories,
        parsed.projectId,
        parsed.sessionId,
        parsed.reviewId,
      );
      const candidate = review.phantomChanges.find((item) => item.id === parsed.phantomChangeId);

      if (candidate === undefined) {
        throw new RangeError(`Unknown completion phantom change: ${parsed.phantomChangeId}.`);
      }

      if (candidate.appliedStateId !== undefined || candidate.decision === 'rejected') {
        throw new RangeError('Фантом уже применён и не может быть перегенерирован.');
      }

      const checkpointSummaries = mapStorySceneCheckpointSummariesForCompletion(
        await repositories.summaries.listStorySceneCheckpoints({
          projectId: parsed.projectId,
          sessionId: session.id,
        }),
      );
      const generated =
        dependencies.storyScenePhantomExtractor === undefined
          ? { result: candidate.result, action: candidate.action }
          : await dependencies.storyScenePhantomExtractor.regenerate({
              projectId: parsed.projectId,
              sessionId: session.id,
              sessionTitle: session.title,
              storySettings,
              checkpointSummaries,
              sceneSummary: review.sceneSummary.text,
              instructions: parsed.instructions,
              candidate,
            });
      const nextReview = storyCompletionReviewPacketSchema.parse({
        ...review,
        updatedAt: new Date().toISOString(),
        phantomChanges: review.phantomChanges.map((item) =>
          item.id === candidate.id
            ? {
                ...item,
                decision: 'approved',
                action: generated.action,
                result: generated.result,
              }
            : item,
        ),
      });

      return persistRegeneratedCompletionReview(repositories, {
        projectId: parsed.projectId,
        session,
        storySettings,
        review,
        nextReview,
      });
    },

    async finalizeCompletionReview(input) {
      const parsed = ipcContracts['storyScenes:finalizeCompletionReview'].input.parse(input);
      const { review, session, storySettings } = await loadPendingCompletionReviewContext(
        repositories,
        parsed.projectId,
        parsed.sessionId,
        parsed.reviewId,
      );
      const incompleteItems = listIncompleteCompletionReviewItems(review);

      if (incompleteItems.length > 0) {
        throw new RangeError('Сначала примените все выбранные пункты завершения сцены.');
      }

      const appliedAt = new Date().toISOString();
      const appliedReview = storyCompletionReviewPacketSchema.parse({
        ...review,
        status: 'applied',
        updatedAt: appliedAt,
        appliedAt,
        applied: collectCompletionReviewAppliedIds(review),
      });
      const nextStorySettings = storySceneSessionSettingsSchema.parse({
        ...storySettings,
        completionReview: appliedReview,
      });
      const persisted = await repositories.storyCompletion.applyCompletionReview({
        projectId: parsed.projectId,
        sessionId: session.id,
        reviewId: review.id,
        expectedReviewUpdatedAt: review.updatedAt,
        settings: mergeSessionStorySettings(session.settings_json, nextStorySettings),
        memoryPromotions: [],
        memoryReflections: [],
        storyEvents: [],
      });

      return {
        session: mapSession(persisted.session),
        review: appliedReview,
        promotedMemory: [],
        approvedCanonEvents: [],
      };
    },
  };
}

type PendingCompletionReviewContext = {
  readonly session: SessionRow;
  readonly storySettings: StorySceneSessionSettings;
  readonly review: StoryCompletionReviewPacket;
};

// --- Посекционный сбор завершения (00plans/story-completion-gathering-plan.md) -----------------
// Кнопка «Завершить сцену» больше не гоняет монолит: клиент с экрана завершения вызывает секции
// по одной (runCompletionSection), партиалы персистятся после каждой. Старый storyScenes:complete
// (CLI/headless) гоняет ТЕ ЖЕ секции в памяти одним проходом — поведение прежнее, код один.

const STORY_COMPLETION_CODEX_SECTION_IDS = [
  'canon-facts',
  'storylines',
  'relations',
  'attributes',
  'beliefs',
  'phantoms',
] as const satisfies readonly StoryCompletionGatheringSectionId[];

// Секция сбора → секция codexExtractionIssues пакета ревью (маппинг имён исторический).
const STORY_COMPLETION_ISSUE_SECTION_BY_GATHERING: Readonly<
  Record<
    (typeof STORY_COMPLETION_CODEX_SECTION_IDS)[number],
    Exclude<StoryCompletionCodexExtractionIssue['section'], 'canonEvents' | 'memoryReflections'>
  >
> = {
  'canon-facts': 'canonFacts',
  storylines: 'storylineUpdates',
  relations: 'relationChanges',
  attributes: 'attributeChanges',
  beliefs: 'beliefChanges',
  phantoms: 'phantomChanges',
};

type CompletionGatheringSectionOutcome = {
  readonly status: 'done' | 'failed' | 'skipped';
  readonly error?: string;
  readonly partials: Partial<StoryCompletionGathering['partials']>;
};

function createInitialCompletionGathering(input: {
  readonly resumePhase: 'ready' | 'playing';
  readonly sourceLastMessageId: string | null;
  readonly turnCount: number;
  readonly now: string;
}): StoryCompletionGathering {
  const pendingSection: StoryCompletionGatheringSectionState = {
    status: 'pending',
    updatedAt: input.now,
  };

  return storyCompletionGatheringSchema.parse({
    version: 1,
    id: createId(),
    startedAt: input.now,
    updatedAt: input.now,
    sourceLastMessageId: input.sourceLastMessageId,
    resumePhase: input.resumePhase,
    turnCount: input.turnCount,
    sections: Object.fromEntries(
      storyCompletionGatheringSectionIds.map((sectionId) => [sectionId, pendingSection]),
    ),
    partials: {},
  });
}

function withGatheringSectionOutcome(
  gathering: StoryCompletionGathering,
  section: StoryCompletionGatheringSectionId,
  outcome: CompletionGatheringSectionOutcome,
  now: string,
): StoryCompletionGathering {
  return storyCompletionGatheringSchema.parse({
    ...gathering,
    updatedAt: now,
    sections: {
      ...gathering.sections,
      [section]: {
        status: outcome.status,
        ...(outcome.error === undefined ? {} : { error: outcome.error }),
        updatedAt: now,
      },
    },
    partials: { ...gathering.partials, ...outcome.partials },
  });
}

function formatCompletionSectionError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);

  return message.trim().slice(0, 2000) || 'Неизвестная ошибка секции.';
}

async function listCompletionCheckpointSummaries(
  repositories: Repositories,
  projectId: string,
  sessionId: string,
): Promise<readonly StorySceneCompletionCheckpointSummary[]> {
  return mapStorySceneCheckpointSummariesForCompletion(
    await repositories.summaries.listStorySceneCheckpoints({ projectId, sessionId }),
  );
}

/**
 * Прогон ОДНОЙ секции сбора. LLM-вызов идёт вне какого-либо лока (вызывающий решает, как
 * персистить итог). Семантика статусов: 'skipped' — экстрактор не сконфигурирован (терминально),
 * 'failed' — упал (ретрай осмыслен), 'done' — партиал готов. Зависимости секций валидирует
 * вызывающий (runCompletionSection) по storyCompletionGatheringSectionDependencies.
 */
async function executeCompletionGatheringSection(input: {
  readonly repositories: Repositories;
  readonly dependencies: StoryScenesServiceDependencies;
  readonly projectId: string;
  readonly session: SessionRow;
  readonly storySettings: StorySceneSessionSettings;
  readonly gathering: StoryCompletionGathering;
  readonly section: StoryCompletionGatheringSectionId;
}): Promise<CompletionGatheringSectionOutcome> {
  const { repositories, dependencies, projectId, session, storySettings, gathering } = input;
  const sessionId = session.id;

  try {
    if (input.section === 'tail-checkpoint') {
      if (dependencies.storySceneCheckpointSummarizer === undefined) {
        return { status: 'skipped', partials: {} };
      }

      const recentMessages = await repositories.messages.listRecentMessages(sessionId, 100);
      await ensureCompletionTailCheckpoint({
        repositories,
        summarizer: dependencies.storySceneCheckpointSummarizer,
        projectId,
        sessionId,
        messages: recentMessages,
        checkpoints: await repositories.summaries.listStorySceneCheckpoints({
          projectId,
          sessionId,
        }),
      });

      return { status: 'done', partials: {} };
    }

    const checkpointSummaries = await listCompletionCheckpointSummaries(
      repositories,
      projectId,
      sessionId,
    );

    if (input.section === 'scene-summary') {
      // Fallback-стич нужен и при 'skipped' (регенератор не сконфигурирован), и при пустом ответе:
      // зависимые секции читают partials.sceneSummary, он должен быть всегда после этой секции.
      const builtReview = await buildStorySceneCompletionReview(repositories, {
        projectId,
        sessionId,
        sessionTitle: session.title,
        storySettings,
        completedAt: new Date().toISOString(),
        checkpointSummaries,
      });
      const fallback = builtReview.sceneSummary.text;
      const regenerator = dependencies.storySceneCompletionSummaryRegenerator;

      if (regenerator === undefined) {
        return { status: 'skipped', partials: { sceneSummary: fallback } };
      }

      try {
        const generated = await regenerator.regenerate({
          projectId,
          sessionId,
          sessionTitle: session.title,
          storySettings,
          checkpointSummaries,
        });
        const content = generated.content.trim();

        return {
          status: 'done',
          partials: { sceneSummary: content.length > 0 ? content : fallback },
        };
      } catch (error) {
        // Fix 6-семантика прежнего complete(): LLM-итог упал → зависимые секции и финализация
        // живут на детерминированном fallback-стиче. Секция при этом честно 'failed' — ретрай
        // перепишет партиал улучшенным итогом.
        console.warn(
          'Fix 6: авто-регенерация итога сцены упала — использую детерминированный fallback.',
          error,
        );

        return {
          status: 'failed',
          error: formatCompletionSectionError(error),
          partials: { sceneSummary: fallback },
        };
      }
    }

    const sceneSummary = gathering.partials.sceneSummary ?? '';

    if (input.section === 'canon-events') {
      const extractor = dependencies.storySceneCanonEventExtractor;

      if (extractor === undefined) {
        return { status: 'skipped', partials: { canonEvents: [], canonEventsDroppedCount: 0 } };
      }

      const extracted = await extractor.extract({
        projectId,
        sessionId,
        sessionTitle: session.title,
        storySettings,
        checkpointSummaries,
        sceneSummary,
        turnCount: gathering.turnCount > 0 ? gathering.turnCount : undefined,
      });

      return {
        status: 'done',
        partials: {
          canonEvents: [...extracted.canonEvents],
          canonEventsDroppedCount: extracted.droppedCount,
        },
      };
    }

    // Шесть кодекс-секций: единый вход (как у прежнего extractCompletionCodexCandidates), но по
    // одному экстрактору за вызов — ради независимого прогресса/ретрая.
    const request: StorySceneCodexExtractorInput = {
      projectId,
      sessionId,
      sessionTitle: session.title,
      storySettings,
      checkpointSummaries,
      sceneSummary,
      ...(input.section === 'canon-facts'
        ? {
            canonEvents: (gathering.partials.canonEvents ?? []).map((event) => ({
              summary: event.summary,
            })),
          }
        : {}),
    };

    switch (input.section) {
      case 'canon-facts': {
        const extractor = dependencies.storySceneCanonExtractor;

        if (extractor === undefined) {
          return { status: 'skipped', partials: {} };
        }

        const extracted = await extractor.extract(request);

        return {
          status: 'done',
          partials: {
            canonFacts: [...extracted.canonFacts],
            canonFactsRawCount: extracted.rawCount,
          },
        };
      }
      case 'storylines': {
        const extractor = dependencies.storySceneStorylineExtractor;

        if (extractor === undefined) {
          return { status: 'skipped', partials: {} };
        }

        const extracted = await extractor.extract(request);

        return { status: 'done', partials: { storylineUpdates: [...extracted.storylineUpdates] } };
      }
      case 'relations': {
        const extractor = dependencies.storySceneRelationExtractor;

        if (extractor === undefined) {
          return { status: 'skipped', partials: {} };
        }

        const extracted = await extractor.extract(request);

        return { status: 'done', partials: { relationChanges: [...extracted.relationChanges] } };
      }
      case 'attributes': {
        const extractor = dependencies.storySceneAttributeExtractor;

        if (extractor === undefined) {
          return { status: 'skipped', partials: {} };
        }

        const extracted = await extractor.extract(request);

        return {
          status: 'done',
          partials: {
            attributeChanges: [...extracted.attributeChanges],
            // Защитный `?? []` — прежний safeExtractCompletionCodexFull так же прощал экстрактор,
            // не вернувший forwards (реальный тип его гарантирует, но моки/сторонние — нет).
            attributeForwards: (extracted.forwards ?? []).map((forward) => ({ ...forward })),
          },
        };
      }
      case 'beliefs': {
        const extractor = dependencies.storySceneBeliefExtractor;

        if (extractor === undefined) {
          return { status: 'skipped', partials: {} };
        }

        const extracted = await extractor.extract(request);

        return { status: 'done', partials: { beliefChanges: [...extracted.beliefChanges] } };
      }
      case 'phantoms': {
        const extractor = dependencies.storyScenePhantomExtractor;

        if (extractor === undefined) {
          return { status: 'skipped', partials: {} };
        }

        const extracted = await extractor.extract(request);

        return { status: 'done', partials: { phantomChanges: [...extracted.phantomChanges] } };
      }
      default:
        throw new RangeError(`Неизвестная секция сбора: ${String(input.section)}.`);
    }
  } catch (error) {
    // Диагностика фейла секции — в лог сервера (пакет ревью несёт только {section, status}, без
    // текста ошибки; в интерактивном сборе текст доедет до UI через section.error).
    console.warn(`Story completion section «${input.section}» failed.`, error);

    return { status: 'failed', error: formatCompletionSectionError(error), partials: {} };
  }
}

/**
 * Финальная сборка пакета ревью из партиалов сбора — общий хвост для finalizeCompletionGathering
 * и storyScenes:complete. Повторяет прежнюю сборку монолитного complete(): fallback-итог при
 * отсутствии LLM-итога, merge существующих событий с извлечёнными, дедуп фактов, issues из
 * статусов секций (failed/skipped шести кодекс-секций → как прежний safeExtract*), truncated по
 * droppedCount, all-rejected по rawCount, forwarded-рефлексии памяти.
 */
async function assembleCompletionReviewFromGathering(input: {
  readonly repositories: Repositories;
  readonly projectId: string;
  readonly session: SessionRow;
  readonly storySettings: StorySceneSessionSettings;
  readonly gathering: StoryCompletionGathering;
  readonly completedAt: string;
}): Promise<StoryCompletionReviewPacket> {
  const { repositories, projectId, session, storySettings, gathering } = input;
  const checkpointSummaries = await listCompletionCheckpointSummaries(
    repositories,
    projectId,
    session.id,
  );
  const builtReview = await buildStorySceneCompletionReview(repositories, {
    projectId,
    sessionId: session.id,
    sessionTitle: session.title,
    storySettings,
    completedAt: input.completedAt,
    checkpointSummaries,
  });
  const sceneSummaryText = gathering.partials.sceneSummary ?? builtReview.sceneSummary.text;
  const extractedCanonEvents = gathering.partials.canonEvents ?? [];
  const mergedCanonEvents = [...builtReview.canonEvents, ...extractedCanonEvents];
  const dedupedCanonFacts = dedupeCanonFactsAgainstEvents(
    gathering.partials.canonFacts ?? [],
    mergedCanonEvents,
  );
  const canonFactsAllRejected =
    (gathering.partials.canonFactsRawCount ?? 0) > 0 && dedupedCanonFacts.length === 0;
  const droppedCount = gathering.partials.canonEventsDroppedCount ?? 0;
  const codexExtractionIssues: StoryCompletionCodexExtractionIssue[] = [
    ...STORY_COMPLETION_CODEX_SECTION_IDS.flatMap((sectionId) => {
      const status = gathering.sections[sectionId].status;

      return status === 'failed' || status === 'skipped'
        ? [
            {
              section: STORY_COMPLETION_ISSUE_SECTION_BY_GATHERING[sectionId],
              status,
            } as const,
          ]
        : [];
    }),
    ...(droppedCount > 0
      ? [{ section: 'canonEvents' as const, status: 'truncated' as const, droppedCount }]
      : []),
    ...(canonFactsAllRejected
      ? [{ section: 'canonFacts' as const, status: 'all-rejected' as const }]
      : []),
  ];

  return storyCompletionReviewPacketSchema.parse({
    ...builtReview,
    sceneSummary: { ...builtReview.sceneSummary, text: sceneSummaryText },
    canonEvents: mergedCanonEvents,
    canonFacts: dedupedCanonFacts,
    storylineUpdates: gathering.partials.storylineUpdates ?? [],
    relationChanges: gathering.partials.relationChanges ?? [],
    attributeChanges: gathering.partials.attributeChanges ?? [],
    beliefChanges: gathering.partials.beliefChanges ?? [],
    phantomChanges: gathering.partials.phantomChanges ?? [],
    codexExtractionIssues,
    memoryReflections: [
      ...builtReview.memoryReflections,
      ...buildForwardedMemoryReflections(gathering.partials.attributeForwards ?? [], [
        ...builtReview.memoryPromotions.map((promotion) => promotion.content),
        ...builtReview.memoryReflections.map((reflection) => reflection.result.content),
      ]),
    ],
  });
}

// Ф1 (00plans/story-stress-gripes-plan.md, G-E): длина сцены (сыгранных ходов) для адаптивного капа
// canonEvents. Приоритет — `scene.turnCount` живого стейт-снапшота (Ф1 turn-taking, растёт на 1 за
// ход) — но поле опционально: старые сцены без Ф1 turn-taking или сцена без единого сыгранного хода
// его не пишут. Fallback — подсчёт уже отыгранных ходов по уже загруженным recentMessages (каждый
// complete assistant-ответ = один сыгранный ход). Никогда не бросает — косметическая метка для капа,
// не должна ронять завершение сцены на неполном/битом снапшоте.
async function resolveCompletionTurnCount(
  repositories: Repositories,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
    readonly recentMessages: readonly MessageRow[];
  },
): Promise<number | undefined> {
  const snapshot = await repositories.storyState.getCurrentSnapshot({
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const parsedState =
    snapshot === null ? null : storyMechanicsStateSchema.safeParse(snapshot.state_json);

  if (parsedState !== null && parsedState.success && parsedState.data.scene.turnCount !== undefined) {
    return parsedState.data.scene.turnCount;
  }

  const playedTurns = input.recentMessages.filter(
    (message) =>
      message.status === 'complete' && isStoryTurnRole(message.role) && message.role === 'assistant',
  ).length;

  return playedTurns > 0 ? playedTurns : undefined;
}

type CompletionReviewStepPlan = {
  readonly review: StoryCompletionReviewPacket;
  readonly memoryPromotions: readonly StoryCompletionMemoryPromotionInput[];
  readonly memoryReflections: readonly StoryCompletionMemoryReflectionInput[];
  readonly storyEvents: readonly StoryCompletionEventInput[];
};

function buildFallbackCompletionSummary(input: {
  readonly checkpointSummaries: readonly StorySceneCompletionCheckpointSummary[];
  readonly sessionTitle: string;
  readonly storySettings: StorySceneSessionSettings;
}): string {
  const setup = input.storySettings.sceneSetup;
  const heading = setup?.location ? `${input.sessionTitle}: ${setup.location}` : input.sessionTitle;
  const opening = setup?.openingSituation ? `Старт: ${setup.openingSituation}` : '';
  const compact = buildCompactCheckpointSummary(input.checkpointSummaries);

  return [heading, opening, compact, 'Итог можно отредактировать вручную перед применением.']
    .filter(Boolean)
    .join('\n');
}

async function persistRegeneratedCompletionReview(
  repositories: Repositories,
  input: {
    readonly projectId: string;
    readonly session: SessionRow;
    readonly storySettings: StorySceneSessionSettings;
    readonly review: StoryCompletionReviewPacket;
    readonly nextReview: StoryCompletionReviewPacket;
  },
): Promise<IpcResponse<'storyScenes:regenerateCompletionCanonFact'>> {
  const nextStorySettings = storySceneSessionSettingsSchema.parse({
    ...input.storySettings,
    completionReview: input.nextReview,
  });
  const persisted = await repositories.storyCompletion.applyCompletionReview({
    projectId: input.projectId,
    sessionId: input.session.id,
    reviewId: input.review.id,
    expectedReviewUpdatedAt: input.review.updatedAt,
    settings: mergeSessionStorySettings(input.session.settings_json, nextStorySettings),
    memoryPromotions: [],
    memoryReflections: [],
    storyEvents: [],
  });

  return {
    session: mapSession(persisted.session),
    review: input.nextReview,
    promotedMemory: [],
    approvedCanonEvents: [],
  };
}

async function loadPendingCompletionReviewContext(
  repositories: Repositories,
  projectId: string,
  sessionId: string,
  reviewId: string,
): Promise<PendingCompletionReviewContext> {
  const session = await loadSession(repositories, sessionId);
  await requireStoryProjectScope(repositories, projectId, session);
  const storySettings = requireStorySceneSession(session);

  if (storySettings.phase !== 'completed') {
    throw new RangeError('Сначала завершите сцену.');
  }

  const review = readCompletionReview(storySettings);

  if (review === null || review.id !== reviewId || review.status !== 'pending') {
    throw new RangeError('Пакет завершения сцены недоступен.');
  }

  return {
    session,
    storySettings,
    review,
  };
}

function createCompletionReviewStepPlan(input: {
  readonly review: StoryCompletionReviewPacket;
  readonly sessionTitle: string;
  // Состав сцены нужен, чтобы вывести охват знания итога сцены (0049) — у самого пакета ревью
  // reach есть только у вех, итог его не несёт.
  readonly storySettings: StorySceneSessionSettings;
  readonly step: StoryCompletionReviewStep | 'all';
}): CompletionReviewStepPlan {
  const memoryPromotions: StoryCompletionMemoryPromotionInput[] = [];
  const memoryReflections: StoryCompletionMemoryReflectionInput[] = [];
  const storyEvents: StoryCompletionEventInput[] = [];
  const useMemoryReflections = hasMemoryReflectionApplyPath(input.review);
  const sceneSummary =
    shouldApplyCompletionReviewStep(input.step, 'scene-summary') &&
    input.review.sceneSummary.decision === 'approved' &&
    input.review.sceneSummary.appliedStoryEventId === undefined
      ? applySceneSummaryStep(
          input.review,
          input.review.sessionId,
          input.sessionTitle,
          input.storySettings,
          storyEvents,
        )
      : input.review.sceneSummary;
  // Ф2a (00plans/story-h-gripes-plan.md, H-B, п.4): наблюдаемость для «merge/replace применился без
  // единой отметки на замену» — либо остаток echo-мины (см. mergeMemoryReflectionExistingMemoryUpdate
  // выше), либо ревьюер осознанно снял все галочки. Считаем только НОВОЕ применение этим шагом
  // (item.appliedMemoryItemId === undefined до applyMemoryReflectionStep) — уже применённые ранее
  // рефлексии не должны переспамить issue при каждом повторном step-вызове.
  let emptySupersedeCount = 0;
  const reviewWithItems = storyCompletionReviewPacketSchema.parse({
    ...input.review,
    sceneSummary,
    memoryPromotions: input.review.memoryPromotions.map((item) =>
      shouldApplyCompletionReviewStep(input.step, 'memory-promotions') && !useMemoryReflections
        ? applyMemoryPromotionStep(input.review, input.review.sessionId, item, memoryPromotions)
        : item,
    ),
    memoryReflections: input.review.memoryReflections.map((item) => {
      if (!(shouldApplyCompletionReviewStep(input.step, 'memory-reflections') && useMemoryReflections)) {
        return item;
      }

      const applied = applyMemoryReflectionStep(input.review, item, memoryReflections);
      const wasNewlyApplied = item.appliedMemoryItemId === undefined && item.decision === 'approved';

      if (
        wasNewlyApplied &&
        isSupersedingReflectionAction(item.action) &&
        item.existingMemory.length > 0 &&
        applied.supersededMemoryItemIds.length === 0
      ) {
        emptySupersedeCount += 1;
      }

      return applied;
    }),
    canonEvents: input.review.canonEvents.map((item) =>
      shouldApplyCompletionReviewStep(input.step, 'canon-events')
        ? applyCanonEventStep(
            input.review,
            input.review.sessionId,
            input.sessionTitle,
            input.storySettings,
            item,
            storyEvents,
          )
        : item,
    ),
    codexExtractionIssues:
      emptySupersedeCount > 0
        ? [
            ...input.review.codexExtractionIssues,
            {
              section: 'memoryReflections' as const,
              status: 'empty-supersede' as const,
              droppedCount: emptySupersedeCount,
            },
          ]
        : input.review.codexExtractionIssues,
  });

  return {
    review: reviewWithItems,
    memoryPromotions,
    memoryReflections,
    storyEvents,
  };
}

function shouldApplyCompletionReviewStep(
  requestedStep: StoryCompletionReviewStep | 'all',
  step: StoryCompletionReviewStep,
): boolean {
  return requestedStep === 'all' || requestedStep === step;
}

function applySceneSummaryStep(
  review: StoryCompletionReviewPacket,
  sessionId: string,
  sessionTitle: string,
  storySettings: StorySceneSessionSettings,
  storyEvents: StoryCompletionEventInput[],
): StoryCompletionReviewPacket['sceneSummary'] {
  const eventId = createId();

  storyEvents.push({
    id: eventId,
    summary: review.sceneSummary.text,
    sceneKey: sessionTitle,
    attributes: {
      kind: 'scene-summary',
      sourceReviewId: review.id,
      sourceSessionId: sessionId,
    },
    // 0049: итог сцены — такая же строка канон-таймлайна, что и веха, и утекал он тем же путём.
    // Знают его свидетели сцены; всеведущий писатель видит его всегда (фильтр только для агентов,
    // отыгрывающих персонажа).
    reach: reachFromStorySceneWitnesses(storySettings),
  });

  return {
    ...review.sceneSummary,
    appliedStoryEventId: eventId,
  };
}

function applyMemoryPromotionStep(
  review: StoryCompletionReviewPacket,
  sessionId: string,
  item: StoryCompletionMemoryPromotion,
  memoryPromotions: StoryCompletionMemoryPromotionInput[],
): StoryCompletionMemoryPromotion {
  if (item.decision !== 'approved' || item.appliedMemoryItemId !== undefined) {
    return item;
  }

  const memoryItemId = createId();

  memoryPromotions.push({
    id: memoryItemId,
    type: toProjectCompletionMemoryType(item.type),
    content: item.content,
    priority: item.priority,
    pinned: item.pinned,
    confidence: item.confidence ?? null,
    metadata: {
      marker: 'story-scene-completion',
      sourceReviewId: review.id,
      sourceSessionId: sessionId,
      sourceCandidateId: item.sourceCandidateId ?? null,
      sourceMemoryItemId: item.sourceMemoryItemId ?? null,
      subject: item.subject,
    },
    // Fix 8-reach: reach выводим из субъекта (subject = держатель) — приватное/секретное не течёт в мир.
    reach: reachFromStoryCompletionMemorySubject(item.subject),
  });

  return {
    ...item,
    appliedMemoryItemId: memoryItemId,
  };
}

function applyMemoryReflectionStep(
  review: StoryCompletionReviewPacket,
  item: StoryCompletionMemoryReflection,
  memoryReflections: StoryCompletionMemoryReflectionInput[],
): StoryCompletionMemoryReflection {
  if (item.decision !== 'approved' || item.appliedMemoryItemId !== undefined) {
    return item;
  }

  if (item.action === 'reject') {
    return {
      ...item,
      decision: 'rejected',
      supersededMemoryItemIds: [],
    };
  }

  const memoryItemId = createId();
  const supersededMemoryItemIds = isSupersedingReflectionAction(item.action)
    ? uniqueIds(
        item.existingMemory
          .filter((existing) => existing.selectedForSupersede)
          .map((existing) => existing.id),
      )
    : [];

  memoryReflections.push({
    id: memoryItemId,
    reflectionId: item.id,
    type: toProjectCompletionMemoryType(item.result.type),
    content: item.result.content,
    priority: item.result.priority,
    pinned: item.result.pinned,
    confidence: item.result.confidence ?? null,
    subject: item.subject,
    candidatePromotionIds: item.candidatePromotionIds,
    relation: item.relation,
    action: item.action,
    supersededMemoryItemIds,
    // Fix 8-reach: reach выводим из субъекта (subject = держатель) — приватное/секретное не течёт в мир.
    reach: reachFromStoryCompletionMemorySubject(item.subject),
  });

  return {
    ...item,
    appliedMemoryItemId: memoryItemId,
    supersededMemoryItemIds,
  };
}

function isSupersedingReflectionAction(
  action: StoryCompletionMemoryReflection['action'],
): boolean {
  return action === 'merge' || action === 'replace';
}

function applyCanonEventStep(
  review: StoryCompletionReviewPacket,
  sessionId: string,
  sessionTitle: string,
  storySettings: StorySceneSessionSettings,
  item: StoryCompletionCanonEvent,
  storyEvents: StoryCompletionEventInput[],
): StoryCompletionCanonEvent {
  if (item.decision !== 'approved' || item.appliedStoryEventId !== undefined) {
    return item;
  }

  const storyEventId = createId();

  storyEvents.push({
    id: storyEventId,
    summary: item.summary,
    sceneKey: item.sceneKey ?? sessionTitle,
    storyTime: item.storyTime ?? null,
    attributes: {
      kind: 'promoted-scene-event',
      sourceReviewId: review.id,
      sourceSessionId: sessionId,
      sourceEventId: item.sourceEventId ?? null,
    },
    // 0049: охват знания едет из пакета ревью (свидетели сцены либо авторский «весь мир»); `null` —
    // пакет собран до появления модели знания событий, выводим охват из состава сцены здесь. Без
    // этого канон-таймлайн снова стал бы мирознаемым для всех НПС проекта.
    reach:
      item.reachJson === null
        ? reachFromStorySceneWitnesses(storySettings)
        : normalizeStoryReach(item.reachJson),
    entityLinks: item.entityLinks,
  });

  return {
    ...item,
    appliedStoryEventId: storyEventId,
  };
}

function collectCompletionReviewAppliedIds(
  review: StoryCompletionReviewPacket,
): StoryCompletionReviewPacket['applied'] {
  return {
    memoryItemIds: uniqueIds([
      ...review.applied.memoryItemIds,
      ...review.memoryPromotions.map((item) => item.appliedMemoryItemId),
      ...review.memoryReflections.map((item) => item.appliedMemoryItemId),
    ]),
    storyEventIds: uniqueIds([
      ...review.applied.storyEventIds,
      review.sceneSummary.appliedStoryEventId,
      ...review.canonEvents.map((item) => item.appliedStoryEventId),
    ]),
    storyEntityIds: uniqueIds([
      ...review.applied.storyEntityIds,
      ...collectCompletionCodexAppliedEntityIds(review),
      ...collectCompletionAttributeAppliedEntityIds(review),
    ]),
    storyRelationIds: uniqueIds([
      ...review.applied.storyRelationIds,
      ...collectCompletionRelationAppliedIds(review),
    ]),
  };
}

function listIncompleteCompletionReviewItems(review: StoryCompletionReviewPacket): string[] {
  const incompleteMemoryItems = hasMemoryReflectionApplyPath(review)
    ? review.memoryReflections
        .filter((item) => item.decision === 'approved' && item.appliedMemoryItemId === undefined)
        .map((item) => `memory-reflection:${item.id}`)
    : review.memoryPromotions
        .filter((item) => item.decision === 'approved' && item.appliedMemoryItemId === undefined)
        .map((item) => `memory:${item.id}`);

  return [
    ...(review.sceneSummary.decision === 'approved' &&
    review.sceneSummary.appliedStoryEventId === undefined
      ? ['scene-summary']
      : []),
    ...incompleteMemoryItems,
    ...review.canonEvents
      .filter((item) => item.decision === 'approved' && item.appliedStoryEventId === undefined)
      .map((item) => `canon:${item.id}`),
    ...listIncompleteCompletionCodexItems(review),
    ...listIncompleteCompletionRelationItems(review),
    ...listIncompleteCompletionAttributeItems(review),
    ...listIncompleteCompletionBeliefItems(review),
    ...listIncompleteCompletionPhantomItems(review),
  ];
}

function mergeCompletionReviewApplyInput(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): StoryCompletionReviewPacket {
  assertNoAppliedCompletionReviewEdits(review, input);
  assertNoAppliedCompletionCodexEdits(review, input);
  assertNoAppliedCompletionRelationEdits(review, input);
  assertNoAppliedCompletionAttributeEdits(review, input);
  assertNoAppliedCompletionBeliefEdits(review, input);
  assertNoAppliedCompletionPhantomEdits(review, input);

  return applyCompletionPhantomMergeUpdates(
    applyCompletionBeliefMergeUpdates(
      applyCompletionAttributeMergeUpdates(
        applyCompletionRelationMergeUpdates(
          applyCompletionCodexMergeUpdates(
            mergeMemoryReflectionUpdates(mergeStoryCompletionReview(review, input), input),
            input,
          ),
          input,
        ),
        input,
      ),
      input,
    ),
    input,
  );
}

function assertNoAppliedCompletionReviewEdits(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): void {
  if (
    review.sceneSummary.appliedStoryEventId !== undefined &&
    input.sceneSummary !== undefined &&
    (input.sceneSummary.text !== review.sceneSummary.text ||
      input.sceneSummary.decision !== review.sceneSummary.decision)
  ) {
    throw new RangeError('Applied completion scene summary cannot be edited.');
  }

  const memoryPromotionsById = new Map(review.memoryPromotions.map((item) => [item.id, item]));

  for (const update of input.memoryPromotions) {
    const item = memoryPromotionsById.get(update.id);

    if (
      item?.appliedMemoryItemId !== undefined &&
      (update.decision !== item.decision ||
        isChanged(update.content, item.content) ||
        isChanged(update.type, item.type) ||
        isChanged(update.priority, item.priority) ||
        isChanged(update.pinned, item.pinned))
    ) {
      throw new RangeError('Applied completion memory promotion cannot be edited.');
    }
  }

  const memoryReflectionsById = new Map(review.memoryReflections.map((item) => [item.id, item]));

  for (const update of input.memoryReflections) {
    const item = memoryReflectionsById.get(update.id);

    if (
      item?.appliedMemoryItemId !== undefined &&
      (update.decision !== item.decision ||
        isChanged(update.action, item.action) ||
        isChangedJson(update.result, item.result) ||
        isChangedJson(update.existingMemory, item.existingMemory))
    ) {
      throw new RangeError('Applied completion memory reflection cannot be edited.');
    }
  }

  const canonEventsById = new Map(review.canonEvents.map((item) => [item.id, item]));

  for (const update of input.canonEvents) {
    const item = canonEventsById.get(update.id);

    if (
      item?.appliedStoryEventId !== undefined &&
      (update.decision !== item.decision ||
        isChanged(update.summary, item.summary) ||
        isChanged(update.storyTime, item.storyTime) ||
        isChanged(update.sceneKey, item.sceneKey) ||
        isChangedJson(update.entityLinks, item.entityLinks))
    ) {
      throw new RangeError('Applied completion canon event cannot be edited.');
    }
  }
}

function mergeMemoryReflectionUpdates(
  review: StoryCompletionReviewPacket,
  input: StoryCompletionReviewApplyInput,
): StoryCompletionReviewPacket {
  const updates = new Map(input.memoryReflections.map((item) => [item.id, item]));

  assertKnownCompletionReviewIds(
    [...updates.keys()],
    new Set(review.memoryReflections.map((item) => item.id)),
    'memory reflection',
  );

  return storyCompletionReviewPacketSchema.parse({
    ...review,
    memoryReflections: review.memoryReflections.map((item) => {
      const update = updates.get(item.id);

      if (update === undefined) {
        return item;
      }

      return {
        ...item,
        decision: update.decision,
        ...(update.action === undefined ? {} : { action: update.action }),
        ...(update.result === undefined ? {} : { result: update.result }),
        ...(update.existingMemory === undefined
          ? {}
          : {
              existingMemory: mergeMemoryReflectionExistingMemoryUpdate(
                item,
                update.existingMemory,
              ),
            }),
      };
    }),
  });
}

function mergeMemoryReflectionExistingMemoryUpdate(
  item: StoryCompletionMemoryReflection,
  updatedExistingMemory: readonly StoryCompletionMemoryReflection['existingMemory'][number][],
): StoryCompletionMemoryReflection['existingMemory'] {
  const knownById = new Map(item.existingMemory.map((existing) => [existing.id, existing]));
  const selectedById = new Map<string, boolean>();

  for (const update of updatedExistingMemory) {
    if (!knownById.has(update.id)) {
      throw new RangeError(`Unknown completion memory reflection existing memory: ${update.id}.`);
    }

    // Ф2a (00plans/story-h-gripes-plan.md, H-B, echo-мина): selectedForSupersede теперь
    // explicit-optional в схеме (было .default(false)) — «поле отсутствует» больше не совпадает с
    // «поле явно false». Раньше ЛЮБОЙ вызывающий, собравший apply-input без этого поля, молча
    // обнулял выбор супersession здесь же на парсе схемы, до того как код вообще успевал что-то
    // решить. Теперь отсутствие поля просто пропускает id — прежнее значение остаётся нетронутым.
    if (update.selectedForSupersede !== undefined) {
      selectedById.set(update.id, update.selectedForSupersede);
    }
  }

  return item.existingMemory.map((existing) => ({
    ...existing,
    ...(selectedById.has(existing.id)
      ? { selectedForSupersede: selectedById.get(existing.id) === true }
      : {}),
  }));
}

function hasMemoryReflectionApplyPath(review: StoryCompletionReviewPacket): boolean {
  return review.memoryReflections.length > 0;
}

function assertKnownCompletionReviewIds(
  ids: readonly string[],
  knownIds: ReadonlySet<string>,
  label: string,
): void {
  const missingId = ids.find((id) => !knownIds.has(id));

  if (missingId !== undefined) {
    throw new RangeError(`Unknown completion ${label}: ${missingId}.`);
  }
}

function uniqueIds(ids: readonly (string | undefined)[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const id of ids) {
    if (id === undefined || seen.has(id)) {
      continue;
    }

    seen.add(id);
    result.push(id);
  }

  return result;
}

function isChanged<T>(next: T | undefined, current: T): boolean {
  return next !== undefined && next !== current;
}

function isChangedJson<T>(next: T | undefined, current: T): boolean {
  return next !== undefined && JSON.stringify(next) !== JSON.stringify(current);
}

function areCompletionReviewsEqual(
  left: StoryCompletionReviewPacket,
  right: StoryCompletionReviewPacket,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

async function ensureCompletionTailCheckpoint(input: {
  readonly repositories: Repositories;
  readonly summarizer: StorySceneCheckpointSummarizer | undefined;
  readonly projectId: string;
  readonly sessionId: string;
  readonly messages: readonly MessageRow[];
  readonly checkpoints: readonly SummaryRow[];
}): Promise<readonly SummaryRow[]> {
  if (input.summarizer === undefined) {
    return input.checkpoints;
  }

  const range = selectStorySceneCheckpointRange({
    latestCheckpointEndMessageId: input.checkpoints.at(-1)?.range_end_message_id ?? null,
    messages: input.messages,
    minClosedTurns: 1,
    mode: 'completion',
  });

  if (range === null) {
    return input.checkpoints;
  }

  if (
    input.checkpoints.some(
      (checkpoint) =>
        checkpoint.range_start_message_id === range.rangeStartMessageId &&
        checkpoint.range_end_message_id === range.rangeEndMessageId,
    )
  ) {
    return input.checkpoints;
  }

  const messages = selectRangeMessages(input.messages, range);

  if (messages.length === 0) {
    return input.checkpoints;
  }

  const summary = await input.summarizer.summarize({
    projectId: input.projectId,
    sessionId: input.sessionId,
    messages: projectStoryMessagesForMemoryVisible(messages),
  });
  const checkpoint = await input.repositories.summaries.createSummary({
    projectId: input.projectId,
    sessionId: input.sessionId,
    kind: 'range',
    content: summary.content,
    rangeStartMessageId: range.rangeStartMessageId,
    rangeEndMessageId: range.rangeEndMessageId,
    metadata: buildCompletionTailCheckpointMetadata(input.sessionId, range),
  });

  return [...input.checkpoints, checkpoint];
}

function selectRangeMessages(
  messages: readonly MessageRow[],
  range: {
    readonly rangeStartMessageId: string;
    readonly rangeEndMessageId: string;
  },
): MessageRow[] {
  const start = messages.find((message) => message.id === range.rangeStartMessageId);
  const end = messages.find((message) => message.id === range.rangeEndMessageId);

  if (start === undefined || end === undefined || start.order_index > end.order_index) {
    return [];
  }

  return [...messages]
    .filter(
      (message) =>
        message.status === 'complete' &&
        isStoryTurnRole(message.role) &&
        message.order_index >= start.order_index &&
        message.order_index <= end.order_index,
    )
    .sort((left, right) => left.order_index - right.order_index);
}

function buildCompletionTailCheckpointMetadata(
  sessionId: string,
  range: {
    readonly rangeStartMessageId: string;
    readonly rangeEndMessageId: string;
    readonly turnStart: number;
    readonly turnEnd: number;
  },
): Record<string, unknown> {
  return {
    domain: 'story-scene-checkpoint',
    formatVersion: 1,
    reviewStatus: 'pending',
    editedByUser: false,
    excludedFromCompletion: false,
    sceneId: sessionId,
    turnStart: range.turnStart,
    turnEnd: range.turnEnd,
    messageStartId: range.rangeStartMessageId,
    messageEndId: range.rangeEndMessageId,
    sealed: true,
    source: 'completion',
    memoryExtractComparison: [],
  };
}

function createSceneSettings(preparation?: StoryScenePreparation): StorySceneSessionSettings {
  return storySceneSessionSettingsSchema.parse({
    ...createDefaultStorySceneSettings(),
    ...(preparation === undefined ? {} : { sceneSetup: preparation }),
  });
}

async function loadSession(repositories: Repositories, sessionId: string): Promise<SessionRow> {
  const session = await repositories.sessions.getSession(sessionId);

  if (!session) {
    throw new RangeError('Сессия недоступна.');
  }

  return session;
}

async function buildStoryLiveSceneStateDto(
  repositories: Repositories,
  projectId: string,
  sessionId: string,
): Promise<IpcResponse<'storyScenes:getLiveSceneState'>> {
  const [snapshot, entities] = await Promise.all([
    repositories.storyState.getCurrentSnapshot({ projectId, sessionId }),
    repositories.storyCodex.listEntities({ projectId }),
  ]);
  const entityDtos = entities.map((entity) => ({
    entityId: entity.id,
    label: entity.label,
    kindId: entity.kind_id,
  }));

  if (snapshot === null) {
    return {
      snapshotId: null,
      location: '',
      timeBlock: null,
      present: [],
      concealedPresent: [],
      positions: [],
      conditions: {},
      goals: {},
      perceptionLog: {},
      sceneChanges: [],
      entities: entityDtos,
    };
  }

  const state = storyMechanicsStateSchema.parse(snapshot.state_json);

  return {
    snapshotId: snapshot.id,
    location: state.scene.location,
    timeBlock: state.scene.timeBlock,
    // Эффективный present (как его видит рантайм): легаси-снапшот без present → все participants,
    // иначе явный список. Пульт сцены должен показывать, кто РЕАЛЬНО в кадре, а не пустой набор.
    present: resolveStoryScenePresent(state.scene),
    // Скрытое присутствие (подслушивание): подмножество эффективного present, отдаётся readback'ом
    // (защита от снапшота, записанного до гигиены мёржа — см. resolveStorySceneConcealedPresent).
    concealedPresent: resolveStorySceneConcealedPresent(state.scene),
    positions: state.scene.positions ?? [],
    conditions: state.scene.conditions ?? {},
    goals: state.scene.goals ?? {},
    perceptionLog: state.scene.perceptionLog ?? {},
    sceneChanges: state.scene.sceneChanges ?? [],
    entities: entityDtos,
  };
}

// Текущее (живое) состояние сцены из последнего снапшота. Нужно для turn-stamp (beats.length) и
// эффективного present при ручных правках. Бросает, если снапшота ещё нет (сцена не игралась).
async function requireCurrentStorySceneState(
  repositories: Repositories,
  projectId: string,
  sessionId: string,
): Promise<StoryMechanicsState['scene']> {
  const snapshot = await repositories.storyState.getCurrentSnapshot({ projectId, sessionId });

  if (snapshot === null) {
    throw new RangeError('Состояние сцены ещё не инициализировано — сыграйте первый ход.');
  }

  return storyMechanicsStateSchema.parse(snapshot.state_json).scene;
}

async function loadStoryProject(
  repositories: Repositories,
  projectId: string,
): Promise<ProjectRow> {
  const project = await repositories.projects.getProject(projectId);

  if (!project) {
    throw new RangeError('Проект недоступен.');
  }

  if (project.type !== 'interactive-story') {
    throw new RangeError('Проект не является интерактивной историей.');
  }

  return project;
}

async function requireStoryProjectScope(
  repositories: Repositories,
  projectId: string,
  session: SessionRow,
): Promise<ProjectRow> {
  if (session.project_id !== projectId) {
    throw new RangeError('Сессия недоступна для выбранного проекта.');
  }

  return loadStoryProject(repositories, projectId);
}

function readExistingSceneSetup(session: SessionRow): unknown {
  const settings = decodeJson<unknown>(session.settings_json);

  if (!isRecord(settings) || !isRecord(settings.story)) {
    return undefined;
  }

  return settings.story.sceneSetup;
}

function requireStorySceneSession(session: SessionRow): StorySceneSessionSettings {
  return requireStorySceneSettings(session.settings_json);
}

// То же требование «сессия — сцена истории», но по сырому settings_json: buildSettings-колбэк
// отката читает настройки из forUpdate-строки внутри транзакции, где SessionRow сервису недоступен.
function requireStorySceneSettings(settingsJson: unknown): StorySceneSessionSettings {
  const settings = decodeJson<unknown>(settingsJson);

  if (!isRecord(settings) || !isRecord(settings.story)) {
    throw new RangeError('Сессия не является сценой истории.');
  }

  const parsed = storySceneSessionSettingsSchema.safeParse(settings.story);

  if (!parsed.success) {
    throw new RangeError('Сессия не является сценой истории.');
  }

  return parsed.data;
}

// Фазовый гейт очистки сцены: разрешена только незавершённая (draft|ready|playing). Reset
// completing уничтожил бы партиалы сбора итогов, reset completed оставил бы висеть повышенную
// память, supersession-пометки и хребет времени — полный откат завершённой сцены = отдельная
// инициатива, здесь запрещаем явно вместо тихой порчи.
function assertStorySceneResettable(storySettings: StorySceneSessionSettings): void {
  if (storySettings.phase === 'completing') {
    throw new RangeError('Идёт сбор итогов — завершите или отмените его на экране завершения.');
  }

  if (storySettings.phase === 'completed') {
    throw new RangeError('Завершённую сцену нельзя очистить: её итоги уже применены к проекту.');
  }
}

// Посекционный сбор завершения: правки сцены заморожены, пока сбор не финализирован/отменён —
// иначе собранные партиалы молча разъедутся с состоянием сцены.
function assertStorySceneNotCompleting(storySettings: StorySceneSessionSettings): void {
  if (storySettings.phase === 'completing') {
    throw new RangeError(
      'Идёт сбор итогов сцены — правки заморожены до финализации или отмены сбора.',
    );
  }
}

function readCompletionReview(
  storySettings: StorySceneSessionSettings,
): StoryCompletionReviewPacket | null {
  if (storySettings.completionReview === undefined) {
    return null;
  }

  return storyCompletionReviewPacketSchema.parse(storySettings.completionReview);
}

function isStoryTurnRole(role: string): role is 'user' | 'assistant' {
  return role === 'user' || role === 'assistant';
}

async function validatePreparationReferences(
  repositories: Repositories,
  projectId: string,
  preparation: StoryScenePreparation,
): Promise<void> {
  const { references } = preparation;

  if (references.storyEntityIds.length > 0 || references.storyEventIds.length > 0) {
    throw new RangeError('Story entity and event references are not supported yet.');
  }

  for (const fileId of references.fileIds) {
    const file = await repositories.files.getFile(fileId);

    if (!file || file.project_id !== projectId) {
      throw new RangeError('Файл сцены недоступен.');
    }
  }

  for (const memoryItemId of references.memoryItemIds) {
    const memoryItem = await repositories.memory.getMemoryItem(memoryItemId);

    if (!memoryItem || memoryItem.project_id !== projectId || memoryItem.status !== 'active') {
      throw new RangeError('Запись памяти сцены недоступна.');
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapEvent(row: StoryCodexEventWithLinks): IpcResponse<'storyCodex:listEvents'>[number] {
  const reach = normalizeStoryReach(decodeJson<JsonValue>(row.reach_json));

  return {
    id: row.id,
    projectId: row.project_id,
    sessionId: row.session_id,
    sceneKey: row.scene_key,
    storyTime: row.story_time,
    storyTimeOrdinal: row.story_time_ordinal,
    status: row.status,
    summary: row.summary,
    sourceMessageId: row.source_message_id,
    attributes: decodeJson<JsonValue>(row.attributes_json),
    reachJson: { all: reach.all, holders: [...reach.holders] },
    entityLinks: row.entity_links.map(mapEventLink),
    createdAt: timestampToIso(row.created_at),
  };
}

function mapEventLink(
  row: StoryEventEntityRow,
): IpcResponse<'storyCodex:listEvents'>[number]['entityLinks'][number] {
  return {
    eventId: row.event_id,
    entityId: row.entity_id,
    role: row.role,
  };
}

async function upsertStoryEventsSafely(
  repositories: Repositories,
  indexer: StoryCanonSemanticIndexer | undefined,
  projectId: string,
  events: readonly StoryCodexEventWithLinks[],
): Promise<void> {
  if (indexer === undefined || events.length === 0) {
    return;
  }

  try {
    await repositories.projects.withProjectIndexingLock(projectId, async () => {
      for (const event of events) {
        await indexer.upsertEvent(event);
      }
    });
  } catch (error) {
    console.warn('Story completion semantic event indexing failed.', error);
  }
}

async function upsertStoryEntitiesSafely(
  repositories: Repositories,
  indexer: StoryCanonSemanticIndexer | undefined,
  projectId: string,
  entities: readonly StoryEntityRow[],
): Promise<void> {
  if (indexer === undefined || entities.length === 0) {
    return;
  }

  try {
    await repositories.projects.withProjectIndexingLock(projectId, async () => {
      for (const entity of entities) {
        await indexer.upsertEntity(entity);
      }
    });
  } catch (error) {
    console.warn('Story completion semantic entity indexing failed.', error);
  }
}

function timestampToIso(value: TimestampValue): string {
  if (value instanceof Date) {
    return value.toISOString();
  }

  return new Date(value).toISOString();
}

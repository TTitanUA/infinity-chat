import type { Repositories } from '@main/db/repositories';
import type { MessageRow, ProjectRow, SessionRow } from '@main/db/schema';
import type { ProviderAdapter } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import type { StoryAgenticInputSplit } from '@shared/story-agentic-input';
import type { StoryScenePreparation } from '@shared/story-settings';
import type { StoryMechanicsState } from '@shared/story-state';
import { buildStoryV2PerceptionLogByEntityId } from './story-v2-perception-log';
import { readStoryAgenticActors } from './story-agentic-runtime';
import type { StoryCandidateSource } from './story-candidate-pool';
import type { StoryNpcAgentPersona } from './story-npc-agent';
import { resolveStoryRerankerSelection } from './story-reranker-selection';
import type { StoryReranker } from './story-reranker';
import { buildStorySceneSharedMemory } from './story-scene-memory-assembly';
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
    'memory' | 'storySubjective' | 'storyCharacterAgents' | 'providers'
  >;
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly signal?: AbortSignal;
  readonly reranker: StoryReranker;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly sceneSetup: StoryScenePreparation;
  readonly state: StoryMechanicsState;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly inputSplit: StoryAgenticInputSplit;
  readonly publicRecentMessages: readonly MessageRow[];
  readonly currentAssistantMessageId: string;
  readonly recentTranscript: string;
}): Promise<StoryTurnV2Result> {
  const aiPersonalEntityIds = readStoryAgenticActors(input.sceneSetup)
    .filter((actor) => actor.controller === 'ai-personal')
    .map((actor) => actor.entityId);
  const presentEntityIds = collectStoryPresentEntityIds(input.sceneSetup);
  const refByEntityId = new Map(input.storyEntityRefs.map((ref) => [ref.id, ref]));

  const [subjectiveRows, personaConfigs, memoryRows, rerankerSelection] = await Promise.all([
    input.repositories.storySubjective.listStatesForHolders({
      projectId: input.project.id,
      sessionId: input.session.id,
      holderEntityIds: aiPersonalEntityIds,
    }),
    input.repositories.storyCharacterAgents.listEnabledByEntityIds({
      projectId: input.project.id,
      entityIds: aiPersonalEntityIds,
    }),
    input.repositories.memory.listProjectMemory({
      projectId: input.project.id,
      sessionId: input.session.id,
    }),
    resolveStoryRerankerSelection(input.repositories, input.project),
  ]);

  const subjectiveContextBlocks = buildStorySubjectiveContextByHolder({
    holderEntityIds: aiPersonalEntityIds,
    presentEntityIds,
    rows: subjectiveRows,
    storyEntityRefs: input.storyEntityRefs,
  });
  const npcFocusByHolder = buildStoryNpcFocusByHolder({
    holderEntityIds: aiPersonalEntityIds,
    rows: subjectiveRows,
  });
  const personaByEntityId = new Map(personaConfigs.map((config) => [config.entity_id, config]));
  const actorByEntityId = new Map(
    readStoryAgenticActors(input.sceneSetup).map((actor) => [actor.entityId, actor]),
  );

  const npcs: StoryV2Npc[] = aiPersonalEntityIds.map((entityId) => {
    const ref = refByEntityId.get(entityId);
    const config = personaByEntityId.get(entityId);
    const actor = actorByEntityId.get(entityId);
    const label = config?.display_name || ref?.label || entityId;
    const focus = npcFocusByHolder.get(entityId);

    return {
      entityId,
      label,
      names: [ref?.label, ref?.name].filter(
        (name): name is string => typeof name === 'string' && name.trim().length > 0,
      ),
      persona: buildStoryNpcPersona({ entityId, label, config, actor }),
      subjectiveContextBlock:
        subjectiveContextBlocks.get(entityId) ?? 'Субъективный контекст персонажа:\nnone',
      currentThought: focus?.currentThought ?? null,
      drive: focus?.drive ?? null,
    };
  });

  const memoryItems: StoryCandidateSource[] = memoryRows
    .filter((row) => row.status === 'active' && row.content.trim().length > 0)
    .map((row) => ({ id: row.id, text: row.content }));

  const shared = buildStorySceneSharedMemory({
    scene: input.state.scene,
    sceneDirection: input.sceneSetup.sceneDirection,
  });
  const perceptionLogByEntityId = buildStoryV2PerceptionLogByEntityId(
    aiPersonalEntityIds,
    input.state.scene.perceptionLog,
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

  return runStoryTurnV2Pipeline({
    adapter: input.adapter,
    providerId: input.providerId,
    model: input.model,
    settings: input.settings,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
    reranker: input.reranker,
    rerankerSelection,
    inputSplit: input.inputSplit,
    shared,
    establishedFacts: input.state.scene.establishedFacts ?? [],
    memoryItems,
    npcs,
    priorAssistantMessage,
    recentTranscript: input.recentTranscript,
    entityLabels,
    perceptionLogByEntityId,
  });
}

type StoryCharacterAgentConfigRow = {
  readonly entity_id: string;
  readonly display_name: string;
  readonly public_persona: string;
  readonly private_notes: string;
  readonly goals_json: unknown;
  readonly boundaries_json: unknown;
};

type StoryAgenticActorLike = {
  readonly roleLabel: string;
  readonly instructions: string;
};

function buildStoryNpcPersona(input: {
  readonly entityId: string;
  readonly label: string;
  readonly config: StoryCharacterAgentConfigRow | undefined;
  readonly actor: StoryAgenticActorLike | undefined;
}): StoryNpcAgentPersona {
  if (input.config !== undefined) {
    return {
      entityId: input.entityId,
      displayName: input.config.display_name || input.label,
      publicPersona: input.config.public_persona,
      privateNotes: input.config.private_notes,
      goals: stringifyStoryJsonList(input.config.goals_json),
      boundaries: stringifyStoryJsonList(input.config.boundaries_json),
    };
  }

  return {
    entityId: input.entityId,
    displayName: input.label,
    publicPersona: input.actor?.instructions ?? '',
    privateNotes: '',
    goals: input.actor?.roleLabel ? [input.actor.roleLabel] : [],
    boundaries: [],
  };
}

function collectStoryPresentEntityIds(sceneSetup: StoryScenePreparation): string[] {
  return [
    ...new Set([
      ...sceneSetup.participants,
      ...readStoryAgenticActors(sceneSetup).map((actor) => actor.entityId),
    ]),
  ];
}

function stringifyStoryJsonList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

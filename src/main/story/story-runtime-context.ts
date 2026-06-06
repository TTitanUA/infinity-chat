import { buildRecentMessageWindow, toProviderChatMessages } from '@main/chat';
import { decodeJson } from '@main/db/json';
import type { MessageRow, ProjectRow, SessionRow } from '@main/db/schema';
import type { ProviderChatMessage } from '@main/providers/types';
import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';
import type { StoryMechanicsState } from '@shared/story-state';
import {
  confirmedStoryScenePreparationSchema,
  storyProjectSettingsSchema,
  storySceneSessionSettingsSchema,
  type StoryProjectSettings,
  type StoryScenePreparation,
  type StorySceneSessionSettings,
} from '@shared/story-settings';
import { formatStoryEntityRef } from '@shared/story-entity-refs';

export type StoryRuntimeEntityRef = {
  readonly id: string;
  readonly kindId: string;
  readonly label: string;
  readonly refSlug: string;
};

export type StoryRuntimeContext = {
  readonly projectSettings: StoryProjectSettings;
  readonly sceneSettings: StorySceneSessionSettings;
  readonly sceneSetup: StoryScenePreparation;
  readonly state?: StoryMechanicsState;
  readonly messages: readonly ProviderChatMessage[];
};

export type StorySceneContextValidation = {
  readonly projectSettings: StoryProjectSettings;
  readonly sceneSettings: StorySceneSessionSettings;
};

export function buildStoryRuntimeContext(input: {
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly recentMessages: readonly MessageRow[];
  readonly maxRecentMessages?: number;
  readonly state?: StoryMechanicsState;
  readonly characterAgentIntents?: readonly StoryCharacterAgentIntent[];
  readonly storyEntityRefs?: readonly StoryRuntimeEntityRef[];
}): StoryRuntimeContext {
  const { project, session } = input;

  if (project.type !== 'interactive-story') {
    throw new RangeError('Проект не является интерактивной историей.');
  }

  if (session.project_id !== project.id) {
    throw new RangeError('Проект или сессия недоступны.');
  }

  const projectSettings = parseStoryProjectSettings(project);
  const sceneSettings = parseStorySceneSettings(session);
  const sceneSetup = requirePreparedScene(sceneSettings);
  const recentWindow = buildRecentMessageWindow(input.recentMessages, {
    maxMessages: input.maxRecentMessages ?? 50,
  });

  return {
    projectSettings,
    sceneSettings,
    sceneSetup,
    ...(input.state === undefined ? {} : { state: input.state }),
    messages: [
      {
        role: 'system',
        content: buildStoryNarratorSystemPrompt({
          project,
          projectSettings,
          session,
          sceneSettings,
          sceneSetup,
          ...(input.state === undefined ? {} : { state: input.state }),
          ...(input.characterAgentIntents === undefined
            ? {}
            : { characterAgentIntents: input.characterAgentIntents }),
          ...(input.storyEntityRefs === undefined
            ? {}
            : { storyEntityRefs: input.storyEntityRefs }),
        }),
      },
      ...toProviderChatMessages(recentWindow),
    ],
  };
}

export function validatePreparedStoryScene(input: {
  readonly project: ProjectRow;
  readonly session: SessionRow;
}): StoryRuntimeContext {
  const { project, session } = input;

  if (project.type !== 'interactive-story') {
    throw new RangeError('Проект не является интерактивной историей.');
  }

  if (session.project_id !== project.id) {
    throw new RangeError('Проект или сессия недоступны.');
  }

  const projectSettings = parseStoryProjectSettings(project);
  const sceneSettings = parseStorySceneSettings(session);
  const sceneSetup = requirePreparedScene(sceneSettings);

  return {
    projectSettings,
    sceneSettings,
    sceneSetup,
    messages: [],
  };
}

export function validatePreparedStorySceneEntityRefs(input: {
  readonly sceneSetup: StoryScenePreparation;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
}): void {
  const entityRefIndex = createStoryEntityRefIdIndex(input.storyEntityRefs);

  assertKnownStoryEntityIds('participants', input.sceneSetup.participants, entityRefIndex);
  assertKnownStoryEntityIds(
    'actors[].entityId',
    input.sceneSetup.actors.map((actor) => actor.entityId),
    entityRefIndex,
  );
  assertKnownStoryEntityIds(
    'npcAgents[].entityId',
    input.sceneSetup.npcAgents.map((agent) => agent.entityId),
    entityRefIndex,
  );

  if (
    input.sceneSetup.playerRoleMode === 'character' &&
    input.sceneSetup.playerRoleEntityId !== null
  ) {
    assertKnownStoryEntityIds(
      'playerRoleEntityId',
      [input.sceneSetup.playerRoleEntityId],
      entityRefIndex,
    );
  }

  assertKnownStoryEntityIds(
    'references.storyEntityIds',
    input.sceneSetup.references.storyEntityIds,
    entityRefIndex,
  );
}

export function validateStorySceneContext(input: {
  readonly project: ProjectRow;
  readonly session: SessionRow;
}): StorySceneContextValidation {
  const { project, session } = input;

  if (project.type !== 'interactive-story') {
    throw new RangeError('Проект не является интерактивной историей.');
  }

  if (session.project_id !== project.id) {
    throw new RangeError('Проект или сессия недоступны.');
  }

  const projectSettings = parseStoryProjectSettings(project);
  const sceneSettings = parseStorySceneSettings(session);

  if (sceneSettings.sessionKind !== 'scene') {
    throw new RangeError('Сессия не является сценой истории.');
  }

  return { projectSettings, sceneSettings };
}

function parseStoryProjectSettings(project: ProjectRow): StoryProjectSettings {
  const settings = decodeJson<unknown>(project.settings_json);

  if (!isRecord(settings) || !('story' in settings)) {
    throw new RangeError('Настройки интерактивной истории недоступны.');
  }

  return storyProjectSettingsSchema.parse(settings.story);
}

function parseStorySceneSettings(session: SessionRow): StorySceneSessionSettings {
  const settings = decodeJson<unknown>(session.settings_json);

  if (!isRecord(settings) || !('story' in settings)) {
    throw new RangeError('Сессия не является сценой истории.');
  }

  return storySceneSessionSettingsSchema.parse(settings.story);
}

function requirePreparedScene(settings: StorySceneSessionSettings): StoryScenePreparation {
  if (settings.sessionKind !== 'scene') {
    throw new RangeError('Сессия не является сценой истории.');
  }

  if (settings.phase !== 'ready' && settings.phase !== 'playing') {
    throw new RangeError('Сцена истории еще не готова к игре.');
  }

  if (settings.preparationRequired !== false) {
    throw new RangeError('Сцену нужно подготовить перед запуском нарратора.');
  }

  if (settings.sceneSetup?.confirmed !== true) {
    throw new RangeError('Подготовка сцены не подтверждена.');
  }

  return confirmedStoryScenePreparationSchema.parse(settings.sceneSetup);
}

function buildStoryNarratorSystemPrompt(input: {
  readonly project: ProjectRow;
  readonly projectSettings: StoryProjectSettings;
  readonly session: SessionRow;
  readonly sceneSettings: StorySceneSessionSettings;
  readonly sceneSetup: StoryScenePreparation;
  readonly state?: StoryMechanicsState;
  readonly characterAgentIntents?: readonly StoryCharacterAgentIntent[];
  readonly storyEntityRefs?: readonly StoryRuntimeEntityRef[];
}): string {
  const { projectSettings, sceneSetup, sceneSettings } = input;
  const entityRefIndex = createStoryEntityRefIdIndex(input.storyEntityRefs ?? []);
  const playerRoleRef = resolveStoryEntityRef(
    sceneSetup.playerRoleEntityId ?? null,
    entityRefIndex,
  );

  return [
    'Ты русский нарратор интерактивной slice-of-life истории.',
    'Пиши художественную прозу по-русски, продолжая сцену от лица нарратора и уважая действие игрока.',
    'Choices генерируются отдельным служебным запросом; не печатай choices/scene-state/debug metadata как story prose, используй это только как внутренние ограничения.',
    '',
    'Story project setup:',
    `projectId: ${input.project.id}`,
    `sessionId: ${input.session.id}`,
    `premise: ${projectSettings.premise}`,
    `tone: ${projectSettings.tone}`,
    `legacyProjectPlayerRole: ${projectSettings.playerRole}`,
    `narration: ${projectSettings.narration}`,
    `responseMode: ${projectSettings.responseMode}`,
    `choicesPerTurn: ${projectSettings.choicesPerTurn}`,
    `showChoicesByDefault: ${projectSettings.showChoicesByDefault}`,
    `choicesPolicy: choices/show choices policy follows responseMode=${projectSettings.responseMode}, choicesPerTurn=${projectSettings.choicesPerTurn}, showChoicesByDefault=${projectSettings.showChoicesByDefault}; do not render choices inline.`,
    `sceneStateProfile: ${projectSettings.mechanics.profile} (legacy compatibility; advisory continuity only)`,
    `sceneStateStats: ${formatMechanicsStats(projectSettings)}`,
    '',
    'Scene setup:',
    `sessionKind: ${sceneSettings.sessionKind}`,
    `phase: ${sceneSettings.phase}`,
    `preparationRequired: ${sceneSettings.preparationRequired}`,
    `sceneSetup.confirmed: ${sceneSetup.confirmed}`,
    `location: ${sceneSetup.location}`,
    `participants: ${formatStoryEntityIdList(sceneSetup.participants, entityRefIndex, ', ')}`,
    `actors: ${formatStorySceneActors(sceneSetup, entityRefIndex)}`,
    `npcAgents: ${formatNpcAgents(sceneSetup, entityRefIndex)}`,
    `openingSituation: ${sceneSetup.openingSituation}`,
    `possibleDevelopments: ${formatList(sceneSetup.possibleDevelopments)}`,
    `playerRole.mode: ${sceneSetup.playerRoleMode}`,
    `playerRole.refSlug: ${playerRoleRef?.refSlug ?? 'none'}`,
    `playerRole.entity: ${playerRoleRef === null ? 'none' : formatStoryEntityRef(playerRoleRef)}`,
    `playerRole.label: ${sceneSetup.playerRoleLabel}`,
    `playerRole.instructions: ${sceneSetup.playerRoleInstructions || 'none'}`,
    'playerRolePolicy: текущая роль игрока берется из sceneSetup.playerRole и переопределяет legacyProjectPlayerRole.',
    `softLengthTarget: ${formatSoftLengthTarget(sceneSetup)}`,
    `referenceIds: ${formatReferences(sceneSetup, entityRefIndex)}`,
    ...formatCharacterAgentIntents(input.characterAgentIntents, entityRefIndex),
    ...formatCurrentMechanicsState(input.state, entityRefIndex),
  ].join('\n');
}

function formatMechanicsStats(settings: StoryProjectSettings): string {
  if (settings.mechanics.stats.length === 0) {
    return 'none';
  }

  return settings.mechanics.stats
    .map((stat) => `${stat.id} (${stat.label})=${stat.value} range[${stat.min},${stat.max}]`)
    .join('; ');
}

function formatStorySceneActors(
  sceneSetup: StoryScenePreparation,
  entityRefIndex: ReadonlyMap<string, StoryRuntimeEntityRef>,
): string {
  if (sceneSetup.actors.length === 0) {
    return 'none';
  }

  return sceneSetup.actors
    .map(
      (actor) =>
        `${formatStoryEntityId(actor.entityId, entityRefIndex)}: controller=${actor.controller}${
          actor.roleLabel ? `, roleLabel=${actor.roleLabel}` : ''
        }${actor.instructions ? `, instructions=${actor.instructions}` : ''}`,
    )
    .join('; ');
}

function formatNpcAgents(
  sceneSetup: StoryScenePreparation,
  entityRefIndex: ReadonlyMap<string, StoryRuntimeEntityRef>,
): string {
  if (sceneSetup.npcAgents.length === 0) {
    return 'none';
  }

  return sceneSetup.npcAgents
    .map(
      (agent) =>
        `${formatStoryEntityId(agent.entityId, entityRefIndex)}: enabled=${agent.enabled}, agentMode=${
          agent.agentMode
        }`,
    )
    .join('; ');
}

function formatList(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.join(' | ');
}

function formatSoftLengthTarget(sceneSetup: StoryScenePreparation): string {
  const target = sceneSetup.softLengthTarget;

  return `${target.value ?? 'auto'} ${target.unit}${target.note ? `; ${target.note}` : ''}`;
}

function formatReferences(
  sceneSetup: StoryScenePreparation,
  entityRefIndex: ReadonlyMap<string, StoryRuntimeEntityRef>,
): string {
  const { references } = sceneSetup;

  return [
    `fileIds=[${references.fileIds.join(', ')}]`,
    `memoryItemIds=[${references.memoryItemIds.join(', ')}]`,
    `storyEntityRefs=[${formatStoryEntitySlugList(references.storyEntityIds, entityRefIndex)}]`,
    `storyEventIds=[${references.storyEventIds.join(', ')}]`,
  ].join('; ');
}

function formatCharacterAgentIntents(
  intents: readonly StoryCharacterAgentIntent[] | undefined,
  entityRefIndex: ReadonlyMap<string, StoryRuntimeEntityRef>,
): string[] {
  if (intents === undefined || intents.length === 0) {
    return [];
  }

  return [
    '',
    'Sanitized character agent intents:',
    ...intents.map((intent) =>
      [
        `${formatCharacterAgentIntentEntity(intent, entityRefIndex)} status=${intent.status}`,
        `publicIntent=${intent.publicIntent || 'none'}`,
        `speech=${intent.speech ?? 'none'}`,
        `action=${intent.action ?? 'none'}`,
        `visibleEmotion=${intent.visibleEmotion ?? 'none'}`,
        `publicConstraints=${formatList(intent.publicConstraints)}`,
        intent.error ? `error=${intent.error}` : null,
      ]
        .filter(Boolean)
        .join('; '),
    ),
  ];
}

function formatCurrentMechanicsState(
  state: StoryMechanicsState | undefined,
  entityRefIndex: ReadonlyMap<string, StoryRuntimeEntityRef>,
): string[] {
  if (state === undefined) {
    return [];
  }

  return [
    '',
    'Current reviewed scene state:',
    'sceneStatePolicy: advisory continuity notes, not game rules or outcome resolution.',
    `stats: ${formatCurrentStateStats(state)}`,
    `flags: ${formatCurrentStateFlags(state)}`,
    `scene.location: ${state.scene.location}`,
    `scene.participants: ${formatStoryEntityIdList(
      state.scene.participants,
      entityRefIndex,
      ' | ',
    )}`,
    `scene.timeBlock: ${state.scene.timeBlock ?? 'none'}`,
    `scene.toneTags: ${formatList(state.scene.toneTags)}`,
    `scene.objective: ${state.scene.objective ?? 'none'}`,
  ];
}

function formatCurrentStateStats(state: StoryMechanicsState): string {
  if (state.stats.length === 0) {
    return 'none';
  }

  return state.stats
    .map((stat) => `${stat.id} (${stat.label})=${stat.value} range[${stat.min},${stat.max}]`)
    .join('; ');
}

function formatCurrentStateFlags(state: StoryMechanicsState): string {
  const entries = Object.entries(state.flags);

  if (entries.length === 0) {
    return 'none';
  }

  return entries.map(([key, value]) => `${key}=${String(value)}`).join('; ');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createStoryEntityRefIdIndex(
  refs: readonly StoryRuntimeEntityRef[],
): ReadonlyMap<string, StoryRuntimeEntityRef> {
  return new Map(refs.map((ref) => [ref.id, ref]));
}

function assertKnownStoryEntityIds(
  field: string,
  ids: readonly string[],
  entityRefIndex: ReadonlyMap<string, StoryRuntimeEntityRef>,
): void {
  const missingId = ids.find((id) => !entityRefIndex.has(id));

  if (missingId !== undefined) {
    throw new RangeError(`Unknown story entity id in prepared scene ${field}: ${missingId}.`);
  }
}

function resolveStoryEntityRef(
  id: string | null,
  entityRefIndex: ReadonlyMap<string, StoryRuntimeEntityRef>,
): StoryRuntimeEntityRef | null {
  if (id === null) {
    return null;
  }

  const ref = entityRefIndex.get(id);

  if (ref === undefined) {
    throw new RangeError(`Unknown story entity id in runtime prompt: ${id}.`);
  }

  return ref;
}

function formatStoryEntityId(
  id: string,
  entityRefIndex: ReadonlyMap<string, StoryRuntimeEntityRef>,
): string {
  const ref = entityRefIndex.get(id);

  if (ref === undefined) {
    throw new RangeError(`Unknown story entity id in runtime prompt: ${id}.`);
  }

  return formatStoryEntityRef(ref);
}

function formatStoryEntityIdList(
  ids: readonly string[],
  entityRefIndex: ReadonlyMap<string, StoryRuntimeEntityRef>,
  separator: string,
): string {
  return ids.length === 0
    ? 'none'
    : ids.map((id) => formatStoryEntityId(id, entityRefIndex)).join(separator);
}

function formatStoryEntitySlugList(
  ids: readonly string[],
  entityRefIndex: ReadonlyMap<string, StoryRuntimeEntityRef>,
): string {
  return ids.length === 0
    ? ''
    : ids.map((id) => resolveStoryEntityRef(id, entityRefIndex)!.refSlug).join(', ');
}

function formatCharacterAgentIntentEntity(
  intent: StoryCharacterAgentIntent,
  entityRefIndex: ReadonlyMap<string, StoryRuntimeEntityRef>,
): string {
  const ref = entityRefIndex.get(intent.entityId);

  if (ref === undefined) {
    throw new RangeError(`Unknown story entity id in character agent intent: ${intent.entityId}.`);
  }

  return formatStoryEntityRef(ref);
}

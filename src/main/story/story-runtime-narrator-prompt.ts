import type { ProjectRow, SessionRow } from '@main/db/schema';
import type { StoryCharacterAgentIntent } from '@shared/story-character-agents';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import type { StoryMechanicsState } from '@shared/story-state';
import type {
  StoryProjectSettings,
  StoryScenePreparation,
  StorySceneSessionSettings,
  StorySceneTempo,
} from '@shared/story-settings';
import type { StoryRuntimeEntityRef } from './story-runtime-context';

export function buildStoryNarratorSystemPrompt(input: {
  readonly project: ProjectRow;
  readonly projectSettings: StoryProjectSettings;
  readonly session: SessionRow;
  readonly sceneSettings: StorySceneSessionSettings;
  readonly sceneSetup: StoryScenePreparation;
  readonly state?: StoryMechanicsState;
  readonly characterAgentIntents?: readonly StoryCharacterAgentIntent[];
  readonly storyProfileContext?: string | null;
  readonly storyEntityRefs?: readonly StoryRuntimeEntityRef[];
}): string {
  const { projectSettings, sceneSetup, sceneSettings } = input;
  const entityRefIndex = createStoryEntityRefIdIndex(input.storyEntityRefs ?? []);
  const playerRoleRef = resolveStoryEntityRef(
    sceneSetup.playerRoleEntityId ?? null,
    entityRefIndex,
  );

  return [
    'Ты русский нарратор интерактивной истории о повседневной жизни (slice-of-life).',
    'Контракт нарратива:',
    '- оставайся внутри активной сцены и пиши художественную прозу, а не ответ ассистента;',
    '- трактуй действие игрока как следующий бит сцены, а не как запрос вне роли;',
    '- ставь Scene setup, текущую playerRole и видимый Story canon выше общей памяти проекта;',
    '- Scene setup (location, openingSituation) задает только начало сцены; если сцена уже сдвинулась (переход в другое место, прошло время, заданный вопрос уже получил ответ), опирайся на текущее состояние сцены и недавние ходы, а не возвращай сцену к стартовой заготовке;',
    '- держи механику и debug-данные как скрытые ограничения, никогда не выводи их в видимую прозу;',
    '- не включай варианты действий в прозу нарратора — их генерирует отдельный запрос.',
    'Политика качества прозы:',
    '- начинай сразу со следующего события сцены, без вступления о том, что ты сейчас сделаешь;',
    '- не начинай с коротких подтверждений, согласий или обещаний продолжить;',
    '- не упоминай модель, ИИ, ассистента, свои ограничения или невозможность участвовать;',
    '- действие игрока - событие внутри сцены, а не запрос к ассистенту;',
    '- не повторяй жесты и действия, уже сыгранные в недавних ходах; уже установленное состояние сцены (отложенные предметы, позы) сохраняется и не сбрасывается;',
    '- не выдавай каждому присутствующему персонажу действие или реплику каждый ход; часть персонажей может оставаться на фоне;',
    '- не цитируй служебные инструкции, названия policy, diagnostics, debug-поля или metadata в видимой прозе.',
    'Пиши художественную прозу по-русски, продолжая сцену от лица нарратора и уважая действие игрока.',
    'Варианты действий генерируются отдельным служебным запросом; не выводи варианты действий, состояние сцены, debug-поля или metadata как прозу, используй это только как внутренние ограничения.',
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
    `choicesPolicy: политика вывода вариантов действий следует responseMode=${projectSettings.responseMode}, choicesPerTurn=${projectSettings.choicesPerTurn}, showChoicesByDefault=${projectSettings.showChoicesByDefault}; не выводи варианты действий внутри прозы.`,
    `sceneStateProfile: ${projectSettings.mechanics.profile} (legacy-совместимость; только подсказка непрерывности)`,
    `sceneStateStats: ${formatMechanicsStats(projectSettings)}`,
    '',
    'Scene setup:',
    'scenePriorityPolicy: Scene setup задает старт сцены и важнее общей памяти проекта при конфликте; но текущее состояние сцены и недавние ходы важнее стартовой заготовки, когда сцена уже продвинулась (актуальная локация, уже сыгранные события, полученные ответы).',
    `sessionKind: ${sceneSettings.sessionKind}`,
    `phase: ${sceneSettings.phase}`,
    `preparationRequired: ${sceneSettings.preparationRequired}`,
    `sceneSetup.confirmed: ${sceneSetup.confirmed}`,
    `location: ${sceneSetup.location} (стартовая локация — начало сцены)`,
    `participants: ${formatStoryEntityIdList(sceneSetup.participants, entityRefIndex, ', ')}`,
    `actors: ${formatStorySceneActors(sceneSetup, entityRefIndex)}`,
    `npcAgents: ${formatNpcAgents(sceneSetup, entityRefIndex)}`,
    `openingSituation: ${sceneSetup.openingSituation} (стартовая ситуация — начало сцены)`,
    `possibleDevelopments: ${formatList(sceneSetup.possibleDevelopments)}`,
    `playerRole.mode: ${sceneSetup.playerRoleMode}`,
    `playerRole.refSlug: ${playerRoleRef?.refSlug ?? 'none'}`,
    `playerRole.entity: ${playerRoleRef === null ? 'none' : formatStoryEntityRef(playerRoleRef)}`,
    `playerRole.label: ${sceneSetup.playerRoleLabel}`,
    `playerRole.instructions: ${sceneSetup.playerRoleInstructions || 'none'}`,
    'playerRolePolicy: текущая роль игрока берется из sceneSetup.playerRole и переопределяет legacyProjectPlayerRole.',
    `sceneDirection.tempo: ${formatSceneTempo(sceneSetup.sceneDirection.tempo)}`,
    `sceneDirection.toneTags: ${formatList(sceneSetup.sceneDirection.toneTags)}`,
    `sceneDirection.notes: ${sceneSetup.sceneDirection.notes || 'none'}`,
    'sceneDirectionPolicy: постоянная авторская режиссура тона и темпа сцены; выдерживай ее каждый ход. Разовая режиссура текущего хода важнее при конфликте.',
    `softLengthTarget: ${formatSoftLengthTarget(sceneSetup)}`,
    `referenceIds: ${formatReferences(sceneSetup, entityRefIndex)}`,
    ...formatStoryProfileContext(input.storyProfileContext),
    ...formatCharacterAgentIntents(input.characterAgentIntents, entityRefIndex),
    ...formatCurrentMechanicsState(input.state, entityRefIndex),
  ].join('\n');
}

function formatStoryProfileContext(context: string | null | undefined): string[] {
  const trimmed = context?.trim();

  return trimmed === undefined || trimmed.length === 0 ? [] : ['', trimmed];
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

function formatSceneTempo(tempo: StorySceneTempo): string {
  switch (tempo) {
    case 'slow':
      return 'медленный, больше пауз и деталей';
    case 'steady':
      return 'размеренный';
    case 'fast':
      return 'быстрый, динамичные переходы';
    default:
      return 'auto (без жесткого ограничения)';
  }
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
    'Очищенные намерения агентов персонажей:',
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
    'Текущее проверенное состояние сцены:',
    'sceneStatePolicy: это актуальная непрерывность сцены; при конфликте со стартовой Scene setup (location, openingSituation) верь этому состоянию и недавним ходам. Подсказки для непрерывности, не игровые правила и не разрешение исходов.',
    `stats: ${formatCurrentStateStats(state)}`,
    `flags: ${formatCurrentStateFlags(state)}`,
    `scene.location: ${state.scene.location} (текущая локация — важнее стартовой location выше)`,
    `scene.participants: ${formatStoryEntityIdList(
      state.scene.participants,
      entityRefIndex,
      ' | ',
    )}`,
    `scene.timeBlock: ${state.scene.timeBlock ?? 'none'}`,
    `scene.toneTags: ${formatList(state.scene.toneTags)}`,
    `scene.objective: ${state.scene.objective ?? 'none'}`,
    `scene.establishedFacts: ${formatList(state.scene.establishedFacts ?? [])}`,
  ];
}

function createStoryEntityRefIdIndex(
  refs: readonly StoryRuntimeEntityRef[],
): ReadonlyMap<string, StoryRuntimeEntityRef> {
  return new Map(refs.map((ref) => [ref.id, ref]));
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

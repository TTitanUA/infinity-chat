import { buildRecentMessageWindow, toProviderChatMessages } from '@main/chat';
import { decodeJson } from '@main/db/json';
import type { MessageRow, ProjectRow, SessionRow } from '@main/db/schema';
import type { ProviderChatMessage } from '@main/providers/types';
import { buildStoryNarratorSystemPrompt } from '@main/story/story-runtime-narrator-prompt';
import type { StoryCharacterAgentIntent } from '@shared/story-character-intent';
import type { StoryMechanicsState } from '@shared/story-state';
import {
  confirmedStoryScenePreparationSchema,
  normalizeStoryProjectRuntimeSettings,
  storySceneSessionSettingsSchema,
  type StoryProjectSettings,
  type StoryScenePreparation,
  type StorySceneSessionSettings,
} from '@shared/story-settings';

export type StoryRuntimeEntityRef = {
  readonly id: string;
  readonly kindId: string;
  readonly label: string;
  readonly name?: string | undefined;
  readonly refSlug: string;
};

/**
 * Абстрактные «тематические» сущности кодекса — утверждения о сюжете/сеттинге, а НЕ акторы/объекты:
 * - `rule` — правило мира («Артём проходит трансформацию…»);
 * - `quest` — сюжетная задача/арка («Финал зависит от воли Артёма»);
 * - `magic-system` — рулбук магии («Плетение»): фреймворк, полный аналог `rule`;
 * - `species` — коллективная категория существ («Эльфы»), а не индивид: у неё нет одного разума.
 *
 * Ни одна из них не может держать/быть целью субъективного состояния и не может быть стороной
 * объективной связи — иначе течёт как «бред» («правило чувствует к персонажу», «Плетение → Артём»).
 * Коллективные связи (напр. «эльфы враждуют с орками») моделируются ФРАКЦИЕЙ (она relational), а не
 * видом. Зеркалит фронтовый `RELATIONAL_KIND_IDS`-allowlist (character/location/faction/item) в
 * рантайм. См. [[story-codex-rule-quest-leak]].
 */
export const STORY_THEME_ENTITY_KIND_IDS: ReadonlySet<string> = new Set([
  'rule',
  'quest',
  'species',
  'magic-system',
]);

export function isStoryThemeEntityKindId(kindId: string): boolean {
  return STORY_THEME_ENTITY_KIND_IDS.has(kindId);
}

/** Подмножество refs, пригодное как holder/target субъективки (исключает тематические kind). */
export function selectStorySubjectiveEligibleRefs(
  refs: readonly StoryRuntimeEntityRef[],
): StoryRuntimeEntityRef[] {
  return refs.filter((ref) => !isStoryThemeEntityKindId(ref.kindId));
}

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
  readonly storyProfileContext?: string | null;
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
          ...(input.storyProfileContext === undefined
            ? {}
            : { storyProfileContext: input.storyProfileContext }),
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

  // Сущность-локация сцены (gripe № 11): если привязана, она должна существовать в кодексе.
  if (input.sceneSetup.locationEntityId !== null) {
    assertKnownStoryEntityIds(
      'locationEntityId',
      [input.sceneSetup.locationEntityId],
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

  return normalizeStoryProjectRuntimeSettings(settings.story);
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

  if (settings.phase === 'completing') {
    throw new RangeError('Идёт сбор итогов сцены — завершите или отмените его на экране завершения.');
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

import type { StoryInitiativeScale, StoryVoiceScale } from '@shared/story-scene-settings';
import type { StorySession } from '../story-session-model';

export type ScenePlayerRoleMode = 'character' | 'director';

export type ScenePlayerRoleDraft = {
  readonly playerRoleEntityId: string | null;
  readonly playerRoleInstructions: string;
  readonly playerRoleLabel: string;
  readonly playerRoleMode: ScenePlayerRoleMode;
};

export const sceneRoleModeOptions = [
  { id: 'character', label: 'За персонажа' },
  { id: 'director', label: 'Режиссер' },
] satisfies readonly { readonly id: ScenePlayerRoleMode; readonly label: string }[];

export function getScenePlayerRole(session: StorySession): ScenePlayerRoleDraft {
  const sceneSetup = getSceneSetup(session);
  const playerRoleMode: ScenePlayerRoleMode = readNullableString(sceneSetup.playerRoleEntityId)
    ? 'character'
    : 'director';
  const playerRoleLabel =
    readString(sceneSetup.playerRoleLabel) || getSceneRoleModeLabel(playerRoleMode);

  return {
    playerRoleEntityId: readNullableString(sceneSetup.playerRoleEntityId),
    playerRoleInstructions:
      readString(sceneSetup.playerRoleInstructions) ||
      'Игрок направляет решения и внимание сцены, но не получает автоматический контроль над телом конкретного персонажа.',
    playerRoleLabel,
    playerRoleMode,
  };
}

export function getSceneRoleModeLabel(mode: ScenePlayerRoleMode): string {
  return sceneRoleModeOptions.find((option) => option.id === mode)?.label ?? 'Режиссер';
}

/**
 * Кандидаты на роль игрока в ЖИВОЙ сцене = участники её сетапа (плюс текущий персонаж роли, если
 * он исторически вне состава — чтобы выбор не «пропадал» из списка). Сервер (updatePlayerRole)
 * отклоняет персонажа вне участников — фильтр держит дропдаун диалога в том же инварианте, а не
 * предлагает весь ростер проекта, из которого большинство вариантов упало бы с ошибкой.
 */
export function filterScenePlayerRoleCharacters<T extends { readonly id: string }>(
  session: StorySession,
  characters: readonly T[],
): T[] {
  const sceneSetup = getSceneSetup(session);
  const participants = Array.isArray(sceneSetup.participants)
    ? sceneSetup.participants.filter(
        (value): value is string => typeof value === 'string' && value.trim().length > 0,
      )
    : [];
  const allowed = new Set(participants);
  const currentPlayerEntityId = readNullableString(sceneSetup.playerRoleEntityId);

  if (currentPlayerEntityId !== null) {
    allowed.add(currentPlayerEntityId);
  }

  return characters.filter((character) => allowed.has(character.id));
}

/**
 * НПС-каст текущей сцены = актёры `controller: 'ai-personal'` из подготовки сцены — ровно тот же
 * источник, что читает рантайм хода на сервере (`readStoryAgenticActors`). Игрок (`controller:
 * 'player'`) и персонаж-роль игрока сюда не попадают. Порядок сохраняется как в подготовке.
 */
export function getSceneNpcActorEntityIds(session: StorySession): string[] {
  const sceneSetup = getSceneSetup(session);
  const actors = Array.isArray(sceneSetup.actors) ? sceneSetup.actors : [];
  const playerRoleEntityId = readNullableString(sceneSetup.playerRoleEntityId);
  const seen = new Set<string>();
  const entityIds: string[] = [];

  for (const actor of actors) {
    if (!isRecord(actor) || actor.controller !== 'ai-personal') {
      continue;
    }

    const entityId = readNullableString(actor.entityId);

    if (entityId === null || entityId === playerRoleEntityId || seen.has(entityId)) {
      continue;
    }

    seen.add(entityId);
    entityIds.push(entityId);
  }

  return entityIds;
}

export type SceneActorTuning = {
  readonly initiative: StoryInitiativeScale;
  readonly voice: StoryVoiceScale;
};

// Инициатива/голос конкретного актёра сцены — читаются из той же raw sceneSetup.actors, что и
// getSceneNpcActorEntityIds. Дефолты повторяют сервер (`buildStoryNpcPersona`): 'med' / 'natural'.
export function getSceneActorTuning(session: StorySession, entityId: string): SceneActorTuning {
  const sceneSetup = getSceneSetup(session);
  const actors = Array.isArray(sceneSetup.actors) ? sceneSetup.actors : [];
  const actor = actors.find((candidate) => isRecord(candidate) && candidate.entityId === entityId);

  return {
    initiative: normalizeInitiative(isRecord(actor) ? actor.initiative : undefined),
    voice: normalizeVoice(isRecord(actor) ? actor.voice : undefined),
  };
}

function normalizeInitiative(value: unknown): StoryInitiativeScale {
  return value === 'low' || value === 'med' || value === 'high' ? value : 'med';
}

function normalizeVoice(value: unknown): StoryVoiceScale {
  return value === 'terse' || value === 'natural' || value === 'verbose' ? value : 'natural';
}

export function getSceneComposerPlaceholder(role: ScenePlayerRoleDraft): string {
  if (role.playerRoleMode === 'character') {
    return `Что делает ${role.playerRoleLabel || 'персонаж'}?`;
  }

  return 'Как направить сцену?';
}

function getSceneSetup(session: StorySession): Record<string, unknown> {
  const settings = session.settings;

  if (!isRecord(settings) || !isRecord(settings.story) || !isRecord(settings.story.sceneSetup)) {
    return {};
  }

  return settings.story.sceneSetup;
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

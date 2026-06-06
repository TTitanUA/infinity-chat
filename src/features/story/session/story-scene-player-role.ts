import type { StorySession } from '../story-session-model';

export type ScenePlayerRoleMode = 'character' | 'custom' | 'director' | 'observer';

export type ScenePlayerRoleDraft = {
  readonly playerRoleEntityId: string | null;
  readonly playerRoleInstructions: string;
  readonly playerRoleLabel: string;
  readonly playerRoleMode: ScenePlayerRoleMode;
};

export const sceneRoleModeOptions = [
  { id: 'observer', label: 'Наблюдатель' },
  { id: 'character', label: 'За персонажа' },
  { id: 'director', label: 'Режиссер' },
  { id: 'custom', label: 'Своя роль' },
] satisfies readonly { readonly id: ScenePlayerRoleMode; readonly label: string }[];

export function getScenePlayerRole(session: StorySession): ScenePlayerRoleDraft {
  const sceneSetup = getSceneSetup(session);
  const playerRoleMode = normalizeSceneRoleMode(sceneSetup.playerRoleMode);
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
  return sceneRoleModeOptions.find((option) => option.id === mode)?.label ?? 'Наблюдатель';
}

export function getSceneComposerPlaceholder(role: ScenePlayerRoleDraft): string {
  if (role.playerRoleMode === 'character') {
    return `Что делает ${role.playerRoleLabel || 'персонаж'}?`;
  }

  if (role.playerRoleMode === 'director') {
    return 'Как направить сцену?';
  }

  if (role.playerRoleMode === 'custom') {
    return `Действие роли: ${role.playerRoleLabel || 'своя роль'}`;
  }

  return 'Что меняется в сцене?';
}

function getSceneSetup(session: StorySession): Record<string, unknown> {
  const settings = session.settings;

  if (!isRecord(settings) || !isRecord(settings.story) || !isRecord(settings.story.sceneSetup)) {
    return {};
  }

  return settings.story.sceneSetup;
}

function normalizeSceneRoleMode(value: unknown): ScenePlayerRoleMode {
  if (value === 'character' || value === 'custom' || value === 'director' || value === 'observer') {
    return value;
  }

  return 'observer';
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

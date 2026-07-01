import { describe, expect, it } from 'vitest';
import {
  getSceneComposerPlaceholder,
  getScenePlayerRole,
  getSceneRoleModeLabel,
  type ScenePlayerRoleDraft,
} from '@features/story/session/story-scene-player-role';
import type { StorySession } from '@features/story/story-session-model';

const timestamp = '2026-05-25T10:00:00.000Z';

function session(settings: StorySession['settings'] = {}): StorySession {
  return {
    id: 'scene-1',
    projectId: 'project-1',
    title: 'Утро на кухне',
    status: 'active',
    settings,
    createdAt: timestamp,
    updatedAt: timestamp,
    lastMessageAt: null,
  };
}

describe('story scene player role model', () => {
  it('falls back to director role when scene setup does not define a player role', () => {
    expect(getScenePlayerRole(session())).toEqual({
      playerRoleEntityId: null,
      playerRoleInstructions:
        'Игрок направляет решения и внимание сцены, но не получает автоматический контроль над телом конкретного персонажа.',
      playerRoleLabel: 'Режиссер',
      playerRoleMode: 'director',
    });
  });

  it('reads character role fields from scene setup', () => {
    expect(
      getScenePlayerRole(
        session({
          story: {
            sceneSetup: {
              playerRoleEntityId: 'anna',
              playerRoleInstructions: 'Игрок решает, что Анна делает открыто.',
              playerRoleLabel: 'Анна',
              playerRoleMode: 'character',
            },
          },
        }),
      ),
    ).toEqual({
      playerRoleEntityId: 'anna',
      playerRoleInstructions: 'Игрок решает, что Анна делает открыто.',
      playerRoleLabel: 'Анна',
      playerRoleMode: 'character',
    });
  });

  it('derives character mode from playerRoleEntityId even when stored mode disagrees', () => {
    expect(
      getScenePlayerRole(
        session({
          story: {
            sceneSetup: {
              playerRoleEntityId: 'anna',
              playerRoleLabel: 'Анна',
              playerRoleMode: 'director',
            },
          },
        }),
      ),
    ).toMatchObject({
      playerRoleEntityId: 'anna',
      playerRoleMode: 'character',
    });
  });

  it('formats composer placeholders from role mode and label', () => {
    const characterRole: ScenePlayerRoleDraft = {
      playerRoleEntityId: 'anna',
      playerRoleInstructions: '',
      playerRoleLabel: 'Анна',
      playerRoleMode: 'character',
    };
    const directorRole: ScenePlayerRoleDraft = {
      playerRoleEntityId: null,
      playerRoleInstructions: '',
      playerRoleLabel: '',
      playerRoleMode: 'director',
    };

    expect(getSceneComposerPlaceholder(characterRole)).toBe('Что делает Анна?');
    expect(getSceneComposerPlaceholder(directorRole)).toBe('Как направить сцену?');
  });

  it('labels every supported role mode', () => {
    expect(getSceneRoleModeLabel('character')).toBe('За персонажа');
    expect(getSceneRoleModeLabel('director')).toBe('Режиссер');
  });
});

import { describe, expect, it } from 'vitest';
import {
  filterScenePlayerRoleCharacters,
  getSceneActorTuning,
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

  // Дропдаун роли в живой сцене предлагает только состав сцены — сервер (updatePlayerRole)
  // отклоняет персонажа вне участников, весь ростер проекта в списке лишь плодил бы ошибки.
  it('filters player-role candidates to scene participants plus the current role character', () => {
    const characters = [{ id: 'anna' }, { id: 'bob' }, { id: 'ghost' }];
    const inScene = session({
      story: {
        sceneSetup: {
          participants: ['anna', 'bob'],
        },
      },
    });

    expect(filterScenePlayerRoleCharacters(inScene, characters)).toEqual([
      { id: 'anna' },
      { id: 'bob' },
    ]);
    // Пустой сетап (черновик/битые данные) — кандидатов нет, а не весь ростер.
    expect(filterScenePlayerRoleCharacters(session(), characters)).toEqual([]);
    // Исторический персонаж роли вне участников остаётся видимым, чтобы текущий выбор не «пропал».
    const legacyRole = session({
      story: {
        sceneSetup: {
          participants: ['anna'],
          playerRoleEntityId: 'ghost',
          playerRoleMode: 'character',
        },
      },
    });
    expect(filterScenePlayerRoleCharacters(legacyRole, characters)).toEqual([
      { id: 'anna' },
      { id: 'ghost' },
    ]);
  });

  it('reads per-actor initiative/voice tuning, defaulting to med/natural when unset or unknown', () => {
    const withActors = session({
      story: {
        sceneSetup: {
          actors: [
            { entityId: 'anna', controller: 'ai-personal', initiative: 'high', voice: 'terse' },
            { entityId: 'max', controller: 'ai-personal' },
            { entityId: 'bob', controller: 'ai-personal', initiative: 'bogus', voice: 'bogus' },
          ],
        },
      },
    });

    expect(getSceneActorTuning(withActors, 'anna')).toEqual({ initiative: 'high', voice: 'terse' });
    // Missing fields on a known actor fall back to the server's own defaults.
    expect(getSceneActorTuning(withActors, 'max')).toEqual({ initiative: 'med', voice: 'natural' });
    // Unrecognized scale values (corrupt/legacy data) are not trusted as-is.
    expect(getSceneActorTuning(withActors, 'bob')).toEqual({ initiative: 'med', voice: 'natural' });
    // Entity not in the cast at all — same safe default.
    expect(getSceneActorTuning(withActors, 'ghost')).toEqual({ initiative: 'med', voice: 'natural' });
    expect(getSceneActorTuning(session(), 'anna')).toEqual({ initiative: 'med', voice: 'natural' });
  });
});

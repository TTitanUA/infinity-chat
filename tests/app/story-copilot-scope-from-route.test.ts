import { describe, expect, it } from 'vitest';
import { resolveCopilotThreadScopeFromMatches } from '@features/story/copilot/copilot-scope-from-route';

type Matches = Parameters<typeof resolveCopilotThreadScopeFromMatches>[0];

function matchesFor(pathname: string, params: Record<string, string> = {}): Matches {
  return [{ pathname, params }] as unknown as Matches;
}

describe('resolveCopilotThreadScopeFromMatches — сцены', () => {
  it('maps the scenes LIST route (no sceneId) to the project surface, not a scene', () => {
    // Обзорный список «Игра и последствия»: проектная поверхность (все операции, включая
    // scene.propose из пустого состояния), а не «подготовка сцены» без открытой сцены.
    expect(
      resolveCopilotThreadScopeFromMatches(
        matchesFor('/projects/project-1/story/scenes', { projectId: 'project-1' }),
      ),
    ).toEqual({ surface: 'project' });
  });

  it('maps a concrete scene route to the scene surface with its id', () => {
    expect(
      resolveCopilotThreadScopeFromMatches(
        matchesFor('/projects/project-1/story/scenes/scene-9', {
          projectId: 'project-1',
          sceneId: 'scene-9',
        }),
      ),
    ).toEqual({ surface: 'scene', sceneId: 'scene-9' });
  });

  it('keeps the project hub on the project surface', () => {
    expect(
      resolveCopilotThreadScopeFromMatches(
        matchesFor('/projects/project-1', { projectId: 'project-1' }),
      ),
    ).toEqual({ surface: 'project' });
  });
});

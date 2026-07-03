import { describe, expect, it, vi } from 'vitest';
import { createStoryProjectHubRouteActions } from '@features/story/story-project-hub-navigation-actions';

describe('story-project-hub-navigation-actions', () => {
  it('creates route actions scoped to the current project', () => {
    const navigate = vi.fn();
    const actions = createStoryProjectHubRouteActions({
      navigate,
      projectId: 'project-1',
    });

    actions.openDraft();
    actions.openMap();
    actions.openParameters();
    // Ф3c: дефолтная навигация на сущность — вики, не классическая форма.
    actions.openCharacter('character-1');
    actions.openLocation('location-1');
    actions.openGroup('group-1');
    actions.openRelation('relation-1');
    actions.openStoryline('storyline-1');
    actions.openScene('scene-1');
    actions.openCanon('canon-1');
    // *Classic — явный побег в классическую форму (используется чек-листом дашборда).
    actions.openCharacterClassic('character-1');
    actions.openLocationClassic('location-1');
    actions.openGroupClassic('group-1');

    expect(navigate).toHaveBeenNthCalledWith(1, { to: '/projects/project-1/story/draft' });
    expect(navigate).toHaveBeenNthCalledWith(2, { to: '/projects/project-1/story/map' });
    expect(navigate).toHaveBeenNthCalledWith(3, { to: '/projects/project-1/story/parameters' });
    expect(navigate).toHaveBeenNthCalledWith(4, {
      to: '/projects/project-1/story/characters/character-1/wiki',
    });
    expect(navigate).toHaveBeenNthCalledWith(5, {
      to: '/projects/project-1/story/locations/location-1/wiki',
    });
    expect(navigate).toHaveBeenNthCalledWith(6, {
      to: '/projects/project-1/story/groups/group-1/wiki',
    });
    expect(navigate).toHaveBeenNthCalledWith(7, {
      to: '/projects/project-1/story/relations/relation-1',
    });
    expect(navigate).toHaveBeenNthCalledWith(8, {
      to: '/projects/project-1/story/storylines/storyline-1',
    });
    expect(navigate).toHaveBeenNthCalledWith(9, {
      to: '/projects/project-1/story/scenes/scene-1',
    });
    expect(navigate).toHaveBeenNthCalledWith(10, {
      to: '/projects/project-1/story/canon/canon-1',
    });
    expect(navigate).toHaveBeenNthCalledWith(11, {
      to: '/projects/project-1/story/characters/character-1',
    });
    expect(navigate).toHaveBeenNthCalledWith(12, {
      to: '/projects/project-1/story/locations/location-1',
    });
    expect(navigate).toHaveBeenNthCalledWith(13, {
      to: '/projects/project-1/story/groups/group-1',
    });
  });
});

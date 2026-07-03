import { describe, expect, it, vi } from 'vitest';
import {
  createStoryProjectHubRouteActions,
  openStoryHubLayerSidebar,
  openStoryHubProfileFields,
  openStoryHubRelationsSidebar,
} from '@features/story/story-project-hub-navigation-actions';
import type {
  StoryLayerActionStatus,
  StoryLayerSidebarMode,
} from '@features/story/story-project-hub-ui';

describe('story-project-hub-navigation-actions', () => {
  it('creates route actions scoped to the current project', () => {
    const navigate = vi.fn();
    const actions = createStoryProjectHubRouteActions({
      navigate,
      projectId: 'project-1',
    });

    actions.openDraft();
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
    expect(navigate).toHaveBeenNthCalledWith(2, { to: '/projects/project-1/story/parameters' });
    expect(navigate).toHaveBeenNthCalledWith(3, {
      to: '/projects/project-1/story/characters/character-1/wiki',
    });
    expect(navigate).toHaveBeenNthCalledWith(4, {
      to: '/projects/project-1/story/locations/location-1/wiki',
    });
    expect(navigate).toHaveBeenNthCalledWith(5, {
      to: '/projects/project-1/story/groups/group-1/wiki',
    });
    expect(navigate).toHaveBeenNthCalledWith(6, {
      to: '/projects/project-1/story/relations/relation-1',
    });
    expect(navigate).toHaveBeenNthCalledWith(7, {
      to: '/projects/project-1/story/storylines/storyline-1',
    });
    expect(navigate).toHaveBeenNthCalledWith(8, {
      to: '/projects/project-1/story/scenes/scene-1',
    });
    expect(navigate).toHaveBeenNthCalledWith(9, {
      to: '/projects/project-1/story/canon/canon-1',
    });
    expect(navigate).toHaveBeenNthCalledWith(10, {
      to: '/projects/project-1/story/characters/character-1',
    });
    expect(navigate).toHaveBeenNthCalledWith(11, {
      to: '/projects/project-1/story/locations/location-1',
    });
    expect(navigate).toHaveBeenNthCalledWith(12, {
      to: '/projects/project-1/story/groups/group-1',
    });
  });

  it('opens profile fields for layers with profile schemas and warns otherwise', () => {
    const navigate = vi.fn();
    const setLayerActionStatus = vi.fn<(status: StoryLayerActionStatus | null) => void>();

    openStoryHubProfileFields({
      layerId: 'characters',
      navigate,
      projectId: 'project-1',
      setLayerActionStatus,
    });

    expect(navigate).toHaveBeenCalledWith({
      to: '/projects/project-1/story/profile-fields/character',
    });
    expect(setLayerActionStatus).not.toHaveBeenCalled();

    openStoryHubProfileFields({
      layerId: 'relations',
      navigate,
      projectId: 'project-1',
      setLayerActionStatus,
    });

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(setLayerActionStatus).toHaveBeenCalledWith({
      message: 'Для этого слоя пока нет единой схемы полей.',
      tone: 'warning',
    });
  });

  it('opens sidebars while clearing conflicting hub UI state', () => {
    const setLayerActionStatus = vi.fn<(status: StoryLayerActionStatus | null) => void>();
    const setLayerSidebarMode = vi.fn<(mode: StoryLayerSidebarMode | null) => void>();
    const setRelationActionStatus = vi.fn<(status: StoryLayerActionStatus | null) => void>();
    const setRelationsSidebarOpen = vi.fn<(open: boolean) => void>();
    const setSelectedNodeId = vi.fn<(nodeId: string | null) => void>();

    openStoryHubRelationsSidebar({
      setLayerSidebarMode,
      setRelationActionStatus,
      setRelationsSidebarOpen,
      setSelectedNodeId,
    });

    expect(setSelectedNodeId).toHaveBeenCalledWith(null);
    expect(setLayerSidebarMode).toHaveBeenCalledWith(null);
    expect(setRelationsSidebarOpen).toHaveBeenCalledWith(true);
    expect(setRelationActionStatus).toHaveBeenCalledWith(null);

    openStoryHubLayerSidebar({
      mode: 'tools',
      setLayerActionStatus,
      setLayerSidebarMode,
      setRelationsSidebarOpen,
      setSelectedNodeId,
    });

    expect(setSelectedNodeId).toHaveBeenLastCalledWith(null);
    expect(setRelationsSidebarOpen).toHaveBeenLastCalledWith(false);
    expect(setLayerSidebarMode).toHaveBeenLastCalledWith('tools');
    expect(setLayerActionStatus).toHaveBeenCalledWith(null);
  });
});

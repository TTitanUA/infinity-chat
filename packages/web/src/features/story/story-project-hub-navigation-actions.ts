import {
  projectStoryCanonPath,
  projectStoryCharacterPath,
  projectStoryCharacterWikiPath,
  projectStoryDraftPath,
  projectStoryGroupPath,
  projectStoryGroupWikiPath,
  projectStoryLocationPath,
  projectStoryLocationWikiPath,
  projectStoryMemoryPath,
  projectStoryParametersPath,
  projectStoryProfileFieldsPath,
  projectStoryRelationPath,
  projectStoryScenePath,
  projectStoryStorylinePath,
} from '@app/routing/routePaths';
import { getStoryLayerProfileKindId, type StoryHubLayerId } from './story-project-hub-map-model';
import type { StoryLayerActionStatus, StoryLayerSidebarMode } from './story-project-hub-ui';

type StoryProjectHubNavigate = (input: { readonly to: string }) => unknown;
type StoryProjectHubSetter<T> = (value: T) => void;

export type StoryProjectHubRouteActions = {
  readonly openCanon: (canonId: string) => void;
  // Ф3c: дефолтная навигация на сущность — вики (инлайн-редактируемый документ), не классическая
  // форма. `*Classic` — явный побег в классическую форму (используется чек-листом дашборда, где
  // «Исправить» подразумевает форму с системными полями лида, которых нет в инлайн-вики).
  readonly openCharacter: (characterId: string) => void;
  readonly openCharacterClassic: (characterId: string) => void;
  readonly openDraft: () => void;
  readonly openGroup: (groupId: string) => void;
  readonly openGroupClassic: (groupId: string) => void;
  readonly openLocation: (locationId: string) => void;
  readonly openLocationClassic: (locationId: string) => void;
  readonly openMemory: () => void;
  readonly openParameters: () => void;
  readonly openRelation: (relationId: string) => void;
  readonly openScene: (sceneId: string) => void;
  readonly openStoryline: (storylineId: string) => void;
};

export function createStoryProjectHubRouteActions({
  navigate,
  projectId,
}: {
  readonly navigate: StoryProjectHubNavigate;
  readonly projectId: string;
}): StoryProjectHubRouteActions {
  return {
    openCanon: (canonId) => {
      void navigate({ to: projectStoryCanonPath(projectId, canonId) });
    },
    openCharacter: (characterId) => {
      void navigate({ to: projectStoryCharacterWikiPath(projectId, characterId) });
    },
    openCharacterClassic: (characterId) => {
      void navigate({ to: projectStoryCharacterPath(projectId, characterId) });
    },
    openDraft: () => {
      void navigate({ to: projectStoryDraftPath(projectId) });
    },
    openGroup: (groupId) => {
      void navigate({ to: projectStoryGroupWikiPath(projectId, groupId) });
    },
    openGroupClassic: (groupId) => {
      void navigate({ to: projectStoryGroupPath(projectId, groupId) });
    },
    openLocation: (locationId) => {
      void navigate({ to: projectStoryLocationWikiPath(projectId, locationId) });
    },
    openLocationClassic: (locationId) => {
      void navigate({ to: projectStoryLocationPath(projectId, locationId) });
    },
    openMemory: () => {
      void navigate({ to: projectStoryMemoryPath(projectId) });
    },
    openParameters: () => {
      void navigate({ to: projectStoryParametersPath(projectId) });
    },
    openRelation: (relationId) => {
      void navigate({ to: projectStoryRelationPath(projectId, relationId) });
    },
    openScene: (sceneId) => {
      void navigate({ to: projectStoryScenePath(projectId, sceneId) });
    },
    openStoryline: (storylineId) => {
      void navigate({ to: projectStoryStorylinePath(projectId, storylineId) });
    },
  };
}

export function openStoryHubProfileFields({
  layerId,
  navigate,
  projectId,
  setLayerActionStatus,
}: {
  readonly layerId: StoryHubLayerId;
  readonly navigate: StoryProjectHubNavigate;
  readonly projectId: string;
  readonly setLayerActionStatus: StoryProjectHubSetter<StoryLayerActionStatus | null>;
}): void {
  const kindId = getStoryLayerProfileKindId(layerId);

  if (!kindId) {
    setLayerActionStatus({
      message: 'Для этого слоя пока нет единой схемы полей.',
      tone: 'warning',
    });
    return;
  }

  void navigate({ to: projectStoryProfileFieldsPath(projectId, kindId) });
}

export function openStoryHubRelationsSidebar({
  setLayerSidebarMode,
  setRelationActionStatus,
  setRelationsSidebarOpen,
  setSelectedNodeId,
}: {
  readonly setLayerSidebarMode: StoryProjectHubSetter<StoryLayerSidebarMode | null>;
  readonly setRelationActionStatus: StoryProjectHubSetter<StoryLayerActionStatus | null>;
  readonly setRelationsSidebarOpen: StoryProjectHubSetter<boolean>;
  readonly setSelectedNodeId: StoryProjectHubSetter<string | null>;
}): void {
  setSelectedNodeId(null);
  setLayerSidebarMode(null);
  setRelationsSidebarOpen(true);
  setRelationActionStatus(null);
}

export function openStoryHubLayerSidebar({
  mode,
  setLayerActionStatus,
  setLayerSidebarMode,
  setRelationsSidebarOpen,
  setSelectedNodeId,
}: {
  readonly mode: StoryLayerSidebarMode;
  readonly setLayerActionStatus: StoryProjectHubSetter<StoryLayerActionStatus | null>;
  readonly setLayerSidebarMode: StoryProjectHubSetter<StoryLayerSidebarMode | null>;
  readonly setRelationsSidebarOpen: StoryProjectHubSetter<boolean>;
  readonly setSelectedNodeId: StoryProjectHubSetter<string | null>;
}): void {
  setSelectedNodeId(null);
  setRelationsSidebarOpen(false);
  setLayerSidebarMode(mode);
  setLayerActionStatus(null);
}

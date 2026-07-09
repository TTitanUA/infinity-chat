import {
  projectStoryCanonWikiPath,
  projectStoryCharacterWikiPath,
  projectStoryDraftPath,
  projectStoryGroupWikiPath,
  projectStoryItemWikiPath,
  projectStoryLocationWikiPath,
  projectStoryMapPath,
  projectStoryMemoryPath,
  projectStoryParametersPath,
  projectStoryRelationPath,
  projectStoryScenePath,
  projectStoryScenesPath,
  projectStoryStorylineWikiPath,
  projectStoryWorldWikiPath,
} from '@app/routing/routePaths';

type StoryProjectHubNavigate = (input: { readonly to: string }) => unknown;

export type StoryProjectHubRouteActions = {
  readonly openCanon: (canonId: string) => void;
  // Ф0-снос классики: вики теперь единственная поверхность редактирования character/location/
  // faction (лид/агент/архивация/поля — всё инлайн) — классические формы снесены целиком, поэтому
  // *Classic-побега больше нет. Ф3d снесла классику canon/storyline тем же путём — openCanon/
  // openStoryline тоже ведут на вики-пути.
  readonly openCharacter: (characterId: string) => void;
  readonly openDraft: () => void;
  readonly openGroup: (groupId: string) => void;
  readonly openItem: (itemId: string) => void;
  readonly openLocation: (locationId: string) => void;
  // Ф5-снос: карта — отдельный роут /story/map, не режим внутри StoryProjectHub.
  readonly openMap: () => void;
  readonly openMemory: () => void;
  // Обзорный вики-экран мира: landing плитки «Мир», когда в кодексе ещё нет сущностей с вики (иначе
  // плитка открывает вики первой сущности напрямую). Раньше пустой мир фолбэчил на карту.
  readonly openWorldWiki: () => void;
  readonly openParameters: () => void;
  readonly openRelation: (relationId: string) => void;
  readonly openScene: (sceneId: string) => void;
  // Список сцен проекта — landing плитки «Игра и последствия» (просмотр сцен и их итогов).
  readonly openScenes: () => void;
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
      void navigate({ to: projectStoryCanonWikiPath(projectId, canonId) });
    },
    openCharacter: (characterId) => {
      void navigate({ to: projectStoryCharacterWikiPath(projectId, characterId) });
    },
    openDraft: () => {
      void navigate({ to: projectStoryDraftPath(projectId) });
    },
    openGroup: (groupId) => {
      void navigate({ to: projectStoryGroupWikiPath(projectId, groupId) });
    },
    openItem: (itemId) => {
      void navigate({ to: projectStoryItemWikiPath(projectId, itemId) });
    },
    openLocation: (locationId) => {
      void navigate({ to: projectStoryLocationWikiPath(projectId, locationId) });
    },
    openMap: () => {
      void navigate({ to: projectStoryMapPath(projectId) });
    },
    openMemory: () => {
      void navigate({ to: projectStoryMemoryPath(projectId) });
    },
    openWorldWiki: () => {
      void navigate({ to: projectStoryWorldWikiPath(projectId) });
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
    openScenes: () => {
      void navigate({ to: projectStoryScenesPath(projectId) });
    },
    openStoryline: (storylineId) => {
      void navigate({ to: projectStoryStorylineWikiPath(projectId, storylineId) });
    },
  };
}


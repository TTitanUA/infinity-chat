export const routePaths = {
  health: '/health',
  healthStartup: '/health/startup',
  home: '/',
  library: '/library',
  libraryGroups: '/library/groups',
  libraryTemplateCreate: '/library/create',
  newProject: '/projects/new',
  projects: '/projects',
  settings: '/settings',
  setup: '/setup',
} as const;

export function libraryTemplateEditPath(templateId: string): string {
  return `/library/${templateId}/edit`;
}

export function projectPath(projectId: string): string {
  return `/projects/${projectId}`;
}

export function projectStoryDraftPath(projectId: string): string {
  return `/projects/${projectId}/story/draft`;
}

export function projectStoryMapPath(projectId: string): string {
  return `/projects/${projectId}/story/map`;
}

export function projectStoryWorldWikiPath(projectId: string): string {
  return `/projects/${projectId}/story/world/wiki`;
}

export function projectStoryMemoryPath(projectId: string): string {
  return `/projects/${projectId}/story/memory`;
}

export function projectStoryParametersPath(projectId: string): string {
  return `/projects/${projectId}/story/parameters`;
}

export function projectStoryProfileFieldsPath(projectId: string, kindId: string): string {
  return `/projects/${projectId}/story/profile-fields/${kindId}`;
}

export function projectStoryProfileFieldCreatePath(projectId: string, kindId: string): string {
  return `/projects/${projectId}/story/profile-fields/${kindId}/create`;
}

export function projectStoryProfileFieldEditPath(
  projectId: string,
  kindId: string,
  fieldId: string,
): string {
  return `/projects/${projectId}/story/profile-fields/${kindId}/${fieldId}/edit`;
}

export function projectStoryCharacterWikiPath(projectId: string, characterId: string): string {
  return `/projects/${projectId}/story/characters/${characterId}/wiki`;
}

export function projectStoryGroupWikiPath(projectId: string, groupId: string): string {
  return `/projects/${projectId}/story/groups/${groupId}/wiki`;
}

export function projectStoryItemWikiPath(projectId: string, itemId: string): string {
  return `/projects/${projectId}/story/items/${itemId}/wiki`;
}

export function projectStoryLocationWikiPath(projectId: string, locationId: string): string {
  return `/projects/${projectId}/story/locations/${locationId}/wiki`;
}

export function projectStoryRelationPath(projectId: string, relationId: string): string {
  return `/projects/${projectId}/story/relations/${relationId}`;
}

export function projectStoryStorylineWikiPath(projectId: string, storylineId: string): string {
  return `/projects/${projectId}/story/storylines/${storylineId}/wiki`;
}

export function projectStoryCanonWikiPath(projectId: string, canonId: string): string {
  return `/projects/${projectId}/story/canon/${canonId}/wiki`;
}

export function projectStorySpeciesWikiPath(projectId: string, speciesId: string): string {
  return `/projects/${projectId}/story/species/${speciesId}/wiki`;
}

export function projectStoryMagicSystemWikiPath(projectId: string, magicSystemId: string): string {
  return `/projects/${projectId}/story/magic-systems/${magicSystemId}/wiki`;
}

// Список сцен проекта («Игра и последствия»): статический путь без sceneId — TanStack ранжирует
// его выше динамического /story/scenes/$sceneId, конфликта нет.
export function projectStoryScenesPath(projectId: string): string {
  return `/projects/${projectId}/story/scenes`;
}

export function projectStoryScenePath(projectId: string, sceneId: string): string {
  return `/projects/${projectId}/story/scenes/${sceneId}`;
}

export function projectSessionPath(projectId: string, sessionId: string): string {
  return `/projects/${projectId}/sessions/${sessionId}`;
}

export function projectSessionCompletionReviewPath(projectId: string, sessionId: string): string {
  return `/projects/${projectId}/sessions/${sessionId}/completion`;
}

export const routePaths = {
  health: '/health',
  healthStartup: '/health/startup',
  home: '/',
  library: '/library',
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

export function projectStoryCharacterPath(projectId: string, characterId: string): string {
  return `/projects/${projectId}/story/characters/${characterId}`;
}

export function projectStoryCharacterWikiPath(projectId: string, characterId: string): string {
  return `/projects/${projectId}/story/characters/${characterId}/wiki`;
}

export function projectStoryGroupPath(projectId: string, groupId: string): string {
  return `/projects/${projectId}/story/groups/${groupId}`;
}

export function projectStoryGroupWikiPath(projectId: string, groupId: string): string {
  return `/projects/${projectId}/story/groups/${groupId}/wiki`;
}

export function projectStoryLocationPath(projectId: string, locationId: string): string {
  return `/projects/${projectId}/story/locations/${locationId}`;
}

export function projectStoryLocationWikiPath(projectId: string, locationId: string): string {
  return `/projects/${projectId}/story/locations/${locationId}/wiki`;
}

export function projectStoryRelationPath(projectId: string, relationId: string): string {
  return `/projects/${projectId}/story/relations/${relationId}`;
}

export function projectStoryStorylinePath(projectId: string, storylineId: string): string {
  return `/projects/${projectId}/story/storylines/${storylineId}`;
}

export function projectStoryCanonPath(projectId: string, canonId: string): string {
  return `/projects/${projectId}/story/canon/${canonId}`;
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

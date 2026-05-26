export const routePaths = {
  health: '/health',
  healthStartup: '/health/startup',
  home: '/',
  newProject: '/projects/new',
  projects: '/projects',
  settings: '/settings',
  setup: '/setup',
} as const;

export function projectPath(projectId: string): string {
  return `/projects/${projectId}`;
}

export function projectStoryDraftPath(projectId: string): string {
  return `/projects/${projectId}/story/draft`;
}

export function projectSessionPath(projectId: string, sessionId: string): string {
  return `/projects/${projectId}/sessions/${sessionId}`;
}

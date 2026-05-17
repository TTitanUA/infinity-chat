export const routePaths = {
  health: '/health',
  home: '/',
  newProject: '/projects/new',
  projects: '/projects',
  settings: '/settings',
  setup: '/setup',
} as const;

export function projectPath(projectId: string): string {
  return `/projects/${projectId}`;
}

export function projectSessionPath(projectId: string, sessionId: string): string {
  return `/projects/${projectId}/sessions/${sessionId}`;
}

export const storyQueryKeys = {
  contextState: (projectId: string, sessionId: string) =>
    ['story-context-state', projectId, sessionId] as const,
  sessionMessagePages: (sessionId: string) => ['story-session-message-pages', sessionId] as const,
};

export const chatQueryKeys = {
  all: ['chat'] as const,
  sessionMessages: (sessionId: string) => ['chat', 'sessionMessages', sessionId] as const,
  sessionMessagePages: (sessionId: string) => ['chat', 'sessionMessagePages', sessionId] as const,
  messageSearch: (input: {
    readonly projectId: string;
    readonly query: string;
    readonly role: string | null;
    readonly scope: 'project' | 'session';
    readonly sessionId: string | null;
  }) =>
    [
      'chat',
      'messageSearch',
      input.projectId,
      input.sessionId,
      input.scope,
      input.role,
      input.query,
    ] as const,
};

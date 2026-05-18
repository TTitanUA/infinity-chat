export const chatQueryKeys = {
  all: ['chat'] as const,
  sessionMessages: (sessionId: string) => ['chat', 'sessionMessages', sessionId] as const,
};

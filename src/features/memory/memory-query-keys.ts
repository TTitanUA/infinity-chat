export const memoryQueryKeys = {
  projectMemory: (projectId: string, sessionId: string | null) =>
    ['memory', 'project', projectId, sessionId] as const,
  candidates: (projectId: string, sessionId: string | null) =>
    ['memory', 'candidates', projectId, sessionId] as const,
  events: (projectId: string, sessionId: string | null) =>
    ['memory', 'events', projectId, sessionId] as const,
  activeJobs: () => ['jobs', 'active'] as const,
};

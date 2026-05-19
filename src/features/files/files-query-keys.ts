export const filesQueryKeys = {
  activeJobs: () => ['jobs', 'active'] as const,
  projectFiles: (projectId: string) => ['files', 'project', projectId] as const,
};

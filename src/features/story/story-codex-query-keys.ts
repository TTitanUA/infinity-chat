export const storyCodexQueryKeys = {
  agents: (projectId: string) => ['story-codex', projectId, 'agents'] as const,
  characters: (projectId: string) => ['story-codex', projectId, 'characters'] as const,
  entityKinds: () => ['story-codex', 'entity-kinds'] as const,
  events: (projectId: string) => ['story-codex', projectId, 'events'] as const,
  relations: (projectId: string) => ['story-codex', projectId, 'relations'] as const,
};

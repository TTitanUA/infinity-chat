import type { IpcRequest, IpcResponse } from '@shared/ipc';

type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
type UpdateCharacterAgent = (
  input: IpcRequest<'storyCharacterAgents:update'>,
) => Promise<IpcResponse<'storyCharacterAgents:update'>>;

export async function enableMissingSelectedCharacterAgents(input: {
  readonly agents: readonly CharacterAgent[];
  readonly projectId: string;
  readonly selectedEntityIds: readonly string[];
  readonly updateAgent: UpdateCharacterAgent;
}): Promise<void> {
  const selectedEntityIds = new Set(input.selectedEntityIds);
  const agentsToEnable = input.agents.filter(
    (agent) => selectedEntityIds.has(agent.entityId) && !agent.enabled && agent.id === null,
  );

  await Promise.all(
    agentsToEnable.map((agent) =>
      input.updateAgent({
        projectId: input.projectId,
        entityId: agent.entityId,
        config: {
          boundaries: agent.boundaries,
          displayName: agent.displayName || agent.characterName,
          enabled: true,
          goals: agent.goals,
          privateNotes: '',
          publicPersona: agent.publicPersona || agent.characterSummary,
        },
      }),
    ),
  );
}

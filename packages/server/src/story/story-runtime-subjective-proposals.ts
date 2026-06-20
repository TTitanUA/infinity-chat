import type { Repositories } from '@main/db/repositories';
import type {
  MessageRow,
  StorySubjectiveProposalRow,
  StorySubjectiveStateRow,
} from '@main/db/schema';
import { storySubjectiveValueSchema, type StorySubjectiveValue } from '@shared/story-subjective';
import { loadStorySceneContext } from './story-runtime-setup';

export type StorySubjectiveProposalDto = {
  readonly id: string;
  readonly projectId: string;
  readonly sessionId: string;
  readonly holderEntityId: string;
  readonly targetEntityId: string | null;
  readonly kind: StorySubjectiveProposalRow['kind'];
  readonly stateKey: string;
  readonly proposedValue: StorySubjectiveValue;
  readonly sourceMessageId: string | null;
  readonly turnRunId: string | null;
  readonly userMessageId: string | null;
  readonly assistantMessageId: string | null;
  readonly source: StorySubjectiveProposalRow['source'];
  readonly rationale: string;
  readonly status: StorySubjectiveProposalRow['status'];
  readonly createdAt: string;
  readonly resolvedAt: string | null;
};

export type StorySubjectiveProposalWithApplyHintDto = StorySubjectiveProposalDto & {
  readonly applyHint: {
    readonly effect: 'create' | 'overwrite';
  };
};

export type StorySubjectiveStateDto = {
  readonly id: string;
  readonly projectId: string;
  readonly sessionId: string;
  readonly holderEntityId: string;
  readonly targetEntityId: string | null;
  readonly kind: StorySubjectiveStateRow['kind'];
  readonly stateKey: string;
  readonly value: StorySubjectiveValue;
  readonly sourceMessageId: string | null;
  readonly source: StorySubjectiveStateRow['source'];
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type StorySubjectiveProposalMutationResult = {
  readonly assistantMessage: MessageRow | null;
  readonly proposal: StorySubjectiveProposalDto;
  readonly state: StorySubjectiveStateDto | null;
};

export type StorySubjectiveProposalOperationInput = {
  readonly projectId: string;
  readonly proposalId: string;
  readonly repositories: Repositories;
  readonly sessionId: string;
};

export type ListPendingStorySubjectiveProposalsInput = {
  readonly projectId: string;
  readonly repositories: Repositories;
  readonly sessionId: string;
};

export async function applyStorySubjectiveProposal(
  input: StorySubjectiveProposalOperationInput,
): Promise<StorySubjectiveProposalMutationResult & { readonly state: StorySubjectiveStateDto }> {
  const { project, session } = await loadStorySceneContext(input.repositories, {
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const proposal = await input.repositories.storySubjective.applyProposalAndUpdateAssistantMetadata(
    {
      projectId: project.id,
      sessionId: session.id,
      proposalId: input.proposalId,
    },
  );
  const state = await loadAppliedSubjectiveState(input.repositories, proposal);
  const assistantMessage = await loadSubjectiveProposalAssistantMessage(
    input.repositories,
    proposal,
  );

  return {
    assistantMessage,
    proposal: mapStorySubjectiveProposal(proposal),
    state: mapStorySubjectiveState(state),
  };
}

export async function approveStorySubjectiveProposal(
  input: StorySubjectiveProposalOperationInput,
): Promise<StorySubjectiveProposalMutationResult> {
  return resolveStorySubjectiveProposal(input, 'approved');
}

export async function rejectStorySubjectiveProposal(
  input: StorySubjectiveProposalOperationInput,
): Promise<StorySubjectiveProposalMutationResult> {
  return resolveStorySubjectiveProposal(input, 'rejected');
}

export async function listPendingStorySubjectiveProposals(
  input: ListPendingStorySubjectiveProposalsInput,
): Promise<StorySubjectiveProposalWithApplyHintDto[]> {
  const { project, session } = await loadStorySceneContext(input.repositories, {
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const proposals = await input.repositories.storySubjective.listPendingProposals({
    projectId: project.id,
    sessionId: session.id,
  });

  if (proposals.length === 0) {
    return [];
  }

  const currentStates = await input.repositories.storySubjective.listStatesForHolders({
    projectId: project.id,
    sessionId: session.id,
    holderEntityIds: [...new Set(proposals.map((proposal) => proposal.holder_entity_id))],
  });

  return proposals.map((proposal) =>
    mapStorySubjectiveProposalWithApplyHint(
      proposal,
      currentStates.some((state) => isSubjectiveStateForProposal(state, proposal))
        ? 'overwrite'
        : 'create',
    ),
  );
}

async function resolveStorySubjectiveProposal(
  input: StorySubjectiveProposalOperationInput,
  status: 'approved' | 'rejected',
): Promise<StorySubjectiveProposalMutationResult> {
  const { project, session } = await loadStorySceneContext(input.repositories, {
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const proposal =
    await input.repositories.storySubjective.resolveProposalAndUpdateAssistantMetadata({
      projectId: project.id,
      sessionId: session.id,
      proposalId: input.proposalId,
      status,
    });
  const assistantMessage = await loadSubjectiveProposalAssistantMessage(
    input.repositories,
    proposal,
  );

  return {
    assistantMessage,
    proposal: mapStorySubjectiveProposal(proposal),
    state: null,
  };
}

async function loadSubjectiveProposalAssistantMessage(
  repositories: Repositories,
  proposal: StorySubjectiveProposalRow,
): Promise<MessageRow | null> {
  if (proposal.assistant_message_id === null) {
    return null;
  }

  const assistantMessage = await repositories.messages.getMessage(proposal.assistant_message_id);

  if (
    assistantMessage === null ||
    assistantMessage.project_id !== proposal.project_id ||
    assistantMessage.session_id !== proposal.session_id ||
    assistantMessage.role !== 'assistant'
  ) {
    throw new RangeError('Сообщение ассистента для subjective proposal недоступно.');
  }

  return assistantMessage;
}

async function loadAppliedSubjectiveState(
  repositories: Repositories,
  proposal: StorySubjectiveProposalRow,
): Promise<StorySubjectiveStateRow> {
  const states = await repositories.storySubjective.listStatesForHolders({
    projectId: proposal.project_id,
    sessionId: proposal.session_id,
    holderEntityIds: [proposal.holder_entity_id],
  });
  const state = states.find((candidate) => isSubjectiveStateForProposal(candidate, proposal));

  if (state === undefined) {
    throw new RangeError('Applied subjective state is unavailable.');
  }

  return state;
}

function isSubjectiveStateForProposal(
  state: StorySubjectiveStateRow,
  proposal: StorySubjectiveProposalRow,
): boolean {
  // No session_id comparison: durable (project-scope) states can originate in another session.
  // listStatesForHolders already returns the correctly-scoped set, so identity suffices.
  return (
    state.project_id === proposal.project_id &&
    state.holder_entity_id === proposal.holder_entity_id &&
    state.target_entity_id === proposal.target_entity_id &&
    state.kind === proposal.kind &&
    state.state_key === proposal.state_key
  );
}

function mapStorySubjectiveProposal(row: StorySubjectiveProposalRow): StorySubjectiveProposalDto {
  return {
    id: row.id,
    projectId: row.project_id,
    sessionId: row.session_id,
    holderEntityId: row.holder_entity_id,
    targetEntityId: row.target_entity_id,
    kind: row.kind,
    stateKey: row.state_key,
    proposedValue: storySubjectiveValueSchema.parse(row.proposed_value_json),
    sourceMessageId: row.source_message_id,
    turnRunId: row.turn_run_id,
    userMessageId: row.user_message_id,
    assistantMessageId: row.assistant_message_id,
    source: row.source,
    rationale: row.rationale,
    status: row.status,
    createdAt: mapStoryRuntimeTimestamp(row.created_at),
    resolvedAt: mapNullableStoryRuntimeTimestamp(row.resolved_at),
  };
}

function mapStorySubjectiveProposalWithApplyHint(
  row: StorySubjectiveProposalRow,
  effect: StorySubjectiveProposalWithApplyHintDto['applyHint']['effect'],
): StorySubjectiveProposalWithApplyHintDto {
  return {
    ...mapStorySubjectiveProposal(row),
    applyHint: { effect },
  };
}

function mapStorySubjectiveState(row: StorySubjectiveStateRow): StorySubjectiveStateDto {
  return {
    id: row.id,
    projectId: row.project_id,
    sessionId: row.session_id,
    holderEntityId: row.holder_entity_id,
    targetEntityId: row.target_entity_id,
    kind: row.kind,
    stateKey: row.state_key,
    value: storySubjectiveValueSchema.parse(row.value_json),
    sourceMessageId: row.source_message_id,
    source: row.source,
    createdAt: mapStoryRuntimeTimestamp(row.created_at),
    updatedAt: mapStoryRuntimeTimestamp(row.updated_at),
  };
}

function mapStoryRuntimeTimestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function mapNullableStoryRuntimeTimestamp(value: Date | string | null): string | null {
  return value === null ? null : mapStoryRuntimeTimestamp(value);
}

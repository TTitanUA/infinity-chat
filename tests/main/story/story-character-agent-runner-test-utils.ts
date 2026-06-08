import { vi } from 'vitest';
import type {
  MessageRow,
  ProjectRow,
  SessionRow,
  StoryCharacterAgentRow,
  StoryCharacterAgentRunRow,
  StorySubjectiveStateRow,
} from '@main/db/schema';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { StoryRuntimeEntityRef } from '@main/story/story-runtime-context';
import type { StoryMechanicsState } from '@shared/story-state';
import type { StoryScenePreparation } from '@shared/story-settings';
import type { StorySubjectiveKind, StorySubjectiveValue } from '@shared/story-subjective';

export const project = {
  id: 'project-1',
} as ProjectRow;

export const session = {
  id: 'session-1',
} as SessionRow;

export const userMessage = {
  id: 'message-user-1',
  role: 'user',
  content: 'Hero taps the locked bag.',
} as MessageRow;

export const recentMessages = [
  {
    id: 'message-old-1',
    role: 'assistant',
    content: 'Max keeps the bag close.',
  } as MessageRow,
];

export const sceneSetup: StoryScenePreparation = {
  confirmed: true,
  confirmedAt: '2026-06-05T10:00:00.000Z',
  location: 'Old clubhouse',
  participants: ['actor-player', 'actor-max'],
  actors: [],
  npcAgents: [{ entityId: 'actor-max', enabled: true, agentMode: 'manual' }],
  openingSituation: 'A locked bag sits between Hero and Max.',
  possibleDevelopments: [],
  playerRoleMode: 'character',
  playerRoleEntityId: 'actor-player',
  playerRoleLabel: 'Hero',
  playerRoleInstructions: '',
  softLengthTarget: { unit: 'turns', value: 3, note: '' },
  references: {
    fileIds: [],
    memoryItemIds: [],
    storyEntityIds: [],
    storyEventIds: [],
  },
};

export const state: StoryMechanicsState = {
  version: 1,
  stats: [],
  flags: {},
  scene: {
    location: 'Old clubhouse',
    participants: ['actor-player', 'actor-max'],
    timeBlock: null,
    toneTags: ['tense'],
    objective: 'Discover what is in the bag.',
  },
};

export const storyEntityRefs: StoryRuntimeEntityRef[] = [
  { id: 'actor-player', kindId: 'character', label: 'Hero', refSlug: 'CH_HERO_1' },
  { id: 'actor-max', kindId: 'character', label: 'Max', refSlug: 'CH_MAX_1' },
];

export const actorSceneSetup: StoryScenePreparation = {
  ...sceneSetup,
  participants: ['actor-player', 'actor-ari', 'actor-bea'],
  actors: [
    {
      entityId: 'actor-ari',
      controller: 'ai-personal',
      roleLabel: 'Ari',
      instructions: '',
    },
    {
      entityId: 'actor-player',
      controller: 'player',
      roleLabel: 'Hero',
      instructions: '',
    },
    {
      entityId: 'actor-bea',
      controller: 'ai-personal',
      roleLabel: 'Bea',
      instructions: '',
    },
  ],
  npcAgents: [],
};

export const actorStoryEntityRefs: StoryRuntimeEntityRef[] = [
  { id: 'actor-player', kindId: 'character', label: 'Hero', refSlug: 'CH_HERO_1' },
  { id: 'actor-ari', kindId: 'character', label: 'Ari', refSlug: 'CH_ARI_1' },
  { id: 'actor-bea', kindId: 'character', label: 'Bea', refSlug: 'CH_BEA_1' },
  { id: 'actor-dina', kindId: 'character', label: 'Dina', refSlug: 'CH_DINA_1' },
];

export const agent = {
  id: 'agent-1',
  project_id: 'project-1',
  entity_id: 'actor-max',
  enabled: true,
  display_name: 'Max',
  public_persona: 'Looks relaxed under pressure.',
  private_notes: 'The bag contains the spare key.',
  goals_json: ['keep the spare key hidden'],
  boundaries_json: ['do not reveal private notes'],
  settings_json: {},
  created_at: '2026-06-05T10:00:00.000Z',
  updated_at: '2026-06-05T10:00:00.000Z',
} as StoryCharacterAgentRow;

export const ariAgent = makeAgent({
  id: 'agent-ari',
  entityId: 'actor-ari',
  displayName: 'Ari',
  privateNotes: 'Ari private salt phrase.',
});

export const beaAgent = makeAgent({
  id: 'agent-bea',
  entityId: 'actor-bea',
  displayName: 'Bea',
  privateNotes: 'Bea private sugar phrase.',
});

export function makeAgent(input: {
  readonly id: string;
  readonly entityId: string;
  readonly displayName: string;
  readonly privateNotes: string;
}): StoryCharacterAgentRow {
  return {
    id: input.id,
    project_id: 'project-1',
    entity_id: input.entityId,
    enabled: true,
    display_name: input.displayName,
    public_persona: `${input.displayName} watches carefully.`,
    private_notes: input.privateNotes,
    goals_json: [`keep ${input.displayName} consistent`],
    boundaries_json: ['do not reveal private notes'],
    settings_json: {},
    created_at: '2026-06-05T10:00:00.000Z',
    updated_at: '2026-06-05T10:00:00.000Z',
  } as StoryCharacterAgentRow;
}

export function createAdapter(capturedMessages: ProviderChatMessage[][] = []): ProviderAdapter {
  return {
    kind: 'mock',
    listModels: async () => [],
    completeChat: vi.fn(async (input) => {
      capturedMessages.push([...input.messages]);

      return {
        content: JSON.stringify({
          intent: 'Character keeps pressure low.',
          publicIntent: 'Character tries to keep the scene steady.',
          speech: null,
          action: 'watches the others',
          visibleEmotion: 'focused',
          publicConstraints: [],
        }),
        finishReason: 'stop',
      };
    }),
    streamChat() {
      throw new Error('Hidden character agent passes should not use streamChat.');
    },
  };
}

export function getSystemPrompt(messages: readonly ProviderChatMessage[] | undefined): string {
  return messages?.find((message) => message.role === 'system')?.content ?? '';
}

export function getUserPrompt(messages: readonly ProviderChatMessage[] | undefined): string {
  return messages?.find((message) => message.role === 'user')?.content ?? '';
}

export function createRunMock() {
  return vi.fn(async (input) => {
    return {
      id: `run-${input.entityId}`,
      turn_run_id: input.turnRunId,
      project_id: input.projectId,
      session_id: input.sessionId,
      agent_id: input.agentId,
      entity_id: input.entityId,
      user_message_id: input.userMessageId,
      narrator_assistant_message_id: input.narratorAssistantMessageId,
      status: input.status,
      sanitized_intent_json: input.sanitizedIntent,
      trace_json: input.trace,
      error_json: input.error,
      created_at: '2026-06-05T10:01:00.000Z',
    } as StoryCharacterAgentRunRow;
  });
}

export function subjectiveStateRow(input: {
  readonly holderEntityId: string;
  readonly targetEntityId: string | null;
  readonly kind: StorySubjectiveKind;
  readonly stateKey: string;
  readonly summary: string;
}): StorySubjectiveStateRow {
  const value: StorySubjectiveValue = {
    summary: input.summary,
    evidence: ['prior scene'],
    confidence: 0.8,
    polarity: 0.3,
    band: 1,
    details: {},
  };

  return {
    id: `${input.holderEntityId}-${input.kind}-${input.stateKey}`,
    project_id: 'project-1',
    session_id: 'session-1',
    holder_entity_id: input.holderEntityId,
    target_entity_id: input.targetEntityId,
    target_entity_identity: input.targetEntityId ?? '',
    kind: input.kind,
    state_key: input.stateKey,
    value_json: value,
    confidence: value.confidence,
    evidence_json: value.evidence,
    source_message_id: 'message-1',
    source: 'manual',
    created_at: '2026-06-05T10:00:00.000Z',
    updated_at: '2026-06-05T10:01:00.000Z',
  };
}

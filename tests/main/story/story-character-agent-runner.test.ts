// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { runStoryCharacterAgents } from '@main/story/story-character-agent-runner';
import type { Repositories } from '@main/db/repositories';
import type {
  MessageRow,
  ProjectRow,
  SessionRow,
  StoryCharacterAgentRow,
  StoryCharacterAgentRunRow,
} from '@main/db/schema';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { StoryRuntimeEntityRef } from '@main/story/story-runtime-context';
import type { StoryMechanicsState } from '@shared/story-state';
import type { StoryScenePreparation } from '@shared/story-settings';

const project = {
  id: 'project-1',
} as ProjectRow;
const session = {
  id: 'session-1',
} as SessionRow;
const userMessage = {
  id: 'message-user-1',
  role: 'user',
  content: 'Hero taps the locked bag.',
} as MessageRow;
const recentMessages = [
  {
    id: 'message-old-1',
    role: 'assistant',
    content: 'Max keeps the bag close.',
  } as MessageRow,
];
const sceneSetup: StoryScenePreparation = {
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
const state: StoryMechanicsState = {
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
const storyEntityRefs: StoryRuntimeEntityRef[] = [
  { id: 'actor-player', kindId: 'character', label: 'Hero', refSlug: 'CH_HERO_1' },
  { id: 'actor-max', kindId: 'character', label: 'Max', refSlug: 'CH_MAX_1' },
];
const agent = {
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

describe('runStoryCharacterAgents', () => {
  it('uses non-streaming completions for hidden personal NPC agent passes', async () => {
    const createRun = vi.fn(async (input) => {
      return {
        id: 'run-1',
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
    const repositories = {
      storyCharacterAgents: {
        listEnabledByEntityIds: vi.fn(async () => [agent]),
        createRun,
      },
    } as unknown as Repositories;
    const capturedMessages: ProviderChatMessage[][] = [];
    const completeChat = vi.fn(async (input) => {
      capturedMessages.push([...input.messages]);

      return {
        content: JSON.stringify({
          intent: 'Max keeps his relaxed mask and blocks attention from the bag.',
          publicIntent: 'Max tries to look calm and prepared.',
          speech: 'Just being prepared.',
          action: 'keeps one hand on the bag',
          visibleEmotion: 'controlled calm',
          publicConstraints: ['do not reveal the secret'],
        }),
        finishReason: 'stop',
      };
    });
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      streamChat() {
        throw new Error('Hidden character agent passes should not use streamChat.');
      },
    };

    const result = await runStoryCharacterAgents({
      repositories,
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      userMessage,
      narratorAssistantMessageId: 'message-assistant-1',
      turnRunId: 'turn-run-1',
      recentMessages,
      sceneSetup,
      state,
      storyEntityRefs,
    });

    expect(result.intents).toHaveLength(1);
    expect(result.intents[0]).toMatchObject({
      entityId: 'actor-max',
      displayName: 'Max',
      status: 'ok',
      publicIntent: 'Max tries to look calm and prepared.',
      speech: 'Just being prepared.',
    });
    expect(result.intents[0]?.intent).not.toContain('spare key');
    expect(result.debugRuns[0]).toMatchObject({ runId: 'run-1', refSlug: 'CH_MAX_1' });
    expect(completeChat).toHaveBeenCalledTimes(1);
    expect(createRun).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'ok',
        trace: { redacted: true, responseLength: expect.any(Number) },
      }),
    );
    expect(JSON.stringify(capturedMessages[0])).toContain('story character agent intent request');
    expect(JSON.stringify(capturedMessages[0])).toContain('CH_MAX_1');
  });
});

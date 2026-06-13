// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import {
  buildStoryAgenticWriterInstruction,
  runStoryAgenticComposer,
  runStoryAgenticPlanner,
  type StoryAgenticActor,
  type StoryAgenticInputSplit,
} from '@main/story/story-agentic-runtime';
import type { ProjectRow, SessionRow } from '@main/db/schema';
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
const sceneSetup: StoryScenePreparation = {
  confirmed: true,
  confirmedAt: '2026-06-05T10:00:00.000Z',
  location: 'Old clubhouse',
  participants: ['actor-player', 'actor-max'],
  actors: [
    {
      entityId: 'actor-player',
      controller: 'player',
      roleLabel: 'Hero',
      instructions: 'Player controls Hero.',
    },
    {
      entityId: 'actor-max',
      controller: 'ai-personal',
      roleLabel: 'Max',
      instructions: '',
    },
  ],
  npcAgents: [],
  openingSituation: 'A strange sign lies on the table.',
  possibleDevelopments: ['Max hides how much he knows.'],
  playerRoleMode: 'character',
  playerRoleEntityId: 'actor-player',
  playerRoleLabel: 'Hero',
  playerRoleInstructions: 'Player controls Hero.',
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
    objective: 'Understand the sign.',
  },
};
const storyEntityRefs: StoryRuntimeEntityRef[] = [
  { id: 'actor-player', kindId: 'character', label: 'Hero', refSlug: 'CH_HERO_1' },
  { id: 'actor-max', kindId: 'character', label: 'Max', refSlug: 'CH_MAX_1' },
];
const inputSplit: StoryAgenticInputSplit = {
  rawInput: 'Hero taps the sign. (Я: Hero trusts Max but hides it.) (OOC: Keep secrets diegetic.)',
  playerAction: 'Hero taps the sign.',
  playerSelfReport: 'Hero trusts Max but hides it.',
  oocDirective: 'Keep secrets diegetic.',
};
const actors: StoryAgenticActor[] = [
  { entityId: 'actor-player', controller: 'player', roleLabel: 'Hero', instructions: '' },
  { entityId: 'actor-max', controller: 'ai-personal', roleLabel: 'Max', instructions: '' },
];

describe('story agentic runtime', () => {
  it('uses non-streaming completions for planner and composer passes', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const completeChat = vi.fn(async (input) => {
      capturedMessages.push([...input.messages]);
      const text = JSON.stringify(input.messages);

      if (text.includes('story agentic planner request')) {
        return {
          content: JSON.stringify({
            beat: 'Max keeps his mask calm.',
            focusActors: ['CH_MAX_1'],
            constraints: ['do not expose secrets'],
            tone: 'tense',
            orderHints: ['player then max'],
            rationale: null,
          }),
          finishReason: 'stop',
        };
      }

      return {
        content: JSON.stringify({
          eventSummary: 'Hero presses Max with a quiet challenge.',
          orderedEvents: ['Hero taps the sign', 'Max answers too calmly'],
          characterBeats: [
            {
              actor: 'Max',
              outcome: 'keeps his calm image',
              line: 'Just being prepared.',
              visibleEmotion: 'controlled calm',
            },
          ],
          writerInstructions: ['Render only visible behavior.'],
          unresolvedConflicts: ['What Max knows'],
        }),
        finishReason: 'stop',
      };
    });
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat,
      streamChat() {
        throw new Error('Hidden agentic planner/composer passes should not use streamChat.');
      },
    };

    const planner = await runStoryAgenticPlanner({
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      sceneSetup,
      state,
      storyEntityRefs,
      inputSplit,
      actors,
      storyProfileContext:
        'Story profile context:\n- Max (CH_MAX_1) [character]: attractiveness_level=7',
    });
    const composer = await runStoryAgenticComposer({
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      sceneSetup,
      storyEntityRefs,
      inputSplit,
      actors,
      planner,
      characterAgentIntents: [],
      storyProfileContext:
        'Story profile context:\n- Max (CH_MAX_1) [character]: attractiveness_level=7',
    });

    expect(planner).toMatchObject({ beat: 'Max keeps his mask calm.' });
    expect(composer).toMatchObject({ eventSummary: 'Hero presses Max with a quiet challenge.' });
    expect(completeChat).toHaveBeenCalledTimes(2);
    const plannerContent = (capturedMessages[0] ?? []).map((message) => message.content).join('\n');
    const composerContent = (capturedMessages[1] ?? [])
      .map((message) => message.content)
      .join('\n');
    const writerInstruction = buildStoryAgenticWriterInstruction({
      input: inputSplit,
      actors,
      planner,
      composer,
      storyProfileContext:
        'Story profile context:\n- Max (CH_MAX_1) [character]: attractiveness_level=7',
    });

    expect(plannerContent).toContain('story agentic planner request');
    expect(composerContent).toContain('story agentic composer request');
    expect(plannerContent).toContain('playerSelfReport: Hero trusts Max but hides it.');
    expect(composerContent).toContain('playerSelfReport: Hero trusts Max but hides it.');
    expect(writerInstruction).toContain('playerSelfReport: Hero trusts Max but hides it.');
    expect(plannerContent).toContain('private player-character self-report');
    expect(composerContent).toContain('private player-character self-report');
    expect(writerInstruction).toContain('private player-character self-report');
    expect(plannerContent).toContain('playerAction: Hero taps the sign.');
    expect(composerContent).toContain('playerAction: Hero taps the sign.');
    expect(writerInstruction).toContain('playerAction: Hero taps the sign.');
    expect(plannerContent).toContain('Story profile context:');
    expect(composerContent).toContain('Story profile context:');
    expect(writerInstruction).toContain('Story profile context:');
    expect(plannerContent).toContain('attractiveness_level=7');
    expect(composerContent).toContain('attractiveness_level=7');
    expect(writerInstruction).toContain('attractiveness_level=7');
    expect(plannerContent).not.toContain('(Я:');
    expect(composerContent).not.toContain('(Я:');
    expect(writerInstruction).not.toContain('(Я:');
  });

  it('uses player self-report before OOC when hidden pass JSON parsing falls back', async () => {
    const selfReportOnlyInput: StoryAgenticInputSplit = {
      rawInput: '(Я: Hero realizes she trusts Max.) (OOC: Keep the room quiet.)',
      playerAction: '',
      playerSelfReport: 'Hero realizes she trusts Max.',
      oocDirective: 'Keep the room quiet.',
    };
    const adapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      completeChat: vi.fn(async () => ({
        content: JSON.stringify({ beat: 123 }),
        finishReason: 'stop',
      })),
      streamChat() {
        throw new Error('Hidden agentic planner/composer passes should not use streamChat.');
      },
    };

    const planner = await runStoryAgenticPlanner({
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      sceneSetup,
      state,
      storyEntityRefs,
      inputSplit: selfReportOnlyInput,
      actors,
    });
    const composer = await runStoryAgenticComposer({
      adapter,
      providerId: 'provider-1',
      model: 'model-1',
      settings: {},
      project,
      session,
      sceneSetup,
      storyEntityRefs,
      inputSplit: selfReportOnlyInput,
      actors,
      planner,
      characterAgentIntents: [],
    });

    expect(planner.beat).toBe('Hero realizes she trusts Max.');
    expect(composer.eventSummary).toBe('Hero realizes she trusts Max.');
    expect(composer.orderedEvents).toEqual(['Hero realizes she trusts Max.']);
  });
});

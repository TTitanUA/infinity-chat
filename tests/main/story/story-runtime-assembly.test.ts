// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { TokenizerRuntime } from '@main/chat/tokenizer-runtime';
import type { MessageRow, ProjectRow, SessionRow } from '@main/db/schema';
import type { ProviderChatMessage } from '@main/providers/types';
import { assembleStoryRuntimeContextWithReport } from '@main/story/story-runtime-assembly';
import type { StoryRuntimeEntityRef } from '@main/story/story-runtime-context';
import type { StoryMechanicsState } from '@shared/story-state';
import type {
  StoryProjectSettings,
  StoryScenePreparation,
  StorySceneSessionSettings,
} from '@shared/story-settings';

describe('story runtime context assembly', () => {
  it('keeps narrator prompt canon recent turns and transient instruction in priority order', async () => {
    const tokenizerRuntime = createTokenizerRuntime();

    const result = await assembleStoryRuntimeContextWithReport({
      project: projectRow(),
      session: sessionRow(),
      recentMessages: [
        messageRow({ role: 'assistant', content: 'OLD_ASSISTANT_BEAT', orderIndex: 1 }),
        messageRow({ role: 'user', content: 'CURRENT_PLAYER_ACTION', orderIndex: 2 }),
      ],
      selectedModelContextWindow: 4096,
      tokenizerRuntime,
      state: mechanicsState(),
      storyEntityRefs: [entityRef()],
      storyCanonContextMessage: { role: 'system', content: 'Story canon context:\nCANON_MARKER' },
      transientInstructionMessage: { role: 'user', content: 'REGEN_INSTRUCTION_MARKER' },
    });

    expect(result.messages.map(messageMarker)).toEqual([
      'system',
      'canon',
      'old-assistant',
      'current-player',
      'transient',
    ]);
    expect(result.report.segments.map((segment) => segment.id)).toEqual([
      'systemPrompt',
      'storyCanon',
      'recentMessages',
      'transientInstruction',
    ]);
  });
});

function messageMarker(message: ProviderChatMessage): string {
  if (message.role === 'system' && message.content.includes('Ты русский нарратор')) {
    return 'system';
  }

  if (message.content.includes('CANON_MARKER')) {
    return 'canon';
  }

  if (message.content.includes('OLD_ASSISTANT_BEAT')) {
    return 'old-assistant';
  }

  if (message.content.includes('CURRENT_PLAYER_ACTION')) {
    return 'current-player';
  }

  if (message.content.includes('REGEN_INSTRUCTION_MARKER')) {
    return 'transient';
  }

  return 'unknown';
}

function projectRow(): ProjectRow {
  return {
    id: 'project-1',
    type: 'interactive-story',
    title: 'Story Project',
    language: 'ru',
    nsfw: false,
    tags_json: [],
    status: 'active',
    provider_id: 'provider-1',
    chat_model_id: 'model-1',
    embedding_model_id: null,
    reranker_model_id: null,
    settings_json: { story: storyProjectSettings() },
    created_at: '2026-06-10T10:00:00.000Z',
    updated_at: '2026-06-10T10:00:00.000Z',
    last_opened_at: null,
  } as ProjectRow;
}

function sessionRow(): SessionRow {
  return {
    id: 'session-1',
    project_id: 'project-1',
    title: 'Scene Session',
    status: 'active',
    settings_json: { story: storySceneSettings() },
    created_at: '2026-06-10T10:00:00.000Z',
    updated_at: '2026-06-10T10:00:00.000Z',
    last_message_at: '2026-06-10T10:01:00.000Z',
  } as SessionRow;
}

function messageRow(input: {
  readonly role: Extract<MessageRow['role'], 'assistant' | 'user'>;
  readonly content: string;
  readonly orderIndex: number;
}): MessageRow {
  return {
    id: `message-${input.orderIndex}`,
    project_id: 'project-1',
    session_id: 'session-1',
    order_index: input.orderIndex,
    role: input.role,
    status: 'complete',
    content: input.content,
    metadata_json: {},
    token_count: null,
    created_at: `2026-06-10T10:00:0${input.orderIndex}.000Z`,
    updated_at: `2026-06-10T10:00:0${input.orderIndex}.000Z`,
  } as MessageRow;
}

function storyProjectSettings(): StoryProjectSettings {
  return {
    genre: 'slice-of-life',
    premise: 'PROJECT_PREMISE',
    tone: 'PROJECT_TONE',
    playerRole: 'LEGACY_PLAYER_ROLE',
    narration: 'second-person',
    responseMode: 'hybrid',
    choicesPerTurn: 3,
    showChoicesByDefault: true,
    mechanics: {
      profile: 'light',
      templateId: 'slice-of-life',
      stats: [
        {
          id: 'curiosity',
          label: 'Curiosity',
          min: 0,
          max: 5,
          value: 2,
        },
      ],
    },
    characterAgentsEnabled: false,
    memoryEnabled: true,
    filesEnabled: true,
  };
}

function storySceneSettings(): StorySceneSessionSettings {
  return {
    sessionKind: 'scene',
    phase: 'playing',
    preparationRequired: false,
    sceneSetup: sceneSetup(),
  };
}

function sceneSetup(): StoryScenePreparation {
  return {
    confirmed: true,
    confirmedAt: '2026-06-10T10:00:00.000Z',
    location: 'SCENE_LOCATION',
    participants: ['hero-1'],
    actors: [
      {
        entityId: 'hero-1',
        controller: 'player',
        roleLabel: 'SCENE_ROLE_LABEL',
        instructions: 'SCENE_ROLE_INSTRUCTIONS',
      },
    ],
    npcAgents: [],
    openingSituation: 'SCENE_OPENING',
    possibleDevelopments: ['SCENE_DEVELOPMENT'],
    playerRoleMode: 'character',
    playerRoleEntityId: 'hero-1',
    playerRoleLabel: 'SCENE_ROLE_LABEL',
    playerRoleInstructions: 'SCENE_ROLE_INSTRUCTIONS',
    softLengthTarget: { unit: 'turns', value: 2, note: 'SOFT_LENGTH_NOTE' },
    references: {
      fileIds: [],
      memoryItemIds: [],
      storyEntityIds: ['hero-1'],
      storyEventIds: [],
    },
  };
}

function mechanicsState(): StoryMechanicsState {
  return {
    version: 1,
    stats: [
      {
        id: 'curiosity',
        label: 'Curiosity',
        min: 0,
        max: 5,
        value: 3,
      },
    ],
    flags: {},
    scene: {
      location: 'SCENE_LOCATION',
      participants: ['hero-1'],
      timeBlock: 'evening',
      toneTags: ['quiet'],
      objective: 'Keep the scene grounded.',
    },
  };
}

function entityRef(): StoryRuntimeEntityRef {
  return {
    id: 'hero-1',
    kindId: 'character',
    label: 'Hero',
    refSlug: 'CH_HERO_1',
  };
}

function createTokenizerRuntime(): TokenizerRuntime {
  const profile = { kind: 'estimated' } as const;
  const tokenizer = { id: 'test-tokenizer', family: 'test', version: 1 };

  return {
    countText: vi.fn(async (input) => ({
      tokens: Math.ceil(input.text.length / 4),
      source: 'estimatedFallback',
      profile,
      tokenizer,
    })),
    countMessages: vi.fn(async (input) => ({
      tokens: input.messages.reduce(
        (sum, message) => sum + Math.ceil(message.content.length / 4),
        0,
      ),
      source: 'estimatedFallback',
      profile,
      tokenizer,
    })),
  };
}

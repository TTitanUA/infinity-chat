import { describe, expect, it } from 'vitest';
import {
  SCENE_ASSISTANT_KIND,
  buildSceneAssistantSessionCreateInput,
  clamp,
  getLatestCompleteAssistantMessage,
  getMessageRoleLabel,
  isSceneAssistantSession,
  replaceRegeneratedAssistantMessage,
  type SceneAssistantMessage,
  type SceneAssistantSession,
  type StoryProject,
} from '@features/story/story-scene-assistant-drawer-model';
import type { StorySceneAssistantProfile } from '@features/story/story-scene-assistant-prompt';

const timestamp = '2026-05-29T10:00:00.000Z';

describe('story scene assistant drawer model', () => {
  it('builds scene assistant session create input with scene marker and prompt', () => {
    const input = buildSceneAssistantSessionCreateInput({
      profile: sceneProfile({ title: ' Встреча на кухне ' }),
      project: storyProject({ id: 'project-1', title: 'Тихий город' }),
      sceneId: 'scene-kitchen',
    });

    expect(input).toMatchObject({
      projectId: 'project-1',
      title: 'AI сцены:  Встреча на кухне ',
      settings: {
        createdBy: 'story-scene-screen',
        storySceneAssistant: {
          kind: SCENE_ASSISTANT_KIND,
          sceneId: 'scene-kitchen',
          version: 1,
        },
      },
    });
    expect(input.settings?.prompts?.systemPrompt).toContain(
      'Ты AI ассистент редактора сцены интерактивной истории.',
    );
    expect(input.settings?.prompts?.systemPrompt).toContain('Тихий город');
  });

  it('falls back to a generic scene title when profile title is empty', () => {
    expect(
      buildSceneAssistantSessionCreateInput({
        profile: sceneProfile({ title: '' }),
        project: storyProject(),
        sceneId: 'scene-1',
      }).title,
    ).toBe('AI сцены: Сцена');
  });

  it('detects scene assistant sessions by marker and scene id', () => {
    expect(
      isSceneAssistantSession(
        session({
          settings: {
            storySceneAssistant: {
              kind: SCENE_ASSISTANT_KIND,
              sceneId: 'scene-1',
            },
          },
        }),
        'scene-1',
      ),
    ).toBe(true);
    expect(isSceneAssistantSession(session({ settings: null }), 'scene-1')).toBe(false);
    expect(
      isSceneAssistantSession(
        session({
          settings: {
            storySceneAssistant: {
              kind: SCENE_ASSISTANT_KIND,
              sceneId: 'scene-other',
            },
          },
        }),
        'scene-1',
      ),
    ).toBe(false);
    expect(
      isSceneAssistantSession(
        session({
          settings: {
            storyCharacterAssistant: {
              kind: 'character-assistant',
              characterId: 'character-1',
            },
          },
        }),
        'scene-1',
      ),
    ).toBe(false);
  });

  it('derives message labels, latest assistant message and regeneration windows', () => {
    const messages = [
      message({ id: 'system-1', orderIndex: 0, role: 'system' }),
      message({ id: 'user-1', orderIndex: 1, role: 'user' }),
      message({ id: 'assistant-1', orderIndex: 2, role: 'assistant' }),
      message({ id: 'user-2', orderIndex: 3, role: 'user' }),
      message({ id: 'assistant-2', orderIndex: 4, role: 'assistant' }),
    ];

    expect(getMessageRoleLabel('user')).toBe('Вы');
    expect(getMessageRoleLabel('assistant')).toBe('Ассистент');
    expect(getMessageRoleLabel('tool')).toBe('Tool');
    expect(getMessageRoleLabel('system')).toBe('System');
    expect(getLatestCompleteAssistantMessage(messages)?.id).toBe('assistant-2');
    expect(
      replaceRegeneratedAssistantMessage(
        messages,
        message({ id: 'user-2', content: 'Уточнение', orderIndex: 3, role: 'user' }),
        message({ id: 'assistant-2-next', orderIndex: 4, role: 'assistant' }),
      ).map((item) => item.id),
    ).toEqual(['system-1', 'user-1', 'assistant-1', 'user-2', 'assistant-2-next']);
    expect(clamp(5, 0, 2)).toBe(2);
    expect(clamp(-1, 0, 2)).toBe(0);
  });
});

function storyProject(overrides: Partial<StoryProject> = {}): StoryProject {
  return {
    id: 'project-1',
    title: 'История',
    type: 'interactive-story',
    description: '',
    createdAt: timestamp,
    updatedAt: timestamp,
    lastOpenedAt: null,
    storyDraft: '',
    storySetup: {
      templateId: 'slice-of-life',
      templateName: 'Slice of life',
      parameters: {},
      canvasLayout: null,
    },
    ...overrides,
  };
}

function sceneProfile(
  overrides: Partial<StorySceneAssistantProfile> = {},
): StorySceneAssistantProfile {
  return {
    entityReferenceDirectory: 'Мила (CH_MILA_1) - character',
    location: 'Кухня',
    npcAgentsText: 'CH_MILA_1',
    openingSituation: 'Чайник свистит.',
    participantsText: 'CH_PLAYER_1\nCH_MILA_1',
    playerRoleInstructions: 'Игрок действует через Милу.',
    playerRoleLabel: 'Мила',
    playerRoleMode: 'character',
    playerRoleRefSlug: 'CH_MILA_1',
    possibleDevelopmentsText: '',
    projectTitle: 'История',
    sceneId: 'scene-1',
    softLengthNote: '',
    softLengthValue: '',
    title: 'Сцена 1',
    ...overrides,
  };
}

function session(overrides: Partial<SceneAssistantSession> = {}): SceneAssistantSession {
  return {
    id: 'session-1',
    projectId: 'project-1',
    title: 'AI сцены',
    settings: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    lastMessageAt: null,
    ...overrides,
  };
}

function message(overrides: Partial<SceneAssistantMessage> = {}): SceneAssistantMessage {
  return {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    orderIndex: 0,
    role: 'assistant',
    status: 'complete',
    content: 'Ответ',
    metadata: {},
    tokenCount: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

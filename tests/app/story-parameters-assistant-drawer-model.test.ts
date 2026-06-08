import { describe, expect, it } from 'vitest';
import { createDefaultStoryParameters } from '@shared/story-settings';
import {
  STORY_PARAMETERS_ASSISTANT_KIND,
  STORY_PARAMETERS_ASSISTANT_TITLE,
  STORY_PARAMETERS_CHAT_KEY,
  buildParametersAssistantPrompt,
  buildParametersAssistantSessionCreateInput,
  clamp,
  getMessageRoleLabel,
  isParametersAssistantSession,
  type ParametersAssistantSession,
  type StoryProject,
} from '@features/story/story-parameters-assistant-drawer-model';

const timestamp = '2026-06-08T12:00:00.000Z';

describe('story parameters assistant drawer model', () => {
  it('builds parameters assistant session create input with marker and prompt', () => {
    const input = buildParametersAssistantSessionCreateInput({
      draftMarkdown: 'Семейная драма с мистическим следом.',
      isNsfwProject: false,
      parameters: createDefaultStoryParameters(),
      project: storyProject({ id: 'project-1', title: 'Тихий город' }),
    });

    expect(STORY_PARAMETERS_CHAT_KEY).toBe('story-parameters');
    expect(input).toMatchObject({
      projectId: 'project-1',
      title: STORY_PARAMETERS_ASSISTANT_TITLE,
      settings: {
        createdBy: 'story-parameters-screen',
        settingsVersion: 1,
        storyParametersAssistant: {
          kind: STORY_PARAMETERS_ASSISTANT_KIND,
          version: 1,
        },
      },
    });
    expect(input.settings?.prompts?.systemPrompt).toContain(
      'Ты AI ассистент параметров интерактивной истории.',
    );
    expect(input.settings?.prompts?.systemPrompt).toContain('Тихий город');
  });

  it('detects parameters assistant sessions by marker kind', () => {
    expect(
      isParametersAssistantSession(
        session({
          settings: {
            storyParametersAssistant: {
              kind: STORY_PARAMETERS_ASSISTANT_KIND,
              version: 1,
            },
          },
        }),
      ),
    ).toBe(true);
    expect(isParametersAssistantSession(session({ settings: null }))).toBe(false);
    expect(
      isParametersAssistantSession(
        session({
          settings: {
            storyParametersAssistant: {
              kind: 'other',
            },
          },
        }),
      ),
    ).toBe(false);
  });

  it('builds bounded prompts with project-safe genre options', () => {
    const sfwPrompt = buildParametersAssistantPrompt({
      draftMarkdown: '',
      isNsfwProject: false,
      parameters: createDefaultStoryParameters(),
      project: storyProject({ title: 'Тихий город' }),
    });
    const nsfwPrompt = buildParametersAssistantPrompt({
      draftMarkdown: 'А'.repeat(24_010),
      isNsfwProject: true,
      parameters: createDefaultStoryParameters(),
      project: storyProject({ title: 'Тихий город' }),
    });

    expect(sfwPrompt).toContain('[черновик пуст]');
    expect(sfwPrompt).not.toContain('Эротика');
    expect(nsfwPrompt).toContain('Эротика');
    expect(nsfwPrompt).toContain('[черновик обрезан для системного промпта]');
  });

  it('derives message labels and clamps numeric settings', () => {
    expect(getMessageRoleLabel('user')).toBe('Вы');
    expect(getMessageRoleLabel('assistant')).toBe('Ассистент');
    expect(getMessageRoleLabel('tool')).toBe('Tool');
    expect(getMessageRoleLabel('system')).toBe('System');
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

function session(overrides: Partial<ParametersAssistantSession> = {}): ParametersAssistantSession {
  return {
    id: 'session-1',
    projectId: 'project-1',
    title: STORY_PARAMETERS_ASSISTANT_TITLE,
    settings: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    lastMessageAt: null,
    ...overrides,
  };
}

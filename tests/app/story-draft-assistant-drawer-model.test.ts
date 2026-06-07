import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  DRAFT_ASSISTANT_KIND,
  DRAFT_ASSISTANT_TITLE,
  buildDraftCreativePatchPrompt,
  buildDraftDiscussionPrompt,
  buildDraftFormatterPrompt,
  buildDraftRouterPrompt,
  buildPreciseDraftRuntimeSettings,
  findPreviousUserMessage,
  formatDraftCreativeUserMessage,
  getLatestCompleteAssistantMessage,
  getMessageRoleLabel,
  isDraftAssistantSession,
  replaceRegeneratedAssistantMessage,
} from '@features/story/story-draft-assistant-drawer-model';

type DraftAssistantMessage = IpcResponse<'messages:listPage'>['messages'][number];
type DraftAssistantSession = IpcResponse<'sessions:list'>[number];
type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

const timestamp = '2026-05-29T10:00:00.000Z';

describe('story draft assistant drawer model', () => {
  it('builds draft assistant prompts with bounded draft context', () => {
    const draftMarkdown = 'А'.repeat(24_010);
    const project = storyProject({ title: 'Тихий город' });

    expect(buildDraftRouterPrompt(project, draftMarkdown)).toContain(
      'Ты служебный роутер AI ассистента черновика интерактивной истории.',
    );
    expect(buildDraftRouterPrompt(project, draftMarkdown)).toContain(
      '[черновик обрезан для системного промпта]',
    );
    expect(buildDraftDiscussionPrompt(project, '')).toContain('[черновик пуст]');
    expect(buildDraftCreativePatchPrompt(project, 'Сцена')).toContain(
      'Верни только полный обновленный Markdown черновика.',
    );
  });

  it('formats creative and formatter prompts without leaking wrapper text', () => {
    const project = storyProject({ title: 'Тихий город' });
    const userMessage = formatDraftCreativeUserMessage(
      'Исправь сцену',
      'Только орфография и пунктуация.',
    );
    const formatterPrompt = buildDraftFormatterPrompt(project, 'Черновик', 'Б'.repeat(32_010));

    expect(userMessage).toContain('Запрос пользователя: Исправь сцену');
    expect(userMessage).toContain('Служебная интерпретация запроса');
    expect(formatDraftCreativeUserMessage('Исправь сцену', '')).not.toContain(
      'Служебная интерпретация запроса',
    );
    expect(formatterPrompt).toContain('draft.propose_patch');
    expect(formatterPrompt).toContain('[результат творческого прохода обрезан');
  });

  it('creates precise runtime settings from selected assistant settings', () => {
    expect(buildPreciseDraftRuntimeSettings(null, 512)).toBeUndefined();
    expect(
      buildPreciseDraftRuntimeSettings(
        assistantSettings({
          settings: {
            repeatPenalty: 1.2,
            reasoningEffort: 'medium',
            topK: 20,
          },
          temperature: 0.8,
          topP: 0.95,
        }),
        1200,
      ),
    ).toMatchObject({
      chatModelId: 'model-chat',
      frequencyPenalty: 0,
      maxTokens: 1200,
      presencePenalty: 0,
      providerId: 'provider-local',
      reasoningEffort: 'medium',
      repeatPenalty: 1.2,
      temperature: 0.1,
      topK: 40,
      topP: 0.85,
    });
  });

  it('detects draft assistant sessions by marker settings', () => {
    expect(
      isDraftAssistantSession(
        session({
          settings: {
            storyDraftAssistant: {
              kind: DRAFT_ASSISTANT_KIND,
            },
          },
          title: DRAFT_ASSISTANT_TITLE,
        }),
      ),
    ).toBe(true);
    expect(isDraftAssistantSession(session({ settings: { storyDraftAssistant: {} } }))).toBe(
      false,
    );
    expect(isDraftAssistantSession(session({ settings: null }))).toBe(false);
  });

  it('derives display labels and message regeneration windows', () => {
    const messages = [
      message({ id: 'system-1', orderIndex: 0, role: 'system' }),
      message({ id: 'user-1', content: 'Первый запрос', orderIndex: 1, role: 'user' }),
      message({ id: 'assistant-1', orderIndex: 2, role: 'assistant' }),
      message({ id: 'user-2', content: 'Второй запрос', orderIndex: 3, role: 'user' }),
      message({ id: 'assistant-2', content: 'Ответ', orderIndex: 4, role: 'assistant' }),
    ];

    expect(getMessageRoleLabel('user')).toBe('Вы');
    expect(getMessageRoleLabel('assistant')).toBe('Ассистент');
    expect(getMessageRoleLabel('tool')).toBe('Tool');
    expect(getMessageRoleLabel('system')).toBe('System');
    expect(getLatestCompleteAssistantMessage(messages)?.id).toBe('assistant-2');
    expect(findPreviousUserMessage(messages, messages[4]!)?.id).toBe('user-2');
    expect(
      replaceRegeneratedAssistantMessage(
        messages,
        message({ id: 'user-2', content: 'Второй запрос уточнен', orderIndex: 3, role: 'user' }),
        message({ id: 'assistant-2-next', orderIndex: 4, role: 'assistant' }),
      ).map((item) => item.id),
    ).toEqual(['system-1', 'user-1', 'assistant-1', 'user-2', 'assistant-2-next']);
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

function assistantSettings(
  overrides: Partial<ProjectAiChatSettings> = {},
): ProjectAiChatSettings {
  return {
    chatKey: 'story-draft',
    chatModelId: 'model-chat',
    createdAt: timestamp,
    id: 'settings-1',
    projectId: 'project-1',
    providerId: 'provider-local',
    settings: {},
    temperature: 0.7,
    topP: 1,
    updatedAt: timestamp,
    ...overrides,
  };
}

function session(overrides: Partial<DraftAssistantSession> = {}): DraftAssistantSession {
  return {
    id: 'session-1',
    projectId: 'project-1',
    title: 'Ассистент',
    settings: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    lastMessageAt: null,
    ...overrides,
  };
}

function message(overrides: Partial<DraftAssistantMessage> = {}): DraftAssistantMessage {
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

import { describe, expect, it, vi } from 'vitest';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  createLowPrecisionStoryHubRuntimeSettings,
  createStoryHubAssistantActions,
  ensureStoryHubLayerAssistantSession,
} from '@features/story/story-project-hub-assistant-actions';

type Session = IpcResponse<'sessions:list'>[number];
type SendMessageInput = IpcRequest<'chatRuntime:sendMessage'>;
type UpdateSessionInput = IpcRequest<'sessions:update'>;

const session = (overrides: Partial<Session> = {}): Session => ({
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'session-1',
  lastMessageAt: '2026-06-07T00:00:00.000Z',
  projectId: 'project-1',
  settings: {},
  status: 'active',
  title: 'AI слоя',
  updatedAt: '2026-06-07T00:00:00.000Z',
  ...overrides,
});

describe('story-project-hub-assistant-actions', () => {
  it('sends stateless tool messages and updates assistant prompts through injected IPC', async () => {
    const createSession = vi.fn<[IpcRequest<'sessions:create'>], Promise<Session>>();
    const sendMessage = vi.fn(async (input: SendMessageInput) => ({
      assistantMessage: {
        content: `ok: ${input.content}`,
      },
    }));
    const updateSession = vi.fn<[UpdateSessionInput], Promise<Session>>(async () => session());
    const actions = createStoryHubAssistantActions({
      createSession,
      sendMessage,
      updateSession,
    });
    const runtimeSettings = {
      chatModelId: 'model-chat',
      providerId: 'provider-local',
      temperature: 0.7,
    };

    const result = await actions.sendToolMessage({
      content: 'Проверь черновик.',
      projectId: 'project-1',
      runtimeSettings,
      sessionId: 'session-1',
    });

    expect(result.assistantMessage.content).toBe('ok: Проверь черновик.');
    expect(sendMessage).toHaveBeenCalledWith({
      content: 'Проверь черновик.',
      contextMode: 'stateless',
      projectId: 'project-1',
      runtimeSettings,
      sessionId: 'session-1',
    });

    await actions.updateSessionPrompt({
      sessionId: 'session-1',
      systemPrompt: 'Ты ассистент слоя персонажей.',
    });

    expect(updateSession).toHaveBeenCalledWith({
      id: 'session-1',
      settings: {
        prompts: {
          systemPrompt: 'Ты ассистент слоя персонажей.',
        },
      },
    });
  });

  it('reuses an existing layer assistant session by marker', async () => {
    const existingSession = session({
      id: 'session-existing',
      settings: {
        storyLayerAssistant: {
          kind: 'characters-candidate-discovery',
          layerId: 'characters',
          version: 1,
        },
      },
    });
    const createSession = vi.fn<[IpcRequest<'sessions:create'>], Promise<Session>>();

    const ensuredSession = await ensureStoryHubLayerAssistantSession({
      createSession,
      layerId: 'characters',
      projectId: 'project-1',
      sessionKind: 'characters-candidate-discovery',
      sessionTitle: 'AI персонажей',
      sessions: [existingSession],
      systemPrompt: 'Системный промпт.',
    });

    expect(ensuredSession).toBe(existingSession);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('creates a marked layer assistant session when none exists', async () => {
    const createSession = vi.fn<[IpcRequest<'sessions:create'>], Promise<Session>>(async (input) =>
      session({
        id: 'session-created',
        settings: input.settings,
        title: input.title,
      }),
    );

    const ensuredSession = await ensureStoryHubLayerAssistantSession({
      createSession,
      layerId: 'relations',
      projectId: 'project-1',
      sessionKind: 'relations-candidate-discovery',
      sessionTitle: 'AI связей',
      sessions: [],
      systemPrompt: 'Системный промпт связей.',
    });

    expect(ensuredSession.id).toBe('session-created');
    expect(createSession).toHaveBeenCalledWith({
      projectId: 'project-1',
      settings: {
        createdBy: 'story-hub',
        prompts: {
          systemPrompt: 'Системный промпт связей.',
        },
        settingsVersion: 1,
        storyLayerAssistant: {
          kind: 'relations-candidate-discovery',
          layerId: 'relations',
          version: 1,
        },
      },
      title: 'AI связей',
    });
  });

  it('creates the low precision runtime preset without mutating base settings', () => {
    const baseSettings = {
      chatModelId: 'model-chat',
      providerId: 'provider-local',
      topP: 0.95,
    };

    expect(createLowPrecisionStoryHubRuntimeSettings(undefined)).toBeUndefined();
    expect(createLowPrecisionStoryHubRuntimeSettings(baseSettings)).toEqual({
      chatModelId: 'model-chat',
      maxTokens: 3072,
      providerId: 'provider-local',
      temperature: 0.2,
      topP: 0.9,
    });
    expect(baseSettings).toEqual({
      chatModelId: 'model-chat',
      providerId: 'provider-local',
      topP: 0.95,
    });
  });
});

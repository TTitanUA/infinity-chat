import { mergeMessage } from '@features/chat/chat-message-model';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  buildSceneAssistantPrompt,
  type StorySceneAssistantProfile,
} from './story-scene-assistant-prompt';

export type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
export type SceneAssistantSession = IpcResponse<'sessions:list'>[number];
export type SceneAssistantMessage = IpcResponse<'messages:listPage'>['messages'][number];
export type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
export type Provider = IpcResponse<'providers:list'>[number];
export type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
export type LoadStatus = 'loading' | 'loaded' | 'error';

export const SCENE_ASSISTANT_KIND = 'story-scene-assistant';

export function buildSceneAssistantSessionCreateInput({
  profile,
  project,
  sceneId,
}: {
  readonly profile: StorySceneAssistantProfile;
  readonly project: StoryProject;
  readonly sceneId: string;
}): IpcRequest<'sessions:create'> {
  return {
    projectId: project.id,
    title: `AI сцены: ${profile.title || 'Сцена'}`,
    settings: {
      createdBy: 'story-scene-screen',
      prompts: {
        systemPrompt: buildSceneAssistantPrompt(project, profile),
      },
      storySceneAssistant: {
        kind: SCENE_ASSISTANT_KIND,
        sceneId,
        version: 1,
      },
    },
  };
}

export function isSceneAssistantSession(session: SceneAssistantSession, sceneId: string): boolean {
  const settings = session.settings;

  if (!isRecord(settings) || !isRecord(settings.storySceneAssistant)) {
    return false;
  }

  return (
    settings.storySceneAssistant.kind === SCENE_ASSISTANT_KIND &&
    settings.storySceneAssistant.sceneId === sceneId
  );
}

export function getMessageRoleLabel(role: SceneAssistantMessage['role']): string {
  if (role === 'user') {
    return 'Вы';
  }

  if (role === 'assistant') {
    return 'Ассистент';
  }

  if (role === 'tool') {
    return 'Tool';
  }

  return 'System';
}

export function getLatestCompleteAssistantMessage(
  messages: readonly SceneAssistantMessage[],
): SceneAssistantMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message?.role === 'assistant' && message.status === 'complete') {
      return message;
    }
  }

  return null;
}

export function replaceRegeneratedAssistantMessage(
  current: readonly SceneAssistantMessage[],
  userMessage: SceneAssistantMessage,
  assistantMessage: SceneAssistantMessage,
): readonly SceneAssistantMessage[] {
  const retainedMessages = current.filter(
    (message) => message.orderIndex <= userMessage.orderIndex,
  );

  return mergeMessage(mergeMessage(retainedMessages, userMessage), assistantMessage);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

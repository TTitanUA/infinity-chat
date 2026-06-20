import type { IpcRequest } from '@shared/ipc';
import {
  buildCharacterSceneSetupAssistantPrompt,
  type StoryCharacterSceneSetupProfile,
} from './story-character-scene-setup-assistant-prompt';
import type { SceneAssistantSession, StoryProject } from './story-scene-assistant-drawer-model';

export const CHARACTER_SCENE_SETUP_ASSISTANT_KIND = 'story-scene-actor-assistant';

export function buildCharacterSceneSetupSessionCreateInput({
  entityId,
  profile,
  project,
  sceneId,
}: {
  readonly entityId: string;
  readonly profile: StoryCharacterSceneSetupProfile;
  readonly project: StoryProject;
  readonly sceneId: string;
}): IpcRequest<'sessions:create'> {
  return {
    projectId: project.id,
    title: `AI подготовки: ${profile.characterLabel || 'персонаж'}`,
    settings: {
      createdBy: 'story-scene-screen',
      prompts: {
        systemPrompt: buildCharacterSceneSetupAssistantPrompt(project, profile),
      },
      storySceneActorAssistant: {
        kind: CHARACTER_SCENE_SETUP_ASSISTANT_KIND,
        sceneId,
        entityId,
        version: 1,
      },
    },
  };
}

export function isCharacterSceneSetupAssistantSession(
  session: SceneAssistantSession,
  sceneId: string,
  entityId: string,
): boolean {
  const settings = session.settings;

  if (!isRecord(settings) || !isRecord(settings.storySceneActorAssistant)) {
    return false;
  }

  const marker = settings.storySceneActorAssistant;

  return (
    marker.kind === CHARACTER_SCENE_SETUP_ASSISTANT_KIND &&
    marker.sceneId === sceneId &&
    marker.entityId === entityId
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

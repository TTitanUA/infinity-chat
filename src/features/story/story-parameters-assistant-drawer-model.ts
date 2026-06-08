import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  isStoryParameterGenreNsfw,
  storyParameterAgencyModeSchema,
  storyParameterDetailLevelSchema,
  storyParameterGenreValues,
  storyParameterPaceValues,
  storyParameterPerspectiveSchema,
  storyParameterRatingSchema,
  storyParameterToneValues,
  type StoryParameters,
} from '@shared/story-settings';
import { STORY_PARAMETERS_PATCH_TOOL_NAME } from './story-parameters-assistant-tools';

export type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
export type ParametersAssistantSession = IpcResponse<'sessions:list'>[number];
export type ParametersAssistantMessage = IpcResponse<'messages:listPage'>['messages'][number];
export type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
export type Provider = IpcResponse<'providers:list'>[number];
export type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
export type LoadStatus = 'error' | 'loaded' | 'loading';

export const STORY_PARAMETERS_ASSISTANT_TITLE = 'Ассистент параметров истории';
export const STORY_PARAMETERS_ASSISTANT_KIND = 'story-parameters-assistant';
export const STORY_PARAMETERS_CHAT_KEY = 'story-parameters';

const PARAMETERS_PROMPT_DRAFT_LIMIT = 24000;

export function buildParametersAssistantSessionCreateInput({
  draftMarkdown,
  isNsfwProject,
  parameters,
  project,
}: {
  readonly draftMarkdown: string;
  readonly isNsfwProject: boolean;
  readonly parameters: StoryParameters;
  readonly project: StoryProject;
}): IpcRequest<'sessions:create'> {
  return {
    projectId: project.id,
    title: STORY_PARAMETERS_ASSISTANT_TITLE,
    settings: {
      createdBy: 'story-parameters-screen',
      prompts: {
        systemPrompt: buildParametersAssistantPrompt({
          draftMarkdown,
          isNsfwProject,
          parameters,
          project,
        }),
      },
      settingsVersion: 1,
      storyParametersAssistant: {
        kind: STORY_PARAMETERS_ASSISTANT_KIND,
        version: 1,
      },
    },
  };
}

export function isParametersAssistantSession(session: ParametersAssistantSession): boolean {
  const settings = session.settings;

  if (!isRecord(settings)) {
    return false;
  }

  const marker = settings.storyParametersAssistant;

  return isRecord(marker) && marker.kind === STORY_PARAMETERS_ASSISTANT_KIND;
}

export function buildParametersAssistantPrompt({
  draftMarkdown,
  isNsfwProject,
  parameters,
  project,
}: {
  readonly draftMarkdown: string;
  readonly isNsfwProject: boolean;
  readonly parameters: StoryParameters;
  readonly project: StoryProject;
}): string {
  const allowedGenres = storyParameterGenreValues.filter(
    (genre) => isNsfwProject || !isStoryParameterGenreNsfw(genre),
  );

  return [
    'Ты AI ассистент параметров интерактивной истории.',
    'Помогай извлекать из черновика жанры, тон, темп, камеру, свободу игрока, возрастную рамку и жанровую динамику.',
    `Когда пользователь просит вытащить, обновить или предложить параметры, верни только JSON для ${STORY_PARAMETERS_PATCH_TOOL_NAME}.`,
    'Не возвращай Markdown-забор, пояснения перед JSON или неподдерживаемые значения.',
    `Формат: {"tool":"${STORY_PARAMETERS_PATCH_TOOL_NAME}","summary":"коротко почему","patch":{"genres":["Драма"],"toneTags":["Тревожный"],"pace":"Медленный","perspective":"third-person-limited","detailLevel":"balanced","agencyMode":"hybrid","rating":"teen","genreDynamics":{"baseline":"...","latentLayer":"...","escalationTriggers":"...","deescalationTriggers":"...","upperBound":"...","narratorRule":"..."},"notes":"..."}}.`,
    `Допустимые genres: ${allowedGenres.join(', ')}.`,
    `Допустимые toneTags: ${storyParameterToneValues.join(', ')}.`,
    `Допустимые pace: ${storyParameterPaceValues.join(', ')}.`,
    `Допустимые perspective: ${storyParameterPerspectiveSchema.options.join(', ')}.`,
    `Допустимые detailLevel: ${storyParameterDetailLevelSchema.options.join(', ')}.`,
    `Допустимые agencyMode: ${storyParameterAgencyModeSchema.options.join(', ')}.`,
    `Допустимые rating: ${storyParameterRatingSchema.options.join(', ')}.`,
    'Если черновик не дает уверенности по полю, не включай это поле в patch.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущие параметры:',
    JSON.stringify(parameters, null, 2),
    'Черновик истории:',
    truncateDraftForPrompt(draftMarkdown),
  ].join('\n\n');
}

export function getMessageRoleLabel(role: ParametersAssistantMessage['role']): string {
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

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function truncateDraftForPrompt(draftMarkdown: string): string {
  if (draftMarkdown.length <= PARAMETERS_PROMPT_DRAFT_LIMIT) {
    return draftMarkdown.length === 0 ? '[черновик пуст]' : draftMarkdown;
  }

  return `${draftMarkdown.slice(0, PARAMETERS_PROMPT_DRAFT_LIMIT)}\n\n[черновик обрезан для системного промпта]`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

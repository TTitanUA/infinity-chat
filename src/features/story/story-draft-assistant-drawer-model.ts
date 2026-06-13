import { mergeMessage } from '@features/chat/chat-message-model';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { buildStoryAssistantRuntimeSettings } from './story-assistant-model-settings';
import { DRAFT_PATCH_TOOL_NAME } from './story-draft-assistant-tools';

export type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
export type DraftAssistantSession = IpcResponse<'sessions:list'>[number];
export type DraftAssistantMessage = IpcResponse<'messages:listPage'>['messages'][number];
export type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
export type RuntimeSettings = IpcRequest<'chatRuntime:sendMessage'>['runtimeSettings'];
export type Provider = IpcResponse<'providers:list'>[number];
export type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
export type DraftQuickActionId = 'continuity' | 'extractability' | 'proofread' | 'stray-elements';

export const DRAFT_ASSISTANT_TITLE = 'Ассистент черновика';
export const DRAFT_ASSISTANT_KIND = 'draft-assistant';
export const DRAFT_ASSISTANT_WORKER_KIND = 'draft-assistant-worker';
export const DRAFT_ROUTER_MAX_TOKENS = 512;
export const DRAFT_FORMATTER_MAX_TOKENS = 12000;
export const STORY_DRAFT_CHAT_KEY = 'story-draft';

const DRAFT_PROMPT_LIMIT = 24000;
const DRAFT_CREATIVE_OUTPUT_LIMIT = 32000;

export function isDraftAssistantSession(session: DraftAssistantSession): boolean {
  const settings = session.settings;

  if (!isRecord(settings)) {
    return false;
  }

  const marker = settings.storyDraftAssistant;

  return isRecord(marker) && marker.kind === DRAFT_ASSISTANT_KIND;
}

export function buildPreciseDraftRuntimeSettings(
  settings: ProjectAiChatSettings | null,
  maxTokens: number,
): RuntimeSettings | undefined {
  const runtimeSettings = buildStoryAssistantRuntimeSettings(settings);

  if (runtimeSettings === undefined) {
    return undefined;
  }

  return {
    ...runtimeSettings,
    frequencyPenalty: 0,
    maxTokens,
    presencePenalty: 0,
    repeatPenalty: runtimeSettings.repeatPenalty ?? 1.08,
    temperature: 0.1,
    topK: 40,
    topP: 0.85,
  };
}

export function buildDraftRouterPrompt(project: StoryProject, draftMarkdown: string): string {
  return [
    'Ты служебный роутер AI ассистента черновика интерактивной истории.',
    'Твоя задача - определить, хочет пользователь обсудить черновик или изменить Markdown-канвас.',
    'Верни только JSON без Markdown-заборов и без пояснений.',
    'Формат: {"intent":"discuss|patch","instruction":"коротко что нужно сделать"}.',
    'intent="patch" только если пользователь явно просит внести, добавить, переписать, доработать, исправить, структурировать или обновить текст черновика.',
    'intent="discuss" если пользователь просит совет, анализ, вопросы, оценку, варианты, объяснение или данных недостаточно для уверенной правки.',
    'При сомнении выбирай discuss. Не придумывай правку сам.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущий черновик:',
    truncateDraftForPrompt(draftMarkdown),
  ].join('\n\n');
}

export function buildDraftDiscussionPrompt(project: StoryProject, draftMarkdown: string): string {
  return [
    'Ты AI ассистент черновика интерактивной истории.',
    'Обсуждай Markdown-канвас пользователя: помогай развивать завязку, структуру, тон, персонажей и вопросы для следующей конфигурации истории.',
    `В этом проходе не вызывай ${DRAFT_PATCH_TOOL_NAME}, не возвращай JSON и не переписывай весь черновик как tool-call.`,
    'Если пользователь просит изменить канвас, кратко объясни, что подготовишь правку; сама правка будет обработана отдельным служебным pipeline.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущий черновик:',
    truncateDraftForPrompt(draftMarkdown),
  ].join('\n\n');
}

export function buildDraftCreativePatchPrompt(
  project: StoryProject,
  draftMarkdown: string,
): string {
  return [
    'Ты творческий редактор Markdown-черновика интерактивной истории.',
    'Сделай качественную литературную правку по запросу пользователя.',
    'Верни только полный обновленный Markdown черновика. Не возвращай JSON, tool-call, пояснения, преамбулу или Markdown-забор.',
    'Сохраняй исходные факты, имена, возраст, ограничения пользователя и уже заданные сюжетные инструкции, если пользователь явно не просит их поменять.',
    'Не переименовывай персонажей, локации и важные сущности без прямой просьбы.',
    'Если пользователь просит доработать по указаниям в конце черновика, выполни эти указания и интегрируй их в чистый черновик.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущий черновик:',
    truncateDraftForPrompt(draftMarkdown),
  ].join('\n\n');
}

export function buildDraftFormatterPrompt(
  project: StoryProject,
  draftMarkdown: string,
  creativeMarkdown: string,
): string {
  return [
    'Ты строгий форматтер tool-call для AI ассистента черновика.',
    `Верни только JSON для ${DRAFT_PATCH_TOOL_NAME}. Никакого текста до или после JSON.`,
    `Формат только плоский: {"tool":"${DRAFT_PATCH_TOOL_NAME}","summary":"короткое описание","revisedMarkdown":"полный обновленный Markdown черновика"}.`,
    'Не используй вложенные arguments, input, patch или markdown-блоки.',
    'revisedMarkdown должен быть полным обновленным Markdown черновика.',
    'Не добавляй новые творческие идеи на этом шаге. Бери обновленный Markdown из результата творческого редактора.',
    'Если результат творческого редактора содержит пояснение вокруг черновика, извлеки только сам Markdown черновика.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Исходный черновик:',
    truncateDraftForPrompt(draftMarkdown),
    'Результат творческого редактора:',
    truncateCreativeOutputForPrompt(creativeMarkdown),
  ].join('\n\n');
}

export function formatDraftCreativeUserMessage(content: string, routeInstruction: string): string {
  return [
    `Запрос пользователя: ${content}`,
    routeInstruction.trim().length === 0
      ? null
      : `Служебная интерпретация запроса: ${routeInstruction}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function getMessageRoleLabel(role: DraftAssistantMessage['role']): string {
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
  messages: readonly DraftAssistantMessage[],
): DraftAssistantMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message?.role === 'assistant' && message.status === 'complete') {
      return message;
    }
  }

  return null;
}

export function findPreviousUserMessage(
  messages: readonly DraftAssistantMessage[],
  assistantMessage: DraftAssistantMessage,
): DraftAssistantMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message === undefined || message.orderIndex >= assistantMessage.orderIndex) {
      continue;
    }

    if (message.role === 'user' && message.status === 'complete') {
      return message;
    }
  }

  return null;
}

export function replaceRegeneratedAssistantMessage(
  current: readonly DraftAssistantMessage[],
  userMessage: DraftAssistantMessage,
  assistantMessage: DraftAssistantMessage,
): readonly DraftAssistantMessage[] {
  const retainedMessages = current.filter(
    (message) => message.orderIndex <= userMessage.orderIndex,
  );

  return mergeMessage(mergeMessage(retainedMessages, userMessage), assistantMessage);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function truncateDraftForPrompt(draftMarkdown: string): string {
  if (draftMarkdown.length <= DRAFT_PROMPT_LIMIT) {
    return draftMarkdown.length === 0 ? '[черновик пуст]' : draftMarkdown;
  }

  return `${draftMarkdown.slice(0, DRAFT_PROMPT_LIMIT)}\n\n[черновик обрезан для системного промпта]`;
}

function truncateCreativeOutputForPrompt(content: string): string {
  if (content.length <= DRAFT_CREATIVE_OUTPUT_LIMIT) {
    return content.length === 0 ? '[творческий проход не вернул текст]' : content;
  }

  return `${content.slice(0, DRAFT_CREATIVE_OUTPUT_LIMIT)}\n\n[результат творческого прохода обрезан для системного промпта]`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

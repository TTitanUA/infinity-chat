import { mergeMessage } from '@features/chat/chat-message-model';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  formatStoryProfileFieldPromptBlock,
  type StoryProfilePromptJsonValue,
} from '@shared/story-profile-field-prompts';
import {
  CHARACTER_AGENT_PATCH_TOOL_NAME,
  CHARACTER_PROFILE_PATCH_TOOL_NAME,
  parseCharacterAgentPatchToolCall,
  parseCharacterProfilePatchToolCall,
  type CharacterAgentPatchToolCall,
  type CharacterProfilePatchToolCall,
} from './story-character-assistant-tools';
import {
  GROUP_PROFILE_PATCH_TOOL_NAME,
  parseGroupProfilePatchToolCall,
  type GroupProfilePatchToolCall,
} from './story-group-assistant-tools';
import {
  LOCATION_PROFILE_PATCH_TOOL_NAME,
  parseLocationProfilePatchToolCall,
  type LocationProfilePatchToolCall,
} from './story-location-assistant-tools';

export type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
export type CharacterAssistantSession = IpcResponse<'sessions:list'>[number];
export type CharacterAssistantMessage = IpcResponse<'messages:listPage'>['messages'][number];
export type ProjectAiChatSettings = IpcResponse<'projectAiChats:getSettings'>;
export type Provider = IpcResponse<'providers:list'>[number];
export type ProviderModel = IpcResponse<'models:getProviderSelections'>['selectedModels'][number];
export type LoadStatus = 'loading' | 'loaded' | 'error';
export type EntityAssistantKind = 'character' | 'group' | 'location';
export type EntityProfilePatchToolCall =
  | CharacterProfilePatchToolCall
  | GroupProfilePatchToolCall
  | LocationProfilePatchToolCall;
export type EntityAgentPatchToolCall = CharacterAgentPatchToolCall;

export type StoryCharacterAssistantAgentProfile = {
  readonly boundariesText: string;
  readonly displayName: string;
  readonly enabled: boolean;
  readonly goalsText: string;
  readonly privateNotes?: string;
  readonly publicPersona: string;
};

export type StoryCharacterAssistantProfile = {
  readonly agent?: StoryCharacterAssistantAgentProfile;
  readonly description: string;
  readonly fields: readonly StoryCharacterAssistantProfileField[];
  readonly displayName: string;
  readonly id: string;
  readonly importance: string;
  readonly name: string;
  readonly profile: Readonly<Record<string, string>>;
  readonly refSlug: string;
  readonly status: string;
  readonly visibility: string;
};

export type StoryCharacterAssistantProfileField = {
  readonly aiEditable: boolean;
  readonly description: string;
  readonly fieldType?: string;
  readonly genderScope?: string;
  readonly includeInContext: boolean;
  readonly key: string;
  readonly promptHint: string;
  readonly settings?: StoryProfilePromptJsonValue;
  readonly valueFormat?: string;
};

export const CHARACTER_ASSISTANT_TITLE = 'Ассистент персонажа';
export const CHARACTER_ASSISTANT_KIND = 'character-assistant';
export const GROUP_ASSISTANT_TITLE = 'Ассистент группы';
export const GROUP_ASSISTANT_KIND = 'group-assistant';
export const LOCATION_ASSISTANT_TITLE = 'Ассистент локации';
export const LOCATION_ASSISTANT_KIND = 'location-assistant';

const CHARACTER_PROFILE_PROMPT_LIMIT = 18000;

export function getAssistantSessionEntityLabel(profile: StoryCharacterAssistantProfile): string {
  const displayName = profile.displayName.trim();

  if (displayName.length > 0) {
    return displayName;
  }

  const refSlug = profile.refSlug.trim();

  if (refSlug.length > 0) {
    return refSlug;
  }

  const name = profile.name.trim();

  return name || 'Сущность';
}

export function buildEntityAssistantSessionCreateInput({
  assistantKind,
  characterId,
  profile,
  project,
}: {
  readonly assistantKind: EntityAssistantKind;
  readonly characterId: string;
  readonly profile: StoryCharacterAssistantProfile;
  readonly project: StoryProject;
}): IpcRequest<'sessions:create'> {
  const copy = getAssistantCopy(assistantKind);

  return {
    projectId: project.id,
    title: `${copy.title}: ${getAssistantSessionEntityLabel(profile)}`,
    settings: {
      createdBy: getAssistantCreatedBy(assistantKind),
      prompts: {
        systemPrompt: buildEntityAssistantPrompt(assistantKind, project, profile),
      },
      settingsVersion: 1,
      ...createAssistantSessionMarker(assistantKind, characterId),
    },
  };
}

export function isCharacterAssistantSession(
  session: CharacterAssistantSession,
  assistantKind: EntityAssistantKind,
  characterId: string,
): boolean {
  const settings = session.settings;

  if (!isRecord(settings)) {
    return false;
  }

  const marker = getAssistantSessionMarker(settings, assistantKind);

  return (
    isRecord(marker) &&
    marker.kind === getAssistantSessionKind(assistantKind) &&
    getAssistantMarkerEntityId(marker, assistantKind) === characterId
  );
}

export function createAssistantSessionMarker(
  assistantKind: EntityAssistantKind,
  entityId: string,
): Record<string, unknown> {
  if (assistantKind === 'group') {
    return {
      storyGroupAssistant: {
        groupId: entityId,
        kind: GROUP_ASSISTANT_KIND,
        version: 1,
      },
    };
  }

  if (assistantKind === 'location') {
    return {
      storyLocationAssistant: {
        kind: LOCATION_ASSISTANT_KIND,
        locationId: entityId,
        version: 1,
      },
    };
  }

  return {
    storyCharacterAssistant: {
      characterId: entityId,
      kind: CHARACTER_ASSISTANT_KIND,
      version: 1,
    },
  };
}

export function getAssistantCreatedBy(assistantKind: EntityAssistantKind): string {
  if (assistantKind === 'group') {
    return 'story-group-screen';
  }

  if (assistantKind === 'location') {
    return 'story-location-screen';
  }

  return 'story-character-screen';
}

export function getAssistantCopy(assistantKind: EntityAssistantKind): {
  readonly kicker: string;
  readonly title: string;
} {
  if (assistantKind === 'group') {
    return { kicker: 'Story group', title: GROUP_ASSISTANT_TITLE };
  }

  if (assistantKind === 'location') {
    return { kicker: 'Story location', title: LOCATION_ASSISTANT_TITLE };
  }

  return { kicker: 'Story character', title: CHARACTER_ASSISTANT_TITLE };
}

export function buildEntityAssistantPrompt(
  assistantKind: EntityAssistantKind,
  project: StoryProject,
  profile: StoryCharacterAssistantProfile,
): string {
  if (assistantKind === 'group') {
    return buildGroupAssistantPrompt(project, profile);
  }

  if (assistantKind === 'location') {
    return buildLocationAssistantPrompt(project, profile);
  }

  return buildCharacterAssistantPrompt(project, profile);
}

export function parseEntityProfilePatchToolCall(
  assistantKind: EntityAssistantKind,
  content: string,
): EntityProfilePatchToolCall | null {
  if (assistantKind === 'group') {
    return parseGroupProfilePatchToolCall(content);
  }

  if (assistantKind === 'location') {
    return parseLocationProfilePatchToolCall(content);
  }

  return parseCharacterProfilePatchToolCall(content);
}

export function parseEntityAgentPatchToolCall(
  assistantKind: EntityAssistantKind,
  content: string,
): EntityAgentPatchToolCall | null {
  if (assistantKind !== 'character') {
    return null;
  }

  return parseCharacterAgentPatchToolCall(content);
}

export function formatProfileFieldHints(
  fields: readonly StoryCharacterAssistantProfileField[],
): string {
  return formatStoryProfileFieldPromptBlock(fields, {
    emptyText: 'Активных полей нет.',
    includeToolContext: true,
  });
}

export function getMessageRoleLabel(role: CharacterAssistantMessage['role']): string {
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

export function getAssistantProfileLabel(assistantKind: EntityAssistantKind): string {
  if (assistantKind === 'group') {
    return 'группы';
  }

  if (assistantKind === 'location') {
    return 'локации';
  }

  return 'персонажа';
}

export function getLatestCompleteAssistantMessage(
  messages: readonly CharacterAssistantMessage[],
): CharacterAssistantMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message?.role === 'assistant' && message.status === 'complete') {
      return message;
    }
  }

  return null;
}

export function replaceRegeneratedAssistantMessage(
  current: readonly CharacterAssistantMessage[],
  userMessage: CharacterAssistantMessage,
  assistantMessage: CharacterAssistantMessage,
): readonly CharacterAssistantMessage[] {
  const retainedMessages = current.filter(
    (message) => message.orderIndex <= userMessage.orderIndex,
  );

  return mergeMessage(mergeMessage(retainedMessages, userMessage), assistantMessage);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getAssistantSessionMarker(
  settings: Record<string, unknown>,
  assistantKind: EntityAssistantKind,
): unknown {
  if (assistantKind === 'group') {
    return settings.storyGroupAssistant;
  }

  if (assistantKind === 'location') {
    return settings.storyLocationAssistant;
  }

  return settings.storyCharacterAssistant;
}

function getAssistantSessionKind(assistantKind: EntityAssistantKind): string {
  if (assistantKind === 'group') {
    return GROUP_ASSISTANT_KIND;
  }

  if (assistantKind === 'location') {
    return LOCATION_ASSISTANT_KIND;
  }

  return CHARACTER_ASSISTANT_KIND;
}

function getAssistantMarkerEntityId(
  marker: Record<string, unknown>,
  assistantKind: EntityAssistantKind,
): unknown {
  if (assistantKind === 'group') {
    return marker.groupId;
  }

  if (assistantKind === 'location') {
    return marker.locationId;
  }

  return marker.characterId;
}

function buildCharacterAssistantPrompt(
  project: StoryProject,
  profile: StoryCharacterAssistantProfile,
): string {
  const editableFields = profile.fields.filter((field) => field.aiEditable);

  return [
    'Ты AI ассистент карточки персонажа интерактивной истории.',
    'Работай в одном чате: можешь обсуждать персонажа обычным текстом или предлагать структурные правки его карточки через tool.',
    `Если пользователь просит совет, анализ, вопросы, варианты, проверку логики или данных недостаточно для изменения карточки - отвечай обычным текстом и не вызывай ${CHARACTER_PROFILE_PATCH_TOOL_NAME}.`,
    `Если пользователь явно просит заполнить, настроить, изменить или дополнить агента персонажа - предлагай правку только через tool ${CHARACTER_AGENT_PATCH_TOOL_NAME}.`,
    `Tool ${CHARACTER_AGENT_PATCH_TOOL_NAME} принимает только плоский JSON: ${createCharacterAgentToolExample()}.`,
    'Для агента publicPersona - публичная инструкция поведения агента, goals - цели агента построчно, boundaries - ограничения построчно, privateNotes - скрытые заметки; privateNotes заполняй только если пользователь явно просит внутренние/приватные заметки.',
    `Если пользователь явно просит изменить, заполнить, обновить, переписать или дополнить поля карточки персонажа - предлагай правку только через tool ${CHARACTER_PROFILE_PATCH_TOOL_NAME}.`,
    `Не вызывай ${CHARACTER_PROFILE_PATCH_TOOL_NAME} по умолчанию. Tool нужен только для конкретного изменения полей карточки, а не для каждого ответа.`,
    `Tool ${CHARACTER_PROFILE_PATCH_TOOL_NAME} принимает только плоский JSON: ${createCharacterToolExample(editableFields)}.`,
    'Не используй вложенные arguments, patch, profile, attributes или fields. Неизмененные поля просто не включай в JSON.',
    `Поля профиля, которые можно менять через tool: ${editableFields.map((field) => field.key).join(', ') || 'нет'}.`,
    `Не предлагай через tool поля, которых нет в этом списке. Если нужного поля нет, обсуди это текстом.`,
    'Активные поля профиля и правила заполнения:',
    formatProfileFieldHints(profile.fields),
    'Когда предлагаешь правку через tool, возвращай только этот JSON tool-call без Markdown-заборов, без поясняющего текста и без второй обычной версии ответа.',
    'Поля карточки пиши compact tag-list через "; ", кроме description и extras, где допустима короткая проза.',
    'appearance и clothing пиши как SD-friendly visual prompt: конкретные видимые признаки и предметы, не психологическая или литературная оценка.',
    'appearance: телосложение, рост, волосы (цвет/длина/форма), глаза (цвет/форма), кожа, лицо, шрамы, татуировки, осанка. Пример: "худощавое телосложение; русые взъерошенные волосы; карие глаза; загорелая кожа; острый подбородок".',
    'Не пиши в appearance абстрактные оценки, психологические состояния, сюжетные выводы и косвенные формулировки возраста. Возраст всегда пиши только в поле age.',
    'clothing: конкретная одежда, обувь, аксессуары, цвет, материал, степень износа. Пример: "выцветшая синяя футболка; джинсовые шорты; старые кеды; красная заколка". Не пиши общую оценку стиля без предметов.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущая карточка персонажа:',
    truncateProfileForPrompt(JSON.stringify(flattenProfileForPrompt(profile), null, 2)),
    'Текущая конфигурация агента персонажа:',
    JSON.stringify(flattenAgentForPrompt(profile.agent), null, 2),
  ].join('\n\n');
}

function buildGroupAssistantPrompt(
  project: StoryProject,
  profile: StoryCharacterAssistantProfile,
): string {
  const editableFields = profile.fields.filter((field) => field.aiEditable);

  return [
    'Ты AI ассистент карточки группы интерактивной истории.',
    'Работай в одном чате: можешь обсуждать группу обычным текстом или предлагать структурные правки ее карточки через tool.',
    `Если пользователь просит совет, анализ, вопросы, варианты, проверку логики или данных недостаточно для изменения карточки - отвечай обычным текстом и не вызывай ${GROUP_PROFILE_PATCH_TOOL_NAME}.`,
    `Если пользователь явно просит изменить, заполнить, обновить, переписать или дополнить поля карточки группы - предлагай правку только через tool ${GROUP_PROFILE_PATCH_TOOL_NAME}.`,
    `Не вызывай ${GROUP_PROFILE_PATCH_TOOL_NAME} по умолчанию. Tool нужен только для конкретного изменения полей карточки, а не для каждого ответа.`,
    `Tool ${GROUP_PROFILE_PATCH_TOOL_NAME} принимает только плоский JSON: ${createGroupToolExample(editableFields)}.`,
    'Не используй вложенные arguments, patch, profile, attributes или fields. Неизмененные поля просто не включай в JSON.',
    `Поля профиля, которые можно менять через tool: ${editableFields.map((field) => field.key).join(', ') || 'нет'}.`,
    `Не предлагай через tool поля, которых нет в этом списке. Если нужного поля нет, обсуди это текстом.`,
    'Активные поля профиля и правила заполнения:',
    formatProfileFieldHints(profile.fields),
    'Когда предлагаешь правку через tool, возвращай только этот JSON tool-call без Markdown-заборов, без поясняющего текста и без второй обычной версии ответа.',
    'Поля карточки пиши compact tag-list через "; ", кроме description и extras, где допустима короткая проза.',
    'Группа не является одним человеком: описывай коллектив, состав, внутренние правила, напряжения и связи.',
    'members_summary держи компактным списком участников и ролей; dynamics описывает внутреннюю динамику; conflicts хранит напряжения и нерешенные проблемы.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущая карточка группы:',
    truncateProfileForPrompt(JSON.stringify(flattenProfileForPrompt(profile), null, 2)),
  ].join('\n\n');
}

function buildLocationAssistantPrompt(
  project: StoryProject,
  profile: StoryCharacterAssistantProfile,
): string {
  const editableFields = profile.fields.filter((field) => field.aiEditable);

  return [
    'Ты AI ассистент карточки локации интерактивной истории.',
    'Работай в одном чате: можешь обсуждать локацию обычным текстом или предлагать структурные правки ее карточки через tool.',
    `Если пользователь просит совет, анализ, вопросы, варианты, проверку логики или данных недостаточно для изменения карточки - отвечай обычным текстом и не вызывай ${LOCATION_PROFILE_PATCH_TOOL_NAME}.`,
    `Если пользователь явно просит изменить, заполнить, обновить, переписать или дополнить поля карточки локации - предлагай правку только через tool ${LOCATION_PROFILE_PATCH_TOOL_NAME}.`,
    `Не вызывай ${LOCATION_PROFILE_PATCH_TOOL_NAME} по умолчанию. Tool нужен только для конкретного изменения полей карточки, а не для каждого ответа.`,
    `Tool ${LOCATION_PROFILE_PATCH_TOOL_NAME} принимает только плоский JSON: ${createLocationToolExample(editableFields)}.`,
    'Не используй вложенные arguments, patch, profile, attributes или fields. Неизмененные поля просто не включай в JSON.',
    `Поля профиля, которые можно менять через tool: ${editableFields.map((field) => field.key).join(', ') || 'нет'}.`,
    `Не предлагай через tool поля, которых нет в этом списке. Если нужного поля нет, обсуди это текстом.`,
    'Активные поля профиля и правила заполнения:',
    formatProfileFieldHints(profile.fields),
    'Когда предлагаешь правку через tool, возвращай только этот JSON tool-call без Markdown-заборов, без поясняющего текста и без второй обычной версии ответа.',
    'Поля карточки пиши compact tag-list через "; ", кроме description и extras, где допустима короткая проза.',
    'visual пиши как SD-friendly location visual prompt: конкретные видимые признаки места, не психологическая или литературная оценка.',
    'visual: материалы, форма, архитектура, природное окружение, освещение, погода, состояние, заметные объекты. Пример: "старый деревянный дом; широкая веранда; облупившаяся голубая краска; заросший яблоневый сад".',
    'Не пиши в visual абстрактные оценки, сюжетную функцию, атмосферу, секреты или выводы без видимого проявления. Атмосферу держи в atmosphere, функцию в function.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Текущая карточка локации:',
    truncateProfileForPrompt(JSON.stringify(flattenProfileForPrompt(profile), null, 2)),
  ].join('\n\n');
}

function flattenProfileForPrompt(profile: StoryCharacterAssistantProfile): Record<string, string> {
  return {
    displayName: profile.displayName,
    refSlug: profile.refSlug,
    name: profile.name,
    description: profile.description,
    status: profile.status,
    importance: profile.importance,
    visibility: profile.visibility,
    ...profile.profile,
  };
}

function flattenAgentForPrompt(
  agent: StoryCharacterAssistantProfile['agent'],
): Record<string, string | boolean> {
  return {
    boundaries: agent?.boundariesText ?? '',
    displayName: agent?.displayName ?? '',
    enabled: agent?.enabled ?? false,
    goals: agent?.goalsText ?? '',
    publicPersona: agent?.publicPersona ?? '',
  };
}

function createCharacterToolExample(
  editableFields: readonly StoryCharacterAssistantProfileField[],
): string {
  const editableFieldExample = Object.fromEntries(
    editableFields.map((field) => [field.key, '...']),
  );

  return JSON.stringify({
    tool: CHARACTER_PROFILE_PATCH_TOOL_NAME,
    summary: 'короткое описание',
    name: '...',
    description: '...',
    status: 'draft|candidate|confirmed',
    importance: '0-5',
    visibility: 'assistant-visible|user-visible|private',
    ...editableFieldExample,
  });
}

function createCharacterAgentToolExample(): string {
  return JSON.stringify({
    tool: CHARACTER_AGENT_PATCH_TOOL_NAME,
    summary: 'короткое описание',
    enabled: true,
    displayName: '...',
    publicPersona: '...',
    goals: ['...'],
    boundaries: ['...'],
    privateNotes: '...',
  });
}

function createGroupToolExample(
  editableFields: readonly StoryCharacterAssistantProfileField[],
): string {
  const editableFieldExample = Object.fromEntries(
    editableFields.map((field) => [field.key, '...']),
  );

  return JSON.stringify({
    tool: GROUP_PROFILE_PATCH_TOOL_NAME,
    summary: 'короткое описание',
    name: '...',
    description: '...',
    status: 'draft|candidate|confirmed',
    visibility: 'assistant-visible|user-visible|private',
    ...editableFieldExample,
  });
}

function createLocationToolExample(
  editableFields: readonly StoryCharacterAssistantProfileField[],
): string {
  const editableFieldExample = Object.fromEntries(
    editableFields.map((field) => [field.key, '...']),
  );

  return JSON.stringify({
    tool: LOCATION_PROFILE_PATCH_TOOL_NAME,
    summary: 'короткое описание',
    name: '...',
    description: '...',
    status: 'draft|candidate|confirmed',
    visibility: 'assistant-visible|user-visible|private',
    ...editableFieldExample,
  });
}

function truncateProfileForPrompt(profileJson: string): string {
  if (profileJson.length <= CHARACTER_PROFILE_PROMPT_LIMIT) {
    return profileJson;
  }

  return `${profileJson.slice(0, CHARACTER_PROFILE_PROMPT_LIMIT)}\n\n[карточка обрезана для системного промпта]`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

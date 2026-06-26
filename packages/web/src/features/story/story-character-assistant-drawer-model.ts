import { mergeMessage } from '@features/chat/chat-message-model';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  formatStoryProfileFieldPromptBlock,
  type StoryProfilePromptJsonValue,
} from '@shared/story-profile-field-prompts';
import {
  CHARACTER_AGENT_PATCH_TOOL_NAME,
  CHARACTER_BELIEF_PATCH_TOOL_NAME,
  CHARACTER_CONTEXT_REQUEST_TOOL_NAME,
  CHARACTER_PROFILE_PATCH_TOOL_NAME,
  parseCharacterAgentPatchToolCall,
  parseCharacterBeliefPatchToolCall,
  parseCharacterContextRequestToolCall,
  parseCharacterProfilePatchToolCall,
  type CharacterAgentPatchToolCall,
  type CharacterBeliefPatchToolCall,
  type CharacterContextRequestToolCall,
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
export type EntityBeliefPatchToolCall = CharacterBeliefPatchToolCall;
export type EntityContextRequestToolCall = CharacterContextRequestToolCall;

/** A lightweight roster line for another project entity — name/ref/kind only, no attributes. */
export type CharacterAssistantRosterEntry = {
  readonly kindId: string;
  readonly label: string;
  readonly refSlug: string;
  readonly summary: string;
};

/** Full detail of one requested entity (resolved by the drawer when the assistant pulls it). */
export type CharacterAssistantEntityDetail = {
  readonly attributes: Readonly<Record<string, string>>;
  readonly kindId: string;
  readonly label: string;
  readonly refSlug: string;
  readonly summary: string;
  readonly visibility: string;
};

/**
 * Optional context threaded into the character prompt. `roster` lists the OTHER entities (compact)
 * so the assistant knows what exists; `draftAvailable` tells it the project draft can be pulled.
 * Both detail levels are fetched on demand via the request_context tool.
 */
export type CharacterAssistantExtraContext = {
  readonly draftAvailable: boolean;
  readonly roster: readonly CharacterAssistantRosterEntry[];
};

export type StoryCharacterAssistantAgentProfile = {
  readonly boundariesText: string;
  readonly displayName: string;
  readonly enabled: boolean;
  readonly goalsText: string;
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
const CHARACTER_ROSTER_LIMIT = 40;
const CHARACTER_ROSTER_SUMMARY_LIMIT = 160;
const CHARACTER_CONTEXT_DRAFT_LIMIT = 8000;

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
  context?: CharacterAssistantExtraContext,
): string {
  if (assistantKind === 'group') {
    return buildGroupAssistantPrompt(project, profile);
  }

  if (assistantKind === 'location') {
    return buildLocationAssistantPrompt(project, profile);
  }

  return buildCharacterAssistantPrompt(project, profile, context);
}

export function parseEntityContextRequestToolCall(
  assistantKind: EntityAssistantKind,
  content: string,
): EntityContextRequestToolCall | null {
  if (assistantKind !== 'character') {
    return null;
  }

  return parseCharacterContextRequestToolCall(content);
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

export function parseEntityBeliefPatchToolCall(
  assistantKind: EntityAssistantKind,
  content: string,
): EntityBeliefPatchToolCall | null {
  if (assistantKind !== 'character') {
    return null;
  }

  return parseCharacterBeliefPatchToolCall(content);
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
  context?: CharacterAssistantExtraContext,
): string {
  const editableFields = profile.fields;

  return [
    'Ты AI ассистент карточки персонажа интерактивной истории.',
    'Работай в одном чате: можешь обсуждать персонажа обычным текстом или предлагать структурные правки его карточки через tool.',
    `Если пользователь просит совет, анализ, вопросы, варианты, проверку логики или данных недостаточно для изменения карточки - отвечай обычным текстом и не вызывай ${CHARACTER_PROFILE_PATCH_TOOL_NAME}.`,
    `Если пользователь явно просит заполнить, настроить, изменить или дополнить агента персонажа - предлагай правку только через tool ${CHARACTER_AGENT_PATCH_TOOL_NAME}.`,
    `Tool ${CHARACTER_AGENT_PATCH_TOOL_NAME} принимает только плоский JSON: ${createCharacterAgentToolExample()}.`,
    'Конфигурация агента содержит только оркестрационные ручки: enabled - включён ли агент, displayName - отображаемое имя, goals - цели агента построчно, boundaries - ограничения построчно. Характер, внешность, секреты и манера речи задаются ПОЛЯМИ карточки (атрибутами), а не конфигом агента.',
    `Если пользователь явно просит изменить, заполнить, обновить, переписать или дополнить поля карточки персонажа - предлагай правку только через tool ${CHARACTER_PROFILE_PATCH_TOOL_NAME}.`,
    `Не вызывай ${CHARACTER_PROFILE_PATCH_TOOL_NAME} по умолчанию. Tool нужен только для конкретного изменения полей карточки, а не для каждого ответа.`,
    `Tool ${CHARACTER_PROFILE_PATCH_TOOL_NAME} принимает только плоский JSON: ${createCharacterToolExample(editableFields)}.`,
    'Не используй вложенные arguments, patch, profile, attributes или fields. Неизмененные поля просто не включай в JSON.',
    `Поля профиля, которые можно менять через tool: ${editableFields.map((field) => field.key).join(', ') || 'нет'}.`,
    `Не предлагай через tool поля, которых нет в этом списке. Если нужного поля нет, обсуди это текстом.`,
    'visibility — видимость карточки целиком. fieldVisibility — видимость ОТДЕЛЬНЫХ полей: {"ключ":"private|public"}. private = другие персонажи не знают это поле, пока не узнают по сюжету (секрет); public = знают все присутствующие. Помечай секреты (цели, страхи, тайны) как private, когда заполняешь или меняешь их.',
    `Атрибуты карточки (T1) — это ОБЪЕКТИВНЫЕ факты о самом персонаже. Если же речь о том, что ЭТОТ персонаж ДУМАЕТ/ЗНАЕТ о ДРУГОМ (его мнение, в т.ч. возможно ошибочное), это убеждение (T3) — НЕ пиши его в атрибуты, предлагай отдельным tool ${CHARACTER_BELIEF_PATCH_TOOL_NAME}.`,
    `Tool ${CHARACTER_BELIEF_PATCH_TOOL_NAME} принимает плоский JSON: ${createCharacterBeliefToolExample()}. target — имя или refSlug другого персонажа; belief — что этот персонаж о нём думает (может быть неверным); aboutAttribute — ключ атрибута цели, если убеждение о конкретном атрибуте (иначе опусти); confidence — 0..1. Пустой belief очищает убеждение.`,
    ...buildCharacterContextAccessLines(context),
    'Активные поля профиля и правила заполнения:',
    formatProfileFieldHints(profile.fields),
    'Когда предлагаешь правку через tool, возвращай только этот JSON tool-call без Markdown-заборов, без поясняющего текста и без второй обычной версии ответа.',
    'Поля карточки пиши compact tag-list через "; ", кроме description и extras, где допустима короткая проза.',
    'appearance и clothing пиши как SD-friendly visual prompt: конкретные видимые признаки и предметы, не психологическая или литературная оценка.',
    'appearance: телосложение, рост, волосы (цвет/длина/форма), глаза (цвет/форма), кожа, лицо, шрамы, татуировки, осанка. Пример: "худощавое телосложение; русые взъерошенные волосы; карие глаза; загорелая кожа; острый подбородок".',
    'Не пиши в appearance абстрактные оценки, психологические состояния, сюжетные выводы и косвенные формулировки возраста. Возраст всегда пиши только в поле age.',
    'clothing: конкретная одежда, обувь, аксессуары, цвет, материал, степень износа. Пример: "выцветшая синяя футболка; джинсовые шорты; старые кеды; красная заколка". Не пиши общую оценку стиля без предметов.',
    `Проект: ${JSON.stringify(project.title)}.`,
    ...buildCharacterRosterLines(context),
    'Текущая карточка персонажа:',
    truncateProfileForPrompt(JSON.stringify(flattenProfileForPrompt(profile), null, 2)),
    'Текущая конфигурация агента персонажа:',
    JSON.stringify(flattenAgentForPrompt(profile.agent), null, 2),
  ].join('\n\n');
}

function buildCharacterContextAccessLines(
  context: CharacterAssistantExtraContext | undefined,
): string[] {
  if (context === undefined) {
    return [];
  }

  const sources: string[] = [];

  if (context.draftAvailable) {
    sources.push('черновик/сеттинг истории');
  }

  if (context.roster.length > 0) {
    sources.push('полные карточки других сущностей (персонажи, локации, группы и т.п.)');
  }

  if (sources.length === 0) {
    return [];
  }

  return [
    `Если для ответа не хватает данных, ты можешь запросить дополнительный контекст через tool ${CHARACTER_CONTEXT_REQUEST_TOOL_NAME}. Доступно: ${sources.join('; ')}.`,
    `Tool ${CHARACTER_CONTEXT_REQUEST_TOOL_NAME} принимает плоский JSON: ${createCharacterContextRequestToolExample()}. draft:true — прислать черновик истории; entities — массив refSlug или имён нужных сущностей; ["*"] — прислать все. Запрошенные данные придут отдельным сообщением, после чего продолжай ответ.`,
    'Запрашивай контекст только когда он действительно нужен для текущего запроса, и бери минимум необходимого — у модели ограниченный контекст. Не запрашивай то, что уже есть в этом промпте.',
  ];
}

function buildCharacterRosterLines(context: CharacterAssistantExtraContext | undefined): string[] {
  if (context === undefined || context.roster.length === 0) {
    return [];
  }

  return [
    'Другие сущности проекта (только обзор; детали — через request_context):',
    context.roster
      .slice(0, CHARACTER_ROSTER_LIMIT)
      .map((entry) => {
        const summary = entry.summary.trim();
        const summaryText = summary.length > 0 ? ` — ${truncateRosterSummary(summary)}` : '';

        return `- ${entry.label} (${entry.refSlug}, ${entry.kindId})${summaryText}`;
      })
      .join('\n'),
  ];
}

/**
 * Pure formatter for the follow-up message that carries fetched context back to the assistant. The
 * drawer resolves the requested draft/entities against live project data and calls this to build the
 * message body.
 */
export function formatCharacterContextResponse(input: {
  readonly draftMarkdown: string | null;
  readonly entities: readonly CharacterAssistantEntityDetail[];
  readonly missing: readonly string[];
}): string {
  const sections: string[] = ['[Контекст по запросу ассистента]'];

  if (input.draftMarkdown !== null) {
    const draft = input.draftMarkdown.trim();

    sections.push(
      draft.length > 0
        ? `## Черновик/сеттинг истории\n${truncateContextDraft(draft)}`
        : '## Черновик/сеттинг истории\nЧерновик пуст.',
    );
  }

  for (const entity of input.entities) {
    const lines = [`## ${entity.label} (${entity.refSlug}, ${entity.kindId})`];
    const summary = entity.summary.trim();

    if (summary.length > 0) {
      lines.push(`Описание: ${summary}`);
    }

    const attributeLines = Object.entries(entity.attributes)
      .map(([key, value]) => [key, value.trim()] as const)
      .filter(([, value]) => value.length > 0)
      .map(([key, value]) => `- ${key}: ${value}`);

    if (attributeLines.length > 0) {
      lines.push(attributeLines.join('\n'));
    }

    lines.push(`Видимость: ${entity.visibility}`);
    sections.push(lines.join('\n'));
  }

  if (input.missing.length > 0) {
    sections.push(`Не найдены сущности: ${input.missing.join(', ')}.`);
  }

  if (input.draftMarkdown === null && input.entities.length === 0 && input.missing.length === 0) {
    sections.push('Запрошенный контекст недоступен.');
  }

  return sections.join('\n\n');
}

function createCharacterContextRequestToolExample(): string {
  return JSON.stringify({
    tool: CHARACTER_CONTEXT_REQUEST_TOOL_NAME,
    summary: 'зачем нужен контекст',
    draft: true,
    entities: ['CH_ANNA_1'],
  });
}

function truncateRosterSummary(summary: string): string {
  return summary.length <= CHARACTER_ROSTER_SUMMARY_LIMIT
    ? summary
    : `${summary.slice(0, CHARACTER_ROSTER_SUMMARY_LIMIT)}…`;
}

function truncateContextDraft(draft: string): string {
  return draft.length <= CHARACTER_CONTEXT_DRAFT_LIMIT
    ? draft
    : `${draft.slice(0, CHARACTER_CONTEXT_DRAFT_LIMIT)}\n\n[черновик обрезан]`;
}

function buildGroupAssistantPrompt(
  project: StoryProject,
  profile: StoryCharacterAssistantProfile,
): string {
  const editableFields = profile.fields;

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
  const editableFields = profile.fields;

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
    fieldVisibility: { goals: 'private' },
    ...editableFieldExample,
  });
}

function createCharacterAgentToolExample(): string {
  return JSON.stringify({
    tool: CHARACTER_AGENT_PATCH_TOOL_NAME,
    summary: 'короткое описание',
    enabled: true,
    displayName: '...',
    goals: ['...'],
    boundaries: ['...'],
  });
}

function createCharacterBeliefToolExample(): string {
  return JSON.stringify({
    tool: CHARACTER_BELIEF_PATCH_TOOL_NAME,
    summary: 'короткое описание',
    target: 'CH_OTHER_1',
    aboutAttribute: 'age',
    belief: 'что этот персонаж думает о цели',
    confidence: 0.7,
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

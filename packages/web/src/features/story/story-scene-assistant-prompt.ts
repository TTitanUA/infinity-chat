import type { IpcResponse } from '@shared/ipc';
import { SCENE_PROFILE_PATCH_TOOL_NAME } from './story-scene-assistant-tools';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

const SCENE_ASSISTANT_PROMPT_LIMIT = 18000;

export type StorySceneAssistantProfile = {
  readonly availableCharacters?: readonly {
    readonly label: string;
    readonly refSlug: string;
    readonly summary: string;
  }[];
  readonly availableLocations?: readonly {
    readonly label: string;
    readonly refSlug: string;
    readonly summary: string;
  }[];
  readonly entityReferenceDirectory: string;
  readonly location: string;
  readonly openingSituation: string;
  readonly participantsText: string;
  readonly playerRoleRefSlug: string | null;
  readonly playerRoleInstructions: string;
  readonly playerRoleLabel: string;
  readonly playerRoleMode: string;
  readonly possibleDevelopmentsText: string;
  readonly projectTitle: string;
  readonly sceneId: string;
  readonly softLengthNote: string;
  readonly softLengthValue: string;
  readonly title: string;
};

export function buildSceneAssistantPrompt(
  project: StoryProject,
  profile: StorySceneAssistantProfile,
): string {
  return [
    'Ты AI ассистент редактора сцены интерактивной истории.',
    'Работай в одном чате: можешь обсуждать сцену обычным текстом или предлагать структурные правки через tool.',
    `Если пользователь просит совет, анализ, вопросы, варианты или данных недостаточно для изменения сцены - отвечай обычным текстом и не вызывай ${SCENE_PROFILE_PATCH_TOOL_NAME}.`,
    `Если пользователь явно просит изменить, заполнить, обновить, переписать или дополнить поля сцены - предлагай правку только через tool ${SCENE_PROFILE_PATCH_TOOL_NAME}.`,
    `Не вызывай ${SCENE_PROFILE_PATCH_TOOL_NAME} по умолчанию. Tool нужен только для конкретного изменения полей сцены.`,
    `Tool ${SCENE_PROFILE_PATCH_TOOL_NAME} принимает только плоский JSON: ${createSceneToolExample()}.`,
    'Не используй вложенные arguments, patch, sceneSetup или fields. Неизмененные поля просто не включай в JSON.',
    'Когда предлагаешь правку через tool, возвращай только этот JSON tool-call без Markdown-заборов, без поясняющего текста и без второй обычной версии ответа.',
    'Сцена - это подготовка будущего игрового эпизода: место, участники, стартовая ситуация, возможные ходы, мягкая длина и роль игрока.',
    'Если пользователь просит создать, заполнить или собрать сцену с нуля, заполни все поля карточки сцены, когда для этого есть данные: title, locationRefSlug, actorControllers, openingSituation, possibleDevelopmentsText, softLengthValue/softLengthNote и роль игрока.',
    'Роль игрока настраивается на уровне сцены и может меняться по ходу игры. Не делай ее глобальной настройкой проекта.',
    'Для ссылок на персонажей и локации используй только refSlug из справочника сущностей, например CH_MAKSIM_1 или LC_DOM_1. Не используй UUID или внутренние id.',
    'Место сцены передавай через locationRefSlug. Не записывай LC_* код в поле location.',
    'Предпочтительно назначай контроллеров через actorControllers: [{refSlug, controller}], где controller только player или ai-personal. Можно использовать краткие алиасы playerActorRefSlug и aiActorRefSlugs.',
    'Все AI-персонажи сцены - это участники с контроллером ai-personal; отдельного списка NPC-агентов нет. Участников можно передавать через совместимый participantRefSlugs, роль игрока - через совместимый playerRoleRefSlug.',
    'playerRoleMode: character - игрок управляет выбранным персонажем; director - игрок направляет постановку, не получая тела конкретного персонажа. Режим не выбирается отдельно: он всегда следует автоматически из того, выбран ли персонаж роли игрока (playerRoleRefSlug/actorControllers с controller player).',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Справочник сущностей:',
    profile.entityReferenceDirectory || 'Нет доступных сущностей.',
    'Текущая сцена:',
    truncateForPrompt(JSON.stringify(profile, null, 2)),
  ].join('\n\n');
}

function createSceneToolExample(): string {
  return JSON.stringify({
    tool: SCENE_PROFILE_PATCH_TOOL_NAME,
    summary: 'короткое описание',
    title: '...',
    locationRefSlug: 'LC_POEZD_1',
    actorControllers: [
      { refSlug: 'CH_MAKSIM_1', controller: 'player' },
      { refSlug: 'CH_ALINA_1', controller: 'ai-personal' },
    ],
    playerActorRefSlug: 'CH_MAKSIM_1',
    aiActorRefSlugs: ['CH_ALINA_1'],
    participantRefSlugs: ['CH_MAKSIM_1', 'CH_ALINA_1'],
    openingSituation: '...',
    possibleDevelopmentsText: 'вариант 1\nвариант 2',
    softLengthValue: '8',
    softLengthNote: 'примерно 8 ходов',
    playerRoleMode: 'character|director',
    playerRoleRefSlug: 'CH_MAKSIM_1',
    playerRoleLabel: '...',
    playerRoleInstructions: '...',
  });
}

function truncateForPrompt(profileJson: string): string {
  if (profileJson.length <= SCENE_ASSISTANT_PROMPT_LIMIT) {
    return profileJson;
  }

  return `${profileJson.slice(0, SCENE_ASSISTANT_PROMPT_LIMIT)}\n\n[сцена обрезана для системного промпта]`;
}

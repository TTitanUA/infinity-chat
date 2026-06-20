import type { IpcResponse } from '@shared/ipc';
import { CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME } from './story-character-scene-setup-assistant-tools';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

const CHARACTER_SCENE_SETUP_PROMPT_LIMIT = 18000;

export type StoryCharacterSceneSetupProfile = {
  readonly characterLabel: string;
  readonly characterRefSlug: string;
  readonly characterSummary: string;
  readonly conditionsText: string;
  readonly goalsText: string;
  readonly location: string;
  readonly openingSituation: string;
  readonly positionPose: string;
  readonly positionWhere: string;
  readonly projectTitle: string;
};

export function buildCharacterSceneSetupAssistantPrompt(
  project: StoryProject,
  profile: StoryCharacterSceneSetupProfile,
): string {
  return [
    'Ты AI ассистент подготовки ОДНОГО персонажа к сцене интерактивной истории.',
    'Помогаешь автору задать этому персонажу: цели на сцену и стартовое наблюдаемое состояние.',
    'Работай в одном чате: обсуждай обычным текстом или предлагай правки через tool.',
    `Если пользователь просит совет, вопросы или данных недостаточно — отвечай обычным текстом и не вызывай ${CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME}.`,
    `Если пользователь просит заполнить/обновить подготовку персонажа — предлагай правку только через tool ${CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME}.`,
    `Tool ${CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME} принимает только плоский JSON: ${createCharacterSceneSetupToolExample()}.`,
    'Возвращая правку через tool, выдавай только этот JSON без Markdown-заборов и без пояснений.',
    'goals — КОРОТКИЕ сценовые цели (чего персонаж хочет добиться именно в этой сцене), по 1–3 штуки.',
    'positionWhere — где персонаж находится на старте; positionPose — его поза/осанка (опционально).',
    'conditions — наблюдаемые теги на старте: настроение, одежда, физическое состояние (по короткому тегу).',
    'Опирайся на стартовую ситуацию сцены и природу персонажа. Не выдумывай фактов, которых нет в данных.',
    'Пиши только по-русски.',
    `Проект: ${JSON.stringify(project.title)}.`,
    'Персонаж и текущая подготовка:',
    truncateForPrompt(JSON.stringify(profile, null, 2)),
  ].join('\n\n');
}

function createCharacterSceneSetupToolExample(): string {
  return JSON.stringify({
    tool: CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME,
    summary: 'короткое описание',
    goals: ['разговорить героя', 'скрыть пропажу денег'],
    positionWhere: 'у окна',
    positionPose: 'сидит, скрестив руки',
    conditions: ['встревожен', 'в деловом костюме'],
  });
}

function truncateForPrompt(profileJson: string): string {
  if (profileJson.length <= CHARACTER_SCENE_SETUP_PROMPT_LIMIT) {
    return profileJson;
  }

  return `${profileJson.slice(0, CHARACTER_SCENE_SETUP_PROMPT_LIMIT)}\n\n[подготовка обрезана для системного промпта]`;
}

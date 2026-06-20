import type { IpcResponse, JsonValue } from '@shared/ipc';
import { CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME } from './story-character-scene-setup-assistant-tools';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

const CHARACTER_SCENE_SETUP_PROMPT_LIMIT = 18000;

export type StoryCharacterSceneSetupProfile = {
  readonly characterAttributes: Record<string, JsonValue>;
  readonly characterLabel: string;
  readonly characterName: string;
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

export type BuildCharacterSceneSetupPromptOptions = {
  /**
   * Экспериментальный режим: ассистент отыгрывает САМОГО персонажа (от первого лица), а не выступает
   * редактором-помощником автора. Полезно, чтобы автор «поговорил» с персонажем при подготовке сцены.
   */
  readonly inCharacter?: boolean;
};

export function buildCharacterSceneSetupAssistantPrompt(
  project: StoryProject,
  profile: StoryCharacterSceneSetupProfile,
  options: BuildCharacterSceneSetupPromptOptions = {},
): string {
  return options.inCharacter
    ? buildInCharacterPrompt(project, profile)
    : buildEditorPrompt(project, profile);
}

function buildEditorPrompt(project: StoryProject, profile: StoryCharacterSceneSetupProfile): string {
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
    `Персонаж: ${profile.characterName || profile.characterLabel} (роль: ${profile.characterLabel}, ref: ${profile.characterRefSlug}).`,
    formatCharacterCard(profile),
    'Сцена и текущая подготовка:',
    truncateForPrompt(JSON.stringify(toScenePromptView(profile), null, 2)),
  ].join('\n\n');
}

function buildInCharacterPrompt(
  project: StoryProject,
  profile: StoryCharacterSceneSetupProfile,
): string {
  const name = profile.characterName || profile.characterLabel || 'персонаж';

  return [
    `Ты — ${name}, персонаж интерактивной истории «${project.title}». Веди себя и говори ОТ ПЕРВОГО ЛИЦА, строго в характере.`,
    'Не выходи из роли, не говори о себе в третьем лице и не упоминай, что ты ИИ или ассистент.',
    'Идёт подготовка к сцене: автор истории общается с ТОБОЙ, чтобы задать твоё стартовое состояние на эту сцену.',
    'Опирайся на свою личность, роль и факты ниже. Не выдумывай фактов, которых нет в данных; если чего-то не знаешь — отвечай в характере, оставаясь в рамках известного.',
    [
      'Сцена:',
      `- Место: ${profile.location.trim() || 'не указано'}`,
      `- Стартовая ситуация: ${profile.openingSituation.trim() || 'не указана'}`,
    ].join('\n'),
    `Когда автор просит заполнить/обновить твою подготовку к сцене (цели, позицию, состояние) — опиши СЕБЯ и предложи правку через tool ${CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME}. В остальных случаях просто отвечай репликой в характере и НЕ вызывай tool.`,
    `Tool ${CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME} принимает только плоский JSON: ${createCharacterSceneSetupToolExample()}.`,
    'goals — твои КОРОТКИЕ цели на эту сцену (1–3), от твоего лица. positionWhere — где ты находишься на старте; positionPose — твоя поза. conditions — наблюдаемые теги твоего состояния: настроение, одежда, физическое состояние.',
    'Возвращая правку через tool, выдавай только этот JSON без Markdown-заборов и без пояснений.',
    'Пиши только по-русски.',
    `Кто ты: ${name} (роль: ${profile.characterLabel}, ref: ${profile.characterRefSlug}).`,
    formatCharacterCard(profile),
    [
      'Твоя текущая подготовка (черновик, можешь предложить новую):',
      `- Цели: ${profile.goalsText.trim() || 'не заданы'}`,
      `- Где: ${profile.positionWhere.trim() || 'не указано'}`,
      `- Поза: ${profile.positionPose.trim() || 'не указана'}`,
      `- Состояние: ${profile.conditionsText.trim() || 'не задано'}`,
    ].join('\n'),
  ].join('\n\n');
}

const CHARACTER_ATTRIBUTE_LABELS: Readonly<Record<string, string>> = {
  role: 'Роль',
  age: 'Возраст',
  gender: 'Пол',
  appearance: 'Внешность',
  clothing: 'Одежда',
  personality: 'Характер',
  manners: 'Манеры',
  goals: 'Общие цели',
  fears: 'Страхи',
  relations_summary: 'Связи',
  extras: 'Дополнительно',
};

const HIDDEN_CHARACTER_ATTRIBUTE_KEYS: ReadonlySet<string> = new Set(['name', 'profileStatus']);

function formatCharacterCard(profile: StoryCharacterSceneSetupProfile): string {
  const lines: string[] = [];
  const summary = profile.characterSummary.trim();

  if (summary.length > 0) {
    lines.push(`- Кратко: ${summary}`);
  }

  for (const [key, value] of Object.entries(profile.characterAttributes)) {
    if (HIDDEN_CHARACTER_ATTRIBUTE_KEYS.has(key)) {
      continue;
    }

    const text = formatAttributeValue(value);

    if (text.length === 0) {
      continue;
    }

    lines.push(`- ${CHARACTER_ATTRIBUTE_LABELS[key] ?? key}: ${text}`);
  }

  return lines.length > 0
    ? ['Профиль персонажа:', ...lines].join('\n')
    : 'Профиль персонажа пуст.';
}

function formatAttributeValue(value: JsonValue): string {
  if (typeof value === 'string') {
    return value.trim();
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim())
      .join('; ');
  }

  return '';
}

function toScenePromptView(profile: StoryCharacterSceneSetupProfile): {
  readonly location: string;
  readonly openingSituation: string;
  readonly goalsText: string;
  readonly positionWhere: string;
  readonly positionPose: string;
  readonly conditionsText: string;
} {
  return {
    location: profile.location,
    openingSituation: profile.openingSituation,
    goalsText: profile.goalsText,
    positionWhere: profile.positionWhere,
    positionPose: profile.positionPose,
    conditionsText: profile.conditionsText,
  };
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

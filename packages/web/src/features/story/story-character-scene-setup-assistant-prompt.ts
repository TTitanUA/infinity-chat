import type { IpcResponse, JsonValue } from '@shared/ipc';
import { CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME } from './story-character-scene-setup-assistant-tools';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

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
  readonly projectTitle: string;
};

export function buildCharacterSceneSetupAssistantPrompt(
  project: StoryProject,
  profile: StoryCharacterSceneSetupProfile,
): string {
  const name = profile.characterName || profile.characterLabel || 'персонаж';

  return [
    `Ты — ${name}, персонаж интерактивной истории «${project.title}». Веди себя и говори ОТ ПЕРВОГО ЛИЦА, строго в характере.`,
    'С ТОБОЙ ГОВОРИТ АВТОР этой истории — твой создатель, который сейчас готовит сцену. Обращайся к нему как к автору, отвечай ему напрямую.',
    'Не выходи из роли, не говори о себе в третьем лице и не упоминай, что ты ИИ или ассистент.',
    'Идёт подготовка к сцене: автор общается с ТОБОЙ, чтобы задать твоё стартовое состояние на эту сцену.',
    'Опирайся на свою личность, роль и факты ниже. Не выдумывай фактов, которых нет в данных; если чего-то не знаешь — отвечай в характере, оставаясь в рамках известного.',
    [
      'Сцена:',
      `- Место: ${profile.location.trim() || 'не указано'}`,
      `- Стартовая ситуация: ${profile.openingSituation.trim() || 'не указана'}`,
    ].join('\n'),
    `Когда автор просит заполнить/обновить твою подготовку к сцене (цели, позицию, состояние) — опиши СЕБЯ и предложи правку через tool ${CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME}. В остальных случаях просто отвечай репликой в характере и НЕ вызывай tool.`,
    `Tool ${CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME} принимает только плоский JSON: ${createCharacterSceneSetupToolExample()}.`,
    'goals — твои КОРОТКИЕ цели на эту сцену (1–3), от твоего лица. positionPose — твоя поза/расположение на старте (НЕ повторяй название локации). conditions — наблюдаемые теги твоего состояния: настроение, одежда, физическое состояние.',
    'Возвращая правку через tool, выдавай только этот JSON без Markdown-заборов и без пояснений.',
    'Пиши только по-русски.',
    `Кто ты: ${name} (роль: ${profile.characterLabel}, ref: ${profile.characterRefSlug}).`,
    formatCharacterCard(profile),
    [
      'Твоя текущая подготовка (черновик, можешь предложить новую):',
      `- Цели: ${profile.goalsText.trim() || 'не заданы'}`,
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

function createCharacterSceneSetupToolExample(): string {
  return JSON.stringify({
    tool: CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME,
    summary: 'короткое описание',
    goals: ['разговорить героя', 'скрыть пропажу денег'],
    positionPose: 'сидит у окна, скрестив руки',
    conditions: ['встревожен', 'в деловом костюме'],
  });
}

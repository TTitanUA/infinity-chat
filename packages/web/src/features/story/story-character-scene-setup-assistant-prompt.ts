import type { IpcResponse, JsonValue } from '@shared/ipc';
import {
  CHARACTER_RECALL_TOOL_NAME,
  CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME,
} from './story-character-scene-setup-assistant-tools';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

// Срез знаний персонажа, собранный сервером (тот же, что у НПС в ходе): firewall-профиль +
// субъективка + связи + канон + сид-воспоминания (RAG). Источник — storyRuntime:getCharacterSceneKnowledge.
export type StoryCharacterSceneKnowledge = IpcResponse<'storyRuntime:getCharacterSceneKnowledge'>;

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
  // Пер-сценовые ручки актёра (миграция c8d8916f: инициатива/многословность/границы задаются в
  // диалоге подготовки). boundariesText — табу на сцену, персонаж их соблюдает и может предложить
  // новые; initiativeLabel/voiceLabel — человекочитаемые настройки поведения (осознанность, не
  // жёсткое ограничение стиля ответа в чате подготовки).
  readonly boundariesText: string;
  readonly initiativeLabel: string;
  readonly voiceLabel: string;
};

export function buildCharacterSceneSetupAssistantPrompt(
  project: StoryProject,
  profile: StoryCharacterSceneSetupProfile,
  knowledge?: StoryCharacterSceneKnowledge | null,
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
    `Как автор настроил тебя вести на этой сцене: инициатива — ${profile.initiativeLabel}; многословность реплик — ${profile.voiceLabel}. Учитывай это, оставаясь в характере (это про сцену; с автором сейчас говори свободно).`,
    'Строго соблюдай свои границы на сцену (табу ниже) — не нарушай их и не раскрывай запрещённого.',
    `Когда автор просит заполнить/обновить твою подготовку к сцене (цели, позицию, состояние, границы) — опиши СЕБЯ и предложи правку через tool ${CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME}. В остальных случаях просто отвечай репликой в характере и НЕ вызывай tool.`,
    `Tool ${CHARACTER_SCENE_SETUP_PATCH_TOOL_NAME} принимает только плоский JSON: ${createCharacterSceneSetupToolExample()}.`,
    'goals — твои КОРОТКИЕ цели на эту сцену (1–3), от твоего лица. positionPose — твоя поза/расположение на старте (НЕ повторяй название локации). conditions — наблюдаемые теги твоего состояния: настроение, одежда, физическое состояние. boundaries — твои табу на эту сцену (что НЕ делать/не раскрывать), 0–3.',
    `Если для ответа тебе нужно ВСПОМНИТЬ что-то, чего нет в фактах ниже (прошлые события, детали мира, отношения) — вызови tool ${CHARACTER_RECALL_TOOL_NAME} с запросом, и тебе подберут воспоминания из памяти истории. Не выдумывай вместо этого.`,
    `Tool ${CHARACTER_RECALL_TOOL_NAME} принимает только плоский JSON: ${createCharacterRecallToolExample()}.`,
    'Возвращая любой tool, выдавай только этот JSON без Markdown-заборов и без пояснений.',
    'Пиши только по-русски.',
    `Кто ты: ${name} (роль: ${profile.characterLabel}, ref: ${profile.characterRefSlug}).`,
    formatCharacterProfile(profile, knowledge),
    ...formatKnowledgeSections(knowledge),
    [
      'Твоя текущая подготовка (черновик, можешь предложить новую):',
      `- Цели: ${profile.goalsText.trim() || 'не заданы'}`,
      `- Поза: ${profile.positionPose.trim() || 'не указана'}`,
      `- Состояние: ${profile.conditionsText.trim() || 'не задано'}`,
      `- Границы (табу): ${profile.boundariesText.trim() || 'не заданы'}`,
    ].join('\n'),
  ].join('\n\n');
}

// Профиль: при наличии серверного firewall-среза (тот же, что видит НПС в ходе) — берём его;
// иначе фолбэк на карточку из сырых атрибутов диалога.
function formatCharacterProfile(
  profile: StoryCharacterSceneSetupProfile,
  knowledge: StoryCharacterSceneKnowledge | null | undefined,
): string {
  const serverProfile = knowledge?.profileContext?.trim();

  if (serverProfile !== undefined && serverProfile.length > 0) {
    return serverProfile;
  }

  return formatCharacterCard(profile);
}

// Серверные знания персонажа (субъективка / связи / канон / сид-воспоминания) — каждая непустая
// секция отдельным блоком. Память подаётся как «вспомнившееся», чтобы модель не зачитывала её прозой.
function formatKnowledgeSections(
  knowledge: StoryCharacterSceneKnowledge | null | undefined,
): string[] {
  if (knowledge === null || knowledge === undefined) {
    return [];
  }

  const sections: string[] = [];
  const subjective = knowledge.subjectiveContext?.trim();

  if (subjective !== undefined && subjective.length > 0) {
    sections.push(`Твоё внутреннее состояние (скрытое, не зачитывай прозой):\n${subjective}`);
  }

  if (knowledge.relationFacts.length > 0) {
    sections.push(
      ['Что ты знаешь о связях:', ...knowledge.relationFacts.map((fact) => `- ${fact}`)].join('\n'),
    );
  }

  const canon = knowledge.canonContext?.trim();

  if (canon !== undefined && canon.length > 0) {
    sections.push(canon);
  }

  if (knowledge.memories.length > 0) {
    sections.push(
      [
        'Воспоминания (подобраны из памяти истории по теме сцены):',
        ...knowledge.memories.map((memory) => `- ${memory}`),
      ].join('\n'),
    );
  }

  return sections;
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
    boundaries: ['не раскрывать своё прошлое'],
  });
}

function createCharacterRecallToolExample(): string {
  return JSON.stringify({
    tool: CHARACTER_RECALL_TOOL_NAME,
    query: 'что произошло между мной и Элидасом до этой сцены',
  });
}

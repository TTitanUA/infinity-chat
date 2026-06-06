import type { StoryCodexEntity } from './story-project-hub-map-model';
import {
  STORY_STORYLINE_NORMALIZE_TOOL_NAME,
  STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME,
  formatExistingNonStorylineNames,
  formatExistingStorylineNames,
  formatStoryProfileFieldsForPrompt,
  type StoryLayerExtractionCandidate,
  type StoryProfileFieldForPrompt,
  type StoryProject,
} from './story-project-hub-layer-prompt-utils';

export function createStorylineCandidateSearchSystemPrompt({
  draftMarkdown,
  entities,
  project,
}: {
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
}): string {
  const existingStorylines = formatExistingStorylineNames(entities);
  const existingNonStorylineEntities = formatExistingNonStorylineNames(entities);

  return [
    'Твоя задача - извлечь из черновика интерактивной истории возможные сюжетные линии.',
    'Это первый, черновой проход, поэтому не ограничивай себя слишком сильно в выборе кандидатов.',
    'Следуй не только буквальному тексту, но и логике истории в нем: конфликтам, тайнам, эмоциональным аркам, нерешенным вопросам и линиям последствий.',
    '',
    'Не возвращай JSON в этом проходе. Верни структурированный текст со списком кандидатов и основаниями.',
    'Сюжетные линии не являются персонажами, группами, локациями или каноном. Не превращай место, человека или факт в линию истории.',
    'Хорошая линия истории отвечает на вопрос: что будет развиваться через несколько сцен и почему игроку важно это отслеживать.',
    '',
    `Проект: ${project.title}`,
    `Существующие линии истории: ${existingStorylines || 'нет'}`,
    `Уже существующие персонажи, группы, локации и канон: ${existingNonStorylineEntities || 'нет'}`,
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

export function createStorylineCandidateValidationSystemPrompt({
  draftMarkdown,
  entities,
  project,
  scoutText,
}: {
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
  readonly scoutText: string;
}): string {
  const existingStorylines = formatExistingStorylineNames(entities);
  const existingNonStorylineEntities = formatExistingNonStorylineNames(entities);

  return [
    'Ты строгий валидатор и JSON-formatter для извлечения сюжетных линий из черновика истории.',
    'Это второй проход: на входе есть свободный текст первого прохода и полный черновик.',
    'Качество важнее скорости и экономии токенов. Семантические решения принимает модель, а не regex в коде.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_STORYLINE_VALIDATE_CANDIDATES_TOOL_NAME}",`,
    '  "summary": "коротко что исправил",',
    '  "candidates": [',
    '    {',
    '      "name": "название линии истории",',
    '      "label": "то же самое, что name",',
    '      "evidence": "почему это именно развивающаяся сюжетная линия"',
    '    }',
    '  ]',
    '}',
    '',
    'Правила валидации:',
    '- Проверь текстовых кандидатов первого прохода по черновику, исправь лишнее и верни финальный список для пользователя.',
    '- Если первый проход пропустил очевидную линию истории, можно добавить ее в финальный список.',
    '- Не создавай дублей существующих линий истории. Если линия уже есть, пропусти ее.',
    '- Не возвращай персонажей, группы, локации или факты канона как линии истории.',
    '- Кандидат вроде "Дом бабушки" является локацией, а не линией истории, если нет самостоятельного развивающегося конфликта вокруг дома.',
    '- Кандидат вроде "Максим", "Алина", "Семья Максима", "Деревня" или "Родители не едут" не является линией истории.',
    '- Линия может быть эмоциональной аркой, тайной, конфликтом, расследованием, долгим выбором, социальной динамикой или цепочкой последствий.',
    '- name и label должны совпадать. Не возвращай оценки уверенности, вероятности, баллы или проценты.',
    '- В candidates возвращай только name, label и evidence. Не вкладывай profile, attributes, relations или другие глубокие объекты.',
    '',
    `Проект: ${project.title}`,
    `Существующие линии истории: ${existingStorylines || 'нет'}`,
    `Уже существующие персонажи, группы, локации и канон: ${existingNonStorylineEntities || 'нет'}`,
    '',
    'Текстовый результат первого прохода:',
    scoutText.trim() || 'Первый проход не вернул текстовых кандидатов.',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

export function createStorylineProfileProseSystemPrompt({
  candidate,
  draftMarkdown,
  profileFields,
  project,
}: {
  readonly candidate: StoryLayerExtractionCandidate | null;
  readonly draftMarkdown: string;
  readonly profileFields: readonly StoryProfileFieldForPrompt[];
  readonly project: StoryProject;
}): string {
  return [
    'Ты AI-помощник слоя линий истории в Story Hub. Это третий, творческий проход.',
    'Сейчас нужно составить цельный профиль одной сюжетной линии в прозе на основании черновика и схемы полей.',
    '',
    'Не возвращай JSON в этом проходе. Пиши обычный текст, который потом будет нормализован отдельным строгим проходом.',
    'Можно аккуратно додумывать недостающие детали, если они логически следуют из черновика и помогают будущим сценам.',
    '',
    `Проект: ${project.title}`,
    `Линия истории: ${candidate === null ? 'первая выбранная линия' : candidate.name}`,
    `Основание: ${candidate === null ? 'нет' : candidate.evidence || candidate.label}`,
    '',
    'Поля, которые нужны карточке:',
    formatStoryProfileFieldsForPrompt(profileFields, 'quest'),
    '',
    'Рекомендации:',
    '- dramatic_question формулируй как открытый вопрос, который сцены будут постепенно проверять.',
    '- engine пиши как compact tag-list: конфликт, желание, тайна, давление или нерешенная проблема.',
    '- Отделяй stakes от engine: ставки показывают, что будет потеряно или выиграно.',
    '- beats пиши compact tag-list через "; ": старт, проверка, осложнение, перелом, возможный выход.',
    '- resolution_options фиксируй как варианты, а не единственный финал, если исход зависит от игрока.',
    '- related_entities перечисляй уже известные сущности, которые помогают привязать линию к карте.',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

export function createStorylineProfileNormalizationSystemPrompt({
  candidate,
  profileFields,
  profileProse,
}: {
  readonly candidate: StoryLayerExtractionCandidate;
  readonly profileFields: readonly StoryProfileFieldForPrompt[];
  readonly profileProse: string;
}): string {
  return [
    'Ты AI-тул слоя линий истории в Story Hub. Это четвертый, строгий проход: нормализовать готовую прозу в плоскую карточку для базы.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_STORYLINE_NORMALIZE_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_STORYLINE_NORMALIZE_TOOL_NAME}",`,
    '  "summary": "1 фраза для карточки",',
    '  "storyline": {',
    '    "name": "название линии истории",',
    '    "label": "короткая UI-метка",',
    '    "summary": "1 фраза о сути линии",',
    '    "dramatic_question": "какой вопрос линия должна проверить в сценах",',
    '    "engine": "конфликт; желание; тайна; давление",',
    '    "stakes": "что можно потерять; что можно обрести",',
    '    "entry_point": "с чего линия входит в историю",',
    '    "beats": "старт; проверка; осложнение; перелом; возможный выход",',
    '    "resolution_options": "мирное закрытие; болезненный разрыв; отложенная развязка",',
    '    "related_entities": "Максим; Алина; Дом бабушки",',
    '    "state": "черновик",',
    '    "extras": "сдержанные дополнительные заметки"',
    '  }',
    '}',
    '',
    'Правила структуры:',
    '- Не вкладывай arguments, profile, attributes, patch, relations или другие глубокие объекты. Допустима глубина только tool -> storyline -> scalar field.',
    '- Значения полей должны быть строками, числами или короткими списками строк. Если используешь список, он будет превращен в compact tags через "; ".',
    '- Не придумывай новую линию: нормализуй только указанного кандидата.',
    '- summary держи короткой, без длинной прозы.',
    `- name и label должны быть ровно ${JSON.stringify(candidate.name)}. Не переименовывай линию: приложение само решит отображение.`,
    '- sourceNodeId должен быть ровно sourceNodeId из примера, без изменений.',
    '- В JSON не возвращай storyLineProfileVersion и profileStatus: приложение добавит системные поля само.',
    '',
    'Доступные поля карточки:',
    formatStoryProfileFieldsForPrompt(profileFields, 'quest'),
    '',
    `Кандидат: ${candidate.name}`,
    `Основание: ${candidate.evidence || candidate.label}`,
    '',
    'Профиль в прозе:',
    profileProse,
  ].join('\n');
}

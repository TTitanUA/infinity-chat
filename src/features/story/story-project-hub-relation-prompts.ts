import type { IpcResponse } from '@shared/ipc';
import {
  formatStoryEntitiesForRelationPrompt,
  formatStoryRelationEntityReference,
} from './story-relation-prompt-formatters';
import {
  STORY_RELATIONS_VALIDATE_CANDIDATES_TOOL_NAME,
  type RelationExtractionCandidate,
} from './story-relation-ai-tools';
import {
  createRelationScoutCategoryRules,
  createRelationValidationCategoryRules,
  formatCanonRelationAuditMatrix,
  formatCharacterPairAuditMatrix,
  formatEntityLocationAuditMatrix,
  formatGroupMembershipAuditMatrix,
  formatGroupToGroupAuditMatrix,
  formatLocationTopologyAuditMatrix,
} from './story-project-hub-relation-prompt-rules';
import {
  formatRelationToolAllowedScope,
  isEntityInRelationToolFocus,
  type RelationScoutPassId,
  type RelationScoutResult,
  type RelationToolConfig,
} from './story-project-hub-relation-tools';
import type { StoryCodexEntity, StoryCodexRelation } from './story-project-hub-map-model';

type StoryProject = Pick<NonNullable<IpcResponse<'projects:get'>>, 'title'>;

export const STORY_RELATIONS_NORMALIZE_TOOL_NAME = 'relations.normalize_profile';

function formatRelationEntityReference(
  entity: Pick<StoryCodexEntity, 'attributes' | 'id' | 'kindId' | 'label' | 'refSlug'>,
): string {
  return formatStoryRelationEntityReference(entity);
}

export function createRelationCandidateSearchSystemPrompt({
  categoryId,
  draftMarkdown,
  entities,
  project,
  relationTool,
  relations,
}: {
  readonly categoryId: RelationScoutPassId;
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
  readonly relationTool: RelationToolConfig;
  readonly relations: readonly StoryCodexRelation[];
}): string {
  const categoryRules = createRelationScoutCategoryRules(categoryId, relationTool);

  return [
    'Твоя задача - извлечь из черновика интерактивной истории возможные связи.',
    `Режим тула связей: ${relationTool.id}`,
    `Тул: ${relationTool.buttonLabel}`,
    `Фокус тула: ${relationTool.description}`,
    `Допустимые пары этого тула: ${formatRelationToolAllowedScope(relationTool)}.`,
    `Категория прохода: ${categoryId}`,
    'Это первый, черновой проход. Не ограничивай себя слишком строго: финальная проверка будет отдельным проходом.',
    'Связь должна быть только между уже существующими сущностями из списка ниже. Новые сущности не создавай.',
    `Каждая полезная связь для этого запуска должна соответствовать этим парам: ${formatRelationToolAllowedScope(
      relationTool,
    )}.`,
    'Следуй не только буквальному тексту, но и логике истории в нем.',
    '',
    categoryRules.summary,
    ...categoryRules.rules,
    '',
    'Не возвращай JSON. Верни структурированный текст, удобный для последующего строгого форматирования.',
    '',
    'Формат ответа:',
    createRelationCandidateResponseExample(entities, relationTool, 'тип связи'),
    '  Почему это связь: коротко объясни роль отношения в истории.',
    '  Основание: фрагмент черновика или логика истории.',
    '  Сила: примерная оценка от -100 до 100, где минус конфликт, плюс близость/союз.',
    ...(categoryId === 'character_pair_audit'
      ? [
          '',
          'Дополнительный формат для матрицы пар:',
          `- KEEP: ${createRelationCandidateResponseExample(
            entities,
            relationTool,
            'тип связи',
          ).slice(2)}`,
          '  Почему это связь: коротко объясни роль отношения в истории.',
          '  Основание: фрагмент черновика или логика истории.',
          '  Сила: примерная оценка от -100 до 100.',
          `- SKIP: ${createRelationCandidateSkipExample(entities, relationTool)}`,
        ]
      : []),
    '',
    'Правила:',
    '- Ищи только отношения между уже существующими сущностями: персонажами, группами, локациями, фактами канона или другими сущностями кодекса.',
    '- Только между уже существующими сущностями: если участника нет в списке refSlug, связь не возвращай.',
    ...categoryRules.rules,
    '- Не возвращай связи с абстрактными участниками вроде "родители", если такой сущности нет в списке.',
    '- Не создавай дублей существующих связей.',
    '- Спорные, но логически полезные связи лучше включить и пометить как спорные: следующий проход отфильтрует лишнее.',
    '- Не описывай профиль связи подробно. Сейчас нужен только список возможных кандидатов и основания.',
    '',
    `Проект: ${project.title}`,
    ...(categoryId === 'group_membership_audit'
      ? [
          '',
          'Матрица персонаж ↔ группа для проверки:',
          formatGroupMembershipAuditMatrix(entities),
          '',
          'Работа с матрицей персонаж-группа:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первого найденного участника.',
          '- KEEP ставь для каждой устойчивой связи персонажа с группой: членство, лидерство, роль, зависимость, социальное давление.',
          '- SKIP ставь только когда черновик и логика истории не дают устойчивой связи персонажа с группой.',
        ]
      : []),
    ...(categoryId === 'group_to_group_audit'
      ? [
          '',
          'Матрица групп для проверки:',
          formatGroupToGroupAuditMatrix(entities),
          '',
          'Работа с матрицей групп:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первой найденной социальной связи.',
          '- KEEP ставь для устойчивых связей группа-группа: союз, конфликт, иерархия, давление, пересечение, социальная граница.',
          '- SKIP ставь только когда черновик и логика истории не дают устойчивой связи между группами.',
        ]
      : []),
    ...(categoryId === 'family_kinship_audit'
      ? [
          '',
          'Матрица родственных пар для проверки:',
          formatCharacterPairAuditMatrix(entities),
          '',
          'Работа с родственной матрицей:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первой найденной семейной связи.',
          '- KEEP ставь для каждой устойчивой родственной пары: супруги, брат/сестра, бабушка/дедушка ↔ внук/внучка, старший родственник ↔ ребенок.',
          '- Если из одной фразы следует несколько родственных пар, верни все пары отдельными строками.',
          '- SKIP ставь только когда черновик и логика истории не дают устойчивого родства.',
        ]
      : []),
    ...(categoryId === 'character_pair_audit'
      ? [
          '',
          'Матрица пар персонажей:',
          formatCharacterPairAuditMatrix(entities),
          '',
          'Работа с матрицей:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первой найденной связи.',
          '- KEEP ставь не только для романтики/конфликта: семейная пара, совместная опека, брат/сестра, старший родственник, постоянные спутники тоже полезные связи.',
          '- SKIP ставь для пар, где черновик и логика истории не дают устойчивой связи.',
        ]
      : []),
    ...(categoryId === 'entity_location_relations'
      ? [
          '',
          'Матрица персонаж/группа ↔ локация для проверки:',
          formatEntityLocationAuditMatrix(entities),
          '',
          'Работа с матрицей персонаж/группа-локация:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первого дома или первой базы.',
          '- KEEP ставь для каждой устойчивой связи: живет, гостит, бывает, работает, владеет, хранит вещи, использует как базу, стартует из этого места.',
          '- KEEP ставь и для бытовых связей без конфликта: место сна, еды, семейного быта, встреч, маршрута или регулярного присутствия.',
          '- SKIP ставь только когда черновик и логика истории не дают устойчивой связи сущности с локацией.',
        ]
      : []),
    ...(categoryId === 'location_topology'
      ? [
          '',
          'Матрица локаций для проверки:',
          formatLocationTopologyAuditMatrix(entities),
          '',
          'Работа с матрицей локаций:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первой очевидной пары.',
          '- KEEP ставь для устойчивой пространственной связи: находится в, часть, рядом, граница, маршрут, вход, путь, околица, база рядом с местом.',
          '- Если связь направленная, выбирай естественное направление: часть -> целое, дом -> деревня, поляна -> лес, тропа -> место назначения.',
          '- SKIP ставь только когда черновик и логика истории не дают пространственной связи между локациями.',
        ]
      : []),
    ...(categoryId === 'canon_relations'
      ? [
          '',
          'Матрица канон ↔ сущность для проверки:',
          formatCanonRelationAuditMatrix(entities),
          '',
          'Работа с матрицей канона:',
          '- Пройди матрицу сверху вниз. Не останавливайся после первой очевидной связи.',
          '- KEEP ставь для каждой устойчивой связи, где существующий факт канона объясняет, ограничивает или фиксирует существующую сущность.',
          '- KEEP ставь и для тихих установочных фактов: кто знает секрет, кто связан правилом, где действует традиция, на кого влияет запрет или стартовое ограничение.',
          '- SKIP ставь только когда черновик и логика истории не дают связи факта канона с этой сущностью.',
        ]
      : []),
    '',
    'Существующие сущности:',
    formatStoryEntitiesForRelationPrompt(entities),
    '',
    'Существующие связи:',
    formatExistingRelationsForPrompt(relations, entities) || 'нет',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

function createRelationCandidateResponseExample(
  entities: readonly StoryCodexEntity[],
  relationTool: RelationToolConfig,
  relationType: string,
): string {
  const [source, target] = findRelationExampleEntities(entities, relationTool);
  const exampleRelationType =
    relationType === 'тип связи' && relationTool.id === 'characters' ? 'брат/сестра' : relationType;

  if (source === undefined || target === undefined) {
    return `- Метка A (REF_SLUG_A) -> Метка B (REF_SLUG_B): ${exampleRelationType}`;
  }

  return `- ${formatRelationEntityReference(source)} -> ${formatRelationEntityReference(
    target,
  )}: ${exampleRelationType}`;
}

function createRelationCandidateSkipExample(
  entities: readonly StoryCodexEntity[],
  relationTool: RelationToolConfig,
): string {
  const [source, target] = findRelationExampleEntities(entities, relationTool);

  if (source === undefined || target === undefined) {
    return 'Метка A (REF_SLUG_A) <-> Метка B (REF_SLUG_B): почему отдельная связь не нужна.';
  }

  return `${formatRelationEntityReference(source)} <-> ${formatRelationEntityReference(
    target,
  )}: почему отдельная связь не нужна.`;
}

function findRelationExampleEntities(
  entities: readonly StoryCodexEntity[],
  relationTool: RelationToolConfig,
): readonly [StoryCodexEntity | undefined, StoryCodexEntity | undefined] {
  if (relationTool.id === 'entity-locations') {
    const actor = entities.find(
      (entity) => entity.kindId === 'character' || entity.kindId === 'faction',
    );
    const location = entities.find((entity) => entity.kindId === 'location');

    return [actor, location];
  }

  if (relationTool.id === 'location-topology') {
    const locations = entities.filter((entity) => entity.kindId === 'location');

    return [locations[0], locations.find((entity) => entity.id !== locations[0]?.id)];
  }

  const focusedEntities = entities.filter((entity) =>
    isEntityInRelationToolFocus(entity, relationTool),
  );

  return [
    focusedEntities[0],
    focusedEntities.find((entity) => entity.id !== focusedEntities[0]?.id),
  ];
}

export function createRelationCandidateValidationSystemPrompt({
  draftMarkdown,
  entities,
  project,
  relationTool,
  relations,
  scoutResults,
}: {
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
  readonly relationTool: RelationToolConfig;
  readonly relations: readonly StoryCodexRelation[];
  readonly scoutResults: readonly RelationScoutResult[];
}): string {
  return [
    'Ты строгий валидатор и JSON-formatter для извлечения связей из черновика истории.',
    'Это второй проход: на входе есть свободный текст первого прохода, справочник существующих refSlug и полный черновик.',
    'Качество важнее скорости и экономии токенов. Семантические решения принимает модель, а не regex в коде.',
    `Режим тула связей: ${relationTool.id}`,
    `Тул: ${relationTool.buttonLabel}`,
    `Фокус тула: ${relationTool.description}`,
    `Категории проходов этого запуска: ${relationTool.passIds.join(', ')}`,
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_RELATIONS_VALIDATE_CANDIDATES_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_RELATIONS_VALIDATE_CANDIDATES_TOOL_NAME}",`,
    '  "summary": "коротко что исправил",',
    '  "candidates": [',
    '    {',
    '      "sourceRefSlug": "точный refSlug существующей сущности из справочника",',
    '      "targetRefSlug": "точный refSlug существующей сущности из справочника",',
    '      "relationType": "короткий тип связи",',
    '      "evidence": "фрагмент черновика или логическое основание",',
    '      "strength": 55',
    '    }',
    '  ]',
    '}',
    '',
    'Правила валидации:',
    '- Проверь текстовые связи всех специализированных scout-проходов этого запуска по черновику и списку сущностей.',
    `- Обязательно пройди категории этого запуска: ${relationTool.passIds.join(', ')}.`,
    `- Возвращай только связи, которые соответствуют парам этого тула: ${formatRelationToolAllowedScope(
      relationTool,
    )}.`,
    '- Не придумывай сущности. sourceRefSlug и targetRefSlug должны быть точными refSlug из справочника сущностей; не используй внутренние id.',
    '- Если хотя бы одного участника связи нет в списке сущностей или ссылка неоднозначна, не включай эту связь.',
    '- sourceRefSlug и targetRefSlug не должны совпадать.',
    '- Не создавай дублей существующих связей и дублей внутри candidates.',
    '- Один candidate = одна атомарная связь между двумя сущностями.',
    '- relationType держи коротким: "брат и сестра", "место лета", "конфликт", "хранит секрет".',
    '- relationType описывает тип связи, а не имена или роли участников. Не используй "Сестра и Протагонист" или "Артем и Алина" как relationType; для родства пиши "брат/сестра".',
    '- strength - целое число от -100 до 100. Отрицательное значение для конфликта, положительное для близости/союза/принадлежности, 0 для нейтральной связи.',
    ...createRelationValidationCategoryRules(relationTool.passIds),
    '- Если scout-проход вернул строки SKIP, не включай их в candidates.',
    '- Если scout пропустил очевидную связь из черновика между существующими сущностями и она соответствует парам этого тула, добавь ее в candidates.',
    '- В candidates возвращай только sourceRefSlug, targetRefSlug, relationType, evidence, strength. Не вкладывай profile, attributes или другие глубокие объекты.',
    '',
    `Проект: ${project.title}`,
    '',
    'Существующие сущности:',
    formatStoryEntitiesForRelationPrompt(entities),
    '',
    'Существующие связи:',
    formatExistingRelationsForPrompt(relations, entities) || 'нет',
    '',
    'Текстовые результаты специализированных scout-проходов:',
    formatRelationScoutResultsForPrompt(scoutResults),
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

export function createRelationProfileProseSystemPrompt({
  candidate,
  draftMarkdown,
  entities,
  project,
}: {
  readonly candidate: RelationExtractionCandidate | null;
  readonly draftMarkdown: string;
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
}): string {
  return [
    'Ты AI-помощник карты связей в Story Hub. Это третий, творческий проход.',
    'Сейчас нужно составить цельный профиль одной связи в прозе на основании черновика и выбранного кандидата.',
    '',
    'Не возвращай JSON в этом проходе. Пиши обычный текст, который потом будет нормализован отдельным строгим проходом.',
    'Можно аккуратно додумывать, как связь работает, если это логически следует из черновика и не противоречит сущностям.',
    '',
    `Проект: ${project.title}`,
    `Связь: ${candidate === null ? 'первая выбранная связь' : candidate.label}`,
    `Основание: ${candidate === null ? 'нет' : candidate.evidence || candidate.label}`,
    '',
    'Сущности кодекса:',
    formatStoryEntitiesForRelationPrompt(entities),
    '',
    'Опиши связь на ДВУХ уровнях.',
    '',
    '1. Объективный, общий слой (его читают обе стороны и рассказчик):',
    '- Суть связи: кто кому кто и в чём она состоит.',
    '- Как связь практически проявляется в поведении и сценах (то, что раньше звали «динамикой», — теперь это часть сути связи).',
    '- Пиши как факт мира, нейтрально, без чувств одной стороны.',
    '- Будь конкретным и самодостаточным: текст должен быть понятен без черновика.',
    '- Отметь, тайная ли эта связь (скрытая, ещё не раскрытая по сюжету) или известная.',
    '',
    '2. Личное отношение каждой стороны (субъективный слой, отдельно для каждой):',
    `- Как ${candidate === null ? 'источник' : candidate.sourceLabel} лично воспринимает другую сторону: чувства, оценка, ожидания, и насколько тепло или враждебно.`,
    `- Как ${candidate === null ? 'цель' : candidate.targetLabel} лично воспринимает другую сторону — отдельно, отношения часто несимметричны.`,
    '- Если в черновике нет личного отношения стороны, прямо скажи, что оно неясно, и не выдумывай.',
    '',
    'Черновик:',
    draftMarkdown,
  ].join('\n');
}

export function createRelationProfileNormalizationSystemPrompt({
  candidate,
  profileProse,
}: {
  readonly candidate: RelationExtractionCandidate;
  readonly profileProse: string;
}): string {
  return [
    'Ты AI-тул карты связей в Story Hub. Это четвертый, строгий проход: нормализовать готовую прозу в плоскую карточку связи для базы.',
    '',
    'Верни только JSON. Не добавляй Markdown, пояснения до JSON или текст после JSON.',
    `Имя tool: ${STORY_RELATIONS_NORMALIZE_TOOL_NAME}`,
    '',
    'Формат ответа:',
    '{',
    `  "tool": "${STORY_RELATIONS_NORMALIZE_TOOL_NAME}",`,
    '  "summary": "коротко что нормализовал",',
    '  "relation": {',
    `    "sourceRefSlug": "${candidate.sourceRefSlug}",`,
    `    "targetRefSlug": "${candidate.targetRefSlug}",`,
    `    "relationType": ${JSON.stringify(candidate.relationType)},`,
    `    "strength": ${candidate.strength},`,
    '    "visibility": "assistant-visible",',
    '    "summary": "объективный факт связи в 1-2 фразы",',
    '    "sourcePerspective": { "summary": "как ИСТОЧНИК воспринимает ЦЕЛЬ, 1 фраза от его лица", "band": 1 },',
    '    "targetPerspective": { "summary": "как ЦЕЛЬ воспринимает ИСТОЧНИК, 1 фраза от её лица", "band": -1 }',
    '  }',
    '}',
    '',
    `Стороны: ИСТОЧНИК = ${candidate.sourceLabel}; ЦЕЛЬ = ${candidate.targetLabel}.`,
    '',
    'Что такое relation.summary и что туда писать:',
    '- Это ЕДИНСТВЕННОЕ объективное текстовое поле связи, которое приложение отдаёт персонажам в контекст сцены. Остальной текст никуда не уходит, поэтому весь смысл должен быть здесь.',
    '- Пиши объективный, общий факт связи: кто кому кто, в чём суть и как она практически влияет на поведение. Это видят обе стороны и рассказчик.',
    '- Нейтрально, без чувств или оценки одной стороны (личное отношение героя хранится отдельно, в полях sourcePerspective/targetPerspective).',
    '- Самодостаточно и конкретно: понятно без черновика, без «он/она/это» без опоры на контекст. 1-2 фразы.',
    '',
    'Что такое visibility:',
    '- "assistant-visible" — обычная связь, известная в игре (по умолчанию).',
    '- "private" — ТАЙНАЯ/скрытая связь, ещё не раскрытая по сюжету (секретное родство, скрытый союз, тайный конфликт). Ставь private только если черновик прямо показывает связь как секрет.',
    '',
    'Что такое sourcePerspective и targetPerspective (личное отношение сторон, субъективный слой L2):',
    '- summary — как одна сторона ЛИЧНО воспринимает другую: 1 короткая фраза от лица этой стороны (её чувства, оценка, ожидания). В отличие от объективного summary, тут допустима пристрастность.',
    '- band — теплота отношения целым числом от -3 (враждебно) до +3 (тепло/близко), либо null если из черновика неясно.',
    '- sourcePerspective описывает, как ИСТОЧНИК относится к ЦЕЛИ; targetPerspective — как ЦЕЛЬ относится к ИСТОЧНИКУ. Стороны часто несимметричны.',
    '- Если в черновике нет личного отношения стороны, поставь summary пустой строкой или опусти эту перспективу — не выдумывай.',
    '',
    'Правила структуры:',
    '- Внутри relation верни только sourceRefSlug, targetRefSlug, relationType, strength, visibility, summary, sourcePerspective, targetPerspective. НЕ добавляй dynamics, tension, evidence и другие поля — приложение их не использует.',
    '- Не вкладывай arguments, profile, attributes, patch или другие глубокие объекты (кроме плоских sourcePerspective/targetPerspective с summary и band).',
    '- sourceRefSlug и targetRefSlug должны быть ровно как в примере: точные refSlug кандидата. Не придумывай id и не меняй направление.',
    '- relationType должен быть коротким и не должен превращаться в длинную прозу.',
    '- Не превращай relationType в имена или роли участников: оставь тип связи из кандидата, например "брат/сестра", "конфликт", "место жизни".',
    '- strength должен быть целым числом от -100 до 100.',
    '- visibility — строго "assistant-visible" или "private".',
    '- В JSON не возвращай storyRelationProfileVersion и profileStatus: приложение добавит системные поля само.',
    '',
    `Кандидат: ${candidate.label}`,
    `Основание: ${candidate.evidence || candidate.label}`,
    '',
    'Профиль в прозе:',
    profileProse,
  ].join('\n');
}

export function formatExistingRelationsForPrompt(
  relations: readonly StoryCodexRelation[],
  entities: readonly StoryCodexEntity[],
): string {
  const entityLabelById = new Map(
    entities.map((entity) => [entity.id, formatStoryRelationEntityReference(entity)] as const),
  );

  return relations
    .filter((relation) => relation.status === 'active')
    .flatMap((relation) => {
      const sourceLabel = entityLabelById.get(relation.sourceEntityId);
      const targetLabel = entityLabelById.get(relation.targetEntityId);

      return sourceLabel !== undefined && targetLabel !== undefined
        ? [`- ${sourceLabel} -> ${targetLabel}: ${relation.relationType}`]
        : [];
    })
    .join('\n');
}

function formatRelationScoutResultsForPrompt(scoutResults: readonly RelationScoutResult[]): string {
  if (scoutResults.length === 0) {
    return 'Нет результатов scout-проходов.';
  }

  return scoutResults
    .map((result) =>
      [
        `## ${result.id}`,
        result.content.trim().length > 0 ? result.content.trim() : 'Проход не вернул текст.',
      ].join('\n'),
    )
    .join('\n\n');
}

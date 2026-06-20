import type { StoryCodexEntity, StoryLayerProfileKindId } from './story-project-hub-map-model';

export type RelationScoutPassId =
  | 'character_pair_audit'
  | 'canon_relations'
  | 'entity_location_relations'
  | 'family_kinship_audit'
  | 'group_membership_audit'
  | 'group_to_group_audit'
  | 'location_topology'
  | 'social_relations';
export type RelationToolId =
  | 'canon'
  | 'characters'
  | 'entity-locations'
  | 'groups'
  | 'location-topology';

export const STORY_RELATIONS_CHAT_KEY = 'story-relations';
export const STORY_RELATIONS_SESSION_KIND = 'story-relations';
export const STORY_RELATIONS_SESSION_TITLE = 'AI связи';

export type RelationScoutPass = {
  readonly id: RelationScoutPassId;
  readonly message: string;
  readonly sendMessage: string;
};

export type RelationToolConfig = {
  readonly buttonLabel: string;
  readonly description: string;
  readonly focusKindIds: readonly StoryLayerProfileKindId[];
  readonly id: RelationToolId;
  readonly passIds: readonly RelationScoutPassId[];
};

export type RelationScoutResult = RelationScoutPass & {
  readonly content: string;
};

export const STORY_RELATION_TOOL_RUN_CONTENT_LIMIT = 30000;

const relationScoutPassesById = {
  character_pair_audit: {
    id: 'character_pair_audit',
    message: 'Проверяю матрицу пар персонажей.',
    sendMessage: 'Пройди матрицу пар персонажей и верни полезные character-to-character связи.',
  },
  family_kinship_audit: {
    id: 'family_kinship_audit',
    message: 'Проверяю родственную сетку персонажей.',
    sendMessage:
      'Проверь только родственные связи между персонажами: супруги, брат/сестра, бабушки, дедушки, внуки, опека и старшие родственники.',
  },
  social_relations: {
    id: 'social_relations',
    message: 'Ищу социальные связи персонажей, групп и семьи.',
    sendMessage: 'Найди социальные связи между персонажами и группами.',
  },
  group_membership_audit: {
    id: 'group_membership_audit',
    message: 'Проверяю принадлежность персонажей к группам.',
    sendMessage:
      'Проверь только связи персонаж-группа: членство, лидерство, роль внутри группы, принадлежность и социальное давление.',
  },
  group_to_group_audit: {
    id: 'group_to_group_audit',
    message: 'Проверяю связи между группами.',
    sendMessage:
      'Проверь только связи группа-группа: союз, конфликт, иерархию, давление, пересечение и социальную границу.',
  },
  entity_location_relations: {
    id: 'entity_location_relations',
    message: 'Ищу привязки персонажей и групп к локациям.',
    sendMessage: 'Найди связи персонажей и групп с локациями.',
  },
  location_topology: {
    id: 'location_topology',
    message: 'Ищу топологию и маршруты между локациями.',
    sendMessage: 'Найди связи между локациями.',
  },
  canon_relations: {
    id: 'canon_relations',
    message: 'Ищу связи канона с сущностями истории.',
    sendMessage: 'Найди связи фактов канона с персонажами, группами и локациями.',
  },
} satisfies Record<RelationScoutPassId, RelationScoutPass>;

export const relationTools: readonly RelationToolConfig[] = [
  {
    buttonLabel: 'Создать связи персонажей',
    description: 'Родство, конфликт, дружба, опека и личные отношения между персонажами.',
    focusKindIds: ['character'],
    id: 'characters',
    passIds: ['social_relations', 'family_kinship_audit', 'character_pair_audit'],
  },
  {
    buttonLabel: 'Создать связи групп',
    description: 'Принадлежность к группам, лидерство, иерархия, союзы и конфликты групп.',
    focusKindIds: ['faction'],
    id: 'groups',
    passIds: ['group_membership_audit', 'group_to_group_audit'],
  },
  {
    buttonLabel: 'Создать связи персонажей/групп с локациями',
    description:
      'Где персонажи и группы живут, бывают, работают, чем владеют и что используют как базу.',
    focusKindIds: ['character', 'faction', 'location'],
    id: 'entity-locations',
    passIds: ['entity_location_relations'],
  },
  {
    buttonLabel: 'Создать связи между локациями',
    description: 'Маршруты, вложенность, близость мест и переходы между локациями.',
    focusKindIds: ['location'],
    id: 'location-topology',
    passIds: ['location_topology'],
  },
  {
    buttonLabel: 'Создать связи канона',
    description: 'Какие факты канона ограничивают или объясняют сущности истории.',
    focusKindIds: ['rule'],
    id: 'canon',
    passIds: ['canon_relations'],
  },
] as const;

export function getRelationToolConfig(toolId: RelationToolId): RelationToolConfig {
  return relationTools.find((tool) => tool.id === toolId) ?? relationTools[0]!;
}

export function getRelationToolScoutPasses(
  relationTool: RelationToolConfig,
): readonly RelationScoutPass[] {
  return relationTool.passIds.map((passId) => relationScoutPassesById[passId]);
}

export function createRelationToolRunnerSystemPrompt(relationTool: RelationToolConfig): string {
  return [
    'Ты одноразовый AI-runner Story Hub для извлечения связей.',
    `Режим тула связей: ${relationTool.id}`,
    `Тул: ${relationTool.buttonLabel}`,
    'Вся рабочая инструкция, список сущностей, матрицы и черновик находятся в текущем сообщении пользователя.',
    'Не используй историю чата, предыдущие прогоны, память или догадки из прошлых запусков.',
    'Следуй формату и ограничениям из текущего сообщения пользователя.',
  ].join('\n');
}

export function createStoryHubToolRunContent({
  instruction,
  prompt,
}: {
  readonly instruction: string;
  readonly prompt: string;
}): string {
  const content = [`Задача запуска: ${instruction}`, '', prompt].join('\n');

  if (content.length <= STORY_RELATION_TOOL_RUN_CONTENT_LIMIT) {
    return content;
  }

  const omittedMarker = '\n\n[...prompt shortened to fit relation tool-run limit...]\n\n';
  const headLength = STORY_RELATION_TOOL_RUN_CONTENT_LIMIT - omittedMarker.length - 1200;
  const tailLength = 1200;

  return `${content.slice(0, headLength).trimEnd()}${omittedMarker}${content
    .slice(-tailLength)
    .trimStart()}`;
}

export function getRelationScoutPassSendMessage(
  scoutPass: RelationScoutPass,
  relationTool: RelationToolConfig,
): string {
  if (scoutPass.id !== 'social_relations') {
    return scoutPass.sendMessage;
  }

  if (relationTool.id === 'characters') {
    return 'Найди только связи персонаж-персонаж: родство, дружбу, конфликт, опеку, наставничество, личную зависимость и личные тайны.';
  }

  if (relationTool.id === 'groups') {
    return 'Найди социальные связи персонажей с группами и групп между собой: принадлежность, лидерство, иерархию, союз, конфликт и давление.';
  }

  return scoutPass.sendMessage;
}

export function isEntityInRelationToolFocus(
  entity: StoryCodexEntity,
  relationTool: RelationToolConfig,
): boolean {
  return relationTool.focusKindIds.includes(entity.kindId as StoryLayerProfileKindId);
}

export function getRelationToolMissingEntitiesMessage(
  activeEntities: readonly StoryCodexEntity[],
  relationTool: RelationToolConfig,
): string | null {
  const countByKind = (kindId: StoryLayerProfileKindId): number =>
    activeEntities.filter((entity) => entity.kindId === kindId).length;

  switch (relationTool.id) {
    case 'canon':
      return countByKind('rule') >= 1 &&
        activeEntities.filter((entity) =>
          ['character', 'faction', 'location', 'rule'].includes(entity.kindId),
        ).length >= 2
        ? null
        : 'Для связей канона нужен хотя бы один факт канона и еще одна сущность кодекса.';
    case 'characters':
      return countByKind('character') >= 2
        ? null
        : 'Для связей персонажей нужно хотя бы два персонажа.';
    case 'entity-locations':
      return (countByKind('character') >= 1 || countByKind('faction') >= 1) &&
        countByKind('location') >= 1
        ? null
        : 'Для связей с локациями нужен хотя бы один персонаж или группа и хотя бы одна локация.';
    case 'groups':
      return countByKind('faction') >= 1 &&
        activeEntities.filter(
          (entity) => entity.kindId === 'character' || entity.kindId === 'faction',
        ).length >= 2
        ? null
        : 'Для связей групп нужна хотя бы одна группа и персонаж или вторая группа.';
    case 'location-topology':
      return countByKind('location') >= 2
        ? null
        : 'Для связей между локациями нужно хотя бы две локации.';
  }
}

export function formatRelationToolAllowedScope(relationTool: RelationToolConfig): string {
  switch (relationTool.id) {
    case 'canon':
      return 'канон ↔ персонаж, канон ↔ группа, канон ↔ локация или канон ↔ канон';
    case 'characters':
      return 'только персонаж ↔ персонаж';
    case 'entity-locations':
      return 'только персонаж/группа ↔ локация';
    case 'groups':
      return 'персонаж ↔ группа или группа ↔ группа, без локаций';
    case 'location-topology':
      return 'только локация ↔ локация';
  }
}

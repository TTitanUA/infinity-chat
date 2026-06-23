import type { IpcResponse } from '@shared/ipc';

export type StoryArchiveEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type StoryArchiveRelation = IpcResponse<'storyCodex:listRelations'>[number];

export type StoryArchiveEntityItem = {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
};

export type StoryArchiveEntityGroup = {
  readonly kindId: StoryArchiveEntity['kindId'];
  readonly kindLabel: string;
  readonly items: readonly StoryArchiveEntityItem[];
};

export type StoryArchiveRelationItem = {
  readonly id: string;
  readonly text: string;
};

export type StoryArchiveView = {
  readonly entityGroups: readonly StoryArchiveEntityGroup[];
  readonly relations: readonly StoryArchiveRelationItem[];
  readonly count: number;
  readonly isEmpty: boolean;
};

// Заголовки групп по типу сущности (множественное число — это секции списка архива).
const STORY_ARCHIVE_KIND_LABELS: Record<StoryArchiveEntity['kindId'], string> = {
  character: 'Персонажи',
  location: 'Локации',
  faction: 'Группы',
  quest: 'Линии истории',
  rule: 'Канон',
  item: 'Предметы',
  species: 'Виды',
  'magic-system': 'Магические системы',
};

// Стабильный порядок секций; неизвестные виды (на случай новых kind) идут в конце.
const STORY_ARCHIVE_KIND_ORDER: readonly StoryArchiveEntity['kindId'][] = [
  'character',
  'location',
  'faction',
  'quest',
  'rule',
  'item',
  'species',
  'magic-system',
];

export function getStoryArchiveKindLabel(kindId: StoryArchiveEntity['kindId']): string {
  return STORY_ARCHIVE_KIND_LABELS[kindId] ?? 'Прочее';
}

/**
 * Чистый вью-модель панели «Архив»: из полного набора сущностей/связей (включая активные) отбирает
 * только `status === 'archived'`, группирует сущности по типу в стабильном порядке и форматирует
 * связи с резолвом меток сторон по полному набору (метки берутся и из активных, и из архивных).
 */
export function buildStoryArchiveView(input: {
  readonly entities: readonly StoryArchiveEntity[];
  readonly relations: readonly StoryArchiveRelation[];
}): StoryArchiveView {
  const labelById = new Map(input.entities.map((entity) => [entity.id, entity.label]));

  const itemsByKind = new Map<StoryArchiveEntity['kindId'], StoryArchiveEntityItem[]>();

  for (const entity of input.entities) {
    if (entity.status !== 'archived') {
      continue;
    }

    const items = itemsByKind.get(entity.kindId) ?? [];

    items.push({ id: entity.id, label: entity.label, summary: entity.summary });
    itemsByKind.set(entity.kindId, items);
  }

  const orderedKinds = [
    ...STORY_ARCHIVE_KIND_ORDER.filter((kindId) => itemsByKind.has(kindId)),
    ...[...itemsByKind.keys()].filter((kindId) => !STORY_ARCHIVE_KIND_ORDER.includes(kindId)),
  ];

  const entityGroups: StoryArchiveEntityGroup[] = orderedKinds.map((kindId) => ({
    kindId,
    kindLabel: getStoryArchiveKindLabel(kindId),
    items: (itemsByKind.get(kindId) ?? [])
      .slice()
      .sort((left, right) => left.label.localeCompare(right.label, 'ru')),
  }));

  const relations: StoryArchiveRelationItem[] = input.relations
    .filter((relation) => relation.status === 'archived')
    .map((relation) => ({
      id: relation.id,
      text: formatStoryArchiveRelation(relation, labelById),
    }));

  const archivedEntityCount = entityGroups.reduce((sum, group) => sum + group.items.length, 0);
  const count = archivedEntityCount + relations.length;

  return { entityGroups, relations, count, isEmpty: count === 0 };
}

function formatStoryArchiveRelation(
  relation: StoryArchiveRelation,
  labelById: ReadonlyMap<string, string>,
): string {
  const source = labelById.get(relation.sourceEntityId) ?? relation.sourceEntityId;
  const target = labelById.get(relation.targetEntityId) ?? relation.targetEntityId;
  const type = relation.relationType.trim();

  return type.length > 0 ? `${source} → ${target}: ${type}` : `${source} → ${target}`;
}

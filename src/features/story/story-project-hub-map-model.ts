import type { Edge, Node, NodeChange } from '@xyflow/react';
import type { IpcResponse, JsonValue } from '@shared/ipc';
import type { StoryCanvasLayout } from '@shared/story-settings';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

export type StorySetup = NonNullable<StoryProject['storySetup']>;
export type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];
export type StoryHubSession = IpcResponse<'sessions:list'>[number];

export type StoryHubLayerId =
  | 'canon'
  | 'characters'
  | 'groups'
  | 'locations'
  | 'memory'
  | 'scenes'
  | 'storylines';
export type StoryLayerProfileKindId = Extract<
  StoryCodexEntity['kindId'],
  'character' | 'faction' | 'location' | 'quest' | 'rule'
>;

export type StoryMapNode = {
  readonly detail: string;
  readonly id: string;
  readonly layerId: StoryHubLayerId;
  readonly openLabel: string;
  readonly position: {
    readonly x: number;
    readonly y: number;
  };
  readonly summary: string;
  readonly title: string;
  readonly tone:
    | 'canon'
    | 'character'
    | 'draft'
    | 'group'
    | 'location'
    | 'memory'
    | 'scene'
    | 'storyline';
  readonly typeLabel: string;
};

export type StoryMapGroup = {
  readonly id: string;
  readonly layerId: StoryHubLayerId;
  readonly position: {
    readonly x: number;
    readonly y: number;
  };
  readonly size: {
    readonly height: number;
    readonly width: number;
  };
  readonly summary: string;
  readonly title: string;
};

export type StoryMapEdge = {
  readonly from: string;
  readonly id: string;
  readonly label: string;
  readonly to: string;
  readonly tone: 'accent' | 'muted' | 'warning';
};

export type StoryFlowNodeData = StoryMapNode & {
  readonly isActiveLayer: boolean;
  readonly isSelected: boolean;
  readonly onSelect: (nodeId: string) => void;
};

export type StoryFlowGroupData = StoryMapGroup & {
  readonly isActiveLayer: boolean;
  readonly minSize: {
    readonly height: number;
    readonly width: number;
  };
};

export type StoryFlowMapNode = Node<StoryFlowNodeData, 'storyNode'>;
export type StoryFlowGroupNode = Node<StoryFlowGroupData, 'storyGroup'>;
export type StoryFlowNode = StoryFlowGroupNode | StoryFlowMapNode;
export type StoryFlowLayoutState = {
  readonly nodes: StoryFlowNode[];
  readonly signature: string;
};
export type StoryFlowEdge = Edge<
  { readonly label: StoryMapEdge['label']; readonly tone: StoryMapEdge['tone'] },
  'storyEdge'
>;
export type StoryFlowEdgeLabel = {
  readonly id: string;
  readonly label: string;
  readonly openLabel: string;
  readonly tone: StoryMapEdge['tone'];
  readonly x: number;
  readonly y: number;
};

const noopStoryNodeSelect = (): void => {};

export const storyFlowCanvasSize = {
  height: 2800,
  width: 3200,
} as const;

const storyLayerFocusViewport = {
  maxZoom: 1.12,
  minZoom: 0.48,
  padding: 120,
} as const;

const storyFlowNodeSize = {
  height: 82,
  width: 230,
} as const;

const storyMapGroups: readonly StoryMapGroup[] = [
  {
    id: 'memory-zone',
    layerId: 'memory',
    position: { x: 180, y: 80 },
    size: { height: 245, width: 1320 },
    summary: 'Черновик, рабочие заметки и канон.',
    title: 'Память',
  },
  {
    id: 'characters-zone',
    layerId: 'characters',
    position: { x: 1160, y: 520 },
    size: { height: 540, width: 720 },
    summary: 'Действующие лица истории.',
    title: 'Персонажи',
  },
  {
    id: 'groups-zone',
    layerId: 'groups',
    position: { x: 180, y: 520 },
    size: { height: 420, width: 720 },
    summary: 'Семьи, компании, клубы и институции.',
    title: 'Группы',
  },
  {
    id: 'locations-zone',
    layerId: 'locations',
    position: { x: 2140, y: 520 },
    size: { height: 590, width: 720 },
    summary: 'Места, маршруты и точки событий.',
    title: 'Локации',
  },
  {
    id: 'storylines-zone',
    layerId: 'storylines',
    position: { x: 1160, y: 1240 },
    size: { height: 360, width: 720 },
    summary: 'Конфликты, тайны и эмоциональные арки.',
    title: 'Линии',
  },
  {
    id: 'canon-zone',
    layerId: 'canon',
    position: { x: 180, y: -260 },
    size: { height: 240, width: 1320 },
    summary: 'Принятые факты и ограничения истории.',
    title: 'Канон',
  },
  {
    id: 'scenes-zone',
    layerId: 'scenes',
    position: { x: 360, y: 1560 },
    size: { height: 285, width: 1160 },
    summary: 'Будущие сцены истории.',
    title: 'Сцены',
  },
] as const;
const storyMapGroupColumnGap = 260;
const storyMapGroupRowGap = 260;

export function createFlowEdgeLabels({
  edges,
  nodes,
}: {
  readonly edges: readonly StoryMapEdge[];
  readonly nodes: readonly StoryFlowNode[];
}): readonly StoryFlowEdgeLabel[] {
  const nodeCentersById = createStoryFlowNodeCenters(nodes);

  return edges.flatMap((edge): readonly StoryFlowEdgeLabel[] => {
    const source = nodeCentersById.get(edge.from);
    const target = nodeCentersById.get(edge.to);

    if (!source || !target) {
      return [];
    }

    return [
      {
        id: edge.id,
        label: edge.label,
        openLabel: `Открыть связь ${edge.label}`,
        tone: edge.tone,
        x: (source.x + target.x) / 2,
        y: (source.y + target.y) / 2,
      },
    ];
  });
}

function createStoryFlowNodeCenters(
  nodes: readonly StoryFlowNode[],
): Map<string, { readonly x: number; readonly y: number }> {
  const groupPositions = new Map(
    nodes.filter(isStoryFlowGroupNode).map((node) => [node.id, node.position] as const),
  );
  const centers = new Map<string, { readonly x: number; readonly y: number }>();

  nodes.filter(isStoryFlowMapNode).forEach((node) => {
    const parentPosition = node.parentId ? groupPositions.get(node.parentId) : undefined;
    const offsetX = parentPosition?.x ?? 0;
    const offsetY = parentPosition?.y ?? 0;

    centers.set(node.id, {
      x: offsetX + node.position.x + storyFlowNodeSize.width / 2,
      y: offsetY + node.position.y + storyFlowNodeSize.height / 2,
    });
  });

  return centers;
}

export function createStoryMapNodes({
  entities,
  sessions,
  storySetup,
}: {
  readonly entities: readonly StoryCodexEntity[];
  readonly sessions: readonly StoryHubSession[];
  readonly storySetup: StorySetup;
}): readonly StoryMapNode[] {
  const layerIndexes = new Map<StoryHubLayerId, number>();
  const draftNode = createDraftStoryMapNode({ layerIndexes, storySetup });
  const entityNodes = entities.map((entity) => createEntityStoryMapNode(entity, layerIndexes));
  const sceneNodes = sessions
    .filter(isStorySceneSession)
    .map((session) => createSceneStoryMapNode(session, layerIndexes));

  return draftNode ? [draftNode, ...entityNodes, ...sceneNodes] : [...entityNodes, ...sceneNodes];
}

function createDraftStoryMapNode({
  layerIndexes,
  storySetup,
}: {
  readonly layerIndexes: Map<StoryHubLayerId, number>;
  readonly storySetup: StorySetup;
}): StoryMapNode | null {
  const draftText = normalizeInlineText(storySetup.draftMarkdown);

  if (draftText.length === 0) {
    return null;
  }

  return {
    detail: 'Источник текущей карты. Полное редактирование живет в отдельном экране черновика.',
    id: 'story-draft',
    layerId: 'memory',
    openLabel: 'Открыть черновик',
    position: takeStoryMapNodePosition('memory', layerIndexes),
    summary: 'Черновик заполнен. Полное редактирование в отдельном экране.',
    title: 'Черновик',
    tone: 'draft',
    typeLabel: 'источник',
  };
}

function createEntityStoryMapNode(
  entity: StoryCodexEntity,
  layerIndexes: Map<StoryHubLayerId, number>,
): StoryMapNode {
  const layerId = getStoryEntityLayerId(entity.kindId);
  const attributes = toRecord(entity.attributes);
  const summary =
    normalizeInlineText(entity.summary) ||
    getFirstRecordText(attributes, [
      'description',
      'fact',
      'publicDescription',
      'dramatic_question',
      'engine',
      'role',
      'conflict',
      'stakes',
      'beats',
      'progression',
      'members_summary',
      'dynamics',
      'notes',
    ]) ||
    'Сводка пока не заполнена.';
  const detail =
    getFirstRecordText(attributes, [
      'description',
      'fact',
      'extras',
      'implications',
      'members_summary',
      'dynamics',
      'rules',
      'conflicts',
      'dramatic_question',
      'engine',
      'stakes',
      'beats',
      'progression',
      'entry_point',
      'resolution_options',
      'relations_summary',
      'notes',
      'role',
    ]) || summary;

  return {
    detail,
    id: entity.id,
    layerId,
    openLabel: getStoryEntityOpenLabel(entity.kindId),
    position: takeStoryMapNodePosition(layerId, layerIndexes),
    summary: truncateStoryMapText(summary, 120),
    title: entity.label,
    tone: getStoryEntityTone(entity.kindId),
    typeLabel: getStoryEntityTypeLabel(entity.kindId),
  };
}

function createSceneStoryMapNode(
  session: StoryHubSession,
  layerIndexes: Map<StoryHubLayerId, number>,
): StoryMapNode {
  const storySettings = toRecord(toRecord(session.settings).story);
  const sceneSetup = toRecord(storySettings.sceneSetup);
  const openingSituation = getRecordString(sceneSetup, 'openingSituation');
  const location = getRecordString(sceneSetup, 'location');
  const phase = getRecordString(storySettings, 'phase') || 'draft';
  const summary =
    normalizeInlineText(openingSituation) ||
    (phase === 'draft' ? 'Подготовка сцены еще не заполнена.' : 'Сцена готова к игре.');
  const details = [
    location ? `Место: ${location}.` : '',
    openingSituation || 'Стартовая ситуация пока не задана.',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    detail: details,
    id: session.id,
    layerId: 'scenes',
    openLabel: 'Открыть сцену',
    position: takeStoryMapNodePosition('scenes', layerIndexes),
    summary: truncateStoryMapText(summary, 120),
    title: session.title,
    tone: 'scene',
    typeLabel: 'сцена',
  };
}

export function createStoryMapEdges({
  nodes,
  relations,
}: {
  readonly nodes: readonly StoryMapNode[];
  readonly relations: readonly StoryCodexRelation[];
}): readonly StoryMapEdge[] {
  const nodeIds = new Set(nodes.map((node) => node.id));

  return relations
    .filter(
      (relation) =>
        relation.status === 'active' &&
        nodeIds.has(relation.sourceEntityId) &&
        nodeIds.has(relation.targetEntityId),
    )
    .map((relation) => ({
      from: relation.sourceEntityId,
      id: relation.id,
      label: relation.relationType,
      to: relation.targetEntityId,
      tone: getStoryRelationTone(relation),
    }));
}

function takeStoryMapNodePosition(
  layerId: StoryHubLayerId,
  layerIndexes: Map<StoryHubLayerId, number>,
): StoryMapNode['position'] {
  const index = layerIndexes.get(layerId) ?? 0;
  layerIndexes.set(layerId, index + 1);

  return createStoryMapNodePosition(layerId, index);
}

function createStoryMapNodePosition(
  layerId: StoryHubLayerId,
  index: number,
): StoryMapNode['position'] {
  const columns = layerId === 'memory' ? 3 : 2;
  const column = index % columns;
  const row = Math.floor(index / columns);
  const columnGap = layerId === 'memory' ? 380 : 320;
  const rowGap = layerId === 'memory' ? 126 : 146;

  return {
    x: 70 + column * columnGap,
    y: 82 + row * rowGap,
  };
}

function getStoryEntityLayerId(kindId: StoryCodexEntity['kindId']): StoryHubLayerId {
  if (kindId === 'character') {
    return 'characters';
  }

  if (kindId === 'faction') {
    return 'groups';
  }

  if (kindId === 'location') {
    return 'locations';
  }

  if (kindId === 'rule') {
    return 'canon';
  }

  if (kindId === 'quest') {
    return 'storylines';
  }

  return 'memory';
}

export function getStoryLayerProfileKindId(
  layerId: StoryHubLayerId,
): StoryLayerProfileKindId | null {
  if (layerId === 'characters') {
    return 'character';
  }

  if (layerId === 'groups') {
    return 'faction';
  }

  if (layerId === 'locations') {
    return 'location';
  }

  if (layerId === 'canon') {
    return 'rule';
  }

  if (layerId === 'storylines') {
    return 'quest';
  }

  return null;
}

export function getStoryLayerProfileFieldsLabel(layerId: StoryHubLayerId): string {
  switch (layerId) {
    case 'characters':
      return 'Настроить поля персонажей';
    case 'groups':
      return 'Настроить поля групп';
    case 'locations':
      return 'Настроить поля локаций';
    case 'canon':
      return 'Настроить поля канона';
    case 'storylines':
      return 'Настроить поля линий истории';
    default:
      return 'Настроить поля слоя';
  }
}

export function getStoryLayerCreateEntityLabel(layerId: StoryHubLayerId): string {
  switch (layerId) {
    case 'characters':
      return 'Создать персонажа';
    case 'groups':
      return 'Создать группу';
    case 'locations':
      return 'Создать локацию';
    case 'canon':
      return 'Создать факт канона';
    case 'storylines':
      return 'Создать линию истории';
    case 'scenes':
      return 'Создать сцену';
    default:
      return 'Создать сущность';
  }
}

export function createDefaultStorySceneTitle(sessions: readonly StoryHubSession[]): string {
  const sceneCount = sessions.filter(isStorySceneSession).length;

  return `Сцена ${sceneCount + 1}`;
}

function isStorySceneSession(session: StoryHubSession): boolean {
  const settings = toRecord(session.settings);
  const storySettings = toRecord(settings.story);

  return getRecordString(storySettings, 'sessionKind') === 'scene';
}

export function createDefaultStoryEntityLabel(
  kindId: StoryLayerProfileKindId,
  entities: readonly StoryCodexEntity[],
): string {
  if (kindId === 'faction') {
    const existingLabels = new Set(
      entities
        .filter((entity) => entity.kindId === kindId)
        .map((entity) => normalizeComparableText(entity.label)),
    );
    let nextIndex = 1;

    while (existingLabels.has(normalizeComparableText(`Группа ${nextIndex}`))) {
      nextIndex += 1;
    }

    return `Группа ${nextIndex}`;
  }

  const baseLabel =
    kindId === 'character'
      ? 'Новый персонаж'
      : kindId === 'rule'
        ? 'Новый факт'
        : kindId === 'quest'
          ? 'Новая линия'
          : 'Новая локация';
  const existingLabels = new Set(
    entities
      .filter((entity) => entity.kindId === kindId)
      .map((entity) => normalizeComparableText(entity.label)),
  );

  if (!existingLabels.has(normalizeComparableText(baseLabel))) {
    return baseLabel;
  }

  let nextIndex = 2;

  while (existingLabels.has(normalizeComparableText(`${baseLabel} ${nextIndex}`))) {
    nextIndex += 1;
  }

  return `${baseLabel} ${nextIndex}`;
}

function getStoryEntityTone(kindId: StoryCodexEntity['kindId']): StoryMapNode['tone'] {
  if (kindId === 'character') {
    return 'character';
  }

  if (kindId === 'faction') {
    return 'group';
  }

  if (kindId === 'location') {
    return 'location';
  }

  if (kindId === 'rule') {
    return 'canon';
  }

  if (kindId === 'quest') {
    return 'storyline';
  }

  return 'memory';
}

function getStoryEntityOpenLabel(kindId: StoryCodexEntity['kindId']): string {
  if (kindId === 'character') {
    return 'Открыть экран персонажа';
  }

  if (kindId === 'faction') {
    return 'Открыть экран группы';
  }

  if (kindId === 'location') {
    return 'Открыть экран локации';
  }

  if (kindId === 'rule') {
    return 'Открыть экран факта канона';
  }

  if (kindId === 'quest') {
    return 'Открыть экран линии истории';
  }

  return 'Открыть экран сущности';
}

function getStoryEntityTypeLabel(kindId: StoryCodexEntity['kindId']): string {
  switch (kindId) {
    case 'character':
      return 'персонаж';
    case 'faction':
      return 'группа';
    case 'item':
      return 'предмет';
    case 'location':
      return 'локация';
    case 'magic-system':
      return 'магия';
    case 'quest':
      return 'линия';
    case 'rule':
      return 'канон';
    case 'species':
      return 'вид';
    default:
      return 'сущность';
  }
}

function getStoryRelationTone(relation: StoryCodexRelation): StoryMapEdge['tone'] {
  if (relation.strength < 0) {
    return 'warning';
  }

  return relation.strength === 0 ? 'muted' : 'accent';
}

export function createStoryMapSignature(nodes: readonly StoryMapNode[]): string {
  return nodes.map((node) => `${node.id}:${node.layerId}:${node.title}:${node.summary}`).join('|');
}

function getFirstRecordText(record: Record<string, JsonValue>, keys: readonly string[]): string {
  return keys.map((key) => normalizeInlineText(getRecordString(record, key))).find(Boolean) ?? '';
}

export function truncateStoryMapText(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1).trimEnd()}…` : value;
}

export function normalizeInlineText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function normalizeComparableText(value: string): string {
  return normalizeInlineText(value).toLocaleLowerCase('ru-RU');
}

export function getRecordString(record: Record<string, JsonValue>, key: string): string {
  const value = record[key];

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item)
          : '',
      )
      .filter(Boolean)
      .join('; ');
  }

  return '';
}

export function toRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  if (!isJsonRecord(value)) {
    return {};
  }

  return { ...value };
}

function isJsonRecord(value: JsonValue | undefined): value is Record<string, JsonValue> {
  return (
    value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)
  );
}

export function createInitialStoryFlowNodes(
  mapNodes: readonly StoryMapNode[],
  canvasLayout?: StoryCanvasLayout,
): StoryFlowNode[] {
  const groupLayouts = createStoryMapGroupLayouts(mapNodes);
  const groupNodes = groupLayouts.map((group): StoryFlowGroupNode => {
    const minSize = getStoryMapGroupMinSize(group.layerId, mapNodes);

    return {
      id: group.id,
      data: {
        ...group,
        isActiveLayer: false,
        minSize,
        size: group.size,
      },
      focusable: false,
      height: group.size.height,
      initialHeight: group.size.height,
      initialWidth: group.size.width,
      position: group.position,
      selectable: false,
      style: {
        height: group.size.height,
        width: group.size.width,
      },
      type: 'storyGroup',
      width: group.size.width,
    };
  });
  const storyNodes = mapNodes.map((node): StoryFlowMapNode => {
    const parentGroup = getStoryMapGroupByLayerId(node.layerId);

    return {
      id: node.id,
      data: {
        ...node,
        isActiveLayer: false,
        isSelected: false,
        onSelect: noopStoryNodeSelect,
      },
      extent: 'parent',
      initialHeight: storyFlowNodeSize.height,
      initialWidth: storyFlowNodeSize.width,
      parentId: parentGroup.id,
      position: node.position,
      style: {
        height: storyFlowNodeSize.height,
        width: storyFlowNodeSize.width,
      },
      type: 'storyNode',
    };
  });

  return applyStoryCanvasLayoutToFlowNodes([...groupNodes, ...storyNodes], canvasLayout);
}

export function applyStoryCanvasLayoutToFlowNodes(
  nodes: StoryFlowNode[],
  canvasLayout?: StoryCanvasLayout,
): StoryFlowNode[] {
  if (!canvasLayout) {
    return nodes;
  }

  const groupLayouts = new Map(canvasLayout.groups.map((group) => [group.id, group]));
  const nodeLayouts = new Map(canvasLayout.nodes.map((node) => [node.id, node]));

  return enforceStoryFlowGroupMinSizes(
    nodes.map((node): StoryFlowNode => {
      if (isStoryFlowGroupNode(node)) {
        const savedGroup = groupLayouts.get(node.id);

        if (!savedGroup) {
          return node;
        }

        const currentSize = getStoryFlowGroupNodeSize(node);
        const size = {
          height: savedGroup.size?.height ?? currentSize.height,
          width: savedGroup.size?.width ?? currentSize.width,
        };

        return updateStoryFlowGroupLayoutNode(node, {
          position: savedGroup.position,
          size,
        });
      }

      const savedNode = nodeLayouts.get(node.id);

      if (!savedNode) {
        return node;
      }

      return {
        ...node,
        data: {
          ...node.data,
          position: savedNode.position,
        },
        position: savedNode.position,
      };
    }),
  );
}

export function createStoryCanvasLayoutFromFlowNodes(
  nodes: readonly StoryFlowNode[],
): StoryCanvasLayout {
  return {
    version: 1,
    groups: nodes.filter(isStoryFlowGroupNode).map((node) => ({
      id: node.id,
      position: normalizeStoryCanvasPosition(node.position),
      size: normalizeStoryCanvasSize(getStoryFlowGroupNodeSize(node)),
    })),
    nodes: nodes.filter(isStoryFlowMapNode).map((node) => ({
      id: node.id,
      position: normalizeStoryCanvasPosition(node.position),
    })),
  };
}

export function enforceStoryFlowGroupMinSizes(nodes: StoryFlowNode[]): StoryFlowNode[] {
  return nodes.map((node): StoryFlowNode => {
    if (!isStoryFlowGroupNode(node)) {
      return {
        ...node,
        data: {
          ...node.data,
          position: node.position,
        },
      };
    }

    const minSize = getStoryFlowGroupMinSizeFromLayout({
      layerId: node.data.layerId,
      nodes,
    });
    const currentSize = getStoryFlowGroupNodeSize(node);
    const size = {
      height: Math.max(currentSize.height, minSize.height),
      width: Math.max(currentSize.width, minSize.width),
    };

    return updateStoryFlowGroupLayoutNode(node, {
      minSize,
      position: node.position,
      size,
    });
  });
}

function updateStoryFlowGroupLayoutNode(
  node: StoryFlowGroupNode,
  layout: {
    readonly minSize?: StoryMapGroup['size'];
    readonly position: StoryMapGroup['position'];
    readonly size: StoryMapGroup['size'];
  },
): StoryFlowGroupNode {
  return {
    ...node,
    data: {
      ...node.data,
      minSize: layout.minSize ?? node.data.minSize,
      position: layout.position,
      size: layout.size,
    },
    height: layout.size.height,
    initialHeight: layout.size.height,
    initialWidth: layout.size.width,
    position: layout.position,
    style: {
      ...node.style,
      height: layout.size.height,
      width: layout.size.width,
    },
    width: layout.size.width,
  };
}

export function shouldPersistStoryFlowNodeChanges(
  changes: readonly NodeChange<StoryFlowNode>[],
): boolean {
  return changes.some((change) => change.type === 'position' || change.type === 'dimensions');
}

function normalizeStoryCanvasPosition(position: {
  readonly x: number;
  readonly y: number;
}): StoryCanvasLayout['groups'][number]['position'] {
  return {
    x: roundStoryCanvasNumber(position.x),
    y: roundStoryCanvasNumber(position.y),
  };
}

function normalizeStoryCanvasSize(size: {
  readonly height: number;
  readonly width: number;
}): NonNullable<StoryCanvasLayout['groups'][number]['size']> {
  return {
    height: roundStoryCanvasNumber(size.height),
    width: roundStoryCanvasNumber(size.width),
  };
}

function roundStoryCanvasNumber(value: number): number {
  return Number(value.toFixed(2));
}

export function createStoryMapGroupLayouts(
  mapNodes: readonly StoryMapNode[],
): readonly StoryMapGroup[] {
  const sizedGroups = storyMapGroups.map((group): StoryMapGroup => {
    const minSize = getStoryMapGroupMinSize(group.layerId, mapNodes);

    return {
      ...group,
      size: {
        height: Math.max(group.size.height, minSize.height),
        width: Math.max(group.size.width, minSize.width),
      },
    };
  });
  const rawGroupsGroup = getStoryMapGroupLayoutByLayerId(sizedGroups, 'groups');
  const rawCharactersGroup = getStoryMapGroupLayoutByLayerId(sizedGroups, 'characters');
  const rawLocationsGroup = getStoryMapGroupLayoutByLayerId(sizedGroups, 'locations');
  const rawStorylinesGroup = getStoryMapGroupLayoutByLayerId(sizedGroups, 'storylines');
  const groupsGroup = rawGroupsGroup;
  const charactersGroup = {
    ...rawCharactersGroup,
    position: {
      ...rawCharactersGroup.position,
      x: Math.max(
        rawCharactersGroup.position.x,
        groupsGroup.position.x + groupsGroup.size.width + storyMapGroupColumnGap,
      ),
      y: groupsGroup.position.y,
    },
  };
  const locationsGroup = {
    ...rawLocationsGroup,
    position: {
      ...rawLocationsGroup.position,
      x: Math.max(
        rawLocationsGroup.position.x,
        charactersGroup.position.x + charactersGroup.size.width + storyMapGroupColumnGap,
      ),
      y: groupsGroup.position.y,
    },
  };
  const lowerGroupY =
    Math.max(
      groupsGroup.position.y + groupsGroup.size.height,
      charactersGroup.position.y + charactersGroup.size.height,
      locationsGroup.position.y + locationsGroup.size.height,
    ) + storyMapGroupRowGap;
  const storylinesGroup = {
    ...rawStorylinesGroup,
    position: {
      ...rawStorylinesGroup.position,
      x: charactersGroup.position.x,
      y: Math.max(rawStorylinesGroup.position.y, lowerGroupY),
    },
  };
  const scenesGroupY =
    Math.max(
      storylinesGroup.position.y + storylinesGroup.size.height,
      getStoryMapGroupLayoutByLayerId(sizedGroups, 'scenes').position.y,
    ) + storyMapGroupRowGap;

  return sizedGroups.map((group): StoryMapGroup => {
    if (group.layerId === 'groups') {
      return groupsGroup;
    }

    if (group.layerId === 'characters') {
      return charactersGroup;
    }

    if (group.layerId === 'locations') {
      return locationsGroup;
    }

    if (group.layerId === 'storylines') {
      return storylinesGroup;
    }

    if (group.layerId === 'scenes') {
      return {
        ...group,
        position: {
          ...group.position,
          y: Math.max(group.position.y, scenesGroupY),
        },
      };
    }

    return group;
  });
}

export function updateStoryFlowNodeData({
  activeLayerId,
  handleNodeSelect,
  nodes,
  selectedNodeId,
}: {
  readonly activeLayerId: StoryHubLayerId;
  readonly handleNodeSelect: (nodeId: string) => void;
  readonly nodes: readonly StoryFlowNode[];
  readonly selectedNodeId: string | null;
}): StoryFlowNode[] {
  return nodes.map((node): StoryFlowNode => {
    if (isStoryFlowGroupNode(node)) {
      const minSize = getStoryFlowGroupMinSizeFromLayout({
        layerId: node.data.layerId,
        nodes,
      });
      const currentSize = getStoryFlowGroupNodeSize(node);
      const size = {
        height: Math.max(currentSize.height, minSize.height),
        width: Math.max(currentSize.width, minSize.width),
      };

      return {
        ...node,
        data: {
          ...node.data,
          isActiveLayer: activeLayerId === node.data.layerId,
          minSize,
          position: node.position,
          size,
        },
        height: size.height,
        style: {
          ...node.style,
          height: size.height,
          width: size.width,
        },
        width: size.width,
      };
    }

    return {
      ...node,
      data: {
        ...node.data,
        isActiveLayer: activeLayerId === node.data.layerId,
        isSelected: selectedNodeId === node.id,
        onSelect: handleNodeSelect,
        position: node.position,
      },
      zIndex: activeLayerId === node.data.layerId ? 2 : 1,
    };
  });
}

function getStoryMapGroupByLayerId(layerId: StoryHubLayerId): StoryMapGroup {
  return storyMapGroups.find((group) => group.layerId === layerId) ?? storyMapGroups[0]!;
}

function getStoryMapGroupLayoutByLayerId(
  groups: readonly StoryMapGroup[],
  layerId: StoryHubLayerId,
): StoryMapGroup {
  return groups.find((group) => group.layerId === layerId) ?? getStoryMapGroupByLayerId(layerId);
}

function getStoryMapGroupMinSize(
  layerId: StoryHubLayerId,
  mapNodes: readonly StoryMapNode[],
): StoryMapGroup['size'] {
  const groupNodes = mapNodes.filter((node) => node.layerId === layerId);
  const contentBounds = groupNodes.reduce(
    (bounds, node) => ({
      height: Math.max(bounds.height, node.position.y + storyFlowNodeSize.height),
      width: Math.max(bounds.width, node.position.x + storyFlowNodeSize.width),
    }),
    { height: 0, width: 0 },
  );

  return {
    height: Math.max(220, contentBounds.height + 74),
    width: Math.max(420, contentBounds.width + 82),
  };
}

function getStoryFlowGroupMinSizeFromLayout({
  layerId,
  nodes,
}: {
  readonly layerId: StoryHubLayerId;
  readonly nodes: readonly StoryFlowNode[];
}): StoryMapGroup['size'] {
  const contentBounds = nodes.filter(isStoryFlowMapNode).reduce(
    (bounds, node) => {
      if (node.data.layerId !== layerId) {
        return bounds;
      }

      return {
        height: Math.max(bounds.height, node.position.y + storyFlowNodeSize.height),
        width: Math.max(bounds.width, node.position.x + storyFlowNodeSize.width),
      };
    },
    { height: 0, width: 0 },
  );

  return {
    height: Math.max(220, contentBounds.height + 74),
    width: Math.max(420, contentBounds.width + 82),
  };
}

function getStoryFlowGroupNodeSize(node: StoryFlowGroupNode): StoryMapGroup['size'] {
  return {
    height: node.height ?? getNumericCssSize(node.style?.height) ?? node.data.size.height,
    width: node.width ?? getNumericCssSize(node.style?.width) ?? node.data.size.width,
  };
}

export function createStoryLayerFocusViewport({
  groupNode,
  viewportSize,
}: {
  readonly groupNode: StoryFlowGroupNode;
  readonly viewportSize: {
    readonly height: number;
    readonly width: number;
  };
}): { readonly x: number; readonly y: number; readonly zoom: number } {
  const groupSize = getStoryFlowGroupNodeSize(groupNode);
  const availableWidth = Math.max(320, viewportSize.width - storyLayerFocusViewport.padding * 2);
  const availableHeight = Math.max(260, viewportSize.height - storyLayerFocusViewport.padding * 2);
  const rawZoom = Math.min(availableWidth / groupSize.width, availableHeight / groupSize.height);
  const zoom = clampStoryLayerFocusZoom(rawZoom);
  const centerX = groupNode.position.x + groupSize.width / 2;
  const centerY = groupNode.position.y + groupSize.height / 2;

  return {
    x: roundStoryCanvasNumber(viewportSize.width / 2 - centerX * zoom),
    y: roundStoryCanvasNumber(viewportSize.height / 2 - centerY * zoom),
    zoom: roundStoryCanvasNumber(zoom),
  };
}

function clampStoryLayerFocusZoom(value: number): number {
  return Math.min(
    storyLayerFocusViewport.maxZoom,
    Math.max(storyLayerFocusViewport.minZoom, value),
  );
}

function getNumericCssSize(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

export function isStoryFlowGroupNode(node: StoryFlowNode): node is StoryFlowGroupNode {
  return node.type === 'storyGroup';
}

export function isStoryFlowMapNode(node: StoryFlowNode): node is StoryFlowMapNode {
  return node.type === 'storyNode';
}

export function countStoryNodesByLayer(
  layerId: StoryHubLayerId,
  mapNodes: readonly StoryMapNode[],
): number {
  return mapNodes.filter((node) => node.layerId === layerId).length;
}

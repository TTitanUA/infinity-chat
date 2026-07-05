import type { Edge, Node, NodeChange } from '@xyflow/react';
import type { StoryCanvasLayout } from '@shared/story-settings';
import {
  getStoryMapZoneColumnCount,
  type StoryHubLayerId,
  type StoryMapEdge,
  type StoryMapGroup,
  type StoryMapNode,
} from './story-project-hub-map-model';
import {
  getStoryFlowGroupNodeSize,
  roundStoryCanvasNumber,
} from './story-project-hub-flow-viewport-model';

export { createStoryLayerFocusViewport } from './story-project-hub-flow-viewport-model';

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

// Раскладка v2 (фидбек 2026-07-03): зоны — производная от контента, не фиксированные прямоугольники
// v1. Три зоны (characters/groups/locations) в ряд слева направо, выровнены по верху; canon/
// storylines/scenes с карты убраны вместе со сцен-нодами (см. story-project-hub-map-model.ts).
const storyMapZonePadX = 70;
const storyMapZoneColumnGap = 90; // шаг колонок 320 = nodeWidth(230) + colGap(90)
const storyMapZoneRowGap = 64; // шаг рядов 146 = nodeHeight(82) + rowGap(64)
const storyMapZoneHeaderPad = 82; // первая нода в зоне начинается на y=82 (место под заголовок зоны)
const storyMapZonePadY = 40;
const storyMapZoneGap = 320; // gap между зонами в ряду (было 260 в v1, юзер просил пошире)
const storyMapOrigin = { x: 180, y: 120 } as const;
// Запасной «пол» размера полотна — покрывает малые и средние карты без пересчёта; для карт с
// большим количеством сущностей ниже вычисляется фактический bbox зон поверх этого минимума.
const storyFlowCanvasMinSize = {
  height: 2800,
  width: 3200,
} as const;

const storyFlowNodeSize = {
  height: 82,
  width: 230,
} as const;

const storyMapZoneOrder = [
  'characters',
  'groups',
  'locations',
  'items',
] as const satisfies readonly StoryHubLayerId[];

const storyMapZoneContent: Record<
  (typeof storyMapZoneOrder)[number],
  { readonly id: string; readonly summary: string; readonly title: string }
> = {
  characters: {
    id: 'characters-zone',
    summary: 'Действующие лица истории.',
    title: 'Персонажи',
  },
  groups: {
    id: 'groups-zone',
    summary: 'Семьи, компании, клубы и институции.',
    title: 'Группы',
  },
  locations: {
    id: 'locations-zone',
    summary: 'Места, маршруты и точки событий.',
    title: 'Локации',
  },
  items: {
    id: 'items-zone',
    summary: 'Вещи, артефакты и реликвии истории.',
    title: 'Предметы',
  },
};

// Размер зоны — прямая функция числа нод (без опоры на уже размещённые ноды): та же лестница
// колонок, что и позиционирование нод в story-project-hub-map-model.ts.
function getStoryMapZoneSize(nodeCount: number): StoryMapGroup['size'] {
  const cols = getStoryMapZoneColumnCount(Math.max(nodeCount, 1));
  const rows = Math.ceil(Math.max(nodeCount, 1) / cols);

  return {
    height:
      storyMapZoneHeaderPad +
      rows * storyFlowNodeSize.height +
      (rows - 1) * storyMapZoneRowGap +
      storyMapZonePadY,
    width:
      2 * storyMapZonePadX +
      cols * storyFlowNodeSize.width +
      (cols - 1) * storyMapZoneColumnGap,
  };
}

// storyFlowCanvasSize — исторически была константой; теперь вычисляется от фактического bbox зон
// (с запасом), но не меньше storyFlowCanvasMinSize — малые/средние карты не пересчитываются.
export function computeStoryFlowCanvasSize(groups: readonly StoryMapGroup[]): {
  readonly height: number;
  readonly width: number;
} {
  const bounds = groups.reduce(
    (acc, group) => ({
      height: Math.max(acc.height, group.position.y + group.size.height),
      width: Math.max(acc.width, group.position.x + group.size.width),
    }),
    { height: 0, width: 0 },
  );
  const canvasPadding = 400;

  return {
    height: Math.max(storyFlowCanvasMinSize.height, bounds.height + canvasPadding),
    width: Math.max(storyFlowCanvasMinSize.width, bounds.width + canvasPadding),
  };
}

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

export function createInitialStoryFlowNodes(
  mapNodes: readonly StoryMapNode[],
  canvasLayout?: StoryCanvasLayout,
): StoryFlowNode[] {
  const groupLayouts = createStoryMapGroupLayouts(mapNodes);
  const groupNodes = groupLayouts.map((group): StoryFlowGroupNode => {
    // Начальный minSize = сам вычисленный размер зоны (та же формула от nodeCount) — «минимум =
    // вычисленный размер от контента» (ТЗ). Ручное уменьшение (NodeResizer) дальше ограничивает
    // enforceStoryFlowGroupMinSizes/updateStoryFlowNodeData через getStoryFlowGroupMinSizeFromLayout.
    return {
      id: group.id,
      data: {
        ...group,
        isActiveLayer: false,
        minSize: group.size,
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
  // v1 хранил фиксированные зоны (characters/groups/locations/storylines/canon/scenes) — те давали
  // наложения нод и содержат позиции/размеры зон, снесённых вместе со сцен-/канон-/линия-нодами.
  // Применять их к раскладке v2 бессмысленно (id зон не совпадают, кроме трёх общих), поэтому
  // старые проекты просто получают чистую v2-раскладку — первое же перетаскивание сохранит version:2.
  if (!canvasLayout || canvasLayout.version !== 2) {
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
    version: 2,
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

// Раскладка v2: четыре зоны (characters/groups/locations/items) в ряд слева направо, выровнены по
// верху, gap между зонами storyMapZoneGap. Каждая зона размерена под своё фактическое число нод —
// наложений быть не может, потому что высота/ширина зоны считается от того же nodeCount, что и
// число колонок для позиционирования нод внутри неё (getStoryMapZoneColumnCount).
export function createStoryMapGroupLayouts(
  mapNodes: readonly StoryMapNode[],
): readonly StoryMapGroup[] {
  let cursorX = storyMapOrigin.x;

  return storyMapZoneOrder.map((layerId): StoryMapGroup => {
    const nodeCount = mapNodes.filter((node) => node.layerId === layerId).length;
    const size = getStoryMapZoneSize(nodeCount);
    const content = storyMapZoneContent[layerId];
    const group: StoryMapGroup = {
      id: content.id,
      layerId,
      position: { x: cursorX, y: storyMapOrigin.y },
      size,
      summary: content.summary,
      title: content.title,
    };

    cursorX += size.width + storyMapZoneGap;

    return group;
  });
}

// «Просто карта» (StoryMapScreen) больше не различает активный/неактивный слой — раньше
// activeLayerId управлял приглушением нод чужого слоя и видимостью resize-хендлов зоны при
// навигации по слоям через layerRail; теперь слоёв-как-режима-навигации нет, все зоны/ноды
// одинаково «активны» (isActiveLayer=true всегда, resize доступен на любой зоне, ноды не тускнеют).
// isSelected тоже всегда false — клик по ноде сразу ведёт на вики (onSelect), не открывает
// промежуточный quick-view с подсветкой выбора.
export function updateStoryFlowNodeData({
  handleNodeSelect,
  nodes,
}: {
  readonly handleNodeSelect: (nodeId: string) => void;
  readonly nodes: readonly StoryFlowNode[];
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
          isActiveLayer: true,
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
        isActiveLayer: true,
        isSelected: false,
        onSelect: handleNodeSelect,
        position: node.position,
      },
      zIndex: 1,
    };
  });
}

// storyMapZoneOrder — единственные id зон в раскладке v2, поэтому «зона по layerId» — простой
// поиск по контенту, без отдельного каталога позиций (тот считается в createStoryMapGroupLayouts).
function getStoryMapGroupIdByLayerId(layerId: StoryHubLayerId): string {
  return storyMapZoneContent[layerId as keyof typeof storyMapZoneContent]?.id ?? layerId;
}

function getStoryMapGroupByLayerId(layerId: StoryHubLayerId): { readonly id: string } {
  return { id: getStoryMapGroupIdByLayerId(layerId) };
}

// Минимум зоны = максимум из (а) формулы «размер под фактическое число нод слоя» — покрывает
// обычный случай без ручного вмешательства, и (б) bbox реально размещённых нод — подстраховка на
// случай, если пользователь перетащил ноду ближе к краю зоны, чем предполагала формула позиции.
function getStoryFlowGroupMinSizeFromLayout({
  layerId,
  nodes,
}: {
  readonly layerId: StoryHubLayerId;
  readonly nodes: readonly StoryFlowNode[];
}): StoryMapGroup['size'] {
  const layerNodes = nodes.filter(isStoryFlowMapNode).filter((node) => node.data.layerId === layerId);
  const contentBounds = layerNodes.reduce(
    (bounds, node) => ({
      height: Math.max(bounds.height, node.position.y + storyFlowNodeSize.height),
      width: Math.max(bounds.width, node.position.x + storyFlowNodeSize.width),
    }),
    { height: 0, width: 0 },
  );
  const formulaSize = getStoryMapZoneSize(layerNodes.length);

  return {
    height: Math.max(formulaSize.height, contentBounds.height + storyMapZonePadY),
    width: Math.max(formulaSize.width, contentBounds.width + storyMapZonePadX),
  };
}

export function isStoryFlowGroupNode(node: StoryFlowNode): node is StoryFlowGroupNode {
  return node.type === 'storyGroup';
}

export function isStoryFlowMapNode(node: StoryFlowNode): node is StoryFlowMapNode {
  return node.type === 'storyNode';
}

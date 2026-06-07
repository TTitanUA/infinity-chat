import type { Edge, Node, NodeChange } from '@xyflow/react';
import type { StoryCanvasLayout } from '@shared/story-settings';
import type {
  StoryHubLayerId,
  StoryMapEdge,
  StoryMapGroup,
  StoryMapNode,
} from './story-project-hub-map-model';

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

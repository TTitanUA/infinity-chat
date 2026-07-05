import { describe, expect, it } from 'vitest';
import type { NodeChange } from '@xyflow/react';
import {
  applyStoryCanvasLayoutToFlowNodes,
  createInitialStoryFlowNodes,
  createStoryCanvasLayoutFromFlowNodes,
  createStoryLayerFocusViewport,
  createStoryMapGroupLayouts,
  isStoryFlowGroupNode,
  isStoryFlowMapNode,
  shouldPersistStoryFlowNodeChanges,
  updateStoryFlowNodeData,
} from '@features/story/story-project-hub-flow-layout-model';
import type { StoryMapNode } from '@features/story/story-project-hub-map-model';

const mapNode = (overrides: Partial<StoryMapNode> = {}): StoryMapNode => ({
  detail: 'Деталь узла.',
  id: 'character-nika',
  layerId: 'characters',
  openLabel: 'Открыть',
  position: { x: 70, y: 82 },
  summary: 'Сводка.',
  title: 'Ника',
  tone: 'character',
  typeLabel: 'персонаж',
  ...overrides,
});

function manyNodes(layerId: StoryMapNode['layerId'], count: number): StoryMapNode[] {
  return Array.from({ length: count }, (_, index) =>
    mapNode({ id: `${layerId}-${index}`, layerId }),
  );
}

describe('story-project-hub-flow-layout-model', () => {
  it('sizes a zone from its node count (12 nodes -> 3 columns, height fits 4 rows)', () => {
    const groups = createStoryMapGroupLayouts(manyNodes('characters', 12));
    const charactersZone = groups.find((group) => group.layerId === 'characters')!;

    // cols = 12 <= 12 ? 3 : 4 -> 3; rows = ceil(12/3) = 4.
    expect(charactersZone.size.width).toBe(2 * 70 + 3 * 230 + 2 * 90);
    expect(charactersZone.size.height).toBe(82 + 4 * 82 + 3 * 64 + 40);

    // Реальные позиции последнего ряда нод не выходят за вычисленную высоту зоны.
    const flowNodes = createInitialStoryFlowNodes(manyNodes('characters', 12));
    const lastRowNodes = flowNodes.filter(isStoryFlowMapNode).filter((node) => node.data.layerId === 'characters');
    const maxNodeBottom = Math.max(...lastRowNodes.map((node) => node.position.y + 82));

    expect(maxNodeBottom).toBeLessThanOrEqual(charactersZone.size.height);
  });

  it('grows column count for very large layers (13+ nodes -> 4 columns)', () => {
    const groups = createStoryMapGroupLayouts(manyNodes('locations', 13));
    const locationsZone = groups.find((group) => group.layerId === 'locations')!;

    expect(locationsZone.size.width).toBe(2 * 70 + 4 * 230 + 3 * 90);
  });

  it('lays out characters/groups/locations/items left to right without overlaps', () => {
    const groups = createStoryMapGroupLayouts([
      ...manyNodes('groups', 3),
      ...manyNodes('characters', 12),
      ...manyNodes('locations', 5),
      ...manyNodes('items', 2),
    ]);
    const charactersZone = groups.find((group) => group.layerId === 'characters')!;
    const groupsZone = groups.find((group) => group.layerId === 'groups')!;
    const locationsZone = groups.find((group) => group.layerId === 'locations')!;
    const itemsZone = groups.find((group) => group.layerId === 'items')!;

    expect(groups).toHaveLength(4);
    // Порядок в ряду слева направо — characters, groups, locations, items (вики предметов).
    expect(charactersZone.position).toEqual({ x: 180, y: 120 });
    expect(groupsZone.position.y).toBe(charactersZone.position.y);
    expect(locationsZone.position.y).toBe(charactersZone.position.y);
    expect(itemsZone.position.y).toBe(charactersZone.position.y);
    // gap 320 между зонами (юзер просил пошире, было 260 в v1) — никаких пересечений по X.
    expect(groupsZone.position.x).toBe(charactersZone.position.x + charactersZone.size.width + 320);
    expect(locationsZone.position.x).toBe(groupsZone.position.x + groupsZone.size.width + 320);
    expect(itemsZone.position.x).toBe(locationsZone.position.x + locationsZone.size.width + 320);
    expect(itemsZone.title).toBe('Предметы');
  });

  it('ignores a v1 canvasLayout (fixed zones, could contain removed scene/canon zones)', () => {
    const nodes = createInitialStoryFlowNodes(manyNodes('characters', 1));
    const withV1Layout = applyStoryCanvasLayoutToFlowNodes(nodes, {
      version: 1,
      groups: [{ id: 'characters-zone', position: { x: 9999, y: 9999 } }],
      nodes: [{ id: 'characters-0', position: { x: 9999, y: 9999 } }],
    });

    expect(withV1Layout).toBe(nodes);
  });

  it('applies a v2 canvasLayout and enforceGroupMinSizes/save write version 2', () => {
    const nodes = createInitialStoryFlowNodes(manyNodes('characters', 1));
    const withV2Layout = applyStoryCanvasLayoutToFlowNodes(nodes, {
      version: 2,
      groups: [
        {
          id: 'characters-zone',
          position: { x: 500, y: 300 },
          size: { height: 400, width: 900 },
        },
      ],
      nodes: [{ id: 'characters-0', position: { x: 40, y: 40 } }],
    });
    const groupNode = withV2Layout.find((node) => node.id === 'characters-zone');

    expect(groupNode?.position).toEqual({ x: 500, y: 300 });

    const saved = createStoryCanvasLayoutFromFlowNodes(withV2Layout);

    expect(saved.version).toBe(2);
  });

  it('restores, updates and serializes story flow layout state', () => {
    const flowNodes = createInitialStoryFlowNodes([mapNode()], {
      version: 2,
      groups: [
        {
          id: 'characters-zone',
          position: { x: 420.123, y: 640.456 },
          size: { height: 620.987, width: 860.654 },
        },
      ],
      nodes: [{ id: 'character-nika', position: { x: 180.111, y: 140.222 } }],
    });
    const updatedNodes = updateStoryFlowNodeData({
      handleNodeSelect: () => undefined,
      nodes: flowNodes,
    });
    const groupNode = updatedNodes.find((node) => node.id === 'characters-zone');
    const storyNode = updatedNodes.find((node) => node.id === 'character-nika');
    const serialized = createStoryCanvasLayoutFromFlowNodes(updatedNodes);

    expect(groupNode?.data).toMatchObject({
      isActiveLayer: true,
      position: { x: 420.123, y: 640.456 },
      size: { height: 620.987, width: 860.654 },
    });
    expect(storyNode?.data).toMatchObject({
      isActiveLayer: true,
      isSelected: false,
      position: { x: 180.111, y: 140.222 },
    });
    expect(serialized.version).toBe(2);
    expect(serialized.groups.find((group) => group.id === 'characters-zone')).toMatchObject({
      position: { x: 420.12, y: 640.46 },
      size: { height: 620.99, width: 860.65 },
    });
    expect(serialized.nodes).toContainEqual({
      id: 'character-nika',
      position: { x: 180.11, y: 140.22 },
    });
  });

  it('derives focus viewport and layout persistence signals', () => {
    const flowNodes = createInitialStoryFlowNodes([mapNode()]);
    const groupNode = flowNodes.find((node) => node.id === 'characters-zone');

    expect(groupNode?.type).toBe('storyGroup');
    expect(isStoryFlowGroupNode(groupNode!)).toBe(true);
    expect(
      createStoryLayerFocusViewport({
        groupNode: groupNode as Extract<(typeof flowNodes)[number], { type: 'storyGroup' }>,
        viewportSize: { height: 820, width: 1280 },
      }),
    ).toMatchObject({ zoom: expect.any(Number) });
    expect(
      shouldPersistStoryFlowNodeChanges([
        { id: 'character-nika', position: { x: 1, y: 2 }, type: 'position' },
      ] as NodeChange[]),
    ).toBe(true);
    expect(
      shouldPersistStoryFlowNodeChanges([{ id: 'character-nika', selected: true, type: 'select' }]),
    ).toBe(false);
  });
});

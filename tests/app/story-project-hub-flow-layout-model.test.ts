import { describe, expect, it } from 'vitest';
import type { NodeChange } from '@xyflow/react';
import {
  createInitialStoryFlowNodes,
  createStoryCanvasLayoutFromFlowNodes,
  createStoryLayerFocusViewport,
  createStoryMapGroupLayouts,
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

describe('story-project-hub-flow-layout-model', () => {
  it('keeps story map groups responsive to expanded layer contents', () => {
    const groups = createStoryMapGroupLayouts([
      mapNode({
        id: 'group-wide',
        layerId: 'groups',
        position: { x: 650, y: 330 },
        tone: 'group',
      }),
      mapNode({ id: 'character-nika', layerId: 'characters', tone: 'character' }),
      mapNode({ id: 'location-house', layerId: 'locations', tone: 'location' }),
      mapNode({ id: 'storyline-secret', layerId: 'storylines', tone: 'storyline' }),
      mapNode({ id: 'scene-1', layerId: 'scenes', tone: 'scene' }),
    ]);
    const groupsZone = groups.find((group) => group.layerId === 'groups')!;
    const charactersZone = groups.find((group) => group.layerId === 'characters')!;
    const locationsZone = groups.find((group) => group.layerId === 'locations')!;
    const storylinesZone = groups.find((group) => group.layerId === 'storylines')!;
    const scenesZone = groups.find((group) => group.layerId === 'scenes')!;

    expect(groupsZone.size.width).toBeGreaterThan(720);
    expect(charactersZone.position.x).toBeGreaterThan(
      groupsZone.position.x + groupsZone.size.width,
    );
    expect(locationsZone.position.x).toBeGreaterThan(
      charactersZone.position.x + charactersZone.size.width,
    );
    expect(storylinesZone.position.y).toBeGreaterThan(
      groupsZone.position.y + groupsZone.size.height,
    );
    expect(scenesZone.position.y).toBeGreaterThan(
      storylinesZone.position.y + storylinesZone.size.height,
    );
  });

  it('restores, updates and serializes story flow layout state', () => {
    const flowNodes = createInitialStoryFlowNodes([mapNode()], {
      groups: [
        {
          id: 'characters-zone',
          position: { x: 420.123, y: 640.456 },
          size: { height: 620.987, width: 860.654 },
        },
      ],
      nodes: [{ id: 'character-nika', position: { x: 180.111, y: 140.222 } }],
      version: 1,
    });
    const updatedNodes = updateStoryFlowNodeData({
      activeLayerId: 'characters',
      handleNodeSelect: () => undefined,
      nodes: flowNodes,
      selectedNodeId: 'character-nika',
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
      isSelected: true,
      position: { x: 180.111, y: 140.222 },
    });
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

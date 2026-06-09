import { describe, expect, it, vi } from 'vitest';
import type { NodeChange } from '@xyflow/react';
import {
  createInitialStoryFlowNodes,
  type StoryFlowLayoutState,
  type StoryFlowNode,
  type StoryMapNode,
} from '@features/story/story-project-hub-map-model';
import {
  createStoryProjectHubCanvasInteractionHandlers,
  createStoryProjectHubLayerFocusHandler,
} from '@features/story/story-project-hub-canvas-interactions';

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

describe('story-project-hub-canvas-interactions', () => {
  it('focuses the selected layer group through the current React Flow viewport', () => {
    const setViewport = vi.fn(async () => undefined);
    const layoutNodes = createInitialStoryFlowNodes([mapNode()]);
    const focusLayerGroup = createStoryProjectHubLayerFocusHandler({
      getFlowInstance: () => ({ setViewport }),
      getLayoutNodes: () => layoutNodes,
      getViewportSize: () => ({ height: 820, width: 1280 }),
    });

    focusLayerGroup('characters');

    expect(setViewport).toHaveBeenCalledWith({
      x: expect.any(Number),
      y: expect.any(Number),
      zoom: expect.any(Number),
    });
  });

  it('maps node/layer selections and node changes into Hub state callbacks', () => {
    let layoutState: StoryFlowLayoutState = {
      nodes: createInitialStoryFlowNodes([
        mapNode(),
        mapNode({
          id: 'location-house',
          layerId: 'locations',
          tone: 'location',
        }),
      ]),
      signature: 'story-map-a',
    };
    const setActiveLayerId = vi.fn();
    const setLayerActionStatus = vi.fn();
    const setLayerSidebarMode = vi.fn();
    const setLayoutState = vi.fn(
      (
        updater: StoryFlowLayoutState | ((current: StoryFlowLayoutState) => StoryFlowLayoutState),
      ) => {
        layoutState = typeof updater === 'function' ? updater(layoutState) : updater;
      },
    );
    const setSelectedNodeId = vi.fn();
    const scheduleLayoutSave = vi.fn();
    const focusLayerGroup = vi.fn();
    const handlers = createStoryProjectHubCanvasInteractionHandlers({
      activeLayerId: 'characters',
      focusLayerGroup,
      initialLayoutNodes: layoutState.nodes,
      scheduleLayoutSave,
      setActiveLayerId,
      setLayerActionStatus,
      setLayerSidebarMode,
      setLayoutState,
      setSelectedNodeId,
      storyMapNodes: [
        mapNode(),
        mapNode({
          id: 'location-house',
          layerId: 'locations',
          tone: 'location',
        }),
      ],
      storyMapSignature: 'story-map-a',
    });

    handlers.handleNodeSelect('missing-node');

    expect(setLayerSidebarMode).not.toHaveBeenCalled();
    expect(setActiveLayerId).not.toHaveBeenCalled();
    expect(setSelectedNodeId).not.toHaveBeenCalled();

    handlers.handleNodeSelect('location-house');

    expect(setLayerSidebarMode).toHaveBeenCalledWith(null);
    expect(setActiveLayerId).toHaveBeenCalledWith('locations');
    expect(setSelectedNodeId).toHaveBeenCalledWith(null);

    vi.clearAllMocks();
    handlers.handleNodeSelect('character-nika');

    expect(setLayerSidebarMode).toHaveBeenCalledWith(null);
    expect(setSelectedNodeId).toHaveBeenCalledWith('character-nika');
    expect(setActiveLayerId).not.toHaveBeenCalled();

    vi.clearAllMocks();
    handlers.handleLayerSelect('groups');

    expect(setActiveLayerId).toHaveBeenCalledWith('groups');
    expect(focusLayerGroup).toHaveBeenCalledWith('groups');
    expect(setSelectedNodeId).toHaveBeenCalledWith(null);
    expect(setLayerSidebarMode).toHaveBeenCalledWith(null);
    expect(setLayerActionStatus).toHaveBeenCalledWith(null);

    handlers.handleNodesChange([
      {
        id: 'character-nika',
        position: { x: 180, y: 240 },
        type: 'position',
      },
    ] as NodeChange<StoryFlowNode>[]);

    expect(scheduleLayoutSave).toHaveBeenCalledWith(expect.any(Array));
    expect(layoutState.nodes.find((node) => node.id === 'character-nika')?.position).toMatchObject({
      x: 180,
      y: 240,
    });

    scheduleLayoutSave.mockClear();
    handlers.handleNodesChange([
      {
        id: 'character-nika',
        selected: true,
        type: 'select',
      },
    ] as NodeChange<StoryFlowNode>[]);

    expect(scheduleLayoutSave).not.toHaveBeenCalled();
  });
});

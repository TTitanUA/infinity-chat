import { describe, expect, it, vi } from 'vitest';
import type { NodeChange } from '@xyflow/react';
import {
  createInitialStoryFlowNodes,
  type StoryFlowLayoutState,
  type StoryFlowNode,
  type StoryMapNode,
} from '@features/story/story-project-hub-map-model';
import { createStoryProjectHubNodesChangeHandler } from '@features/story/story-project-hub-canvas-interactions';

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

// Ф5-снос hubView: layer/node-select хендлеры этого модуля удалены вместе со
// StoryProjectHubCanvas/-Overlays (карта больше не различает активный слой и не открывает
// quick view). Единственная живая функция — сохранение лейаута при drag/resize (StoryMapScreen).
describe('story-project-hub-canvas-interactions', () => {
  it('applies position/dimension node changes and schedules a layout save', () => {
    let layoutState: StoryFlowLayoutState = {
      nodes: createInitialStoryFlowNodes([mapNode()]),
      signature: 'story-map-a',
    };
    const setLayoutState = vi.fn(
      (
        updater: StoryFlowLayoutState | ((current: StoryFlowLayoutState) => StoryFlowLayoutState),
      ) => {
        layoutState = typeof updater === 'function' ? updater(layoutState) : updater;
      },
    );
    const scheduleLayoutSave = vi.fn();
    const handleNodesChange = createStoryProjectHubNodesChangeHandler({
      initialLayoutNodes: layoutState.nodes,
      scheduleLayoutSave,
      setLayoutState,
      storyMapSignature: 'story-map-a',
    });

    handleNodesChange([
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
  });

  it('does not schedule a layout save for non-position/dimension changes (e.g. select)', () => {
    const layoutState: StoryFlowLayoutState = {
      nodes: createInitialStoryFlowNodes([mapNode()]),
      signature: 'story-map-a',
    };
    const setLayoutState = vi.fn();
    const scheduleLayoutSave = vi.fn();
    const handleNodesChange = createStoryProjectHubNodesChangeHandler({
      initialLayoutNodes: layoutState.nodes,
      scheduleLayoutSave,
      setLayoutState,
      storyMapSignature: 'story-map-a',
    });

    handleNodesChange([
      {
        id: 'character-nika',
        selected: true,
        type: 'select',
      },
    ] as NodeChange<StoryFlowNode>[]);

    expect(scheduleLayoutSave).not.toHaveBeenCalled();
  });

  it('resets to initialLayoutNodes when the current layout signature is stale', () => {
    const initialLayoutNodes = createInitialStoryFlowNodes([mapNode()]);
    let layoutState: StoryFlowLayoutState = {
      nodes: createInitialStoryFlowNodes([mapNode({ position: { x: 999, y: 999 } })]),
      signature: 'story-map-stale',
    };
    const setLayoutState = vi.fn(
      (
        updater: StoryFlowLayoutState | ((current: StoryFlowLayoutState) => StoryFlowLayoutState),
      ) => {
        layoutState = typeof updater === 'function' ? updater(layoutState) : updater;
      },
    );
    const handleNodesChange = createStoryProjectHubNodesChangeHandler({
      initialLayoutNodes,
      scheduleLayoutSave: vi.fn(),
      setLayoutState,
      storyMapSignature: 'story-map-fresh',
    });

    handleNodesChange([
      { id: 'character-nika', position: { x: 5, y: 6 }, type: 'position' },
    ] as NodeChange<StoryFlowNode>[]);

    expect(layoutState.signature).toBe('story-map-fresh');
    expect(layoutState.nodes.find((node) => node.id === 'character-nika')?.position).toMatchObject({
      x: 5,
      y: 6,
    });
  });
});

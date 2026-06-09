import { describe, expect, it } from 'vitest';
import {
  createStoryLayerFocusViewport,
  getStoryFlowGroupNodeSize,
  roundStoryCanvasNumber,
} from '@features/story/story-project-hub-flow-viewport-model';
import type { StoryFlowGroupNode } from '@features/story/story-project-hub-flow-layout-model';

describe('story project hub flow viewport model', () => {
  it('derives a centered layer viewport with clamped rounded zoom', () => {
    expect(
      createStoryLayerFocusViewport({
        groupNode: storyGroupNode({
          height: 420,
          position: { x: 1160, y: 520 },
          width: 720,
        }),
        viewportSize: { height: 820, width: 1280 },
      }),
    ).toEqual({
      x: -1062.4,
      y: -407.6,
      zoom: 1.12,
    });
  });

  it('reads group dimensions from measured values, numeric styles, then data fallback', () => {
    expect(
      getStoryFlowGroupNodeSize(
        storyGroupNode({
          height: 512.345,
          style: { height: 900, width: 1000 },
          width: 768.987,
        }),
      ),
    ).toEqual({ height: 512.345, width: 768.987 });
    expect(
      getStoryFlowGroupNodeSize(
        storyGroupNode({
          height: undefined,
          style: { height: 900, width: 1000 },
          width: undefined,
        }),
      ),
    ).toEqual({ height: 900, width: 1000 });
    expect(
      getStoryFlowGroupNodeSize(
        storyGroupNode({
          height: undefined,
          style: { height: '900px', width: '1000px' },
          width: undefined,
        }),
      ),
    ).toEqual({ height: 420, width: 720 });
  });

  it('rounds canvas numbers to two decimals', () => {
    expect(roundStoryCanvasNumber(42.456)).toBe(42.46);
    expect(roundStoryCanvasNumber(-12.344)).toBe(-12.34);
  });
});

function storyGroupNode(overrides: Partial<StoryFlowGroupNode> = {}): StoryFlowGroupNode {
  return {
    id: 'characters-zone',
    data: {
      id: 'characters-zone',
      isActiveLayer: false,
      layerId: 'characters',
      minSize: { height: 220, width: 420 },
      position: { x: 1160, y: 520 },
      size: { height: 420, width: 720 },
      summary: 'Действующие лица истории.',
      title: 'Персонажи',
    },
    focusable: false,
    height: 420,
    initialHeight: 420,
    initialWidth: 720,
    position: { x: 1160, y: 520 },
    selectable: false,
    style: { height: 420, width: 720 },
    type: 'storyGroup',
    width: 720,
    ...overrides,
  };
}

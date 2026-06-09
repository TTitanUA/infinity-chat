import type { StoryFlowGroupNode } from './story-project-hub-flow-layout-model';

const storyLayerFocusViewport = {
  maxZoom: 1.12,
  minZoom: 0.48,
  padding: 120,
} as const;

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

export function getStoryFlowGroupNodeSize(
  node: StoryFlowGroupNode,
): StoryFlowGroupNode['data']['size'] {
  return {
    height: node.height ?? getNumericCssSize(node.style?.height) ?? node.data.size.height,
    width: node.width ?? getNumericCssSize(node.style?.width) ?? node.data.size.width,
  };
}

export function roundStoryCanvasNumber(value: number): number {
  return Number(value.toFixed(2));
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

import { applyNodeChanges, type NodeChange } from '@xyflow/react';
import {
  createStoryLayerFocusViewport,
  enforceStoryFlowGroupMinSizes,
  isStoryFlowGroupNode,
  shouldPersistStoryFlowNodeChanges,
  type StoryFlowGroupNode,
  type StoryFlowLayoutState,
  type StoryFlowNode,
  type StoryHubLayerId,
  type StoryMapNode,
} from './story-project-hub-map-model';
import type { StoryLayerActionStatus, StoryLayerSidebarMode } from './story-project-hub-ui';

type StoryProjectHubSetter<T> = (value: T) => void;
type StoryProjectHubStateSetter<T> = (value: T | ((current: T) => T)) => void;
type StoryProjectHubViewport = {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
};
type StoryProjectHubFlowInstance = {
  readonly setViewport: (viewport: StoryProjectHubViewport) => unknown;
};

export function createStoryProjectHubLayerFocusHandler({
  getFlowInstance,
  getLayoutNodes,
  getViewportSize,
}: {
  readonly getFlowInstance: () => StoryProjectHubFlowInstance | null;
  readonly getLayoutNodes: () => readonly StoryFlowNode[];
  readonly getViewportSize: () => {
    readonly height: number;
    readonly width: number;
  };
}): (layerId: StoryHubLayerId) => void {
  return (layerId) => {
    const groupNode = getLayoutNodes().find(
      (node): node is StoryFlowGroupNode =>
        isStoryFlowGroupNode(node) && node.data.layerId === layerId,
    );
    const flowInstance = getFlowInstance();

    if (!groupNode || !flowInstance) {
      return;
    }

    void flowInstance.setViewport(
      createStoryLayerFocusViewport({
        groupNode,
        viewportSize: getViewportSize(),
      }),
    );
  };
}

export function createStoryProjectHubCanvasInteractionHandlers({
  activeLayerId,
  focusLayerGroup,
  initialLayoutNodes,
  scheduleLayoutSave,
  setActiveLayerId,
  setLayerActionStatus,
  setLayerSidebarMode,
  setLayoutState,
  setSelectedNodeId,
  storyMapNodes,
  storyMapSignature,
}: {
  readonly activeLayerId: StoryHubLayerId;
  readonly focusLayerGroup: (layerId: StoryHubLayerId) => void;
  readonly initialLayoutNodes: StoryFlowNode[];
  readonly scheduleLayoutSave: (nodes: readonly StoryFlowNode[]) => void;
  readonly setActiveLayerId: StoryProjectHubSetter<StoryHubLayerId>;
  readonly setLayerActionStatus: StoryProjectHubSetter<StoryLayerActionStatus | null>;
  readonly setLayerSidebarMode: StoryProjectHubSetter<StoryLayerSidebarMode | null>;
  readonly setLayoutState: StoryProjectHubStateSetter<StoryFlowLayoutState>;
  readonly setSelectedNodeId: StoryProjectHubSetter<string | null>;
  readonly storyMapNodes: readonly StoryMapNode[];
  readonly storyMapSignature: string;
}): {
  readonly handleLayerSelect: (layerId: StoryHubLayerId) => void;
  readonly handleNodeSelect: (nodeId: string) => void;
  readonly handleNodesChange: (changes: NodeChange<StoryFlowNode>[]) => void;
} {
  return {
    handleLayerSelect: createStoryProjectHubLayerSelectHandler({
      focusLayerGroup,
      setActiveLayerId,
      setLayerActionStatus,
      setLayerSidebarMode,
      setSelectedNodeId,
    }),
    handleNodeSelect: createStoryProjectHubNodeSelectHandler({
      activeLayerId,
      setActiveLayerId,
      setLayerSidebarMode,
      setSelectedNodeId,
      storyMapNodes,
    }),
    handleNodesChange: createStoryProjectHubNodesChangeHandler({
      initialLayoutNodes,
      scheduleLayoutSave,
      setLayoutState,
      storyMapSignature,
    }),
  };
}

export function createStoryProjectHubLayerSelectHandler({
  focusLayerGroup,
  setActiveLayerId,
  setLayerActionStatus,
  setLayerSidebarMode,
  setSelectedNodeId,
}: {
  readonly focusLayerGroup: (layerId: StoryHubLayerId) => void;
  readonly setActiveLayerId: StoryProjectHubSetter<StoryHubLayerId>;
  readonly setLayerActionStatus: StoryProjectHubSetter<StoryLayerActionStatus | null>;
  readonly setLayerSidebarMode: StoryProjectHubSetter<StoryLayerSidebarMode | null>;
  readonly setSelectedNodeId: StoryProjectHubSetter<string | null>;
}): (layerId: StoryHubLayerId) => void {
  return (layerId) => {
    setActiveLayerId(layerId);
    focusLayerGroup(layerId);
    setSelectedNodeId(null);
    setLayerSidebarMode(null);
    setLayerActionStatus(null);
  };
}

export function createStoryProjectHubNodeSelectHandler({
  activeLayerId,
  setActiveLayerId,
  setLayerSidebarMode,
  setSelectedNodeId,
  storyMapNodes,
}: {
  readonly activeLayerId: StoryHubLayerId;
  readonly setActiveLayerId: StoryProjectHubSetter<StoryHubLayerId>;
  readonly setLayerSidebarMode: StoryProjectHubSetter<StoryLayerSidebarMode | null>;
  readonly setSelectedNodeId: StoryProjectHubSetter<string | null>;
  readonly storyMapNodes: readonly StoryMapNode[];
}): (nodeId: string) => void {
  return (nodeId) => {
    const node = storyMapNodes.find((item) => item.id === nodeId);

    if (!node) {
      return;
    }

    setLayerSidebarMode(null);

    if (node.layerId !== activeLayerId) {
      setActiveLayerId(node.layerId);
      setSelectedNodeId(null);
      return;
    }

    setSelectedNodeId(nodeId);
  };
}

export function createStoryProjectHubNodesChangeHandler({
  initialLayoutNodes,
  scheduleLayoutSave,
  setLayoutState,
  storyMapSignature,
}: {
  readonly initialLayoutNodes: StoryFlowNode[];
  readonly scheduleLayoutSave: (nodes: readonly StoryFlowNode[]) => void;
  readonly setLayoutState: StoryProjectHubStateSetter<StoryFlowLayoutState>;
  readonly storyMapSignature: string;
}): (changes: NodeChange<StoryFlowNode>[]) => void {
  return (changes) => {
    let nextLayoutNodes: StoryFlowNode[] | null = null;

    setLayoutState((current) => {
      const currentNodes =
        current.signature === storyMapSignature ? current.nodes : initialLayoutNodes;
      const nodes = enforceStoryFlowGroupMinSizes(applyNodeChanges(changes, currentNodes));

      if (shouldPersistStoryFlowNodeChanges(changes)) {
        nextLayoutNodes = nodes;
      }

      return {
        nodes,
        signature: storyMapSignature,
      };
    });

    if (nextLayoutNodes !== null) {
      scheduleLayoutSave(nextLayoutNodes);
    }
  };
}

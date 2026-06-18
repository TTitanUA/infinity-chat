import {
  countStoryNodesByLayer,
  createInitialStoryFlowNodes,
  createStoryMapEdges,
  createStoryMapNodes,
  createStoryMapSignature,
  type StoryCodexRelation,
  type StoryFlowNode,
  type StoryHubLayerId,
  type StoryMapEdge,
  type StoryMapNode,
  type StorySetup,
} from './story-project-hub-map-model';
import type { StoryMapLoadState } from './story-project-hub-map-state';
import {
  createRelationDeleteTarget,
  type RelationDeleteTarget,
} from './story-project-hub-relation-display';

type StoryProjectHubLayerDefinition = {
  readonly id: StoryHubLayerId;
};

export type StoryProjectHubLayerStat<TLayer extends StoryProjectHubLayerDefinition> = {
  readonly count: number;
  readonly layer: TLayer;
};

export type StoryProjectHubDerivedState<TLayer extends StoryProjectHubLayerDefinition> = {
  readonly activeLayer: TLayer;
  readonly activeRelations: readonly StoryCodexRelation[];
  readonly initialLayoutNodes: StoryFlowNode[];
  readonly layerStats: readonly StoryProjectHubLayerStat<TLayer>[];
  readonly relationDeleteTarget: RelationDeleteTarget | null;
  readonly selectedNode: StoryMapNode | null;
  readonly storyCanvasLayout: StorySetup['canvasLayout'];
  readonly storyMapEdges: readonly StoryMapEdge[];
  readonly storyMapNodes: readonly StoryMapNode[];
  readonly storyMapSignature: string;
  readonly storySetup: StorySetup;
  readonly templatePending: boolean;
};

export function createEmptyStoryProjectHubSetup(): StorySetup {
  return {
    draftMarkdown: '',
    setupPhase: 'template-pending',
    templateId: null,
  };
}

export function createStoryProjectHubDerivedState<TLayer extends StoryProjectHubLayerDefinition>({
  activeLayerId,
  fallbackLayer,
  layerDefinitions,
  mapLoadState,
  projectStorySetup,
  relationDeleteTargetId,
  selectedNodeId,
}: {
  readonly activeLayerId: StoryHubLayerId;
  readonly fallbackLayer: TLayer;
  readonly layerDefinitions: readonly TLayer[];
  readonly mapLoadState: StoryMapLoadState;
  readonly projectStorySetup: StorySetup | null | undefined;
  readonly relationDeleteTargetId: string | null;
  readonly selectedNodeId: string | null;
}): StoryProjectHubDerivedState<TLayer> {
  const storySetup = projectStorySetup ?? createEmptyStoryProjectHubSetup();
  const templatePending = storySetup.templateId === null;
  const storyMapNodes = createStoryMapNodes({
    entities: mapLoadState.entities,
    memoryItems: mapLoadState.memoryItems,
    sessions: mapLoadState.sessions,
    storySetup,
  });
  const storyMapEdges = createStoryMapEdges({
    nodes: storyMapNodes,
    relations: mapLoadState.relations,
  });
  const activeLayer = layerDefinitions.find((layer) => layer.id === activeLayerId) ?? fallbackLayer;
  const layerStats = layerDefinitions.map((layer) => ({
    count: countStoryNodesByLayer(layer.id, storyMapNodes),
    layer,
  }));
  const activeRelations = mapLoadState.relations.filter((relation) => relation.status === 'active');
  const relationDeleteTarget =
    relationDeleteTargetId === null
      ? null
      : createRelationDeleteTarget({
          entities: mapLoadState.entities,
          relation:
            activeRelations.find((relation) => relation.id === relationDeleteTargetId) ?? null,
        });
  const selectedNode = storyMapNodes.find((node) => node.id === selectedNodeId) ?? null;
  const storyMapSignature = createStoryMapSignature(storyMapNodes);
  const storyCanvasLayout = storySetup.canvasLayout;
  const initialLayoutNodes = createInitialStoryFlowNodes(storyMapNodes, storyCanvasLayout);

  return {
    activeLayer,
    activeRelations,
    initialLayoutNodes,
    layerStats,
    relationDeleteTarget,
    selectedNode,
    storyCanvasLayout,
    storyMapEdges,
    storyMapNodes,
    storyMapSignature,
    storySetup,
    templatePending,
  };
}

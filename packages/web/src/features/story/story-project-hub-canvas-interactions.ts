import { applyNodeChanges, type NodeChange } from '@xyflow/react';
import {
  enforceStoryFlowGroupMinSizes,
  shouldPersistStoryFlowNodeChanges,
  type StoryFlowLayoutState,
  type StoryFlowNode,
} from './story-project-hub-map-model';

type StoryProjectHubStateSetter<T> = (value: T | ((current: T) => T)) => void;

// Ф5-снос hubView: layer/node-select хендлеры (focus-viewport по слою, quick-view выбор ноды)
// удалены вместе со StoryProjectHubCanvas/-Overlays — StoryMapScreen не различает активный слой и
// не открывает промежуточный quick view (клик по ноде сразу ведёт на вики). Единственное живое —
// сохранение лейаута при drag/resize, используется StoryMapScreen.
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

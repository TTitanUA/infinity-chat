import {
  StoryFlowEdgeLine,
  StoryFlowGroupFrame,
  StoryFlowNodeCard,
} from './story-project-hub-flow-renderer-components';

export { getStoryHubFlowEdgeClassName } from './story-project-hub-flow-renderer-classes';

export const storyFlowNodeTypes = {
  storyGroup: StoryFlowGroupFrame,
  storyNode: StoryFlowNodeCard,
} as const;

export const storyFlowEdgeTypes = {
  storyEdge: StoryFlowEdgeLine,
} as const;

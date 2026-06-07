import { describe, expect, it } from 'vitest';

import {
  getStoryHubFlowEdgeClassName,
  storyFlowEdgeTypes,
  storyFlowNodeTypes,
} from '@features/story/story-project-hub-flow-renderers';

describe('Story Project Hub flow renderers', () => {
  it('exports the React Flow renderer maps used by the hub canvas', () => {
    expect(storyFlowNodeTypes).toEqual(
      expect.objectContaining({
        storyGroup: expect.any(Function),
        storyNode: expect.any(Function),
      }),
    );
    expect(storyFlowEdgeTypes).toEqual(
      expect.objectContaining({
        storyEdge: expect.any(Function),
      }),
    );
  });

  it('composes edge classes by relation tone', () => {
    const accentClassName = getStoryHubFlowEdgeClassName('accent');
    const mutedClassName = getStoryHubFlowEdgeClassName('muted');
    const warningClassName = getStoryHubFlowEdgeClassName('warning');

    expect(accentClassName).toContain('flowEdge');
    expect(mutedClassName).toContain('flowEdge');
    expect(mutedClassName).toContain('flowEdgeToneMuted');
    expect(warningClassName).toContain('flowEdge');
    expect(warningClassName).toContain('flowEdgeToneWarning');
  });
});

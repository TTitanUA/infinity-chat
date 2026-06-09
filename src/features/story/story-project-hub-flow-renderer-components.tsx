import { type CSSProperties, type KeyboardEvent, type JSX } from 'react';
import {
  BaseEdge,
  Handle,
  NodeResizer,
  Position,
  getBezierPath,
  type EdgeProps,
  type NodeProps,
} from '@xyflow/react';

import type {
  StoryFlowEdge,
  StoryFlowGroupNode,
  StoryFlowMapNode,
} from './story-project-hub-map-model';
import { getStoryHubFlowEdgeClassName } from './story-project-hub-flow-renderer-classes';
import styles from './story-project-hub-flow-renderers.module.css';

const storyGroupLayerFrameStyle = {
  background:
    'linear-gradient(180deg, color-mix(in srgb, #db2777 12%, transparent), color-mix(in srgb, #db2777 5%, transparent))',
  borderColor: 'color-mix(in srgb, #ec4899 40%, var(--color-border))',
} satisfies CSSProperties;
const storyGroupLayerHeaderStyle = {
  color: '#f9a8d4',
} satisfies CSSProperties;
const storyGroupNodeStyle = {
  background: 'color-mix(in srgb, #db2777 12%, var(--color-surface) 94%)',
  borderColor: 'color-mix(in srgb, #ec4899 55%, var(--color-border))',
} satisfies CSSProperties;
const storyGroupNodeTypeStyle = {
  color: '#f9a8d4',
} satisfies CSSProperties;

export function StoryFlowGroupFrame({ data }: NodeProps<StoryFlowGroupNode>): JSX.Element {
  return (
    <div
      aria-hidden="true"
      className={styles.mapGroup}
      data-active-layer={data.isActiveLayer}
      data-layer={data.layerId}
      data-map-height={data.size.height}
      data-map-width={data.size.width}
      data-map-x={data.position.x}
      data-map-y={data.position.y}
      data-testid={`story-hub-group-${data.layerId}`}
      style={data.layerId === 'groups' ? storyGroupLayerFrameStyle : undefined}
    >
      <NodeResizer
        handleClassName={styles.mapGroupResizeHandle ?? ''}
        isVisible={data.isActiveLayer}
        lineClassName={styles.mapGroupResizeLine ?? ''}
        minHeight={data.minSize.height}
        minWidth={data.minSize.width}
      />
      <div className={styles.mapGroupHeader}>
        <span style={data.layerId === 'groups' ? storyGroupLayerHeaderStyle : undefined}>
          {data.title}
        </span>
        <small>{data.summary}</small>
      </div>
    </div>
  );
}

export function StoryFlowNodeCard({ data }: NodeProps<StoryFlowMapNode>): JSX.Element {
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }

    event.preventDefault();
    data.onSelect(data.id);
  }

  return (
    <div
      aria-label={data.title}
      className={styles.mapNode}
      data-active-layer={data.isActiveLayer}
      data-map-x={data.position.x}
      data-map-y={data.position.y}
      data-selected={data.isSelected}
      data-tone={data.tone}
      onClick={(event) => {
        event.stopPropagation();
        data.onSelect(data.id);
      }}
      onKeyDown={handleKeyDown}
      role="button"
      style={data.tone === 'group' ? storyGroupNodeStyle : undefined}
      tabIndex={0}
    >
      <Handle
        className={styles.nodeHandle}
        isConnectable={false}
        position={Position.Left}
        type="target"
      />
      <Handle
        className={styles.nodeHandle}
        isConnectable={false}
        position={Position.Right}
        type="source"
      />
      <span
        className={styles.nodeType}
        style={data.tone === 'group' ? storyGroupNodeTypeStyle : undefined}
      >
        {data.typeLabel}
      </span>
      <strong>{data.title}</strong>
      <span>{data.summary}</span>
    </div>
  );
}

export function StoryFlowEdgeLine({
  data,
  id,
  markerEnd,
  sourcePosition,
  sourceX,
  sourceY,
  style,
  targetPosition,
  targetX,
  targetY,
}: EdgeProps<StoryFlowEdge>): JSX.Element {
  const [edgePath] = getBezierPath({
    sourcePosition,
    sourceX,
    sourceY,
    targetPosition,
    targetX,
    targetY,
  });

  return (
    <>
      <BaseEdge
        className={getStoryHubFlowEdgeClassName(data?.tone ?? 'accent')}
        id={id}
        path={edgePath}
        {...(markerEnd ? { markerEnd } : {})}
        {...(style ? { style } : {})}
      />
    </>
  );
}

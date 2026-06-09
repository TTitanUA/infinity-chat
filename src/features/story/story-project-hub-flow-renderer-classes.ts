import type { StoryMapEdge } from './story-project-hub-map-model';
import styles from './story-project-hub-flow-renderers.module.css';

export function getStoryHubFlowEdgeClassName(tone: StoryMapEdge['tone']): string {
  const toneClassName =
    tone === 'warning'
      ? styles.flowEdgeToneWarning
      : tone === 'muted'
        ? styles.flowEdgeToneMuted
        : '';

  return [styles.flowEdge, toneClassName].filter(Boolean).join(' ');
}

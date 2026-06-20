import type { JSX } from 'react';
import { MemoryReviewDrawer } from './MemoryReviewDrawer';

type MemoryReviewOverlayProps = {
  readonly onClose: () => void;
  readonly projectId: string;
  readonly sessionId: string | null;
};

export function MemoryReviewOverlay(props: MemoryReviewOverlayProps): JSX.Element {
  return <MemoryReviewDrawer {...props} />;
}

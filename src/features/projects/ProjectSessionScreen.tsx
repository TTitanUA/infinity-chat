import type { JSX } from 'react';
import { ChatScreen } from '@features/chat';

type ProjectSessionScreenProps = {
  readonly highlightedMessageId?: string | null;
  readonly projectId: string;
  readonly sessionId: string;
};

export function ProjectSessionScreen({
  highlightedMessageId = null,
  projectId,
  sessionId,
}: ProjectSessionScreenProps): JSX.Element {
  return (
    <ChatScreen
      highlightedMessageId={highlightedMessageId}
      projectId={projectId}
      sessionId={sessionId}
    />
  );
}

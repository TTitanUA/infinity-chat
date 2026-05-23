import type { JSX } from 'react';
import { ChatScreen } from '@features/chat';

type ProjectSessionScreenProps = {
  readonly highlightedMessageId?: string | null;
  readonly navigateToSessionMessage?:
    | ((messageId: string, sessionId: string) => Promise<void> | void)
    | undefined;
  readonly projectId: string;
  readonly sessionId: string;
};

export function ProjectSessionScreen({
  highlightedMessageId = null,
  navigateToSessionMessage,
  projectId,
  sessionId,
}: ProjectSessionScreenProps): JSX.Element {
  return (
    <ChatScreen
      highlightedMessageId={highlightedMessageId}
      navigateToSessionMessage={navigateToSessionMessage}
      projectId={projectId}
      sessionId={sessionId}
    />
  );
}
